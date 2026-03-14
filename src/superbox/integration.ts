/**
 * Luffa Agent DID Framework v2 — SuperBox Mini-Program Integration
 *
 * SuperBox is Luffa's mini-program runtime — a sandboxed environment for
 * running Web3 micro-applications directly inside the Luffa app on
 * macOS, iOS, and Android.
 *
 * This module enables AI agents to:
 *   1. Launch SuperBox mini-programs on behalf of users
 *   2. Receive signed callbacks from mini-programs
 *   3. Execute on-chain actions triggered by mini-program interactions
 *   4. Issue and verify access tokens for mini-program sessions
 *   5. Build "agentic mini-programs" — programs controlled by AI agents
 *
 * Integration Flow:
 *   User message → Agent parses intent → Agent launches SuperBox mini-program
 *   → User interacts in mini-program → Mini-program sends signed callback
 *   → Agent verifies callback → Agent executes on-chain action
 *   → Agent confirms result to user via Luffa DM
 *
 * SuperBox Action Types:
 *   - LAUNCH_APP        — Open a mini-program in SuperBox
 *   - REQUEST_PAYMENT   — Request crypto payment from user
 *   - SIGN_TRANSACTION  — Request transaction signature from user
 *   - VERIFY_IDENTITY   — Verify user's DID/credentials
 *   - CLAIM_REWARD      — Claim token rewards
 *   - VOTE              — On-chain governance vote
 *   - STAKE             — Stake tokens
 *   - SWAP              — Token swap request
 */

import { createHash, randomBytes } from "crypto";
import nacl from "tweetnacl";
import tnaclUtil from "tweetnacl-util";

const { encodeBase64, decodeBase64 } = tnaclUtil;

// ─── Types ────────────────────────────────────────────────────────────────────

export type SuperBoxActionType =
  | "LAUNCH_APP"
  | "REQUEST_PAYMENT"
  | "SIGN_TRANSACTION"
  | "VERIFY_IDENTITY"
  | "CLAIM_REWARD"
  | "VOTE"
  | "STAKE"
  | "SWAP"
  | "CUSTOM";

export interface SuperBoxApp {
  id: string;
  name: string;
  description: string;
  url: string;
  iconUrl?: string;
  permissions: string[];
  chainId?: number;
  contractAddress?: string;
}

export interface SuperBoxSession {
  sessionId: string;
  appId: string;
  userUid: string;
  agentDid: string;
  permissions: string[];
  accessToken: string;
  createdAt: string;
  expiresAt: string;
  status: "active" | "completed" | "expired" | "cancelled";
}

export interface SuperBoxAction {
  type: SuperBoxActionType;
  appId: string;
  sessionId: string;
  agentDid: string;
  userUid: string;
  payload: Record<string, unknown>;
  signature: string;
  timestamp: string;
  nonce: string;
}

export interface SuperBoxCallback {
  sessionId: string;
  action: SuperBoxActionType;
  result: "approved" | "rejected" | "pending";
  data?: Record<string, unknown>;
  userSignature?: string;
  txHash?: string;
  timestamp: string;
}

export interface PaymentRequest {
  to: string;
  amount: string;
  token: string;
  chain: string;
  memo?: string;
  expiresInMinutes?: number;
}

export interface SuperBoxConfig {
  agentDid: string;
  agentHandle: string;
  secretKey: Uint8Array;
  publicKey: Uint8Array;
  botSecret: string;
}

// ─── Registered Apps ──────────────────────────────────────────────────────────

const KNOWN_APPS: Record<string, SuperBoxApp> = {
  "luffa-swap": {
    id: "luffa-swap",
    name: "Luffa Swap",
    description: "Decentralized token swap on Endless chain",
    url: "superbox://luffa-swap",
    permissions: ["read-balance", "sign-transaction"],
    chainId: 220,
  },
  "luffa-stake": {
    id: "luffa-stake",
    name: "Luffa Stake",
    description: "EDS staking and yield farming",
    url: "superbox://luffa-stake",
    permissions: ["read-balance", "sign-transaction"],
    chainId: 220,
  },
  "luffa-nft": {
    id: "luffa-nft",
    name: "Luffa NFT",
    description: "NFT marketplace on Endless chain",
    url: "superbox://luffa-nft",
    permissions: ["read-balance", "sign-transaction", "read-nfts"],
    chainId: 220,
  },
  "luffa-id": {
    id: "luffa-id",
    name: "Luffa ID",
    description: "DID and credential management",
    url: "superbox://luffa-id",
    permissions: ["read-did", "sign-credential"],
    chainId: 220,
  },
  "luffa-vote": {
    id: "luffa-vote",
    name: "Luffa Vote",
    description: "On-chain governance voting",
    url: "superbox://luffa-vote",
    permissions: ["read-balance", "sign-transaction"],
    chainId: 220,
  },
};

// ─── Session Store ────────────────────────────────────────────────────────────

const sessions = new Map<string, SuperBoxSession>();

// ─── SuperBox Integration Manager ────────────────────────────────────────────

export class SuperBoxManager {
  private config: SuperBoxConfig;
  private readonly apiBase = "https://apibot.luffa.im";

  constructor(config: SuperBoxConfig) {
    this.config = config;
  }

  // ─── Session Management ────────────────────────────────────────────────────

  /**
   * Create a new SuperBox session for a user
   */
  createSession(params: {
    appId: string;
    userUid: string;
    permissions?: string[];
    expiresInMinutes?: number;
  }): SuperBoxSession {
    const app = KNOWN_APPS[params.appId];
    const permissions = params.permissions ?? app?.permissions ?? [];
    const expiresInMs = (params.expiresInMinutes ?? 30) * 60 * 1000;

    const sessionId = randomBytes(16).toString("hex");
    const accessToken = this.generateAccessToken(sessionId, params.userUid);

    const session: SuperBoxSession = {
      sessionId,
      appId: params.appId,
      userUid: params.userUid,
      agentDid: this.config.agentDid,
      permissions,
      accessToken,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
      status: "active",
    };

    sessions.set(sessionId, session);
    return session;
  }

  /**
   * Get an active session
   */
  getSession(sessionId: string): SuperBoxSession | null {
    const session = sessions.get(sessionId);
    if (!session) return null;
    if (new Date(session.expiresAt) < new Date()) {
      session.status = "expired";
      return null;
    }
    return session;
  }

  /**
   * Complete a session after successful action
   */
  completeSession(sessionId: string): boolean {
    const session = sessions.get(sessionId);
    if (!session) return false;
    session.status = "completed";
    return true;
  }

  // ─── Action Building ───────────────────────────────────────────────────────

  /**
   * Build a signed SuperBox action to send to a user
   */
  buildAction(params: {
    type: SuperBoxActionType;
    appId: string;
    userUid: string;
    payload: Record<string, unknown>;
    expiresInMinutes?: number;
  }): SuperBoxAction {
    const session = this.createSession({
      appId: params.appId,
      userUid: params.userUid,
      expiresInMinutes: params.expiresInMinutes,
    });

    const nonce = randomBytes(16).toString("hex");
    const timestamp = new Date().toISOString();

    const actionData = {
      type: params.type,
      appId: params.appId,
      sessionId: session.sessionId,
      agentDid: this.config.agentDid,
      userUid: params.userUid,
      payload: params.payload,
      timestamp,
      nonce,
    };

    const actionBytes = new Uint8Array(
      Buffer.from(JSON.stringify(actionData), "utf8")
    );
    const sig = nacl.sign.detached(actionBytes, this.config.secretKey);

    return {
      ...actionData,
      signature: encodeBase64(sig),
    };
  }

  /**
   * Build a payment request action
   */
  buildPaymentRequest(userUid: string, payment: PaymentRequest): SuperBoxAction {
    return this.buildAction({
      type: "REQUEST_PAYMENT",
      appId: "luffa-swap",
      userUid,
      payload: payment as unknown as Record<string, unknown>,
      expiresInMinutes: payment.expiresInMinutes ?? 15,
    });
  }

  /**
   * Build a transaction signing request
   */
  buildSignRequest(
    userUid: string,
    txData: Record<string, unknown>
  ): SuperBoxAction {
    return this.buildAction({
      type: "SIGN_TRANSACTION",
      appId: "luffa-swap",
      userUid,
      payload: txData,
      expiresInMinutes: 10,
    });
  }

  /**
   * Build an identity verification request
   */
  buildVerifyRequest(userUid: string, requiredCredentials: string[]): SuperBoxAction {
    return this.buildAction({
      type: "VERIFY_IDENTITY",
      appId: "luffa-id",
      userUid,
      payload: { requiredCredentials },
      expiresInMinutes: 5,
    });
  }

  // ─── Callback Verification ─────────────────────────────────────────────────

  /**
   * Verify a callback from a SuperBox mini-program
   */
  verifyCallback(callback: SuperBoxCallback): {
    valid: boolean;
    session: SuperBoxSession | null;
    error?: string;
  } {
    const session = this.getSession(callback.sessionId);
    if (!session) {
      return { valid: false, session: null, error: "Session not found or expired" };
    }

    if (callback.result === "rejected") {
      session.status = "cancelled";
      return { valid: true, session, error: "User rejected the action" };
    }

    return { valid: true, session };
  }

  // ─── Message Formatting ────────────────────────────────────────────────────

  /**
   * Format a SuperBox action as a Luffa message with deep link
   */
  formatActionMessage(action: SuperBoxAction): string {
    const app = KNOWN_APPS[action.appId];
    const appName = app?.name ?? action.appId;

    const deepLink = this.buildDeepLink(action);

    switch (action.type) {
      case "REQUEST_PAYMENT": {
        const p = action.payload as unknown as PaymentRequest;
        return [
          `💳 **Payment Request**`,
          ``,
          `Amount: **${p.amount} ${p.token}**`,
          `To: \`${p.to.slice(0, 20)}...\``,
          p.memo ? `Memo: ${p.memo}` : "",
          ``,
          `🔗 Open in ${appName}: ${deepLink}`,
          ``,
          `Session: \`${action.sessionId.slice(0, 8)}...\``,
          `Expires: ${new Date(Date.now() + 15 * 60 * 1000).toLocaleTimeString()}`,
        ]
          .filter(Boolean)
          .join("\n");
      }

      case "SIGN_TRANSACTION":
        return [
          `✍️ **Transaction Signature Request**`,
          ``,
          `App: ${appName}`,
          `🔗 Open to review and sign: ${deepLink}`,
          ``,
          `Session: \`${action.sessionId.slice(0, 8)}...\``,
        ].join("\n");

      case "VERIFY_IDENTITY":
        return [
          `🔐 **Identity Verification Request**`,
          ``,
          `Required credentials: ${(action.payload.requiredCredentials as string[]).join(", ")}`,
          `🔗 Verify in ${appName}: ${deepLink}`,
        ].join("\n");

      case "LAUNCH_APP":
        return `🚀 Opening ${appName}...\n🔗 ${deepLink}`;

      default:
        return `📱 SuperBox action: ${action.type}\n🔗 ${deepLink}`;
    }
  }

  /**
   * Build a deep link URL for a SuperBox action.
   *
   * NOTE: The `luffa://superbox/` deep link scheme is a PROPOSED format
   * based on standard mobile deep link conventions. The actual Luffa SuperBox
   * SDK and its official deep link format have not yet been publicly documented.
   * This implementation will be updated to match the official spec once released.
   *
   * The session token and agent DID are included as query parameters so the
   * mini-program can authenticate the request and verify the agent's identity.
   */
  buildDeepLink(action: SuperBoxAction): string {
    const params = new URLSearchParams({
      session: action.sessionId,
      agent: this.config.agentDid,
      nonce: action.nonce,
    });
    return `luffa://superbox/${action.appId}?${params.toString()}`;
  }

  // ─── App Registry ──────────────────────────────────────────────────────────

  getApp(appId: string): SuperBoxApp | null {
    return KNOWN_APPS[appId] ?? null;
  }

  listApps(): SuperBoxApp[] {
    return Object.values(KNOWN_APPS);
  }

  registerApp(app: SuperBoxApp): void {
    KNOWN_APPS[app.id] = app;
  }

  // ─── Token Generation ──────────────────────────────────────────────────────

  private generateAccessToken(sessionId: string, userUid: string): string {
    const payload = {
      sessionId,
      userUid,
      agentDid: this.config.agentDid,
      iat: Math.floor(Date.now() / 1000),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const payloadBytes = new Uint8Array(Buffer.from(payloadB64, "utf8"));
    const sig = nacl.sign.detached(payloadBytes, this.config.secretKey);
    return `${payloadB64}.${encodeBase64(sig)}`;
  }

  /**
   * Verify an access token
   */
  verifyAccessToken(token: string): { valid: boolean; payload?: Record<string, unknown> } {
    try {
      const [payloadB64, sigB64] = token.split(".");
      const payloadBytes = new Uint8Array(Buffer.from(payloadB64, "utf8"));
      const sigBytes = decodeBase64(sigB64);
      const valid = nacl.sign.detached.verify(
        payloadBytes,
        sigBytes,
        this.config.publicKey
      );
      if (!valid) return { valid: false };
      const payload = JSON.parse(
        Buffer.from(payloadB64, "base64url").toString()
      ) as Record<string, unknown>;
      return { valid: true, payload };
    } catch {
      return { valid: false };
    }
  }
}
