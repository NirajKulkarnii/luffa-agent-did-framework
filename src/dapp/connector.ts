/**
 * DApp / Mini-Program Connector
 *
 * Gives every AI Agent the ability to:
 *   1. Authenticate to DApps and Web2 services using its DID + wallet
 *   2. Sign arbitrary messages (EIP-191 style, adapted for Ed25519)
 *   3. Authorize on-chain transactions requested by DApps
 *   4. Connect to Luffa Mini-Programs (SuperBox) via the service account API
 *   5. Interact with Web2 APIs using OAuth 2.0 PKCE flow
 *   6. Issue and verify Verifiable Credentials (W3C VC Data Model)
 *
 * Security model:
 *   - All DApp auth requests are presented to the human operator via Luffa chat
 *   - The agent NEVER auto-approves transactions above a configurable threshold
 *   - All approvals are logged on-chain via a signed transaction
 *   - Credentials are stored encrypted in the local SQLite database
 */

import { createHash, randomBytes, createHmac } from "crypto";
import nacl from "tweetnacl";
import { encodeBase64, decodeBase64 } from "tweetnacl-util";
import type { DAppAuthPayload, DAppAuthResultPayload, DAppPermission } from "../network/agent-network.js";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DAppSession {
  sessionId: string;
  dappId: string;
  dappName: string;
  agentDID: string;
  agentAddress: string;
  permissions: DAppPermission[];
  authToken: string;
  issuedAt: string;
  expiresAt: string;
  /** Signature over the session data */
  signature: string;
}

export interface SignedMessage {
  /** Original message */
  message: string;
  /** Signer's DID */
  signerDID: string;
  /** Signer's Endless address */
  signerAddress: string;
  /** Ed25519 signature (base64) */
  signature: string;
  /** Public key (hex) */
  publicKey: string;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Message hash (sha256, hex) */
  messageHash: string;
}

export interface VerifiableCredential {
  "@context": string[];
  type: string[];
  id: string;
  issuer: string;
  issuanceDate: string;
  expirationDate?: string;
  credentialSubject: Record<string, unknown>;
  proof: {
    type: string;
    created: string;
    verificationMethod: string;
    proofPurpose: string;
    proofValue: string;
  };
}

export interface MiniProgramConnectRequest {
  /** Luffa Mini-Program / SuperBox app ID */
  appId: string;
  /** Action to perform */
  action: string;
  /** Action parameters */
  params: Record<string, unknown>;
  /** Whether to require agent signature on the request */
  requireSignature?: boolean;
}

export interface MiniProgramResponse {
  success: boolean;
  data?: unknown;
  error?: string;
  txHash?: string;
}

export interface OAuth2Config {
  clientId: string;
  authorizationUrl: string;
  tokenUrl: string;
  redirectUri: string;
  scopes: string[];
}

export interface OAuth2Token {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  refreshToken?: string;
  scope: string;
  issuedAt: number;
}

// ─── DApp Connector ───────────────────────────────────────────────────────────

export class DAppConnector {
  private agentDID: string;
  private agentAddress: string;
  private secretKey: Uint8Array;
  private publicKeyHex: string;
  private sessions = new Map<string, DAppSession>();
  private oauthTokens = new Map<string, OAuth2Token>();
  private dryRun: boolean;

  /** Maximum auto-approve threshold in EDS (0 = never auto-approve) */
  autoApproveThresholdEDS = 0;

  constructor(
    agentDID: string,
    agentAddress: string,
    secretKey: Uint8Array,
    publicKeyHex: string,
    dryRun = false
  ) {
    this.agentDID = agentDID;
    this.agentAddress = agentAddress;
    this.secretKey = secretKey;
    this.publicKeyHex = publicKeyHex;
    this.dryRun = dryRun;
  }

  // ─── Message Signing ─────────────────────────────────────────────────────────

  /**
   * Signs an arbitrary message with the agent's Ed25519 private key.
   * Compatible with the Endless wallet signing standard.
   *
   * The message is prefixed with a domain separator to prevent replay attacks:
   *   "Luffa Agent Signed Message:\n{length}\n{message}"
   */
  signMessage(message: string): SignedMessage {
    const prefixed = `Luffa Agent Signed Message:\n${message.length}\n${message}`;
    const msgBytes = new Uint8Array(Buffer.from(prefixed, "utf8"));
    const sig = nacl.sign.detached(msgBytes, this.secretKey);
    const messageHash = createHash("sha256")
      .update(Buffer.from(prefixed, "utf8"))
      .digest("hex");

    return {
      message,
      signerDID: this.agentDID,
      signerAddress: this.agentAddress,
      signature: encodeBase64(sig),
      publicKey: this.publicKeyHex,
      timestamp: new Date().toISOString(),
      messageHash,
    };
  }

  /**
   * Verifies a signed message from any agent or user.
   */
  static verifySignedMessage(signed: SignedMessage): boolean {
    try {
      const prefixed = `Luffa Agent Signed Message:\n${signed.message.length}\n${signed.message}`;
      const msgBytes = new Uint8Array(Buffer.from(prefixed, "utf8"));
      const sig = decodeBase64(signed.signature);
      const pubKey = new Uint8Array(Buffer.from(signed.publicKey, "hex"));
      return nacl.sign.detached.verify(msgBytes, sig, pubKey);
    } catch {
      return false;
    }
  }

  // ─── DApp Authentication ──────────────────────────────────────────────────────

  /**
   * Processes a DApp auth request and returns an auth result.
   * If human approval is required, this will return a pending result
   * that must be confirmed via the Luffa chat interface.
   */
  async processDAppAuth(
    request: DAppAuthPayload,
    approved: boolean
  ): Promise<DAppAuthResultPayload> {
    if (!approved) {
      return {
        nonce: request.nonce,
        approved: false,
        reason: "Rejected by agent operator",
      };
    }

    // Generate auth token: signed JWT-like structure
    const sessionId = randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const tokenPayload = {
      sub: this.agentDID,
      address: this.agentAddress,
      dapp: request.dappId,
      permissions: request.permissions,
      nonce: request.nonce,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 86400,
      sessionId,
    };

    const tokenBase64 = Buffer.from(JSON.stringify(tokenPayload)).toString("base64url");
    const signed = this.signMessage(tokenBase64);
    const authToken = `${tokenBase64}.${signed.signature}`;

    // Store session
    const session: DAppSession = {
      sessionId,
      dappId: request.dappId,
      dappName: request.dappName,
      agentDID: this.agentDID,
      agentAddress: this.agentAddress,
      permissions: request.permissions,
      authToken,
      issuedAt: new Date().toISOString(),
      expiresAt,
      signature: signed.signature,
    };
    this.sessions.set(sessionId, session);

    return {
      nonce: request.nonce,
      approved: true,
      authToken,
      address: this.agentAddress,
    };
  }

  /**
   * Verifies a DApp auth token issued by this agent.
   */
  verifyAuthToken(authToken: string): { valid: boolean; payload?: Record<string, unknown> } {
    try {
      const [tokenBase64, signature] = authToken.split(".");
      const payload = JSON.parse(Buffer.from(tokenBase64, "base64url").toString());

      // Verify signature
      const prefixed = `Luffa Agent Signed Message:\n${tokenBase64.length}\n${tokenBase64}`;
      const msgBytes = new Uint8Array(Buffer.from(prefixed, "utf8"));
      const sig = decodeBase64(signature);
      const pubKey = new Uint8Array(Buffer.from(this.publicKeyHex, "hex"));
      const valid = nacl.sign.detached.verify(msgBytes, sig, pubKey);

      if (!valid) return { valid: false };

      // Check expiry
      if (payload.exp < Math.floor(Date.now() / 1000)) {
        return { valid: false };
      }

      return { valid: true, payload };
    } catch {
      return { valid: false };
    }
  }

  getSession(sessionId: string): DAppSession | null {
    return this.sessions.get(sessionId) ?? null;
  }

  listSessions(): DAppSession[] {
    return Array.from(this.sessions.values()).filter(
      (s) => new Date(s.expiresAt) > new Date()
    );
  }

  revokeSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  // ─── Verifiable Credentials ───────────────────────────────────────────────────

  /**
   * Issues a W3C Verifiable Credential signed by this agent.
   * Can be used to attest to facts about users, other agents, or assets.
   */
  issueCredential(
    subjectDID: string,
    claims: Record<string, unknown>,
    type: string[],
    expiresInDays = 365
  ): VerifiableCredential {
    const credentialId = `${this.agentDID}#vc-${randomBytes(8).toString("hex")}`;
    const issuanceDate = new Date().toISOString();
    const expirationDate = new Date(
      Date.now() + expiresInDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const credential: Omit<VerifiableCredential, "proof"> = {
      "@context": [
        "https://www.w3.org/2018/credentials/v1",
        "https://endless.link/credentials/v1",
      ],
      type: ["VerifiableCredential", ...type],
      id: credentialId,
      issuer: this.agentDID,
      issuanceDate,
      expirationDate,
      credentialSubject: {
        id: subjectDID,
        ...claims,
      },
    };

    const credentialJson = JSON.stringify(credential);
    const signed = this.signMessage(credentialJson);

    return {
      ...credential,
      proof: {
        type: "Ed25519Signature2020",
        created: issuanceDate,
        verificationMethod: `${this.agentDID}#key-1`,
        proofPurpose: "assertionMethod",
        proofValue: signed.signature,
      },
    };
  }

  /**
   * Verifies a Verifiable Credential.
   */
  static verifyCredential(
    vc: VerifiableCredential,
    issuerPublicKeyHex: string
  ): { valid: boolean; reason?: string } {
    try {
      // Check expiry
      if (vc.expirationDate && new Date(vc.expirationDate) < new Date()) {
        return { valid: false, reason: "Credential expired" };
      }

      // Reconstruct the signed payload
      const { proof, ...credentialWithoutProof } = vc;
      const credentialJson = JSON.stringify(credentialWithoutProof);

      // Verify signature
      const prefixed = `Luffa Agent Signed Message:\n${credentialJson.length}\n${credentialJson}`;
      const msgBytes = new Uint8Array(Buffer.from(prefixed, "utf8"));
      const sig = decodeBase64(proof.proofValue);
      const pubKey = new Uint8Array(Buffer.from(issuerPublicKeyHex, "hex"));
      const valid = nacl.sign.detached.verify(msgBytes, sig, pubKey);

      return valid ? { valid: true } : { valid: false, reason: "Invalid signature" };
    } catch (err) {
      return { valid: false, reason: String(err) };
    }
  }

  // ─── Luffa Mini-Program / SuperBox Connector ──────────────────────────────────

  /**
   * Sends a signed request to a Luffa Mini-Program (SuperBox app).
   * The request is authenticated with the agent's DID signature.
   */
  async connectMiniProgram(
    request: MiniProgramConnectRequest,
    miniProgramApiUrl: string,
    accessToken: string
  ): Promise<MiniProgramResponse> {
    if (this.dryRun) {
      console.log(`[DRY-RUN] Would connect to mini-program ${request.appId}: ${request.action}`);
      return { success: true, data: { dryRun: true } };
    }

    const payload: Record<string, unknown> = {
      appId: request.appId,
      action: request.action,
      params: request.params,
      agentDID: this.agentDID,
      agentAddress: this.agentAddress,
      timestamp: Date.now(),
    };

    if (request.requireSignature) {
      const signed = this.signMessage(JSON.stringify(payload));
      payload.signature = signed.signature;
      payload.publicKey = signed.publicKey;
    }

    try {
      const response = await fetch(`${miniProgramApiUrl}/agent/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "X-Agent-DID": this.agentDID,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        return {
          success: false,
          error: `HTTP ${response.status}: ${await response.text()}`,
        };
      }

      const data = await response.json() as Record<string, unknown>;
      return { success: true, data };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // ─── OAuth 2.0 PKCE ───────────────────────────────────────────────────────────

  /**
   * Generates an OAuth 2.0 PKCE authorization URL.
   * The agent uses its DID as the state parameter for CSRF protection.
   */
  generateOAuthUrl(config: OAuth2Config): {
    url: string;
    codeVerifier: string;
    state: string;
  } {
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");
    const state = this.signMessage(codeVerifier).messageHash.slice(0, 32);

    const params = new URLSearchParams({
      response_type: "code",
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      scope: config.scopes.join(" "),
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    return {
      url: `${config.authorizationUrl}?${params.toString()}`,
      codeVerifier,
      state,
    };
  }

  /**
   * Exchanges an OAuth 2.0 authorization code for tokens.
   */
  async exchangeOAuthCode(
    config: OAuth2Config,
    code: string,
    codeVerifier: string
  ): Promise<OAuth2Token | null> {
    try {
      const response = await fetch(config.tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: config.clientId,
          code,
          redirect_uri: config.redirectUri,
          code_verifier: codeVerifier,
        }).toString(),
      });

      if (!response.ok) return null;

      const data = await response.json() as Record<string, unknown>;
      const token: OAuth2Token = {
        accessToken: data.access_token as string,
        tokenType: (data.token_type as string) ?? "Bearer",
        expiresIn: (data.expires_in as number) ?? 3600,
        refreshToken: data.refresh_token as string | undefined,
        scope: (data.scope as string) ?? "",
        issuedAt: Date.now(),
      };

      this.oauthTokens.set(config.clientId, token);
      return token;
    } catch {
      return null;
    }
  }

  getOAuthToken(clientId: string): OAuth2Token | null {
    const token = this.oauthTokens.get(clientId);
    if (!token) return null;
    // Check if expired
    if (Date.now() > token.issuedAt + token.expiresIn * 1000) return null;
    return token;
  }

  // ─── Chat Formatting ──────────────────────────────────────────────────────────

  formatSignedMessage(signed: SignedMessage): string {
    return [
      `🔏 *Signed Message*`,
      ``,
      `📝 Message: "${signed.message.slice(0, 100)}${signed.message.length > 100 ? "..." : ""}"`,
      `🔑 Signer: \`${signed.signerDID}\``,
      `📍 Address: \`${signed.signerAddress}\``,
      `✍️ Signature: \`${signed.signature.slice(0, 20)}...\``,
      `🕐 Time: ${signed.timestamp}`,
    ].join("\n");
  }

  formatAuthRequest(request: DAppAuthPayload): string {
    return [
      `🔐 *DApp Authorization Request*`,
      ``,
      `📱 App: **${request.dappName}**`,
      `🌐 ID: \`${request.dappId}\``,
      `🔑 Permissions: ${request.permissions.join(", ")}`,
      `⏰ Expires: ${request.expiresAt}`,
      ``,
      `Reply **approve** or **reject**`,
    ].join("\n");
  }
}

// ─── Web2 API Adapter ─────────────────────────────────────────────────────────

/**
 * Generic Web2 API adapter that adds DID-based authentication headers
 * to any HTTP request. Allows agents to interact with any REST API
 * while proving their identity via DID signature.
 */
export class Web2APIAdapter {
  private connector: DAppConnector;

  constructor(connector: DAppConnector) {
    this.connector = connector;
  }

  /**
   * Makes an authenticated HTTP request to a Web2 API.
   * Adds X-Agent-DID and X-Agent-Signature headers.
   */
  async request(
    url: string,
    options: {
      method?: string;
      body?: unknown;
      headers?: Record<string, string>;
      accessToken?: string;
    } = {}
  ): Promise<{ status: number; data: unknown; ok: boolean }> {
    const method = options.method ?? "GET";
    const timestamp = Date.now().toString();
    const bodyStr = options.body ? JSON.stringify(options.body) : "";
    const signaturePayload = `${method}:${url}:${timestamp}:${bodyStr}`;
    const signed = this.connector.signMessage(signaturePayload);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Agent-DID": signed.signerDID,
      "X-Agent-Address": signed.signerAddress,
      "X-Agent-Timestamp": timestamp,
      "X-Agent-Signature": signed.signature,
      "X-Agent-Public-Key": signed.publicKey,
      ...options.headers,
    };

    if (options.accessToken) {
      headers["Authorization"] = `Bearer ${options.accessToken}`;
    }

    const response = await fetch(url, {
      method,
      headers,
      body: options.body ? bodyStr : undefined,
    });

    const data = await response.json().catch(() => null);
    return { status: response.status, data, ok: response.ok };
  }
}
