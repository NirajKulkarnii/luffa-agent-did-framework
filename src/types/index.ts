/**
 * Luffa Agent DID Framework — Core Type Definitions
 *
 * Defines all shared interfaces and types used across the framework.
 */

// ─── DID & Identity Types ─────────────────────────────────────────────────────

export interface AgentIdentity {
  /** The agent's Decentralized Identifier, e.g., "did:endless:abc123" */
  did: string;
  /** The agent's human-readable handle on Luffa, e.g., "@myagent" */
  handle: string;
  /** The agent's Ed25519 public key (hex-encoded) */
  publicKey: string;
  /** The agent's Luffa Bot secret for API authentication */
  botSecret: string;
  /** The agent's Luffa user ID (uid) as assigned by the platform */
  uid?: string;
  /** ISO 8601 timestamp of when the identity was created */
  createdAt: string;
  /** ISO 8601 timestamp of the last time the identity was verified */
  lastVerifiedAt?: string;
}

export interface DIDDocument {
  "@context": string[];
  id: string;
  verificationMethod: VerificationMethod[];
  authentication: string[];
  assertionMethod: string[];
  service?: ServiceEndpoint[];
}

export interface VerificationMethod {
  id: string;
  type: "Ed25519VerificationKey2020" | "EcdsaSecp256k1VerificationKey2019";
  controller: string;
  publicKeyMultibase?: string;
  publicKeyHex?: string;
}

export interface ServiceEndpoint {
  id: string;
  type: string;
  serviceEndpoint: string;
}

export interface KeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  publicKeyHex: string;
  secretKeyHex: string;
}

// ─── Luffa Bot API Types ──────────────────────────────────────────────────────

export type MessageType = "0" | "1"; // 0 = direct, 1 = group

export interface LuffaRawMessage {
  uid: string;
  count: number;
  message: string[];
  type: MessageType;
}

export interface LuffaMessagePayload {
  text: string;
  msgId: string;
  urlLink?: string | null;
  atList?: AtListEntry[];
  /** Only present in group messages */
  senderUid?: string;
}

export interface AtListEntry {
  name: string;
  did: string;
  length: number;
  location: number;
  userType: string;
}

export interface ParsedMessage {
  uid: string;
  type: MessageType;
  msgId: string;
  text: string;
  senderUid?: string;
  atList: AtListEntry[];
  urlLink?: string | null;
  isGroupMessage: boolean;
  isMentioned: boolean;
  rawPayload: LuffaMessagePayload;
}

export interface SendMessageOptions {
  uid: string;
  text: string;
  buttons?: ButtonOption[];
  confirmButtons?: ConfirmButtonOption[];
  atList?: AtListEntry[];
  dismissType?: "select" | "dismiss";
}

export interface ButtonOption {
  name: string;
  selector: string;
  isHidden?: "0" | "1";
}

export interface ConfirmButtonOption extends ButtonOption {
  type?: "destructive" | "default";
}

export interface SendGroupMessageOptions extends SendMessageOptions {
  type?: "1" | "2"; // 1 = text, 2 = text with buttons
}

export interface LuffaBotApiResponse {
  success: boolean;
  statusCode: number;
  body?: unknown;
  error?: string;
}

// ─── Agent Configuration ──────────────────────────────────────────────────────

export interface AgentConfig {
  /** The agent's name, used for display and handle generation */
  name: string;
  /** A brief description of the agent's purpose */
  description?: string;
  /** The LLM provider to use for generating responses */
  llmProvider: "openai" | "anthropic" | "local";
  /** The specific model to use */
  model?: string;
  /** The system prompt that defines the agent's persona */
  systemPrompt: string;
  /** Maximum number of conversation turns to retain in context */
  maxContextTurns?: number;
  /** Polling interval in milliseconds (default: 3000ms) */
  pollingIntervalMs?: number;
  /** Whether to respond to group messages only when mentioned */
  respondToGroupOnlyWhenMentioned?: boolean;
  /** The path to the local data directory for storing identity and history */
  dataDir?: string;
  /** Dry-run mode: log actions but do not call real APIs */
  dryRun?: boolean;
}

// ─── Conversation & Memory Types ─────────────────────────────────────────────

export type ConversationRole = "user" | "assistant" | "system";

export interface ConversationTurn {
  role: ConversationRole;
  content: string;
  timestamp: string;
}

export interface ConversationContext {
  uid: string;
  turns: ConversationTurn[];
  lastUpdated: string;
}

// ─── Storage Types ────────────────────────────────────────────────────────────

export interface StoredIdentity {
  did: string;
  handle: string;
  publicKey: string;
  encryptedSecretKey: string;
  botSecret: string;
  uid?: string;
  createdAt: string;
  lastVerifiedAt?: string;
}

export interface ProcessedMessageRecord {
  msgId: string;
  processedAt: string;
}

// ─── Events ──────────────────────────────────────────────────────────────────

export type AgentEvent =
  | { type: "identity:created"; identity: AgentIdentity }
  | { type: "identity:loaded"; identity: AgentIdentity }
  | { type: "message:received"; message: ParsedMessage }
  | { type: "message:sent"; uid: string; text: string }
  | { type: "agent:started" }
  | { type: "agent:stopped" }
  | { type: "error"; error: Error };
