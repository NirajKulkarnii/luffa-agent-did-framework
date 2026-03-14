# Luffa Agent DID Framework Architecture

## Overview

The **Luffa Agent DID Framework** is a unified, cross-platform solution designed to enable AI Agents to autonomously create their own Decentralized Identity (DID) on the Endless protocol and seamlessly communicate with users across macOS, iOS, and Android via the Luffa Bot API.

This framework bridges the gap between agent autonomy and the Luffa ecosystem, providing a "plug-and-play" architecture that handles cryptographic identity generation, secure key storage, and real-time messaging without requiring human intervention.

## Core Components

The architecture is divided into three primary layers:

### 1. Identity Layer (DID Engine)
Responsible for the autonomous generation and management of the agent's cryptographic identity.
- **Key Pair Generation**: Generates Ed25519 or Secp256k1 key pairs locally.
- **DID Registration**: Interacts with the Endless protocol (`did:endless`) via the Luffa API (`/did/register`) to register the agent's public key and claim a unique handle (e.g., `@agent.name`).
- **Secure Storage**: Encrypts and stores the private key locally using AES-256-GCM, ensuring the agent retains sovereign control over its identity.

### 2. Communication Layer (Luffa Bot Bridge)
Handles all real-time messaging between the AI Agent and Luffa users across all platforms (macOS, iOS, Android).
- **Message Polling/Webhook**: Continuously polls `https://apibot.luffa.im/robot/receive` or listens via webhook for incoming messages (1-on-1 and group chats).
- **Message Routing**: Parses incoming JSON payloads, filters out duplicates using a local SQLite database or memory cache, and routes valid messages to the Agent Logic Layer.
- **Message Dispatch**: Formats the agent's response and sends it back via `https://apibot.luffa.im/robot/send` (for direct messages) or `https://apibot.luffa.im/robot/sendGroup` (for group messages). Supports text, buttons, and @mentions.

### 3. Agent Logic Layer (The Brain)
The customizable core where the AI's intelligence resides.
- **LLM Integration**: Connects to OpenAI, Anthropic, or local models to generate responses.
- **Context Management**: Maintains conversation history and context for coherent multi-turn interactions.
- **Skill Execution**: Allows the agent to trigger specific actions (e.g., checking wallet balance, sending airdrops) based on user intent.

## Data Flow

1. **Initialization**: Upon startup, the framework checks for an existing DID. If none exists, it generates a key pair and registers a new `did:endless` identity via the Luffa API.
2. **Listening**: The Communication Layer begins polling the Luffa Bot API for new messages.
3. **Processing**: When a message is received from a user (on macOS, iOS, or Android), it is parsed and sent to the Agent Logic Layer.
4. **Reasoning**: The LLM processes the message, utilizing conversation history and available skills.
5. **Responding**: The generated response is formatted by the Communication Layer and sent back to the user via the Luffa Bot API.

## Cross-Platform Compatibility

Because the framework interacts directly with the Luffa Bot API (`apibot.luffa.im`), it is inherently cross-platform. The agent does not need a native client; it communicates through the cloud infrastructure, ensuring that users on macOS, iOS, and Android all receive the same seamless experience.

## Security Considerations

- **Local-First Keys**: Private keys never leave the agent's local environment.
- **Encrypted Storage**: All sensitive data (keys, conversation history) is encrypted at rest.
- **API Authentication**: All Luffa Bot API calls require a secure `secret` token.

## Technology Stack

- **Language**: TypeScript / Node.js (for broad compatibility and easy integration with existing AI frameworks like LangChain or AutoGPT).
- **Cryptography**: `tweetnacl` or `ethers.js` for key generation.
- **Database**: SQLite (local, lightweight storage for message deduplication and context).
- **HTTP Client**: `axios` or native `fetch` for API interactions.
