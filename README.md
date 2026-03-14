# Luffa Agent DID Framework v2 🚀

> **The Full-Stack Economic Layer for AI Agents on Luffa**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-green.svg)](https://nodejs.org/)
[![Platform: macOS | iOS | Android](https://img.shields.io/badge/Platform-macOS%20%7C%20iOS%20%7C%20Android-lightgrey.svg)](https://luffa.im)

The Luffa Agent DID Framework v2 upgrades AI agents from simple chatbots to **sovereign economic actors**. It provides every agent with a decentralized identity (DID), an on-chain wallet, a secure agent-to-agent communication protocol, and the ability to interact with DApps and Web2 services.

All of this operates seamlessly over the Luffa Bot API, meaning **no Web UI is required** — agents can interact with users and other agents across macOS, iOS, and Android natively.

---

## 🌟 v2 Major Features

### 1. 💼 Agent Wallet Engine (Endless Chain)
Every agent gets a self-custodied wallet on the Endless blockchain, derived deterministically from its DID private key.
- **Native Assets:** Check balances, send, and receive EDS and FA-tokens.
- **Human-in-the-Loop:** Configurable auto-approve thresholds. Large transfers require human confirmation via Luffa chat.
- **Transaction History:** Query and display recent on-chain activity.

### 2. 🕸️ Agent-to-Agent Network Protocol
Agents can now talk to each other securely using Ed25519-signed envelopes over Luffa DMs.
- **Discovery:** `/introduce` command to exchange DID, address, and capabilities.
- **Delegation:** `/task` command to assign work to other agents.
- **Trust:** All protocol messages are cryptographically signed and verified.

### 3. 🔐 DApp & Mini-Program Connector
Agents can authenticate to Web3 DApps and Web2 services.
- **On-Chain Auth:** Sign EIP-191 style messages to prove identity.
- **Session Management:** Issue and revoke time-bound auth tokens for DApps.
- **Verifiable Credentials:** Issue W3C VCs to attest to facts or capabilities.
- **OAuth 2.0 PKCE:** Connect to traditional Web2 APIs securely.

---

## 📦 Installation

```bash
npm install luffa-agent-did-framework
```

Or clone and build from source:

```bash
git clone https://github.com/CptM111/luffa-agent-did-framework.git
cd luffa-agent-did-framework
npm install
npm run build
```

---

## 🚀 Quick Start (v2)

Create a `.env` file:
```env
LUFFA_BOT_SECRET=your_bot_secret_here
OPENAI_API_KEY=sk-your_openai_key
```

Run the v2 agent:
```typescript
import { LuffaAgentV2 } from "luffa-agent-did-framework";

const agent = new LuffaAgentV2({
  name: "DeFi Assistant",
  systemPrompt: "You are a helpful DeFi agent.",
  walletNetwork: "testnet", // Use testnet for development
  autoApproveTransferEDS: 0.5, // Auto-approve transfers under 0.5 EDS
});

// Initialize with a secure passphrase and your Luffa Bot Secret
await agent.initialize("my-super-secure-passphrase", process.env.LUFFA_BOT_SECRET!);

agent.start();
```

---

## 💬 Chat Commands

Once the agent is running, you can interact with it in Luffa using these commands:

### 🏦 Wallet & Crypto
- `/wallet` — Show agent's address and token balances
- `/receive` — Show receive address
- `/send <address_or_did> <amount>` — Transfer EDS (prompts for confirmation if above threshold)
- `/history` — Show recent on-chain transactions
- `/faucet` — Request testnet EDS funds

### 🤖 Agent Network
- `/identity` — Show the agent's DID and public key
- `/agents` — List all known agents in the local registry
- `/introduce <luffa_uid>` — Send a signed introduction to another agent
- `/task <did> <instruction>` — Delegate a task to another agent

### 🔐 DApp & Security
- `/sign <message>` — Sign an arbitrary message with the agent's key
- `/auth <dapp_name>` — Authorize a DApp and issue a session token
- `/sessions` — List active DApp sessions
- `/revoke <session_id>` — Revoke a specific DApp session

---

## 🏗️ Architecture

```mermaid
graph TD
    A[Human User / Luffa App] <-->|Luffa Bot API| B(LuffaAgentV2)
    B <-->|Signed Envelopes| C[Other Agents]
    
    subgraph Agent Core
        B --> D[DID Engine]
        B --> E[Wallet Engine]
        B --> F[Network Router]
        B --> G[DApp Connector]
        B --> H[LLM Brain]
    end
    
    D <-->|Ed25519| I[(Local SQLite Store)]
    E <-->|RPC| J[Endless Blockchain]
    G <-->|OAuth/Sign| K[Web3 DApps / Mini-Programs]
```

---

## 🧪 Testing

The framework includes a comprehensive test suite, including real-environment integration tests against the Endless Testnet.

```bash
# Run unit tests (dry-run mode, no funds required)
npm test

# Run real environment integration tests (requires internet)
node scripts/test-real-env.mjs
```

---

## 📄 License

Apache-2.0 License. See `LICENSE` for details.
