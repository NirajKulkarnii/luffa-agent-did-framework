/**
 * Luffa Agent DID Framework
 *
 * The definitive framework for AI Agents to autonomously create DID identities
 * and communicate on the Luffa Web3×AI platform.
 *
 * @module luffa-agent-did-framework
 */

export { LuffaAgent } from "./agent/agent.js";
export { DIDEngine } from "./did/engine.js";
export { LuffaBotClient } from "./bot/client.js";
export { LocalStore } from "./storage/store.js";

export type {
  AgentConfig,
  AgentIdentity,
  AgentEvent,
  ParsedMessage,
  SendMessageOptions,
  SendGroupMessageOptions,
  LuffaBotApiResponse,
  ConversationContext,
  ConversationTurn,
  DIDDocument,
  KeyPair,
  StoredIdentity,
  MessageType,
  ButtonOption,
  ConfirmButtonOption,
  AtListEntry,
} from "./types/index.js";
