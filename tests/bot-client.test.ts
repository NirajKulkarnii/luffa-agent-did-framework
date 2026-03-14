/**
 * Tests for the Luffa Bot Client
 *
 * Run: npm test
 */

import { LuffaBotClient } from "../src/bot/client";
import { LuffaRawMessage } from "../src/types/index";

describe("LuffaBotClient", () => {
  let client: LuffaBotClient;

  beforeEach(() => {
    client = new LuffaBotClient("mock_secret", "mock_agent_uid", true); // dry-run
  });

  // ── Message Parsing ─────────────────────────────────────────────────────

  describe("parseMessages", () => {
    it("should parse a direct message correctly", () => {
      const raw: LuffaRawMessage[] = [
        {
          uid: "user_001",
          count: 1,
          message: [JSON.stringify({ text: "Hello!", msgId: "msg_001", atList: [] })],
          type: "0",
        },
      ];

      const parsed = client.parseMessages(raw);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].uid).toBe("user_001");
      expect(parsed[0].text).toBe("Hello!");
      expect(parsed[0].msgId).toBe("msg_001");
      expect(parsed[0].isGroupMessage).toBe(false);
      expect(parsed[0].isMentioned).toBe(true); // Direct messages always count as mentioned
    });

    it("should parse a group message correctly", () => {
      const raw: LuffaRawMessage[] = [
        {
          uid: "group_001",
          count: 1,
          message: [
            JSON.stringify({
              uid: "sender_001",
              text: "Hello group!",
              msgId: "msg_002",
              atList: [],
            }),
          ],
          type: "1",
        },
      ];

      const parsed = client.parseMessages(raw);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].uid).toBe("group_001");
      expect(parsed[0].isGroupMessage).toBe(true);
      expect(parsed[0].isMentioned).toBe(false); // Not mentioned
      expect(parsed[0].senderUid).toBe("sender_001");
    });

    it("should detect @mention in group messages", () => {
      const raw: LuffaRawMessage[] = [
        {
          uid: "group_001",
          count: 1,
          message: [
            JSON.stringify({
              uid: "sender_001",
              text: "@mock_agent_uid hello!",
              msgId: "msg_003",
              atList: [{ name: "mock_agent_uid", did: "mock_agent_uid", length: 12, location: 0, userType: "0" }],
            }),
          ],
          type: "1",
        },
      ];

      const parsed = client.parseMessages(raw);
      expect(parsed[0].isMentioned).toBe(true);
    });

    it("should handle malformed messages gracefully", () => {
      const raw: LuffaRawMessage[] = [
        {
          uid: "user_001",
          count: 1,
          message: ["not valid json {{{"],
          type: "0",
        },
      ];

      const parsed = client.parseMessages(raw);
      expect(parsed).toHaveLength(0); // Malformed messages are skipped
    });

    it("should handle empty message arrays", () => {
      const parsed = client.parseMessages([]);
      expect(parsed).toHaveLength(0);
    });

    it("should parse multiple messages from multiple users", () => {
      const raw: LuffaRawMessage[] = [
        {
          uid: "user_001",
          count: 2,
          message: [
            JSON.stringify({ text: "First", msgId: "msg_1", atList: [] }),
            JSON.stringify({ text: "Second", msgId: "msg_2", atList: [] }),
          ],
          type: "0",
        },
        {
          uid: "user_002",
          count: 1,
          message: [JSON.stringify({ text: "Hello from user 2", msgId: "msg_3", atList: [] })],
          type: "0",
        },
      ];

      const parsed = client.parseMessages(raw);
      expect(parsed).toHaveLength(3);
    });
  });

  // ── Message Sending (dry-run) ───────────────────────────────────────────

  describe("sendDirectMessage (dry-run)", () => {
    it("should return success in dry-run mode", async () => {
      const result = await client.sendDirectMessage({
        uid: "user_001",
        text: "Hello!",
      });

      expect(result.success).toBe(true);
      expect(result.statusCode).toBe(200);
    });
  });

  describe("sendGroupMessage (dry-run)", () => {
    it("should return success in dry-run mode", async () => {
      const result = await client.sendGroupMessage({
        uid: "group_001",
        text: "Hello group!",
      });

      expect(result.success).toBe(true);
      expect(result.statusCode).toBe(200);
    });
  });

  describe("reply (dry-run)", () => {
    it("should reply to a direct message", async () => {
      const message = {
        uid: "user_001",
        type: "0" as const,
        msgId: "msg_001",
        text: "Hello!",
        atList: [],
        isGroupMessage: false,
        isMentioned: true,
        rawPayload: { text: "Hello!", msgId: "msg_001" },
      };

      const result = await client.reply(message, "Hi there!");
      expect(result.success).toBe(true);
    });

    it("should reply to a group message with @mention", async () => {
      const message = {
        uid: "group_001",
        type: "1" as const,
        msgId: "msg_002",
        text: "@mock_agent_uid hello!",
        senderUid: "sender_001",
        atList: [],
        isGroupMessage: true,
        isMentioned: true,
        rawPayload: { text: "@mock_agent_uid hello!", msgId: "msg_002" },
      };

      const result = await client.reply(message, "Hello back!");
      expect(result.success).toBe(true);
    });
  });

  // ── Receive Messages (dry-run) ──────────────────────────────────────────

  describe("receiveMessages (dry-run)", () => {
    it("should return mock messages in dry-run mode", async () => {
      const messages = await client.receiveMessages();
      expect(Array.isArray(messages)).toBe(true);
      expect(messages.length).toBeGreaterThan(0);
    });
  });
});
