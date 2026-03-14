/**
 * Luffa Bot API Client
 *
 * Implements the complete Luffa Bot API for AI Agents:
 *   - Receiving messages (direct & group) via polling
 *   - Sending text messages (with optional buttons and @mentions)
 *   - Message deduplication to prevent double-processing
 *
 * API Base: https://apibot.luffa.im
 *
 * This client is the bridge between the AI Agent and all Luffa users,
 * regardless of whether they are on macOS, iOS, or Android. The Luffa
 * platform handles cross-platform delivery transparently.
 *
 * Authentication: All requests use the agent's Bot Secret (a static token
 * obtained from https://robot.luffa.im when creating a Bot account).
 */

import axios, { AxiosInstance } from "axios";
import {
  LuffaRawMessage,
  LuffaMessagePayload,
  ParsedMessage,
  SendMessageOptions,
  SendGroupMessageOptions,
  LuffaBotApiResponse,
  AtListEntry,
} from "../types/index.js";

// ─── Constants ────────────────────────────────────────────────────────────────

const LUFFA_BOT_API_BASE = "https://apibot.luffa.im";

// ─── Luffa Bot Client ─────────────────────────────────────────────────────────

export class LuffaBotClient {
  private readonly secret: string;
  private readonly agentUid: string | undefined;
  private readonly dryRun: boolean;
  private readonly http: AxiosInstance;

  constructor(secret: string, agentUid?: string, dryRun = false) {
    this.secret = secret;
    this.agentUid = agentUid;
    this.dryRun = dryRun;
    this.http = axios.create({
      baseURL: LUFFA_BOT_API_BASE,
      timeout: 15_000,
      headers: { "Content-Type": "application/json" },
    });
  }

  // ── Message Reception ─────────────────────────────────────────────────────

  /**
   * Fetches all pending messages from the Luffa Bot API.
   *
   * Returns an array of raw message objects. The caller is responsible
   * for deduplication and routing.
   *
   * Polling frequency: Luffa recommends polling once per second.
   * This framework defaults to once every 3 seconds to reduce API load.
   */
  async receiveMessages(): Promise<LuffaRawMessage[]> {
    if (this.dryRun) {
      return this._mockMessages();
    }

    try {
      const response = await this.http.post<LuffaRawMessage[]>("/robot/receive", {
        secret: this.secret,
      });

      if (!response.data || !Array.isArray(response.data)) {
        return [];
      }

      return response.data;
    } catch (err: unknown) {
      console.error(`[LuffaBotClient] Failed to receive messages: ${(err as Error).message}`);
      return [];
    }
  }

  /**
   * Parses raw Luffa API messages into structured ParsedMessage objects.
   *
   * Handles both direct messages (type "0") and group messages (type "1").
   * For group messages, determines whether the agent was @mentioned.
   */
  parseMessages(rawMessages: LuffaRawMessage[]): ParsedMessage[] {
    const parsed: ParsedMessage[] = [];

    for (const raw of rawMessages) {
      if (!raw.message || !Array.isArray(raw.message)) continue;

      for (const msgStr of raw.message) {
        try {
          const payload: LuffaMessagePayload = JSON.parse(msgStr);
          const isGroupMessage = raw.type === "1";

          // Determine if the agent was @mentioned in a group message
          let isMentioned = !isGroupMessage; // Direct messages always count
          if (isGroupMessage && this.agentUid && payload.atList) {
            isMentioned = payload.atList.some(
              (entry) => entry.did === this.agentUid || entry.name === this.agentUid
            );
          }

          parsed.push({
            uid: raw.uid,
            type: raw.type,
            msgId: payload.msgId,
            text: payload.text ?? "",
            senderUid: isGroupMessage ? (payload as { uid?: string }).uid : undefined,
            atList: payload.atList ?? [],
            urlLink: payload.urlLink,
            isGroupMessage,
            isMentioned,
            rawPayload: payload,
          });
        } catch (err) {
          console.warn(`[LuffaBotClient] Failed to parse message: ${msgStr}`, err);
        }
      }
    }

    return parsed;
  }

  // ── Message Sending ───────────────────────────────────────────────────────

  /**
   * Sends a direct message to a specific Luffa user.
   *
   * Supports plain text, interactive buttons, and @mentions.
   * The message is delivered to the user on whichever platform they are using
   * (macOS, iOS, or Android) — the Luffa platform handles routing.
   */
  async sendDirectMessage(options: SendMessageOptions): Promise<LuffaBotApiResponse> {
    const { uid, text, buttons, confirmButtons, atList, dismissType } = options;

    const msgPayload: Record<string, unknown> = { text };
    if (buttons && buttons.length > 0) msgPayload.button = buttons;
    if (confirmButtons && confirmButtons.length > 0) msgPayload.confirm = confirmButtons;
    if (atList && atList.length > 0) msgPayload.atList = atList;
    if (dismissType) msgPayload.dismissType = dismissType;

    const msgStr = JSON.stringify(msgPayload);

    if (this.dryRun) {
      console.log(`[DRY-RUN] Would send DM to ${uid}: ${text}`);
      return { success: true, statusCode: 200 };
    }

    try {
      const response = await this.http.post("/robot/send", {
        secret: this.secret,
        uid,
        msg: msgStr,
      });

      return { success: response.status === 200, statusCode: response.status, body: response.data };
    } catch (err: unknown) {
      const error = err as { response?: { status: number }; message: string };
      return {
        success: false,
        statusCode: error.response?.status ?? 0,
        error: error.message,
      };
    }
  }

  /**
   * Sends a message to a Luffa group chat.
   *
   * Supports type "1" (plain text) and type "2" (text with interactive buttons).
   * When sending with buttons, users can tap them to trigger follow-up actions.
   */
  async sendGroupMessage(options: SendGroupMessageOptions): Promise<LuffaBotApiResponse> {
    const { uid, text, buttons, confirmButtons, atList, dismissType, type = "1" } = options;

    const msgPayload: Record<string, unknown> = { text };
    const messageType = buttons || confirmButtons ? "2" : type;

    if (buttons && buttons.length > 0) msgPayload.button = buttons;
    if (confirmButtons && confirmButtons.length > 0) msgPayload.confirm = confirmButtons;
    if (atList && atList.length > 0) msgPayload.atList = atList;
    if (dismissType) msgPayload.dismissType = dismissType;

    const msgStr = JSON.stringify(msgPayload);

    if (this.dryRun) {
      console.log(`[DRY-RUN] Would send group message to ${uid}: ${text}`);
      return { success: true, statusCode: 200 };
    }

    try {
      // Real API: POST /robot/sendGroup { secret, uid, msg: JSON.stringify({text, button?}) }
      // Note: there is no "type" field in the real API request body.
      const response = await this.http.post("/robot/sendGroup", {
        secret: this.secret,
        uid,
        msg: msgStr,
      });

      return { success: response.status === 200, statusCode: response.status, body: response.data };
    } catch (err: unknown) {
      const error = err as { response?: { status: number }; message: string };
      return {
        success: false,
        statusCode: error.response?.status ?? 0,
        error: error.message,
      };
    }
  }

  /**
   * Convenience method: reply to any message (direct or group) automatically.
   */
  async reply(
    message: ParsedMessage,
    text: string,
    options?: Partial<SendMessageOptions>
  ): Promise<LuffaBotApiResponse> {
    if (message.isGroupMessage) {
      // Build @mention for the sender in group replies
      const atList: AtListEntry[] = message.senderUid
        ? [
            {
              name: message.senderUid,
              did: message.senderUid,
              length: 12,
              location: 0,
              userType: "0",
            },
          ]
        : [];

      const replyText = message.senderUid ? `@${message.senderUid} ${text}` : text;

      return this.sendGroupMessage({
        uid: message.uid,
        text: replyText,
        atList: options?.atList ?? atList,
        ...options,
      });
    } else {
      return this.sendDirectMessage({ uid: message.uid, text, ...options });
    }
  }

  // ── Private Helpers ───────────────────────────────────────────────────────

  private _mockMessages(): LuffaRawMessage[] {
    const mockPayload: LuffaMessagePayload = {
      text: "Hello, Agent! What can you do?",
      msgId: `mock_msg_${Date.now()}`,
      urlLink: null,
      atList: [],
    };
    return [
      {
        uid: "mock_user_001",
        count: 1,
        message: [JSON.stringify(mockPayload)],
        type: "0",
      },
    ];
  }
}
