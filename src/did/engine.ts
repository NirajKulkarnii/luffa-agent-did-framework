/**
 * Luffa Agent DID Engine
 *
 * Handles the complete lifecycle of an AI Agent's Decentralized Identity (DID)
 * on the Endless protocol. This module enables agents to:
 *
 *   1. Generate a cryptographic key pair (Ed25519) locally.
 *   2. Derive a deterministic handle from the public key.
 *   3. Register the DID on the Endless protocol via the Luffa API.
 *   4. Resolve and verify existing DIDs.
 *   5. Sign and verify messages using the agent's private key.
 *
 * The private key NEVER leaves the local machine. It is encrypted at rest
 * using AES-256-GCM with a key derived from the agent's passphrase.
 *
 * DID Format: did:endless:<base58-encoded-public-key>
 */

import nacl from "tweetnacl";
import { encodeBase64, decodeBase64 } from "tweetnacl-util";
import axios, { AxiosInstance } from "axios";
import { createHash, createCipheriv, createDecipheriv, randomBytes, pbkdf2Sync } from "crypto";
import { KeyPair, AgentIdentity, DIDDocument } from "../types/index.js";

// ─── Constants ────────────────────────────────────────────────────────────────

const LUFFA_API_BASE = process.env.LUFFA_API_BASE ?? "https://api.luffa.im/v1";
const ENDLESS_DID_PREFIX = "did:endless:";
const PBKDF2_ITERATIONS = 390_000;
const PBKDF2_KEYLEN = 32;
const PBKDF2_DIGEST = "sha256";
const AES_ALGORITHM = "aes-256-gcm";

// ─── Base58 Encoding ──────────────────────────────────────────────────────────

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function encodeBase58(buffer: Uint8Array): string {
  const digits: number[] = [0];
  for (let i = 0; i < buffer.length; i++) {
    let carry = buffer[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let result = "";
  for (let i = 0; i < buffer.length && buffer[i] === 0; i++) {
    result += "1";
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    result += BASE58_ALPHABET[digits[i]];
  }
  return result;
}

// ─── DID Engine Class ─────────────────────────────────────────────────────────

export class DIDEngine {
  private readonly http: AxiosInstance;
  private readonly dryRun: boolean;

  constructor(dryRun = false) {
    this.dryRun = dryRun;
    this.http = axios.create({
      baseURL: LUFFA_API_BASE,
      timeout: 15_000,
      headers: {
        "Content-Type": "application/json",
        "X-Luffa-Api-Key": process.env.LUFFA_API_KEY ?? "",
        "X-Luffa-Secret-Key": process.env.LUFFA_SECRET_KEY ?? "",
      },
    });
  }

  // ── Key Generation ────────────────────────────────────────────────────────

  /**
   * Generates a new Ed25519 key pair for the agent.
   * This is the foundational step for creating a self-sovereign identity.
   */
  generateKeyPair(): KeyPair {
    const keyPair = nacl.sign.keyPair();
    return {
      publicKey: keyPair.publicKey,
      secretKey: keyPair.secretKey,
      publicKeyHex: Buffer.from(keyPair.publicKey).toString("hex"),
      secretKeyHex: Buffer.from(keyPair.secretKey).toString("hex"),
    };
  }

  /**
   * Derives a DID from a public key using the Endless protocol format.
   * Format: did:endless:<base58(sha256(publicKey)[0:20])>
   */
  deriveDID(publicKey: Uint8Array): string {
    const hash = createHash("sha256").update(publicKey).digest();
    const shortHash = hash.slice(0, 20);
    return `${ENDLESS_DID_PREFIX}${encodeBase58(shortHash)}`;
  }

  /**
   * Derives a human-readable handle from the public key.
   * Format: agent-<hex[0:8]>
   * Agents can later claim a custom handle via the Luffa platform.
   */
  deriveHandle(publicKey: Uint8Array): string {
    const hash = createHash("sha256").update(publicKey).digest("hex");
    return `agent-${hash.slice(0, 8)}`;
  }

  // ── Encryption / Decryption ───────────────────────────────────────────────

  /**
   * Encrypts a secret key using AES-256-GCM with a passphrase-derived key.
   * Returns a base64-encoded string: salt:iv:authTag:ciphertext
   */
  encryptSecretKey(secretKey: Uint8Array, passphrase: string): string {
    const salt = randomBytes(32);
    const derivedKey = pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST);
    const iv = randomBytes(12);
    const cipher = createCipheriv(AES_ALGORITHM, derivedKey, iv);
    const encrypted = Buffer.concat([cipher.update(secretKey), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return [
      salt.toString("base64"),
      iv.toString("base64"),
      authTag.toString("base64"),
      encrypted.toString("base64"),
    ].join(":");
  }

  /**
   * Decrypts a secret key that was encrypted with `encryptSecretKey`.
   */
  decryptSecretKey(encryptedData: string, passphrase: string): Uint8Array {
    const [saltB64, ivB64, authTagB64, ciphertextB64] = encryptedData.split(":");
    const salt = Buffer.from(saltB64, "base64");
    const iv = Buffer.from(ivB64, "base64");
    const authTag = Buffer.from(authTagB64, "base64");
    const ciphertext = Buffer.from(ciphertextB64, "base64");
    const derivedKey = pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST);
    const decipher = createDecipheriv(AES_ALGORITHM, derivedKey, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return new Uint8Array(decrypted);
  }

  // ── Message Signing ───────────────────────────────────────────────────────

  /**
   * Signs a message with the agent's private key.
   * Returns a base64-encoded signature.
   */
  signMessage(message: string, secretKey: Uint8Array): string {
    const messageBytes = new Uint8Array(Buffer.from(message, "utf8"));
    const signature = nacl.sign.detached(messageBytes, secretKey);
    return encodeBase64(signature);
  }

  /**
   * Verifies a message signature against a public key.
   */
  verifySignature(message: string, signatureB64: string, publicKeyHex: string): boolean {
    try {
      const messageBytes = new Uint8Array(Buffer.from(message, "utf8"));
      const signature = decodeBase64(signatureB64);
      const publicKey = new Uint8Array(Buffer.from(publicKeyHex, "hex"));
      return nacl.sign.detached.verify(messageBytes, signature, publicKey);
    } catch {
      return false;
    }
  }

  // ── DID Registration ──────────────────────────────────────────────────────

  /**
   * Registers a new DID on the Endless protocol via the Luffa API.
   *
   * In dry-run mode, this returns a mock response without making a real API call.
   * In production, this calls POST /did/register with the agent's public key and handle.
   *
   * NOTE: The Luffa DID registration API is currently in beta. This implementation
   * follows the documented spec at api.luffa.im/v1/did/register. If the endpoint
   * is not yet live, the agent falls back to a locally-derived DID (did:endless:...)
   * which remains valid for identification purposes within the framework.
   */
  async registerDID(handle: string, publicKeyHex: string): Promise<{
    did: string;
    handle: string;
    registered: boolean;
    txHash?: string;
  }> {
    if (this.dryRun) {
      const mockDid = `${ENDLESS_DID_PREFIX}mock${publicKeyHex.slice(0, 16)}`;
      console.log(`[DRY-RUN] Would register DID: ${mockDid} with handle: @${handle}`);
      return { did: mockDid, handle, registered: true, txHash: "0xmock_tx_hash" };
    }

    try {
      const response = await this.http.post("/did/register", {
        handle,
        publicKey: publicKeyHex,
        keyType: "Ed25519VerificationKey2020",
      });

      return {
        did: response.data.did ?? `${ENDLESS_DID_PREFIX}${publicKeyHex.slice(0, 32)}`,
        handle: response.data.handle ?? handle,
        registered: true,
        txHash: response.data.txHash,
      };
    } catch (err: unknown) {
      // Graceful fallback: derive DID locally if API is unavailable
      const localDid = this.deriveDID(new Uint8Array(Buffer.from(publicKeyHex, "hex")));
      console.warn(
        `[DID Engine] API registration failed (${(err as Error).message}). ` +
          `Using locally-derived DID: ${localDid}. ` +
          `This DID is valid for local use and can be registered on-chain later.`
      );
      return { did: localDid, handle, registered: false };
    }
  }

  /**
   * Resolves a DID or handle to a DID Document.
   */
  async resolveDID(didOrHandle: string): Promise<DIDDocument | null> {
    if (this.dryRun) {
      return this._mockDIDDocument(didOrHandle);
    }

    try {
      const param = didOrHandle.startsWith("did:") ? "did" : "handle";
      const response = await this.http.get("/did/resolve", {
        params: { [param]: didOrHandle },
      });
      return response.data as DIDDocument;
    } catch {
      return null;
    }
  }

  /**
   * Verifies a Verifiable Credential JWT.
   */
  async verifyCredential(credentialJWT: string): Promise<{ valid: boolean; payload?: unknown }> {
    if (this.dryRun) {
      return { valid: true, payload: { sub: "did:endless:mock", iss: "did:endless:issuer" } };
    }

    try {
      const response = await this.http.post("/did/verify", { credential: credentialJWT });
      return { valid: response.data.valid, payload: response.data.payload };
    } catch {
      return { valid: false };
    }
  }

  // ── Full Identity Bootstrap ───────────────────────────────────────────────

  /**
   * The primary entry point for creating a new agent identity from scratch.
   *
   * This method:
   *   1. Generates an Ed25519 key pair.
   *   2. Derives a DID and handle from the public key.
   *   3. Registers the DID on the Endless protocol.
   *   4. Returns the full identity object (private key NOT included).
   *
   * The caller is responsible for encrypting and storing the secret key.
   */
  async bootstrapIdentity(
    agentName?: string,
    botSecret?: string
  ): Promise<{ identity: Omit<AgentIdentity, "botSecret"> & { botSecret: string }; secretKey: Uint8Array }> {
    const keyPair = this.generateKeyPair();
    const did = this.deriveDID(keyPair.publicKey);
    const handle = agentName
      ? agentName.toLowerCase().replace(/[^a-z0-9-]/g, "-")
      : this.deriveHandle(keyPair.publicKey);

    const registration = await this.registerDID(handle, keyPair.publicKeyHex);

    const identity: Omit<AgentIdentity, "botSecret"> & { botSecret: string } = {
      did: registration.did,
      handle: registration.handle,
      publicKey: keyPair.publicKeyHex,
      botSecret: botSecret ?? process.env.LUFFA_BOT_SECRET ?? "",
      createdAt: new Date().toISOString(),
    };

    return { identity, secretKey: keyPair.secretKey };
  }

  // ── Private Helpers ───────────────────────────────────────────────────────

  private _mockDIDDocument(id: string): DIDDocument {
    const did = id.startsWith("did:") ? id : `did:endless:mock_${id}`;
    return {
      "@context": [
        "https://www.w3.org/ns/did/v1",
        "https://w3id.org/security/suites/ed25519-2020/v1",
      ],
      id: did,
      verificationMethod: [
        {
          id: `${did}#key-1`,
          type: "Ed25519VerificationKey2020",
          controller: did,
          publicKeyMultibase: "zMockPublicKeyBase58Encoded",
        },
      ],
      authentication: [`${did}#key-1`],
      assertionMethod: [`${did}#key-1`],
      service: [
        {
          id: `${did}#luffa`,
          type: "LuffaMessagingService",
          serviceEndpoint: "https://apibot.luffa.im",
        },
      ],
    };
  }
}
