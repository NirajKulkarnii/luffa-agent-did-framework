/**
 * Luffa Agent DID Framework v2 — Real-Time Transport Layer
 *
 * Provides two modes of message delivery:
 *   1. POLLING  — HTTP long-poll against Luffa Bot API (default, zero-infra)
 *   2. WEBHOOK  — Luffa pushes events to a local Express server (low-latency)
 *
 * The WebSocket mode is a future upgrade path once Luffa exposes a WS endpoint.
 * The Webhook mode works today: run ngrok / cloudflared to expose a local port,
 * then register the public URL in the Luffa Bot dashboard.
 *
 * Architecture:
 *   ┌────────────────────────────────────────────────────────┐
 *   │               TransportManager                         │
 *   │  mode: "polling" | "webhook"                           │
 *   │                                                        │
 *   │  polling: setInterval → POST /robot/receive            │
 *   │  webhook: Express server on configurable port          │
 *   │           POST /luffa/webhook  ← Luffa pushes here     │
 *   │                                                        │
 *   │  Both modes emit identical "message" events            │
 *   └────────────────────────────────────────────────────────┘
 */

import { EventEmitter } from "events";
import http from "http";

export type TransportMode = "polling" | "webhook";

export interface TransportConfig {
  mode: TransportMode;
  botSecret: string;
  /** Polling interval in ms (polling mode only). Default: 3000 */
  pollingIntervalMs?: number;
  /** Port for the webhook server (webhook mode only). Default: 3721 */
  webhookPort?: number;
  /** Path for the webhook endpoint. Default: /luffa/webhook */
  webhookPath?: string;
  /** Shared secret for validating Luffa webhook payloads */
  webhookSecret?: string;
}

export interface RawLuffaMessage {
  uid: string;
  count: number;
  message: string[];
  type: "0" | "1"; // "0" = DM, "1" = group
  groupId?: string;
}

const LUFFA_API_BASE = "https://apibot.luffa.im";

export class TransportManager extends EventEmitter {
  private config: Required<TransportConfig>;
  private pollingTimer: ReturnType<typeof setInterval> | null = null;
  private server: http.Server | null = null;
  private lastMsgIds = new Set<string>();
  private running = false;

  constructor(config: TransportConfig) {
    super();
    this.config = {
      pollingIntervalMs: 3000,
      webhookPort: 3721,
      webhookPath: "/luffa/webhook",
      webhookSecret: "",
      ...config,
    };
  }

  /** Start the transport in the configured mode */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    if (this.config.mode === "polling") {
      await this.startPolling();
    } else {
      await this.startWebhook();
    }
  }

  /** Stop all transport activity */
  async stop(): Promise<void> {
    this.running = false;
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }
  }

  /** Send a message via the Luffa Bot API */
  async sendMessage(params: {
    uid: string;
    text: string;
    groupId?: string;
    buttons?: Array<{ text: string; value: string }>;
  }): Promise<boolean> {
    // Real Luffa Bot API:
    //   DM:    POST /robot/send    { secret, uid, msg: JSON.stringify({text, button?}) }
    //   Group: POST /robot/sendGroup { secret, uid (=group uid), msg: JSON.stringify({text}) }
    const isGroup = Boolean(params.groupId);
    const endpoint = isGroup
      ? `${LUFFA_API_BASE}/robot/sendGroup`
      : `${LUFFA_API_BASE}/robot/send`;

    const msgPayload: Record<string, unknown> = { text: params.text };
    if (params.buttons?.length) {
      msgPayload.button = params.buttons.map((b) => ({ text: b.text, value: b.value }));
    }

    const body: Record<string, unknown> = {
      secret: this.config.botSecret,
      uid: isGroup ? params.groupId : params.uid,
      msg: JSON.stringify(msgPayload),
    };

    try {
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await resp.json()) as { code: number };
      return data.code === 200;
    } catch {
      return false;
    }
  }

  // ─── Polling Mode ─────────────────────────────────────────────────────────

  private async startPolling(): Promise<void> {
    const poll = async () => {
      if (!this.running) return;
      try {
        const resp = await fetch(`${LUFFA_API_BASE}/robot/receive`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ secret: this.config.botSecret }),
        });
        // Real Luffa Bot API /robot/receive returns the array directly,
        // not wrapped in { code, data }. Handle both shapes for robustness.
        const raw = await resp.json();
        let messages: RawLuffaMessage[] = [];
        if (Array.isArray(raw)) {
          messages = raw as RawLuffaMessage[];
        } else if (raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).data)) {
          messages = (raw as { data: RawLuffaMessage[] }).data;
        }
        for (const msg of messages) {
          this.handleRawMessage(msg);
        }
      } catch {
        // Network errors are transient — continue polling
      }
    };

    // Immediate first poll
    await poll();
    this.pollingTimer = setInterval(poll, this.config.pollingIntervalMs);
  }

  // ─── Webhook Mode ──────────────────────────────────────────────────────────

  private async startWebhook(): Promise<void> {
    const { webhookPort, webhookPath } = this.config;

    this.server = http.createServer((req, res) => {
      if (req.method !== "POST" || req.url !== webhookPath) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }

      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        try {
          const payload = JSON.parse(body) as RawLuffaMessage;
          this.handleRawMessage(payload);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code: 200 }));
        } catch {
          res.writeHead(400);
          res.end("Bad Request");
        }
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.listen(webhookPort, () => {
        this.emit("webhook:ready", {
          port: webhookPort,
          path: webhookPath,
          url: `http://localhost:${webhookPort}${webhookPath}`,
        });
        resolve();
      });
      this.server!.on("error", reject);
    });
  }

  // ─── Message Deduplication & Emission ─────────────────────────────────────

  private handleRawMessage(raw: RawLuffaMessage): void {
    for (const msgStr of raw.message) {
      try {
        const parsed = JSON.parse(msgStr) as {
          text?: string;
          msgId?: string;
          atList?: string[];
        };
        const msgId = parsed.msgId ?? `${raw.uid}-${Date.now()}`;

        if (this.lastMsgIds.has(msgId)) continue;
        this.lastMsgIds.add(msgId);
        if (this.lastMsgIds.size > 10000) {
          const first = this.lastMsgIds.values().next().value;
          if (first) this.lastMsgIds.delete(first);
        }

        this.emit("message", {
          uid: raw.uid,
          text: parsed.text ?? "",
          msgId,
          type: raw.type,
          groupId: raw.groupId,
          atList: parsed.atList ?? [],
          raw,
        });
      } catch {
        // Malformed message — skip
      }
    }
  }

  get mode(): TransportMode {
    return this.config.mode;
  }

  get webhookUrl(): string | null {
    if (this.config.mode !== "webhook") return null;
    return `http://localhost:${this.config.webhookPort}${this.config.webhookPath}`;
  }
}
