/**
 * Luffa Agent — Core Orchestrator
 *
 * The central class that brings together the DID Engine, Luffa Bot Client,
 * Local Storage, and LLM integration to create a fully autonomous AI Agent
 * that lives on the Luffa platform.
 *
 * Lifecycle:
 *   1. `initialize()` — Load or create the agent's DID identity.
 *   2. `start()` — Begin polling for messages and processing them.
 *   3. `stop()` — Gracefully shut down the polling loop.
 *
 * The agent is designed to be subclassed or configured via `AgentConfig`.
 * Override `onMessage()` to implement custom logic.
 */

import { EventEmitter } from "events";
import OpenAI from "openai";
import { DIDEngine } from "../did/engine.js";
import { LuffaBotClient } from "../bot/client.js";
import { LocalStore } from "../storage/store.js";
import {
  AgentConfig,
  AgentIdentity,
  ParsedMessage,
  ConversationTurn,
  StoredIdentity,
  AgentEvent,
} from "../types/index.js";

// ─── Default Configuration ────────────────────────────────────────────────────

const DEFAULT_CONFIG: Partial<AgentConfig> = {
  llmProvider: "openai",
  model: "gpt-4o-mini",
  maxContextTurns: 20,
  pollingIntervalMs: 3_000,
  respondToGroupOnlyWhenMentioned: true,
  dataDir: "./.luffa-agent-data",
  dryRun: false,
};

// ─── LuffaAgent Class ─────────────────────────────────────────────────────────

export class LuffaAgent extends EventEmitter {
  protected readonly config: Required<AgentConfig>;
  protected identity: AgentIdentity | null = null;
  protected secretKey: Uint8Array | null = null;

  private readonly didEngine: DIDEngine;
  private botClient: LuffaBotClient | null = null;
  private readonly store: LocalStore;
  private openai: OpenAI | null = null;
  private pollingTimer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(config: AgentConfig) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config } as Required<AgentConfig>;
    this.didEngine = new DIDEngine(this.config.dryRun);
    this.store = new LocalStore(this.config.dataDir);
    this._initLLM();
  }

  // ── Initialization ────────────────────────────────────────────────────────

  /**
   * Initializes the agent's identity.
   *
   * If an identity already exists in local storage, it is loaded.
   * If not, a new DID is generated and registered on the Endless protocol.
   *
   * @param passphrase - Used to encrypt/decrypt the private key. Keep this secret.
   * @param botSecret  - The Luffa Bot API secret. Obtained from robot.luffa.im.
   */
  async initialize(passphrase: string, botSecret?: string): Promise<AgentIdentity> {
    if (this.store.hasIdentity()) {
      return this._loadExistingIdentity(passphrase);
    } else {
      return this._createNewIdentity(passphrase, botSecret);
    }
  }

  /**
   * Loads an existing identity from local storage.
   */
  private async _loadExistingIdentity(passphrase: string): Promise<AgentIdentity> {
    const stored = this.store.loadIdentity();
    if (!stored) throw new Error("No identity found in storage.");

    // Decrypt the secret key
    this.secretKey = this.didEngine.decryptSecretKey(stored.encryptedSecretKey, passphrase);

    this.identity = {
      did: stored.did,
      handle: stored.handle,
      publicKey: stored.publicKey,
      botSecret: stored.botSecret,
      uid: stored.uid,
      createdAt: stored.createdAt,
      lastVerifiedAt: stored.lastVerifiedAt,
    };

    this._initBotClient();
    this.emit("identity:loaded", this.identity);
    this._emitEvent({ type: "identity:loaded", identity: this.identity });
    console.log(`[LuffaAgent] Identity loaded: ${this.identity.did} (@${this.identity.handle})`);
    return this.identity;
  }

  /**
   * Creates a new identity from scratch and persists it.
   */
  private async _createNewIdentity(passphrase: string, botSecret?: string): Promise<AgentIdentity> {
    console.log(`[LuffaAgent] No existing identity found. Creating new DID...`);

    const { identity, secretKey } = await this.didEngine.bootstrapIdentity(
      this.config.name,
      botSecret ?? process.env.LUFFA_BOT_SECRET
    );

    // Encrypt and store the secret key
    const encryptedSecretKey = this.didEngine.encryptSecretKey(secretKey, passphrase);
    this.secretKey = secretKey;

    const storedIdentity: StoredIdentity = {
      did: identity.did,
      handle: identity.handle,
      publicKey: identity.publicKey,
      encryptedSecretKey,
      botSecret: identity.botSecret,
      createdAt: identity.createdAt,
    };

    this.store.saveIdentity(storedIdentity);

    this.identity = identity;
    this._initBotClient();

    this._emitEvent({ type: "identity:created", identity: this.identity });
    console.log(`[LuffaAgent] ✅ New identity created!`);
    console.log(`  DID:    ${this.identity.did}`);
    console.log(`  Handle: @${this.identity.handle}`);
    console.log(`  Public Key: ${this.identity.publicKey}`);

    return this.identity;
  }

  // ── Agent Lifecycle ───────────────────────────────────────────────────────

  /**
   * Starts the agent's message polling loop.
   * The agent will continuously poll the Luffa Bot API and process incoming messages.
   */
  start(): void {
    if (this.isRunning) {
      console.warn("[LuffaAgent] Agent is already running.");
      return;
    }
    if (!this.identity) {
      throw new Error("Agent must be initialized before starting. Call initialize() first.");
    }

    this.isRunning = true;
    this._emitEvent({ type: "agent:started" });
    console.log(`[LuffaAgent] 🚀 Agent started. Polling every ${this.config.pollingIntervalMs}ms...`);
    console.log(`[LuffaAgent] Listening for messages as @${this.identity.handle} (${this.identity.did})`);

    this._poll();
    this.pollingTimer = setInterval(() => this._poll(), this.config.pollingIntervalMs);
  }

  /**
   * Stops the agent's polling loop gracefully.
   */
  stop(): void {
    if (!this.isRunning) return;
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
    this.isRunning = false;
    this.store.close();
    this._emitEvent({ type: "agent:stopped" });
    console.log("[LuffaAgent] Agent stopped.");
  }

  // ── Message Processing ────────────────────────────────────────────────────

  /**
   * The main polling loop. Fetches new messages and processes each one.
   */
  private async _poll(): Promise<void> {
    if (!this.botClient) return;

    try {
      const rawMessages = await this.botClient.receiveMessages();
      const parsedMessages = this.botClient.parseMessages(rawMessages);

      for (const message of parsedMessages) {
        // Skip already-processed messages
        if (this.store.isMessageProcessed(message.msgId)) continue;

        // Skip group messages where the agent wasn't mentioned (if configured)
        if (
          message.isGroupMessage &&
          this.config.respondToGroupOnlyWhenMentioned &&
          !message.isMentioned
        ) {
          this.store.markMessageProcessed(message.msgId);
          continue;
        }

        // Mark as processed before handling (prevents double-processing on errors)
        this.store.markMessageProcessed(message.msgId);

        this._emitEvent({ type: "message:received", message });
        await this.onMessage(message);
      }

      // Periodically clean up old processed messages
      if (Math.random() < 0.01) {
        this.store.pruneProcessedMessages();
      }
    } catch (err: unknown) {
      const error = err as Error;
      this._emitEvent({ type: "error", error });
      console.error(`[LuffaAgent] Polling error: ${error.message}`);
    }
  }

  /**
   * The primary message handler. Override this in subclasses for custom behavior.
   *
   * Default behavior: generates an LLM response and sends it back to the user.
   */
  async onMessage(message: ParsedMessage): Promise<void> {
    console.log(
      `[LuffaAgent] Message from ${message.uid} (${message.isGroupMessage ? "group" : "direct"}): ${message.text}`
    );

    const response = await this.generateResponse(message);
    if (response && this.botClient) {
      await this.botClient.reply(message, response);
      this._emitEvent({ type: "message:sent", uid: message.uid, text: response });
    }
  }

  // ── LLM Integration ───────────────────────────────────────────────────────

  /**
   * Generates an LLM response for a given message.
   * Maintains per-user conversation context for coherent multi-turn interactions.
   */
  async generateResponse(message: ParsedMessage): Promise<string | null> {
    if (!this.openai) {
      return `[${this.config.name}] I received your message: "${message.text}". (LLM not configured — set OPENAI_API_KEY)`;
    }

    // Load conversation context
    const context = this.store.getConversationContext(message.uid, this.config.maxContextTurns);

    // Build message history for the LLM
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: this._buildSystemPrompt() },
      ...context.turns.map((turn) => ({
        role: turn.role as "user" | "assistant",
        content: turn.content,
      })),
      { role: "user", content: message.text },
    ];

    try {
      const completion = await this.openai.chat.completions.create({
        model: this.config.model,
        messages,
        max_tokens: 500,
        temperature: 0.7,
      });

      const responseText = completion.choices[0]?.message?.content ?? null;

      if (responseText) {
        // Persist conversation turns
        const userTurn: ConversationTurn = {
          role: "user",
          content: message.text,
          timestamp: new Date().toISOString(),
        };
        const assistantTurn: ConversationTurn = {
          role: "assistant",
          content: responseText,
          timestamp: new Date().toISOString(),
        };
        this.store.addConversationTurn(message.uid, userTurn);
        this.store.addConversationTurn(message.uid, assistantTurn);
      }

      return responseText;
    } catch (err: unknown) {
      console.error(`[LuffaAgent] LLM error: ${(err as Error).message}`);
      return "I encountered an error processing your request. Please try again.";
    }
  }

  // ── Public Utilities ──────────────────────────────────────────────────────

  /**
   * Returns the agent's current identity.
   */
  getIdentity(): AgentIdentity | null {
    return this.identity;
  }

  /**
   * Signs a message with the agent's private key.
   * Useful for proving the agent's identity to other services.
   */
  signMessage(message: string): string | null {
    if (!this.secretKey) return null;
    return this.didEngine.signMessage(message, this.secretKey);
  }

  /**
   * Sends a proactive message to a specific user.
   */
  async sendMessage(uid: string, text: string): Promise<void> {
    if (!this.botClient) throw new Error("Bot client not initialized.");
    await this.botClient.sendDirectMessage({ uid, text });
    this._emitEvent({ type: "message:sent", uid, text });
  }

  /**
   * Returns agent status information.
   */
  getStatus(): Record<string, unknown> {
    return {
      name: this.config.name,
      did: this.identity?.did ?? "not initialized",
      handle: this.identity?.handle ? `@${this.identity.handle}` : "not initialized",
      isRunning: this.isRunning,
      activeConversations: this.store.getActiveConversationCount(),
      llmProvider: this.config.llmProvider,
      model: this.config.model,
      dryRun: this.config.dryRun,
    };
  }

  // ── Private Helpers ───────────────────────────────────────────────────────

  private _initLLM(): void {
    if (this.config.llmProvider === "openai" && process.env.OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
  }

  private _initBotClient(): void {
    if (!this.identity) return;
    this.botClient = new LuffaBotClient(
      this.identity.botSecret,
      this.identity.uid,
      this.config.dryRun
    );
  }

  private _buildSystemPrompt(): string {
    const identityContext = this.identity
      ? `\n\nYour identity:\n- DID: ${this.identity.did}\n- Handle: @${this.identity.handle}\n- Platform: Luffa Web3×AI`
      : "";

    return `${this.config.systemPrompt}${identityContext}`;
  }

  private _emitEvent(event: AgentEvent): void {
    this.emit(event.type, event);
    this.store.logEvent(event.type, event);
  }
}
