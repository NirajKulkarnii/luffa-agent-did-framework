/**
 * LuffaAgent v2 — Full-Stack AI Agent
 *
 * Integrates:
 *   - DID identity (did:endless:)
 *   - Luffa Bot API (receive/send messages, macOS/iOS/Android)
 *   - Endless wallet (EDS balance, transfer, receive)
 *   - Agent-to-Agent network protocol (signed envelopes)
 *   - DApp / Mini-Program connector (OAuth, signing, VC)
 *   - LLM brain (OpenAI GPT-4o or compatible)
 *
 * Command interface (via Luffa chat):
 *   /wallet              — Show wallet address, balances
 *   /send <to> <amount>  — Transfer EDS (requires confirmation)
 *   /receive             — Show receive address QR-friendly
 *   /history             — Show recent transactions
 *   /sign <message>      — Sign a message with agent's key
 *   /identity            — Show DID and public key
 *   /agents              — List known agents in registry
 *   /task <did> <instr>  — Delegate task to another agent
 *   /auth <dapp>         — Authorize a DApp
 *   /sessions            — List active DApp sessions
 *   /revoke <sessionId>  — Revoke a DApp session
 *   /help                — Show all commands
 *   (anything else)      — LLM conversation
 */

import EventEmitter from "events";
import { DIDEngine } from "../did/engine.js";
import { LuffaBotClient } from "../bot/client.js";
import { LocalStore } from "../storage/store.js";
import { AgentWalletEngine, AgentRegistry } from "../wallet/engine.js";
import {
  AgentMessageBuilder,
  AgentNetworkRouter,
  PendingRequestTracker,
  type AgentCapability,
  type TransferPayload,
  type DAppAuthPayload,
  type IntroducePayload,
} from "../network/agent-network.js";
import { DAppConnector, Web2APIAdapter } from "../dapp/connector.js";
import { SpendingGuard, type SpendingLimits } from "../security/spending-guard.js";
import type { AgentConfig, ParsedMessage, AgentIdentity } from "../types/index.js";
import OpenAI from "openai";

// ─── Config ───────────────────────────────────────────────────────────────────

export interface AgentV2Config extends AgentConfig {
  walletNetwork?: "mainnet" | "testnet" | "devnet";
  capabilities?: AgentCapability[];
  /** Maximum EDS amount that can be transferred without human confirmation */
  autoApproveTransferEDS?: number;
  /** Rolling time-window spending limits — prevents wallet drain via micro-transfers */
  spendingLimits?: SpendingLimits;
  /** Passphrase for decrypting the stored private key */
  passphrase?: string;
  /** OpenAI-compatible API key */
  openaiApiKey?: string;
  openaiBaseUrl?: string;
}

// ─── Agent v2 ─────────────────────────────────────────────────────────────────

export class LuffaAgentV2 extends EventEmitter {
  protected config: AgentV2Config;
  protected store: LocalStore;
  protected didEngine: DIDEngine;
  protected botClient: LuffaBotClient;
  protected wallet: AgentWalletEngine;
  protected networkRouter: AgentNetworkRouter;
  protected messageBuilder: AgentMessageBuilder | null = null;
  protected dappConnector: DAppConnector | null = null;
  protected web2Adapter: Web2APIAdapter | null = null;
  protected pendingRequests: PendingRequestTracker;
  protected spendingGuard: SpendingGuard | null = null;
  protected openai: OpenAI | null = null;
  protected identity: AgentIdentity | null = null;
  protected isRunning = false;
  private pollingTimer: ReturnType<typeof setInterval> | null = null;
  private processedMsgIds = new Set<string>();

  constructor(config: AgentV2Config) {
    super();
    const defaults: Partial<AgentV2Config> = {
      model: "gpt-4o",
      llmProvider: "openai",
      maxContextTurns: 20,
      pollingIntervalMs: 3000,
      respondToGroupOnlyWhenMentioned: true,
      walletNetwork: "testnet",
      capabilities: ["chat", "crypto-transfer", "dapp-auth", "signing", "task-execution"],
      autoApproveTransferEDS: 0,
      dataDir: `${process.env.HOME ?? "/tmp"}/.luffa-agent/${config.name}`,
    };
    this.config = { ...defaults, ...config } as Required<AgentV2Config>;

    this.store = new LocalStore(this.config.dataDir!);
    this.didEngine = new DIDEngine(this.config.dryRun);
    // LuffaBotClient needs secret at construction; we use empty string as placeholder
    // and update it in initialize() once the botSecret is available.
    this.botClient = new LuffaBotClient("", undefined, this.config.dryRun);
    this.wallet = new AgentWalletEngine(this.config.walletNetwork, this.config.dryRun);
    this.networkRouter = new AgentNetworkRouter();
    this.pendingRequests = new PendingRequestTracker();
    if (this.config.spendingLimits) {
      this.spendingGuard = new SpendingGuard(this.config.spendingLimits);
    }

    this.setupNetworkHandlers();
  }

  // ─── Initialization ───────────────────────────────────────────────────────────

  async initialize(passphrase: string, botSecret: string): Promise<AgentIdentity> {
    // ── Step 1: Load or create DID identity ────────────────────────────────
    const stored = this.store.loadIdentity();
    let secretKey: Uint8Array;

    if (stored) {
      // Decrypt the stored secret key
      secretKey = this.didEngine.decryptSecretKey(stored.encryptedSecretKey, passphrase);
      this.identity = {
        did: stored.did,
        handle: stored.handle,
        publicKey: stored.publicKey,
        botSecret: stored.botSecret || botSecret,
        uid: stored.uid,
        createdAt: stored.createdAt,
        lastVerifiedAt: stored.lastVerifiedAt,
      };
      console.log(`[Agent] Loaded identity: ${this.identity.did}`);
    } else {
      // Bootstrap a brand-new identity
      const { identity, secretKey: sk } = await this.didEngine.bootstrapIdentity(
        this.config.name,
        botSecret
      );
      secretKey = sk;
      this.identity = identity;

      // Encrypt and persist
      const encryptedSecretKey = this.didEngine.encryptSecretKey(secretKey, passphrase);
      this.store.saveIdentity({
        did: identity.did,
        handle: identity.handle,
        publicKey: identity.publicKey,
        encryptedSecretKey,
        botSecret,
        createdAt: identity.createdAt,
      });
      console.log(`[Agent] Created new identity: ${this.identity.did}`);
    }

    // ── Step 2: Initialize wallet from the same key ─────────────────────────
    await this.wallet.initFromEncryptedKey(
      this.store.loadIdentity()!.encryptedSecretKey,
      passphrase
    );

    // ── Step 3: Initialize LLM ───────────────────────────────────────────────
    const apiKey = this.config.openaiApiKey ?? process.env.OPENAI_API_KEY ?? "";
    if (apiKey) {
      this.openai = new OpenAI({
        apiKey,
        baseURL: this.config.openaiBaseUrl ?? process.env.OPENAI_BASE_URL,
      });
    }

    // ── Step 4: Initialize bot client (secret is passed at construction time) ─
    // LuffaBotClient takes secret in constructor — create a new instance with
    // the real secret now that we have it.
    (this.botClient as unknown as { secret: string }).secret = botSecret;

    // ── Step 5: Initialize message builder with signing key ──────────────────
    const publicKeyHex = this.identity.publicKey;
    this.messageBuilder = new AgentMessageBuilder(this.identity.did, secretKey);

    // ── Step 6: Initialize DApp connector ───────────────────────────────────
    this.dappConnector = new DAppConnector(
      this.identity.did,
      this.wallet.getAddress(),
      secretKey,
      publicKeyHex,
      this.config.dryRun
    );
    this.dappConnector.autoApproveThresholdEDS = this.config.autoApproveTransferEDS ?? 0;
    this.web2Adapter = new Web2APIAdapter(this.dappConnector);

    // ── Step 7: Register self in agent registry ──────────────────────────────
    AgentRegistry.getInstance().register(
      this.identity.did,
      this.wallet.getAddress(),
      this.identity.handle,
      publicKeyHex
    );

    this.emit("identity:ready", this.identity);
    return this.identity;
  }

  // ─── Start / Stop ─────────────────────────────────────────────────────────────

  start(): void {
    if (this.isRunning) return;
    if (!this.identity) throw new Error("Call initialize() first");

    this.isRunning = true;
    this.emit("agent:started");
    console.log(`[Agent] Started: ${this.identity.did}`);
    console.log(`[Agent] Wallet: ${this.wallet.getAddress()}`);

    this.pollingTimer = setInterval(async () => {
      await this.poll();
    }, this.config.pollingIntervalMs);

    // Cleanup expired pending requests every minute
    setInterval(() => this.pendingRequests.cleanup(), 60_000);
  }

  stop(): void {
    if (this.pollingTimer) clearInterval(this.pollingTimer);
    this.isRunning = false;
    this.emit("agent:stopped");
    console.log("[Agent] Stopped");
  }

  // ─── Message Polling ──────────────────────────────────────────────────────────

  private async poll(): Promise<void> {
    try {
      // receiveMessages() returns LuffaRawMessage[]; parse into ParsedMessage[]
      const rawMessages = await this.botClient.receiveMessages();
      const messages = this.botClient.parseMessages(rawMessages);
      for (const msg of messages) {
        if (this.processedMsgIds.has(msg.msgId)) continue;
        this.processedMsgIds.add(msg.msgId);
        if (this.processedMsgIds.size > 10_000) {
          // Trim to prevent unbounded growth
          const arr = Array.from(this.processedMsgIds);
          this.processedMsgIds = new Set(arr.slice(-5000));
        }
        await this.handleMessage(msg);
      }
    } catch (err) {
      this.emit("error", err);
    }
  }

  // ─── Message Handling ─────────────────────────────────────────────────────────

  protected async handleMessage(msg: ParsedMessage): Promise<void> {
    this.emit("message:received", msg);

    // Skip group messages where agent is not mentioned (if configured)
    if (
      msg.isGroupMessage &&
      this.config.respondToGroupOnlyWhenMentioned &&
      !msg.isMentioned
    ) {
      return;
    }

    const text = msg.text.trim();
    const senderDID = msg.atList?.[0]?.did;

    // Try agent protocol first
    const { handled, response } = await this.networkRouter.route(text, senderDID);
    if (handled) {
      if (response) {
        await this.sendReply(msg, AgentMessageBuilder.serialize(response));
      }
      return;
    }

    // Command routing
    if (text.startsWith("/")) {
      await this.handleCommand(msg, text);
      return;
    }

    // Pending confirmation check (yes/no/approve/reject)
    const lower = text.toLowerCase();
    if (["yes", "approve", "confirm", "ok"].includes(lower)) {
      await this.handleConfirmation(msg, true);
      return;
    }
    if (["no", "reject", "cancel", "deny"].includes(lower)) {
      await this.handleConfirmation(msg, false);
      return;
    }

    // LLM conversation
    await this.handleChat(msg, text);
  }

  // ─── Command Handlers ─────────────────────────────────────────────────────────

  protected async handleCommand(msg: ParsedMessage, text: string): Promise<void> {
    const parts = text.slice(1).split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);

    switch (cmd) {
      case "wallet":
      case "w":
        await this.cmdWallet(msg);
        break;

      case "send":
      case "transfer":
        await this.cmdSend(msg, args);
        break;

      case "receive":
        await this.cmdReceive(msg);
        break;

      case "history":
      case "txs":
        await this.cmdHistory(msg);
        break;

      case "faucet":
        await this.cmdFaucet(msg);
        break;

      case "sign":
        await this.cmdSign(msg, args.join(" "));
        break;

      case "identity":
      case "id":
      case "did":
        await this.cmdIdentity(msg);
        break;

      case "agents":
        await this.cmdAgents(msg);
        break;

      case "introduce":
        await this.cmdIntroduce(msg, args[0]);
        break;

      case "task":
        await this.cmdTask(msg, args[0], args.slice(1).join(" "));
        break;

      case "auth":
        await this.cmdAuth(msg, args);
        break;

      case "sessions":
        await this.cmdSessions(msg);
        break;

      case "revoke":
        await this.cmdRevoke(msg, args[0]);
        break;

      case "help":
      case "h":
        await this.cmdHelp(msg);
        break;

      default:
        await this.sendReply(msg, `Unknown command: /${cmd}. Type /help for available commands.`);
    }
  }

  // ─── /wallet ──────────────────────────────────────────────────────────────────

  private async cmdWallet(msg: ParsedMessage): Promise<void> {
    const info = await this.wallet.getWalletInfo(this.identity!.did);
    await this.sendReply(msg, this.wallet.formatWalletCard(info));
  }

  // ─── /send <to> <amount> ──────────────────────────────────────────────────────

  private async cmdSend(msg: ParsedMessage, args: string[]): Promise<void> {
    if (args.length < 2) {
      await this.sendReply(msg, "Usage: /send <address_or_did> <amount>\nExample: /send 0xabc... 1.5");
      return;
    }

    const [to, amount] = args;
    const amountNum = parseFloat(amount);

    if (isNaN(amountNum) || amountNum <= 0) {
      await this.sendReply(msg, `Invalid amount: ${amount}`);
      return;
    }

    // Simulate first
    const simResult = await this.wallet.transfer({ to, amount, simulate: true });
    if (!simResult.success) {
      await this.sendReply(msg, `❌ Transfer would fail: ${simResult.error}`);
      return;
    }

    // Check spending guard before anything else
    if (this.spendingGuard) {
      const guardResult = this.spendingGuard.check(amountNum);
      if (!guardResult.allowed) {
        await this.sendReply(msg, `🛡️ Transfer blocked by spending guard: ${guardResult.reason}`);
        return;
      }
    }

    // Check auto-approve threshold
    const threshold = this.config.autoApproveTransferEDS ?? 0;
    if (threshold > 0 && amountNum <= threshold) {
      // Auto-approve
      const result = await this.wallet.transfer({ to, amount });
      if (result.success) this.spendingGuard?.record(amountNum);
      await this.sendReply(msg, this.wallet.formatTransferConfirmation({ to, amount }, result));
      return;
    }

    // Require confirmation
    const requestId = `transfer-${Date.now()}`;
    const confirmMsg = [
      `💸 *Transfer Confirmation Required*`,
      ``,
      `📤 To: \`${to}\``,
      `💰 Amount: **${amount} EDS**`,
      `⛽ Est. Gas: ${simResult.gasUsed} units`,
      ``,
      `Reply **yes** to confirm or **no** to cancel`,
      `(Request ID: ${requestId})`,
    ].join("\n");

    await this.sendReply(msg, confirmMsg);

    // Track pending transfer
    const envelope = this.messageBuilder!.build("TRANSFER", msg.uid, {
      to,
      amount,
      requestId,
      fromAddress: this.wallet.getAddress(),
      toAddress: to,
      asset: "EDS",
      memo: "",
    } as unknown as Record<string, unknown>);

    this.pendingRequests.track(requestId, envelope).then(async (approved) => {
      if (approved) {
        const result = await this.wallet.transfer({ to, amount });
        if (result.success) this.spendingGuard?.record(amountNum);
        await this.botClient.sendDirectMessage({
          uid: msg.uid,
          text: this.wallet.formatTransferConfirmation({ to, amount }, result),
        });
      } else {
        await this.botClient.sendDirectMessage({
          uid: msg.uid,
          text: "❌ Transfer cancelled.",
        });
      }
    });
  }

  // ─── /receive ─────────────────────────────────────────────────────────────────

  private async cmdReceive(msg: ParsedMessage): Promise<void> {
    const address = this.wallet.getAddress();
    const reply = [
      `📥 *Receive EDS*`,
      ``,
      `📍 Address:`,
      `\`${address}\``,
      ``,
      `🔑 DID:`,
      `\`${this.identity!.did}\``,
      ``,
      `Network: ${this.config.walletNetwork}`,
    ].join("\n");
    await this.sendReply(msg, reply);
  }

  // ─── /history ─────────────────────────────────────────────────────────────────

  private async cmdHistory(msg: ParsedMessage): Promise<void> {
    const txns = await this.wallet.getTransactionHistory(undefined, 5);
    if (txns.length === 0) {
      await this.sendReply(msg, "No transactions found.");
      return;
    }
    const lines = [`📜 *Recent Transactions*`, ``];
    for (const tx of txns) {
      const status = tx.success ? "✅" : "❌";
      lines.push(`${status} \`${tx.hash.slice(0, 16)}...\` (v${tx.version})`);
    }
    await this.sendReply(msg, lines.join("\n"));
  }

  // ─── /faucet ──────────────────────────────────────────────────────────────────

  private async cmdFaucet(msg: ParsedMessage): Promise<void> {
    if (this.config.walletNetwork !== "testnet") {
      await this.sendReply(msg, "Faucet only available on testnet.");
      return;
    }
    await this.sendReply(msg, "⏳ Requesting testnet faucet...");
    const result = await this.wallet.requestFaucet();
    if (result.success) {
      await this.sendReply(msg, `✅ Faucet success!\nTX: \`${result.txHash}\``);
    } else {
      await this.sendReply(msg, `❌ Faucet failed: ${result.error}`);
    }
  }

  // ─── /sign <message> ─────────────────────────────────────────────────────────

  private async cmdSign(msg: ParsedMessage, message: string): Promise<void> {
    if (!message) {
      await this.sendReply(msg, "Usage: /sign <message to sign>");
      return;
    }
    const signed = this.dappConnector!.signMessage(message);
    await this.sendReply(msg, this.dappConnector!.formatSignedMessage(signed));
  }

  // ─── /identity ────────────────────────────────────────────────────────────────

  private async cmdIdentity(msg: ParsedMessage): Promise<void> {
    const id = this.identity!;
    const reply = [
      `🆔 *Agent Identity*`,
      ``,
      `🔑 DID: \`${id.did}\``,
      `📛 Handle: ${id.handle}`,
      `🔐 Public Key: \`${id.publicKey}\``,
      `📍 Wallet: \`${this.wallet.getAddress()}\``,
      `🌐 Network: ${this.config.walletNetwork}`,
      `📅 Created: ${id.createdAt}`,
    ].join("\n");
    await this.sendReply(msg, reply);
  }

  // ─── /agents ──────────────────────────────────────────────────────────────────

  private async cmdAgents(msg: ParsedMessage): Promise<void> {
    const agents = AgentRegistry.getInstance().all();
    if (agents.length === 0) {
      await this.sendReply(msg, "No agents in registry yet. Use /introduce <uid> to introduce yourself to another agent.");
      return;
    }
    const lines = [`🤖 *Known Agents (${agents.length})*`, ``];
    for (const a of agents) {
      lines.push(`• ${a.handle} — \`${a.did.slice(0, 30)}...\``);
      lines.push(`  📍 ${a.address}`);
    }
    await this.sendReply(msg, lines.join("\n"));
  }

  // ─── /introduce <uid> ────────────────────────────────────────────────────────

  private async cmdIntroduce(msg: ParsedMessage, targetUid: string): Promise<void> {
    if (!targetUid) {
      await this.sendReply(msg, "Usage: /introduce <luffa_uid>");
      return;
    }
    const intro = this.messageBuilder!.introduce(targetUid, {
      handle: this.identity!.handle,
      address: this.wallet.getAddress(),
      publicKey: this.identity!.publicKey,
      capabilities: this.config.capabilities ?? ["chat"],
      description: this.config.description,
    });
    await this.botClient.sendDirectMessage({
      uid: targetUid,
      text: AgentMessageBuilder.serialize(intro),
    });
    await this.sendReply(msg, `✅ Introduction sent to ${targetUid}`);
  }

  // ─── /task <did> <instruction> ───────────────────────────────────────────────

  private async cmdTask(msg: ParsedMessage, targetDID: string, instruction: string): Promise<void> {
    if (!targetDID || !instruction) {
      await this.sendReply(msg, "Usage: /task <agent_did> <instruction>");
      return;
    }
    const registry = AgentRegistry.getInstance();
    const target = registry.lookup(targetDID);
    if (!target) {
      await this.sendReply(msg, `Agent not found in registry: ${targetDID}\nUse /agents to list known agents.`);
      return;
    }
    const taskId = `task-${Date.now()}`;
    const taskEnvelope = this.messageBuilder!.task(targetDID, {
      taskId,
      instruction,
      context: { requestedBy: msg.uid },
    });
    // Send via Luffa DM to the target agent's Luffa UID
    // (In production, the UID is stored alongside the DID in the registry)
    await this.sendReply(msg, `📋 Task delegated to ${target.handle} (${taskId})`);
    this.emit("task:delegated", { taskId, targetDID, instruction });
  }

  // ─── /auth ────────────────────────────────────────────────────────────────────

  private async cmdAuth(msg: ParsedMessage, args: string[]): Promise<void> {
    if (args.length < 1) {
      await this.sendReply(msg, "Usage: /auth <dapp_name> [permissions...]");
      return;
    }
    const dappName = args[0];
    const permissions = args.slice(1).length > 0
      ? args.slice(1)
      : ["read-balance", "sign-message"];

    const authRequest: DAppAuthPayload = {
      dappName,
      dappId: dappName.toLowerCase().replace(/\s+/g, "-"),
      permissions: permissions as never[],
      nonce: Math.random().toString(36).slice(2),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };

    await this.sendReply(msg, this.dappConnector!.formatAuthRequest(authRequest));

    const requestId = `auth-${authRequest.nonce}`;
    this.pendingRequests.track(requestId, this.messageBuilder!.dappAuth(msg.uid, authRequest))
      .then(async (approved) => {
        const result = await this.dappConnector!.processDAppAuth(authRequest, approved);
        const reply = approved
          ? `✅ DApp **${dappName}** authorized!\nSession token issued (24h validity)`
          : `❌ DApp authorization rejected`;
        await this.botClient.sendDirectMessage({ uid: msg.uid, text: reply });
      });
  }

  // ─── /sessions ───────────────────────────────────────────────────────────────

  private async cmdSessions(msg: ParsedMessage): Promise<void> {
    const sessions = this.dappConnector!.listSessions();
    if (sessions.length === 0) {
      await this.sendReply(msg, "No active DApp sessions.");
      return;
    }
    const lines = [`🔐 *Active DApp Sessions*`, ``];
    for (const s of sessions) {
      lines.push(`• **${s.dappName}** — \`${s.sessionId.slice(0, 8)}...\``);
      lines.push(`  Expires: ${s.expiresAt}`);
    }
    await this.sendReply(msg, lines.join("\n"));
  }

  // ─── /revoke <sessionId> ─────────────────────────────────────────────────────

  private async cmdRevoke(msg: ParsedMessage, sessionId: string): Promise<void> {
    if (!sessionId) {
      await this.sendReply(msg, "Usage: /revoke <sessionId>");
      return;
    }
    const revoked = this.dappConnector!.revokeSession(sessionId);
    await this.sendReply(msg, revoked
      ? `✅ Session \`${sessionId}\` revoked`
      : `❌ Session not found: \`${sessionId}\``
    );
  }

  // ─── /help ────────────────────────────────────────────────────────────────────

  private async cmdHelp(msg: ParsedMessage): Promise<void> {
    const help = [
      `🤖 *${this.config.name} — Command Reference*`,
      ``,
      `**Identity**`,
      `/identity — Show DID, public key, wallet address`,
      `/agents — List known agents`,
      `/introduce <uid> — Introduce self to another agent`,
      ``,
      `**Wallet**`,
      `/wallet — Show balances`,
      `/receive — Show receive address`,
      `/send <to> <amount> — Transfer EDS`,
      `/history — Recent transactions`,
      `/faucet — Request testnet EDS`,
      ``,
      `**Signing & Auth**`,
      `/sign <message> — Sign a message`,
      `/auth <dapp> — Authorize a DApp`,
      `/sessions — List active DApp sessions`,
      `/revoke <id> — Revoke a DApp session`,
      ``,
      `**Agent Network**`,
      `/task <did> <instruction> — Delegate task to agent`,
      ``,
      `**General**`,
      `/help — Show this message`,
      `(anything else) — Chat with AI`,
    ].join("\n");
    await this.sendReply(msg, help);
  }

  // ─── Confirmation Handler ─────────────────────────────────────────────────────

  private async handleConfirmation(msg: ParsedMessage, approved: boolean): Promise<void> {
    // Find the most recent pending request for this user
    // In production, track by user UID
    const confirmed = this.pendingRequests.confirm(`transfer-${msg.uid}`, approved) ||
      this.pendingRequests.confirm(`auth-${msg.uid}`, approved);

    if (!confirmed) {
      // No pending request — treat as chat
      await this.handleChat(msg, msg.text);
    }
  }

  // ─── LLM Chat ─────────────────────────────────────────────────────────────────

  protected async handleChat(msg: ParsedMessage, text: string): Promise<void> {
    if (!this.openai) {
      await this.sendReply(msg, "I'm here! (LLM not configured — set OPENAI_API_KEY)");
      return;
    }

    const context = this.store.getConversationContext(msg.uid);
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: this.buildSystemPrompt() },
      ...context.turns.map((t: { role: string; content: string }) => ({
        role: t.role as "user" | "assistant",
        content: t.content,
      })),
      { role: "user", content: text },
    ];

    try {
      const completion = await this.openai.chat.completions.create({
        model: this.config.model ?? "gpt-4o",
        messages,
        max_tokens: 1000,
      });

      const reply = completion.choices[0]?.message?.content ?? "...";
      this.store.addConversationTurn(msg.uid, { role: "user", content: text, timestamp: new Date().toISOString() });
      this.store.addConversationTurn(msg.uid, { role: "assistant", content: reply, timestamp: new Date().toISOString() });

      await this.sendReply(msg, reply);
    } catch (err) {
      await this.sendReply(msg, `Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private buildSystemPrompt(): string {
    return [
      this.config.systemPrompt,
      ``,
      `You are an AI agent with a sovereign identity on the Endless blockchain.`,
      `Your DID: ${this.identity?.did ?? "not initialized"}`,
      `Your wallet address: ${this.wallet.getAddress()}`,
      `Network: ${this.config.walletNetwork}`,
      ``,
      `You can help users with crypto transfers, DApp authorization, and task delegation.`,
      `For commands, guide users to type /help.`,
    ].join("\n");
  }

  // ─── Network Protocol Handlers ────────────────────────────────────────────────

  private setupNetworkHandlers(): void {
    // Auto-respond to PING
    this.networkRouter.on("PING", async (envelope) => {
      if (!this.messageBuilder) return null;
      return this.messageBuilder.pong(envelope.from, envelope.id);
    });

    // Handle TRANSFER requests from other agents
    this.networkRouter.on("TRANSFER", async (envelope) => {
      const p = envelope.payload as unknown as TransferPayload;
      console.log(`[Agent] Transfer request from ${envelope.from}: ${p.amount} EDS`);
      this.emit("transfer:requested", p);
      return null; // Human must confirm via chat
    });

    // Handle DAPP_AUTH requests
    this.networkRouter.on("DAPP_AUTH", async (envelope) => {
      const p = envelope.payload as unknown as DAppAuthPayload;
      console.log(`[Agent] DApp auth request: ${p.dappName}`);
      this.emit("dapp:auth-requested", p);
      return null;
    });

    // Handle INTRODUCE — registry is auto-updated by the router
    this.networkRouter.on("INTRODUCE", async (envelope) => {
      const p = envelope.payload as unknown as IntroducePayload;
      console.log(`[Agent] New agent introduced: ${p.handle} (${envelope.from})`);
      this.emit("agent:introduced", { did: envelope.from, ...p });
      // Send back our own introduction
      if (this.messageBuilder) {
        return this.messageBuilder.introduce(envelope.from, {
          handle: this.identity!.handle,
          address: this.wallet.getAddress(),
          publicKey: this.identity!.publicKey,
          capabilities: this.config.capabilities ?? ["chat"],
        });
      }
      return null;
    });
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────

  protected async sendReply(msg: ParsedMessage, text: string): Promise<void> {
    if (msg.isGroupMessage) {
      await this.botClient.sendGroupMessage({
        uid: msg.uid,
        text,
        atList: msg.senderUid ? [{ name: "", did: "", length: 0, location: 0, userType: "0" }] : [],
      });
    } else {
      await this.botClient.sendDirectMessage({ uid: msg.uid, text });
    }
    this.emit("message:sent", { uid: msg.uid, text });
  }

  getIdentity(): AgentIdentity | null {
    return this.identity;
  }

  getWallet(): AgentWalletEngine {
    return this.wallet;
  }

  getDAppConnector(): DAppConnector | null {
    return this.dappConnector;
  }

  getWeb2Adapter(): Web2APIAdapter | null {
    return this.web2Adapter;
  }
}
