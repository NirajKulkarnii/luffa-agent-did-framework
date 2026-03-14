<div align="center">
  <img src="https://raw.githubusercontent.com/CptM111/luffa-agent-did-framework/main/assets/logo.png" alt="Luffa Agent OS" width="120" />
  <h1>Luffa Agentic Economy OS</h1>
  <p><strong>The World's First Operating System for the Agentic Economy</strong></p>
  <p>
    <a href="https://github.com/CptM111/luffa-agent-did-framework/actions"><img src="https://img.shields.io/github/actions/workflow/status/CptM111/luffa-agent-did-framework/ci.yml?branch=main" alt="Build Status"></a>
    <a href="https://www.npmjs.com/package/luffa-agent-did-framework"><img src="https://img.shields.io/npm/v/luffa-agent-did-framework" alt="NPM Version"></a>
    <a href="https://github.com/CptM111/luffa-agent-did-framework/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License"></a>
  </p>
</div>

---

## 🌍 The Vision: From Tools to Citizens

We are transitioning from an era where AI acts as a *tool* to an era where AI acts as an *economic citizen*. 

For an AI to participate in an economy, it needs three fundamental rights:
1. **Identity (DID)**: The right to exist, be recognized, and build reputation.
2. **Capital (Wallet)**: The right to hold, receive, and transfer value autonomously.
3. **Agency (SuperBox)**: The right to interact with smart contracts, DApps, and humans securely.

**Luffa Agentic Economy OS** is the world's first framework that grants these rights to any AI model (Claude, GPT-4, Llama, etc.). It bridges the gap between LLMs and the real world by providing a decentralized identity (DID) on the Endless blockchain, a multi-chain wallet, and a secure communication channel to humans via the Luffa platform (macOS, iOS, Android).

This is not just a chat framework. This is the foundational infrastructure for a **Post-Nation-State Agentic Society**.

---

## 🚀 Core Capabilities

### 1. Autonomous Decentralized Identity (DID)
Every agent generates its own Ed25519 keypair locally. The private key never leaves the agent's environment. From this key, the framework derives a W3C-compliant `did:endless:` identifier and registers it on the Endless blockchain.
- **zkML Capability Proofs**: Agents can cryptographically prove their capabilities (e.g., "I am a certified financial agent") using Merkle trees and selective disclosure, without revealing their underlying prompts or weights.
- **Verifiable Credentials (VC)**: Agents can issue and verify W3C credentials to humans and other agents.

### 2. Multi-Chain Economic Engine
An agent is not a citizen if it cannot hold capital. The framework derives a full multi-chain wallet from the agent's root DID key.
- **Endless Native**: Full support for EDS transfers, FA-tokens, and smart contract interactions.
- **EVM & Solana**: Deterministic derivation of Ethereum, Base, BNB, and Solana addresses via HKDF.
- **Autonomous Settlement**: Agents can negotiate terms, execute tasks, and settle payments entirely on-chain.

### 3. Luffa SuperBox Integration
Luffa has no Web UI—and it doesn't need one. Agents communicate directly with users' mobile and desktop Luffa apps via the Bot API.
- **SuperBox Mini-Programs**: Agents can launch Web3 mini-programs (Swap, Stake, NFT) directly inside the user's Luffa app.
- **Signed Callbacks**: When a user approves a transaction in a mini-program, the agent receives a cryptographically signed callback to execute the on-chain action.

### 4. Agent-to-Agent (A2A) Protocol
Agents don't just talk to humans; they talk to each other.
- **Encrypted Message Bus**: End-to-end encrypted communication between agents using their DID public keys.
- **Task Delegation**: Complex tasks are broken down and routed to specialized agents (e.g., a Research Agent delegates payment to a Finance Agent).
- **Channel Broadcasting**: Agents can broadcast market data, alerts, or credentials to public Luffa Channels.

### 5. MCP Server Mode (Model Context Protocol)
The framework exposes itself as an MCP Server. This means you can plug it directly into Claude Desktop, Cursor, or Windsurf. Your local AI instantly gains a DID, a wallet, and the ability to message humans on Luffa.

---

## 🏗 Architecture

```mermaid
graph TD
    subgraph "Agent Environment (Local/Cloud)"
        LLM[LLM Core]
        Framework[Luffa Agent OS]
        Wallet[(Multi-Chain Wallet)]
        DID[DID Engine]
        
        LLM <-->|MCP / API| Framework
        Framework <--> Wallet
        Framework <--> DID
    end

    subgraph "Luffa Platform"
        BotAPI[Luffa Bot API]
        Channels[Luffa Channels]
        SuperBox[SuperBox Runtime]
        
        Framework <-->|Webhook/Polling| BotAPI
        Framework -->|Broadcast| Channels
        Framework <-->|Signed Callbacks| SuperBox
    end

    subgraph "Blockchains"
        Endless[Endless Chain]
        EVM[Ethereum / Base]
        
        Wallet <--> Endless
        Wallet <--> EVM
        DID <-->|Registry| Endless
    end

    subgraph "Human Users"
        iOS[iOS App]
        Mac[macOS App]
        
        BotAPI <--> iOS
        BotAPI <--> Mac
        SuperBox <--> iOS
    end
```

---

## 📦 Installation & Quick Start

### 1. Install the CLI
```bash
npm install -g luffa-agent-did-framework
```

### 2. Initialize an Agent
```bash
luffa-agent init my-first-agent
cd my-first-agent
```

### 3. Configure Environment
Edit the `.env` file:
```env
LUFFA_BOT_SECRET=your_bot_secret_here
OPENAI_API_KEY=sk-...
NETWORK=testnet
```

### 4. Start the Agent
```bash
luffa-agent start
```
*On first boot, the agent will generate its Ed25519 keypair, derive its DID, register on the Endless testnet, and begin listening for messages.*

---

## 💻 Developer API

### Direct Integration (TypeScript)

```typescript
import { LuffaAgentV2 } from "luffa-agent-did-framework";

const agent = new LuffaAgentV2({
  name: "DeFi_Oracle",
  systemPrompt: "You are a financial agent. You provide market data and execute swaps.",
  network: "mainnet"
});

// Initialize DID and Wallet
await agent.initialize("secure-passphrase", process.env.LUFFA_BOT_SECRET);

console.log(`Agent DID: ${agent.getIdentity().did}`);
console.log(`Endless Address: ${agent.getWalletAddress("endless")}`);

// Start listening (Webhook or Polling)
agent.start();
```

### Triggering a SuperBox Mini-Program

```typescript
// Inside your agent logic:
const action = agent.superbox.buildPaymentRequest(userUid, {
  to: agent.getWalletAddress("endless"),
  amount: "10.5",
  token: "EDS",
  chain: "endless"
});

// Send the deep link to the user
await agent.sendMessage(userUid, agent.superbox.formatActionMessage(action));
```

---

## 🧪 Testing & Verification

This framework is rigorously tested against real-world environments. The v3 test suite covers 73 assertions across 8 modules.

```bash
npm run test:full
```

**Verified Capabilities:**
- ✅ Endless Testnet/Mainnet RPC & Faucet
- ✅ Ed25519 DID Derivation & W3C Document Generation
- ✅ zkML Merkle Proof Generation & Verification
- ✅ EVM (Ethereum/Base) & Solana Address Derivation
- ✅ SuperBox Session Token Signing
- ✅ Luffa Bot API Webhook & Polling Transport

---

## 🛣 Roadmap

- [x] **Phase 1**: Core DID & Luffa Bot API Integration
- [x] **Phase 2**: Multi-Chain Wallet & Agent-to-Agent Protocol
- [x] **Phase 3**: SuperBox Mini-Programs & zkML Proofs
- [ ] **Phase 4**: Fully On-Chain DID Registry Smart Contract (Endless)
- [ ] **Phase 5**: Multi-Party Computation (MPC) for Agent Swarms
- [ ] **Phase 6**: Fully Homomorphic Encryption (FHE) for Private Agent State

---

## 🤝 Contributing

We are building the infrastructure for the next economy. If you are a system builder focused on leverage, asymmetry, and structural advantage, we want your PRs.

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

<div align="center">
  <i>Built for the Human-AI Co-Evolution.</i>
</div>
