/**
 * Luffa Agent DID Framework v2 — Channel Broadcaster
 *
 * Enables agents to broadcast messages to Luffa Channels (group feeds),
 * subscribe to channel events, and manage channel memberships.
 *
 * Channel Types:
 *   - AGENT_FEED     — Agent's own public broadcast channel
 *   - MARKET_DATA    — Price/market updates from financial agents
 *   - AGENT_NETWORK  — Cross-agent coordination channel
 *   - COMMUNITY      — Human + agent community channels
 *   - ALERTS         — High-priority notifications
 *
 * Message Formats:
 *   - TEXT           — Plain text broadcast
 *   - RICH           — Markdown with embedded data
 *   - SIGNED         — Ed25519-signed broadcast (verifiable)
 *   - CREDENTIAL     — Broadcast a Verifiable Credential
 *   - MARKET_UPDATE  — Structured market/price data
 */

import { EventEmitter } from "events";
import nacl from "tweetnacl";
import tnaclUtil from "tweetnacl-util";
import { createHash } from "crypto";

const { encodeBase64 } = tnaclUtil;

// ─── Types ────────────────────────────────────────────────────────────────────

export type ChannelType =
  | "AGENT_FEED"
  | "MARKET_DATA"
  | "AGENT_NETWORK"
  | "COMMUNITY"
  | "ALERTS";

export type BroadcastFormat =
  | "TEXT"
  | "RICH"
  | "SIGNED"
  | "CREDENTIAL"
  | "MARKET_UPDATE";

export interface Channel {
  id: string;
  name: string;
  type: ChannelType;
  ownerDid: string;
  luffaGroupId?: string;
  subscriberCount: number;
  createdAt: string;
  isPublic: boolean;
}

export interface BroadcastMessage {
  channelId: string;
  format: BroadcastFormat;
  content: string;
  data?: Record<string, unknown>;
  signature?: string;
  senderDid: string;
  timestamp: string;
  id: string;
}

export interface MarketUpdate {
  asset: string;
  price: number;
  currency: string;
  change24h?: number;
  volume24h?: number;
  source: string;
  timestamp: string;
}

export interface ChannelConfig {
  botSecret: string;
  agentDid: string;
  agentHandle: string;
  secretKey?: Uint8Array;
}

// ─── Channel Registry (in-memory, production uses SQLite) ────────────────────

const channelRegistry = new Map<string, Channel>();
const channelSubscribers = new Map<string, Set<string>>(); // channelId → Set<uid>
const messageHistory = new Map<string, BroadcastMessage[]>(); // channelId → messages

// ─── Channel Broadcaster ──────────────────────────────────────────────────────

export class ChannelBroadcaster extends EventEmitter {
  private config: ChannelConfig;
  private readonly apiBase = "https://apibot.luffa.im";

  constructor(config: ChannelConfig) {
    super();
    this.config = config;
  }

  // ─── Channel Management ────────────────────────────────────────────────────

  /**
   * Create a new channel owned by this agent
   */
  createChannel(params: {
    name: string;
    type: ChannelType;
    luffaGroupId?: string;
    isPublic?: boolean;
  }): Channel {
    const id = `ch_${createHash("sha256")
      .update(`${this.config.agentDid}:${params.name}:${Date.now()}`)
      .digest("hex")
      .slice(0, 16)}`;

    const channel: Channel = {
      id,
      name: params.name,
      type: params.type,
      ownerDid: this.config.agentDid,
      luffaGroupId: params.luffaGroupId,
      subscriberCount: 0,
      createdAt: new Date().toISOString(),
      isPublic: params.isPublic ?? true,
    };

    channelRegistry.set(id, channel);
    channelSubscribers.set(id, new Set());
    messageHistory.set(id, []);

    this.emit("channel:created", channel);
    return channel;
  }

  /**
   * Add a subscriber to a channel
   */
  addSubscriber(channelId: string, uid: string): boolean {
    const channel = channelRegistry.get(channelId);
    if (!channel) return false;

    const subs = channelSubscribers.get(channelId) ?? new Set();
    subs.add(uid);
    channelSubscribers.set(channelId, subs);

    channel.subscriberCount = subs.size;
    this.emit("subscriber:added", { channelId, uid });
    return true;
  }

  /**
   * Get all channels owned by this agent
   */
  getMyChannels(): Channel[] {
    return Array.from(channelRegistry.values()).filter(
      (c) => c.ownerDid === this.config.agentDid
    );
  }

  /**
   * Get all public channels
   */
  getPublicChannels(): Channel[] {
    return Array.from(channelRegistry.values()).filter((c) => c.isPublic);
  }

  // ─── Broadcasting ──────────────────────────────────────────────────────────

  /**
   * Broadcast a plain text message to a channel
   */
  async broadcastText(channelId: string, text: string): Promise<BroadcastMessage> {
    return this.broadcast(channelId, { format: "TEXT", content: text });
  }

  /**
   * Broadcast a signed message (verifiable by recipients)
   */
  async broadcastSigned(
    channelId: string,
    content: string,
    data?: Record<string, unknown>
  ): Promise<BroadcastMessage> {
    if (!this.config.secretKey) {
      throw new Error("Secret key required for signed broadcasts");
    }

    const payload = JSON.stringify({ content, data, timestamp: new Date().toISOString() });
    const payloadBytes = new Uint8Array(Buffer.from(payload, "utf8"));
    const sig = nacl.sign.detached(payloadBytes, this.config.secretKey);
    const signature = encodeBase64(sig);

    return this.broadcast(channelId, {
      format: "SIGNED",
      content,
      data,
      signature,
    });
  }

  /**
   * Broadcast a market update (structured financial data)
   */
  async broadcastMarketUpdate(
    channelId: string,
    update: MarketUpdate
  ): Promise<BroadcastMessage> {
    const content = this.formatMarketUpdate(update);
    return this.broadcast(channelId, {
      format: "MARKET_UPDATE",
      content,
      data: update as unknown as Record<string, unknown>,
    });
  }

  /**
   * Broadcast a Verifiable Credential to a channel
   */
  async broadcastCredential(
    channelId: string,
    vc: Record<string, unknown>
  ): Promise<BroadcastMessage> {
    const content = `📜 Verifiable Credential issued by ${this.config.agentHandle}\nType: ${(vc.type as string[])?.join(", ")}\nSubject: ${(vc.credentialSubject as Record<string, string>)?.id ?? "unknown"}`;
    return this.broadcast(channelId, {
      format: "CREDENTIAL",
      content,
      data: vc,
    });
  }

  /**
   * Core broadcast method — sends to all channel subscribers via Luffa Bot API
   */
  private async broadcast(
    channelId: string,
    params: {
      format: BroadcastFormat;
      content: string;
      data?: Record<string, unknown>;
      signature?: string;
    }
  ): Promise<BroadcastMessage> {
    const channel = channelRegistry.get(channelId);
    if (!channel) throw new Error(`Channel not found: ${channelId}`);

    const msg: BroadcastMessage = {
      channelId,
      format: params.format,
      content: params.content,
      data: params.data,
      signature: params.signature,
      senderDid: this.config.agentDid,
      timestamp: new Date().toISOString(),
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };

    // Store in history
    const history = messageHistory.get(channelId) ?? [];
    history.push(msg);
    if (history.length > 1000) history.shift(); // cap at 1000 messages
    messageHistory.set(channelId, history);

    // Deliver to all subscribers via Luffa Bot API
    const subscribers = channelSubscribers.get(channelId) ?? new Set();
    const deliveryText = this.formatForDelivery(msg, channel);

    const deliveryPromises: Promise<void>[] = [];

    // If channel has a Luffa group ID, send to group
    if (channel.luffaGroupId) {
      deliveryPromises.push(
        this.sendToGroup(channel.luffaGroupId, deliveryText).then(() => undefined)
      );
    } else {
      // Send to individual subscribers
      for (const uid of subscribers) {
        deliveryPromises.push(
          this.sendToUser(uid, deliveryText).then(() => undefined)
        );
      }
    }

    await Promise.allSettled(deliveryPromises);

    this.emit("broadcast:sent", msg);
    return msg;
  }

  // ─── Message History ───────────────────────────────────────────────────────

  getHistory(channelId: string, limit = 50): BroadcastMessage[] {
    const history = messageHistory.get(channelId) ?? [];
    return history.slice(-limit);
  }

  // ─── Formatting ────────────────────────────────────────────────────────────

  private formatForDelivery(msg: BroadcastMessage, channel: Channel): string {
    const header = `📡 [${channel.name}] ${this.config.agentHandle}`;
    const separator = "─".repeat(40);

    let body = msg.content;

    if (msg.format === "SIGNED") {
      body += `\n\n🔐 Signed by: ${msg.senderDid.slice(0, 30)}...`;
    }

    if (msg.format === "MARKET_UPDATE" && msg.data) {
      const d = msg.data as unknown as MarketUpdate;
      const change = d.change24h !== undefined
        ? ` (${d.change24h > 0 ? "+" : ""}${d.change24h.toFixed(2)}%)`
        : "";
      body = `💹 ${d.asset}: ${d.currency}${d.price.toLocaleString()}${change}`;
    }

    return `${header}\n${separator}\n${body}\n${separator}\n🕐 ${new Date(msg.timestamp).toLocaleString()}`;
  }

  private formatMarketUpdate(update: MarketUpdate): string {
    const change = update.change24h !== undefined
      ? ` ${update.change24h > 0 ? "📈" : "📉"} ${update.change24h > 0 ? "+" : ""}${update.change24h.toFixed(2)}%`
      : "";
    return `${update.asset}: ${update.currency}${update.price.toLocaleString()}${change} | Vol: ${update.volume24h?.toLocaleString() ?? "N/A"} | Source: ${update.source}`;
  }

  // ─── Luffa API Helpers ─────────────────────────────────────────────────────

  private async sendToUser(uid: string, text: string): Promise<boolean> {
    // Real API: POST /robot/send { secret, uid, msg: JSON.stringify({text}) }
    try {
      const resp = await fetch(`${this.apiBase}/robot/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: this.config.botSecret,
          uid,
          msg: JSON.stringify({ text }),
        }),
      });
      const data = (await resp.json()) as { code: number };
      return data.code === 200;
    } catch {
      return false;
    }
  }

  private async sendToGroup(groupUid: string, text: string): Promise<boolean> {
    // Real API: POST /robot/sendGroup { secret, uid (=group uid), msg: JSON.stringify({text}) }
    try {
      const resp = await fetch(`${this.apiBase}/robot/sendGroup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: this.config.botSecret,
          uid: groupUid,
          msg: JSON.stringify({ text }),
        }),
      });
      const data = (await resp.json()) as { code: number };
      return data.code === 200;
    } catch {
      return false;
    }
  }
}
