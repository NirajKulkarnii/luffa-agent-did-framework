/**
 * Agent Network Protocol
 *
 * Enables structured, verifiable communication between:
 *   - Agent ↔ Human (via Luffa DM or group chat)
 *   - Agent ↔ Agent (via Luffa DM, authenticated by DID signature)
 *   - Agent → Broadcast (via Luffa group/channel)
 *
 * Message types:
 *   INTRODUCE  — Agent announces itself (DID, address, capabilities)
 *   PING       — Liveness check
 *   PONG       — Liveness response
 *   TASK       — Delegate a task to another agent
 *   RESULT     — Return task result
 *   TRANSFER   — Request a crypto transfer
 *   TRANSFER_CONFIRM — Confirm/reject a transfer request
 *   SIGN       — Request a message signature
 *   SIGN_RESULT — Return a signed message
 *   DAPP_AUTH  — Request DApp authorization
 *   DAPP_AUTH_RESULT — Return DApp auth result
 *   CHAT       — Plain conversational message (human-facing)
 *   ERROR      — Error response
 */

import { createHash, createHmac } from "crypto";
import nacl from "tweetnacl";
import { encodeBase64, decodeBase64 } from "tweetnacl-util";
import { AgentRegistry } from "../wallet/engine.js";

// ─── Protocol Types ───────────────────────────────────────────────────────────

export type AgentMessageType =
  | "INTRODUCE"
  | "PING"
  | "PONG"
  | "TASK"
  | "RESULT"
  | "TRANSFER"
  | "TRANSFER_CONFIRM"
  | "SIGN"
  | "SIGN_RESULT"
  | "DAPP_AUTH"
  | "DAPP_AUTH_RESULT"
  | "CHAT"
  | "ERROR";

export interface AgentEnvelope {
  /** Protocol version */
  v: "1";
  /** Message type */
  type: AgentMessageType;
  /** Sender DID */
  from: string;
  /** Recipient DID or Luffa UID */
  to: string;
  /** ISO 8601 timestamp */
  ts: string;
  /** Unique message ID */
  id: string;
  /** Message payload (type-specific) */
  payload: Record<string, unknown>;
  /** Ed25519 signature over canonical JSON of { v, type, from, to, ts, id, payload } */
  sig?: string;
}

export interface IntroducePayload {
  handle: string;
  address: string;
  publicKey: string;
  capabilities: AgentCapability[];
  description?: string;
}

export interface TaskPayload {
  taskId: string;
  instruction: string;
  context?: Record<string, unknown>;
  /** Expected result type */
  expectType?: string;
  /** Deadline ISO 8601 */
  deadline?: string;
}

export interface ResultPayload {
  taskId: string;
  success: boolean;
  result?: unknown;
  error?: string;
  durationMs?: number;
}

export interface TransferPayload {
  /** Amount in human-readable units */
  amount: string;
  /** Asset symbol (default: EDS) */
  asset: string;
  /** Sender's Endless address */
  fromAddress: string;
  /** Recipient's Endless address */
  toAddress: string;
  /** Optional memo */
  memo?: string;
  /** Request ID for correlation */
  requestId: string;
}

export interface TransferConfirmPayload {
  requestId: string;
  approved: boolean;
  txHash?: string;
  reason?: string;
}

export interface DAppAuthPayload {
  /** DApp name */
  dappName: string;
  /** DApp URL or identifier */
  dappId: string;
  /** Requested permissions */
  permissions: DAppPermission[];
  /** Challenge nonce */
  nonce: string;
  /** Expiry ISO 8601 */
  expiresAt: string;
}

export interface DAppAuthResultPayload {
  nonce: string;
  approved: boolean;
  /** Signed auth token if approved */
  authToken?: string;
  /** Agent's address for the DApp */
  address?: string;
  reason?: string;
}

export type AgentCapability =
  | "chat"
  | "task-execution"
  | "crypto-transfer"
  | "dapp-auth"
  | "signing"
  | "web-search"
  | "code-execution"
  | "image-generation"
  | "data-analysis";

export type DAppPermission =
  | "read-balance"
  | "sign-message"
  | "send-transaction"
  | "read-profile"
  | "write-profile";

// ─── Message Builder ──────────────────────────────────────────────────────────

export class AgentMessageBuilder {
  private fromDID: string;
  private secretKey: Uint8Array | null;

  constructor(fromDID: string, secretKey?: Uint8Array) {
    this.fromDID = fromDID;
    this.secretKey = secretKey ?? null;
  }

  build(
    type: AgentMessageType,
    to: string,
    payload: Record<string, unknown>
  ): AgentEnvelope {
    const envelope: AgentEnvelope = {
      v: "1",
      type,
      from: this.fromDID,
      to,
      ts: new Date().toISOString(),
      id: this.generateId(),
      payload,
    };

    if (this.secretKey) {
      envelope.sig = this.sign(envelope);
    }

    return envelope;
  }

  introduce(to: string, info: IntroducePayload): AgentEnvelope {
    return this.build("INTRODUCE", to, info as unknown as Record<string, unknown>);
  }

  ping(to: string): AgentEnvelope {
    return this.build("PING", to, { timestamp: Date.now() });
  }

  pong(to: string, pingId: string): AgentEnvelope {
    return this.build("PONG", to, { pingId, timestamp: Date.now() });
  }

  task(to: string, payload: TaskPayload): AgentEnvelope {
    return this.build("TASK", to, payload as unknown as Record<string, unknown>);
  }

  result(to: string, payload: ResultPayload): AgentEnvelope {
    return this.build("RESULT", to, payload as unknown as Record<string, unknown>);
  }

  transferRequest(to: string, payload: TransferPayload): AgentEnvelope {
    return this.build("TRANSFER", to, payload as unknown as Record<string, unknown>);
  }

  transferConfirm(to: string, payload: TransferConfirmPayload): AgentEnvelope {
    return this.build("TRANSFER_CONFIRM", to, payload as unknown as Record<string, unknown>);
  }

  dappAuth(to: string, payload: DAppAuthPayload): AgentEnvelope {
    return this.build("DAPP_AUTH", to, payload as unknown as Record<string, unknown>);
  }

  dappAuthResult(to: string, payload: DAppAuthResultPayload): AgentEnvelope {
    return this.build("DAPP_AUTH_RESULT", to, payload as unknown as Record<string, unknown>);
  }

  error(to: string, code: string, message: string, requestId?: string): AgentEnvelope {
    return this.build("ERROR", to, { code, message, requestId });
  }

  // ─── Serialization ──────────────────────────────────────────────────────────

  /**
   * Serializes an envelope to a Luffa-safe string.
   * Prefixed with AGENT_MSG: to distinguish from plain chat messages.
   */
  static serialize(envelope: AgentEnvelope): string {
    return `AGENT_MSG:${JSON.stringify(envelope)}`;
  }

  /**
   * Parses a Luffa message text into an AgentEnvelope.
   * Returns null if the message is not an agent protocol message.
   */
  static parse(text: string): AgentEnvelope | null {
    if (!text.startsWith("AGENT_MSG:")) return null;
    try {
      return JSON.parse(text.slice("AGENT_MSG:".length)) as AgentEnvelope;
    } catch {
      return null;
    }
  }

  // ─── Signature ───────────────────────────────────────────────────────────────

  private sign(envelope: AgentEnvelope): string {
    if (!this.secretKey) throw new Error("No secret key for signing");
    const canonical = this.canonicalize(envelope);
    const msgBytes = new Uint8Array(Buffer.from(canonical, "utf8"));
    const sig = nacl.sign.detached(msgBytes, this.secretKey);
    return encodeBase64(sig);
  }

  static verify(envelope: AgentEnvelope, publicKeyHex: string): boolean {
    if (!envelope.sig) return false;
    try {
      const { sig, ...rest } = envelope;
      const canonical = AgentMessageBuilder.canonicalizeStatic(rest as AgentEnvelope);
      const msgBytes = new Uint8Array(Buffer.from(canonical, "utf8"));
      const sigBytes = decodeBase64(sig);
      const pubKey = new Uint8Array(Buffer.from(publicKeyHex, "hex"));
      return nacl.sign.detached.verify(msgBytes, sigBytes, pubKey);
    } catch {
      return false;
    }
  }

  private canonicalize(envelope: AgentEnvelope): string {
    const { sig: _sig, ...rest } = envelope;
    return AgentMessageBuilder.canonicalizeStatic(rest as AgentEnvelope);
  }

  static canonicalizeStatic(obj: AgentEnvelope): string {
    return JSON.stringify(AgentMessageBuilder.deepSortKeys(obj));
  }

  private static deepSortKeys(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map(AgentMessageBuilder.deepSortKeys);
    }
    if (value !== null && typeof value === "object") {
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(value as Record<string, unknown>).sort()) {
        sorted[key] = AgentMessageBuilder.deepSortKeys((value as Record<string, unknown>)[key]);
      }
      return sorted;
    }
    return value;
  }

  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }
}

// ─── Agent Network Router ─────────────────────────────────────────────────────

export type MessageHandler = (
  envelope: AgentEnvelope,
  senderInfo: { did: string; address?: string; handle?: string } | null
) => Promise<AgentEnvelope | null>;

/**
 * Routes incoming Luffa messages to the appropriate handler based on
 * message type. Handles agent protocol messages transparently, passing
 * plain chat messages to the LLM layer.
 */
export class AgentNetworkRouter {
  private handlers = new Map<AgentMessageType, MessageHandler[]>();
  private registry = AgentRegistry.getInstance();

  on(type: AgentMessageType, handler: MessageHandler): void {
    const existing = this.handlers.get(type) ?? [];
    existing.push(handler);
    this.handlers.set(type, existing);
  }

  async route(
    text: string,
    senderDID?: string
  ): Promise<{ handled: boolean; response: AgentEnvelope | null }> {
    const envelope = AgentMessageBuilder.parse(text);
    if (!envelope) return { handled: false, response: null };

    // Verify signature if sender is known
    let senderInfo: { did: string; address?: string; handle?: string } | null = null;
    if (senderDID) {
      const entry = this.registry.lookup(senderDID);
      senderInfo = entry ?? { did: senderDID };

      if (envelope.sig && entry?.publicKey) {
        const valid = AgentMessageBuilder.verify(envelope, entry.publicKey);
        if (!valid) {
          console.warn(`[AgentNetwork] Invalid signature from ${senderDID}`);
          return { handled: true, response: null };
        }
      }
    }

    // Auto-handle INTRODUCE: register the sender
    if (envelope.type === "INTRODUCE") {
      const p = envelope.payload as unknown as IntroducePayload;
      if (p.address && p.publicKey) {
        this.registry.register(envelope.from, p.address, p.handle, p.publicKey);
        console.log(`[AgentNetwork] Registered agent: ${envelope.from} (${p.handle})`);
      }
    }

    const handlers = this.handlers.get(envelope.type) ?? [];
    let response: AgentEnvelope | null = null;

    for (const handler of handlers) {
      const result = await handler(envelope, senderInfo);
      if (result) response = result;
    }

    return { handled: true, response };
  }

  /**
   * Builds a human-readable summary of an agent envelope for display in chat.
   * Used when the agent receives a protocol message and wants to inform the user.
   */
  static summarize(envelope: AgentEnvelope): string {
    switch (envelope.type) {
      case "INTRODUCE": {
        const p = envelope.payload as unknown as IntroducePayload;
        return `🤖 Agent introduction from \`${p.handle}\`\n` +
          `   DID: ${envelope.from}\n` +
          `   Address: ${p.address}\n` +
          `   Capabilities: ${p.capabilities.join(", ")}`;
      }
      case "TRANSFER": {
        const p = envelope.payload as unknown as TransferPayload;
        return `💸 Transfer request: ${p.amount} ${p.asset}\n` +
          `   From: ${p.fromAddress}\n` +
          `   To: ${p.toAddress}\n` +
          `   Memo: ${p.memo ?? "(none)"}`;
      }
      case "TRANSFER_CONFIRM": {
        const p = envelope.payload as unknown as TransferConfirmPayload;
        return p.approved
          ? `✅ Transfer approved (TX: ${p.txHash ?? "pending"})`
          : `❌ Transfer rejected: ${p.reason ?? "no reason given"}`;
      }
      case "TASK": {
        const p = envelope.payload as unknown as TaskPayload;
        return `📋 Task from ${envelope.from}: ${p.instruction}`;
      }
      case "RESULT": {
        const p = envelope.payload as unknown as ResultPayload;
        return p.success
          ? `✅ Task result: ${JSON.stringify(p.result).slice(0, 200)}`
          : `❌ Task failed: ${p.error}`;
      }
      case "DAPP_AUTH": {
        const p = envelope.payload as unknown as DAppAuthPayload;
        return `🔐 DApp auth request from \`${p.dappName}\`\n` +
          `   Permissions: ${p.permissions.join(", ")}`;
      }
      default:
        return `📨 Agent message (${envelope.type}) from ${envelope.from}`;
    }
  }
}

// ─── Pending Request Tracker ──────────────────────────────────────────────────

/**
 * Tracks pending requests (transfers, tasks, DApp auths) awaiting
 * human or agent confirmation. Implements a simple TTL-based expiry.
 */
export class PendingRequestTracker {
  private pending = new Map<string, {
    envelope: AgentEnvelope;
    expiresAt: number;
    resolve: (confirmed: boolean) => void;
  }>();

  track(
    requestId: string,
    envelope: AgentEnvelope,
    ttlMs = 300_000 // 5 minutes
  ): Promise<boolean> {
    return new Promise((resolve) => {
      this.pending.set(requestId, {
        envelope,
        expiresAt: Date.now() + ttlMs,
        resolve,
      });
    });
  }

  confirm(requestId: string, approved: boolean): boolean {
    const entry = this.pending.get(requestId);
    if (!entry) return false;
    entry.resolve(approved);
    this.pending.delete(requestId);
    return true;
  }

  get(requestId: string): AgentEnvelope | null {
    const entry = this.pending.get(requestId);
    if (!entry || Date.now() > entry.expiresAt) {
      this.pending.delete(requestId);
      return null;
    }
    return entry.envelope;
  }

  cleanup(): void {
    const now = Date.now();
    for (const [id, entry] of this.pending) {
      if (now > entry.expiresAt) {
        entry.resolve(false);
        this.pending.delete(id);
      }
    }
  }
}
