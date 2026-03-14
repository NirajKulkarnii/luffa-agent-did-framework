/**
 * Luffa Agent Local Storage
 *
 * Provides a lightweight, local-first persistence layer using SQLite.
 * Handles:
 *   - Agent identity storage (encrypted private keys)
 *   - Message deduplication (processed message IDs)
 *   - Conversation context (per-user chat history)
 *   - Audit logging
 *
 * All data is stored locally. Nothing is sent to any cloud service.
 * The database file is located at: <dataDir>/agent.db
 */

import Database from "better-sqlite3";
import { mkdirSync, existsSync } from "fs";
import { join } from "path";
import {
  StoredIdentity,
  ConversationContext,
  ConversationTurn,
  ProcessedMessageRecord,
} from "../types/index.js";

// ─── Local Store Class ────────────────────────────────────────────────────────

export class LocalStore {
  private readonly db: Database.Database;

  constructor(dataDir: string) {
    if (!existsSync(dataDir)) {
      mkdirSync(dataDir, { recursive: true });
    }

    const dbPath = join(dataDir, "agent.db");
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this._initSchema();
  }

  // ── Schema Initialization ─────────────────────────────────────────────────

  private _initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS identity (
        id          INTEGER PRIMARY KEY CHECK (id = 1),
        did         TEXT NOT NULL,
        handle      TEXT NOT NULL,
        public_key  TEXT NOT NULL,
        encrypted_secret_key TEXT NOT NULL,
        bot_secret  TEXT NOT NULL,
        uid         TEXT,
        created_at  TEXT NOT NULL,
        last_verified_at TEXT
      );

      CREATE TABLE IF NOT EXISTS processed_messages (
        msg_id       TEXT PRIMARY KEY,
        processed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        uid          TEXT NOT NULL,
        role         TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
        content      TEXT NOT NULL,
        timestamp    TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_uid ON conversations(uid);
      CREATE INDEX IF NOT EXISTS idx_conversations_ts  ON conversations(timestamp);

      CREATE TABLE IF NOT EXISTS audit_log (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        payload    TEXT,
        timestamp  TEXT NOT NULL
      );
    `);
  }

  // ── Identity Management ───────────────────────────────────────────────────

  /**
   * Saves the agent's identity to the local database.
   * Uses INSERT OR REPLACE to handle both initial creation and updates.
   */
  saveIdentity(identity: StoredIdentity): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO identity
        (id, did, handle, public_key, encrypted_secret_key, bot_secret, uid, created_at, last_verified_at)
      VALUES
        (1, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      identity.did,
      identity.handle,
      identity.publicKey,
      identity.encryptedSecretKey,
      identity.botSecret,
      identity.uid ?? null,
      identity.createdAt,
      identity.lastVerifiedAt ?? null
    );
    this._log("identity:saved", { did: identity.did, handle: identity.handle });
  }

  /**
   * Loads the agent's stored identity from the database.
   * Returns null if no identity has been created yet.
   */
  loadIdentity(): StoredIdentity | null {
    const row = this.db.prepare("SELECT * FROM identity WHERE id = 1").get() as Record<string, string> | undefined;
    if (!row) return null;
    return {
      did: row["did"],
      handle: row["handle"],
      publicKey: row["public_key"],
      encryptedSecretKey: row["encrypted_secret_key"],
      botSecret: row["bot_secret"],
      uid: row["uid"],
      createdAt: row["created_at"],
      lastVerifiedAt: row["last_verified_at"],
    } as StoredIdentity;
  }

  /**
   * Updates the agent's UID (assigned by Luffa after the bot is activated).
   */
  updateUID(uid: string): void {
    this.db.prepare("UPDATE identity SET uid = ? WHERE id = 1").run(uid);
  }

  /**
   * Updates the last verified timestamp.
   */
  updateLastVerified(): void {
    this.db.prepare("UPDATE identity SET last_verified_at = ? WHERE id = 1").run(new Date().toISOString());
  }

  /**
   * Returns true if the agent has an existing identity.
   */
  hasIdentity(): boolean {
    const row = this.db.prepare("SELECT id FROM identity WHERE id = 1").get();
    return row !== undefined;
  }

  // ── Message Deduplication ─────────────────────────────────────────────────

  /**
   * Checks if a message has already been processed.
   */
  isMessageProcessed(msgId: string): boolean {
    const row = this.db.prepare("SELECT msg_id FROM processed_messages WHERE msg_id = ?").get(msgId);
    return row !== undefined;
  }

  /**
   * Marks a message as processed to prevent duplicate handling.
   */
  markMessageProcessed(msgId: string): void {
    this.db
      .prepare("INSERT OR IGNORE INTO processed_messages (msg_id, processed_at) VALUES (?, ?)")
      .run(msgId, new Date().toISOString());
  }

  /**
   * Cleans up old processed message records (older than 24 hours).
   * Prevents unbounded database growth.
   */
  pruneProcessedMessages(): void {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    this.db.prepare("DELETE FROM processed_messages WHERE processed_at < ?").run(cutoff);
  }

  // ── Conversation Context ──────────────────────────────────────────────────

  /**
   * Appends a new turn to a user's conversation history.
   */
  addConversationTurn(uid: string, turn: ConversationTurn): void {
    this.db
      .prepare("INSERT INTO conversations (uid, role, content, timestamp) VALUES (?, ?, ?, ?)")
      .run(uid, turn.role, turn.content, turn.timestamp);
  }

  /**
   * Retrieves the last N turns of a conversation for a specific user.
   */
  getConversationContext(uid: string, maxTurns = 20): ConversationContext {
    const rows = this.db
      .prepare(
        `SELECT role, content, timestamp FROM conversations
         WHERE uid = ?
         ORDER BY timestamp DESC
         LIMIT ?`
      )
      .all(uid, maxTurns) as ConversationTurn[];

    return {
      uid,
      turns: rows.reverse(),
      lastUpdated: rows.length > 0 ? rows[rows.length - 1].timestamp : new Date().toISOString(),
    };
  }

  /**
   * Clears the conversation history for a specific user.
   */
  clearConversation(uid: string): void {
    this.db.prepare("DELETE FROM conversations WHERE uid = ?").run(uid);
  }

  /**
   * Returns the number of active conversations.
   */
  getActiveConversationCount(): number {
    const row = this.db
      .prepare("SELECT COUNT(DISTINCT uid) as count FROM conversations")
      .get() as { count: number };
    return row.count;
  }

  // ── Audit Logging ─────────────────────────────────────────────────────────

  private _log(eventType: string, payload?: unknown): void {
    this.db
      .prepare("INSERT INTO audit_log (event_type, payload, timestamp) VALUES (?, ?, ?)")
      .run(eventType, payload ? JSON.stringify(payload) : null, new Date().toISOString());
  }

  logEvent(eventType: string, payload?: unknown): void {
    this._log(eventType, payload);
  }

  getRecentAuditLog(limit = 50): Array<{ event_type: string; payload: string; timestamp: string }> {
    return this.db
      .prepare("SELECT event_type, payload, timestamp FROM audit_log ORDER BY id DESC LIMIT ?")
      .all(limit) as Array<{ event_type: string; payload: string; timestamp: string }>;
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  close(): void {
    this.db.close();
  }
}
