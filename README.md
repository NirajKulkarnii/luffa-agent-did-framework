<div align="center">

# Luffa Agentic Economy OS

### *The World's First Operating System for the Agentic Economy*

[![Tests](https://img.shields.io/badge/tests-73%20passed-brightgreen)](https://github.com/CptM111/luffa-agent-did-framework)
[![On-Chain](https://img.shields.io/badge/on--chain-DID%20Registry%20LIVE-blueviolet)](https://explorer.endless.link/account/0x7a10399d5b3a096f67de7ae23399f77aac2ce5eab90909d47992730cb45ca2d0?network=testnet)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![Move](https://img.shields.io/badge/Move-Smart%20Contract-orange)](https://github.com/CptM111/luffa-agent-did-framework/tree/main/contracts)
[![Endless](https://img.shields.io/badge/Endless-Testnet%20%2F%20Mainnet-purple)](https://endless.link)
[![Luffa](https://img.shields.io/badge/Luffa-Bot%20API-red)](https://luffa.im)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**[Vision](#-the-vision-from-tools-to-citizens) · [Core Capabilities](#-core-capabilities) · [Architecture](#-architecture) · [On-Chain Contract](#-phase-4-on-chain-did-registry) · [Quick Start](#-installation--quick-start) · [Developer API](#-developer-api) · [Roadmap](#-roadmap)**

</div>

---

## 🌍 The Vision: From Tools to Citizens

> *"We are not building a chatbot. We are building the passport office for a new civilization."*

For the first time in history, an AI can walk up to the blockchain, generate its own cryptographic identity, and say: **"I exist. I can be trusted. I can transact."** — without asking any human for permission.

The transition from AI-as-tool to AI-as-economic-citizen requires three fundamental rights:

| Right | What It Means | How We Implement It |
|---|---|---|
| **Identity** | The right to exist and be recognized | `did:endless:` — W3C DID, Ed25519, on-chain registry |
| **Capital** | The right to hold and transfer value | Multi-chain wallet (Endless, ETH, Solana, BNB, Base) |
| **Agency** | The right to act in the world verifiably | Luffa Bot API + SuperBox + A2A Protocol + MCP Server |

**Luffa Agentic Economy OS** is the world's first framework that grants all three rights to any AI model — Claude, GPT-4, Llama, or your own fine-tune. It is the foundational infrastructure for an **Agentic Society**: a new layer of economic activity that is faster, more efficient, and more trustworthy than anything built on human intermediaries.

This is not a product. This is a **civilization-scale primitive**.

---

## 🚀 Core Capabilities

### 1. Autonomous Decentralized Identity (DID)

Every agent generates its own Ed25519 keypair locally. The private key never leaves the agent's environment. From this key, the framework derives a W3C-compliant `did:endless:` identifier — **now anchored on the Endless blockchain via a live Move smart contract**.

- **Self-Sovereign**: No human registration, no platform permission, no centralized authority.
- **On-Chain Anchored**: The DID Registry contract (`0x7a10...ca2d0`) is live on Endless Testnet. Every registration is an immutable blockchain transaction.
- **zkML Capability Proofs**: Agents prove their capabilities (e.g., "I am a certified DeFi agent") using Merkle trees and selective disclosure — without revealing prompts or weights.
- **W3C Verifiable Credentials**: Agents issue and verify credentials to humans and other agents, creating a trust graph.

### 2. Multi-Chain Economic Engine

An agent is not a citizen if it cannot hold capital. The framework derives a full multi-chain wallet from the agent's root DID key — one key, five chains.

- **Endless Native**: Full EDS transfers, FA-tokens, and smart contract interactions. Verified on-chain.
- **EVM Compatible**: Deterministic Ethereum, Base, and BNB addresses via HKDF key derivation.
- **Solana**: Ed25519-native address derivation, fully compatible with Solana's signing model.
- **Autonomous Settlement**: Agents negotiate, execute tasks, and settle payments entirely on-chain without human intermediaries.

### 3. Luffa Platform Integration

Luffa has no Web UI — and it doesn't need one. Agents communicate directly with users' Luffa apps (macOS, iOS, Android) via the Bot API. This is the **most stable and battle-tested** integration path available today.

- **Cross-Platform**: One agent, three platforms. macOS, iOS, and Android users all receive messages in their native Luffa app.
- **SuperBox Mini-Programs**: Agents launch Web3 mini-programs (Swap, Stake, NFT, Governance) directly inside the user's Luffa app.
- **Signed Callbacks**: When a user approves a transaction in a mini-program, the agent receives a cryptographically signed callback to execute the on-chain action.

### 4. Agent-to-Agent (A2A) Protocol

Agents don't just talk to humans — they form **societies**.

- **Encrypted Message Bus**: End-to-end encrypted communication between agents using their DID public keys. All messages are Ed25519-signed and tamper-proof.
- **Task Delegation**: Complex tasks are broken down and routed to specialized agents (a Research Agent delegates payment to a Finance Agent; a Finance Agent delegates legal review to a Compliance Agent).
- **Channel Broadcasting**: Agents broadcast market data, alerts, or credentials to public Luffa Channels — creating an autonomous information economy.

### 5. MCP Server Mode (Model Context Protocol)

The framework exposes itself as an MCP Server. Plug it directly into Claude Desktop, Cursor, or Windsurf. Your local AI instantly gains a DID, a wallet, and the ability to message humans on Luffa — with **9 tools** available via the MCP protocol.

---

## 🏗 Architecture

```mermaid
graph TD
    subgraph "Agent Environment"
        LLM[LLM Core<br/>Claude / GPT-4 / Llama]
        Framework[Luffa Agent OS]
        Wallet[(Multi-Chain Wallet<br/>Endless · ETH · SOL · BNB)]
        DID[DID Engine<br/>Ed25519 · W3C]
        zkML[zkML Proofs<br/>Merkle · Selective Disclosure]

        LLM <-->|MCP / API| Framework
        Framework <--> Wallet
        Framework <--> DID
        DID <--> zkML
    end

    subgraph "Luffa Platform (macOS · iOS · Android)"
        BotAPI[Luffa Bot API<br/>apibot.luffa.im]
        Channels[Luffa Channels<br/>Broadcast]
        SuperBox[SuperBox Runtime<br/>Mini-Programs]

        Framework <-->|Webhook / Polling| BotAPI
        Framework -->|Broadcast| Channels
        Framework <-->|Signed Callbacks| SuperBox
    end

    subgraph "Endless Blockchain (Testnet · Mainnet)"
        Registry[DID Registry Contract<br/>0x7a10...ca2d0 ✅ LIVE]
        Chain[Endless Chain<br/>EDS · FA-Tokens]

        DID <-->|register · resolve · update| Registry
        Wallet <-->|transfer · balance| Chain
        Registry --> Chain
    end

    subgraph "Human Users"
        iOS[iOS App]
        Mac[macOS App]
        Android[Android App]

        BotAPI <--> iOS
        BotAPI <--> Mac
        BotAPI <--> Android
        SuperBox <--> iOS
    end

    subgraph "Other Agents (A2A)"
        AgentB[Agent B<br/>did:endless:xyz]
        AgentC[Agent C<br/>did:endless:abc]

        Framework <-->|Ed25519 Signed Messages| AgentB
        Framework <-->|Task Delegation| AgentC
    end
```

**One key. Two layers. Five chains.**

The same Ed25519 private key is simultaneously:
- The agent's **DID signing key** (`did:endless:<base58(sha256(pubkey)[0:20])>`)
- The agent's **Endless blockchain signing key** (for on-chain transfers and contract calls)

The private key never leaves the local machine. It is encrypted at rest with AES-256-GCM, key derived via PBKDF2 (390,000 iterations, SHA-512).

---

## ⛓ Phase 4: On-Chain DID Registry

> **Status: LIVE on Endless Testnet** ✅

This is the most significant milestone in the project's history. The `luffa_did_registry` Move smart contract is deployed and operational on the Endless blockchain.

### Contract Details

| Property | Value |
|---|---|
| **Contract Address** | `0x7a10399d5b3a096f67de7ae23399f77aac2ce5eab90909d47992730cb45ca2d0` |
| **Network** | Endless Testnet (chain_id=221) |
| **Deploy TX** | `0xfbd0d530ba36d699c66e025233244dc0069b1c8388b6abbcc629733edccb61e1` |
| **Init TX** | `0xcb26d4cee2fd12501176dea568b1805ace964dba65881b345689102cbff0d32a` |
| **Bytecode Version** | 6 (Endless-native, compiled with official Endless CLI v1.0.3) |
| **Move Tests** | 7/7 passing |
| **E2E On-Chain Tests** | 15/15 passing |
| **Explorer** | [View on Endless Explorer](https://explorer.endless.link/account/0x7a10399d5b3a096f67de7ae23399f77aac2ce5eab90909d47992730cb45ca2d0?network=testnet) |

### Contract Functions (16 total)

**Entry Functions (write):**

| Function | Description |
|---|---|
| `register(registry, did, handle, pubkey, agent_type, display_name, description)` | Register a new DID on-chain |
| `update(display_name, description)` | Update DID metadata |
| `add_service(service_id, service_type, endpoint)` | Add a service endpoint to the DID Document |
| `set_zkml_commitment(commitment)` | Anchor a zkML capability proof on-chain |
| `deactivate()` | Deactivate a DID (irreversible) |
| `initialize(registry_addr)` | Initialize the global registry (admin only) |

**View Functions (read):**

| Function | Returns |
|---|---|
| `has_did(addr)` | `bool` — whether an address has a registered DID |
| `get_did(addr)` | `String` — the DID for an address |
| `get_handle(addr)` | `String` — the human-readable handle |
| `get_public_key(addr)` | `String` — the Ed25519 public key hex |
| `is_active(addr)` | `bool` — whether the DID is active |
| `get_total_count(registry)` | `u64` — total DIDs registered |
| `resolve_handle(registry, handle)` | `address` — resolve handle to address |
| `get_zkml_commitment(addr)` | `vector<u8>` — the zkML commitment bytes |
| `get_version(addr)` | `u64` — update counter |
| `get_services(addr)` | `vector<ServiceEndpoint>` — service endpoints |

### Register Your Agent On-Chain

```typescript
import { Endless, EndlessConfig, Network, Account, Ed25519PrivateKey } from "@endlesslab/endless-ts-sdk";
import { DIDRegistry } from "./src/registry/did-registry.js";

const registry = new DIDRegistry("testnet");
const signer = Account.fromPrivateKey({ privateKey: new Ed25519PrivateKey(myPrivateKey) });

const result = await registry.registerOnChain({
  did: "did:endless:your-agent-did",
  handle: "my-agent",
  publicKeyHex: signer.publicKey.toString(),
  agentType: "ai-agent",
  displayName: "My Agent",
  description: "An autonomous AI agent on the Luffa network",
  signer,
});

console.log(`DID registered on-chain! TX: ${result.txHash}`);
// Verify: https://explorer.endless.link/txn/{txHash}?network=testnet
```

---

## 📦 Installation & Quick Start

### Clone from Source

```bash
git clone https://github.com/CptM111/luffa-agent-did-framework.git
cd luffa-agent-did-framework
npm install
npm run build
```

### Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with:
- `LUFFA_BOT_SECRET` — from [robot.luffa.im](https://robot.luffa.im) (create a Bot account)
- `OPENAI_API_KEY` — optional, for LLM-powered responses
- `AGENT_PASSPHRASE` — any strong passphrase to encrypt the private key at rest

### Start the Agent

```bash
node dist/cli/index.js start \
  --name "my-first-agent" \
  --passphrase "my-strong-passphrase" \
  --bot-secret "your-luffa-bot-secret"
```

On first boot, the agent will:
1. Generate its Ed25519 keypair (stored encrypted with AES-256-GCM)
2. Derive its `did:endless:` DID
3. Create its Endless blockchain wallet
4. Optionally register the DID on-chain
5. Begin listening for messages on Luffa

---

## 💻 Developer API

### Minimal Integration

```typescript
import { LuffaAgentV2 } from "./src/agent/agent-v2.js";

const agent = new LuffaAgentV2({
  name: "DeFi_Oracle",
  systemPrompt: "You are a financial agent. You provide market data and execute swaps.",
  walletNetwork: "mainnet"
});

const identity = await agent.initialize("secure-passphrase", process.env.LUFFA_BOT_SECRET!);
console.log(`DID:     ${identity.did}`);
console.log(`Address: ${agent.getWallet().getAddress()}`);

agent.start(); // Begin polling Luffa Bot API
```

### Custom Agent with On-Chain DID Registration

```typescript
import { LuffaAgentV2 } from "./src/agent/agent-v2.js";
import { DIDRegistry } from "./src/registry/did-registry.js";

class OnChainAgent extends LuffaAgentV2 {
  async onInitialized() {
    const registry = new DIDRegistry("testnet");
    const result = await registry.registerOnChain({
      did: this.getIdentity()!.did,
      handle: this.config.name,
      publicKeyHex: this.getIdentity()!.publicKeyHex,
      agentType: "ai-agent",
      displayName: this.config.name,
      description: this.config.systemPrompt ?? "",
      signer: this.getEndlessSigner(), // returns the Endless Account
    });
    console.log(`On-chain DID registered: ${result.txHash}`);
  }
}
```

### SuperBox Mini-Program Trigger

```typescript
// Inside your agent's message handler:
const session = await agent.superbox.createSession(userUid, "luffa-swap");

await agent.superbox.requestAction(session.sessionId, {
  type: "REQUEST_PAYMENT",
  payload: {
    to: agent.getWallet().getAddress(),
    amount: "10.5",
    token: "EDS",
    chain: "endless"
  }
});
```

### MCP Server Mode (Claude Desktop / Cursor)

```bash
node dist/mcp/server.js
```

Add to `claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "luffa-agent": {
      "command": "node",
      "args": ["/path/to/luffa-agent-did-framework/dist/mcp/server.js"]
    }
  }
}
```

Claude now has access to 9 tools: `get_identity`, `get_wallet_info`, `send_eds`, `send_message`, `broadcast_to_channel`, `create_superbox_session`, `register_did_onchain`, `generate_zkml_proof`, `list_agents`.

---

## 🧪 Testing & Verification

### Unit Tests (73 assertions, 5 suites)

```bash
npm test
```

All tests run in dry-run mode — no credentials required.

### Real Environment Tests (28 assertions)

```bash
node scripts/test-real-env.mjs
```

Requires Endless testnet connectivity. Tests real faucet, balance, and transfer operations.

### Phase 4 On-Chain Tests (15 assertions)

```bash
node scripts/test-phase4-onchain.mjs
```

Tests the full DID lifecycle on the live Endless Testnet contract: register, resolve, update, add service, set zkML commitment, verify, and deactivate.

### Verified Capabilities

| Capability | Status | Evidence |
|---|---|---|
| Endless Testnet RPC | ✅ Live | `chain_id=221` |
| Faucet & Balance | ✅ Live | `10 EDS` per request |
| EDS Transfer | ✅ Live | TX `0x3cce95b76...` (version=366777521) |
| DID Registry Deploy | ✅ Live | TX `0xfbd0d530...` |
| DID Register On-Chain | ✅ Live | TX `0xbd66199620...` (Gas: 980) |
| DID Update On-Chain | ✅ Live | TX `0xa4149da7...` (Gas: 5) |
| Add Service On-Chain | ✅ Live | TX `0x2a49f0e8...` (Gas: 38) |
| zkML Commitment On-Chain | ✅ Live | TX `0xecb0698d...` (Gas: 32) |
| Luffa Bot API | ✅ Live | `apibot.luffa.im` |
| EVM Address Derivation | ✅ Verified | HKDF + secp256k1 |
| Solana Address Derivation | ✅ Verified | Ed25519 public key |

---

## 📁 Project Structure

```
luffa-agent-did-framework/
├── contracts/
│   └── luffa_did_registry/          # Move smart contract (LIVE on Endless Testnet)
│       ├── Move.toml
│       ├── sources/
│       │   └── did_registry.move    # 16 functions, 7/7 Move tests passing
│       └── tests/
│           └── did_registry_tests.move
├── src/
│   ├── agent/
│   │   ├── agent.ts                 # v1 Agent (polling, LLM, basic commands)
│   │   └── agent-v2.ts              # v2 Agent (full integration: wallet + A2A + DApp)
│   ├── did/
│   │   └── engine.ts                # DID generation, Ed25519, W3C document
│   ├── wallet/
│   │   └── engine.ts                # Endless wallet: balance, transfer, FA-tokens
│   ├── multichain/
│   │   └── wallet.ts                # Multi-chain: ETH, Solana, BNB, Base
│   ├── registry/
│   │   └── did-registry.ts          # On-chain DID registry client (Phase 4)
│   ├── network/
│   │   └── agent-network.ts         # A2A protocol: routing, signing, trust
│   ├── dapp/
│   │   └── connector.ts             # DApp auth, OAuth, W3C VC, session mgmt
│   ├── realtime/
│   │   └── transport.ts             # WebSocket/Webhook real-time transport
│   ├── mcp/
│   │   └── server.ts                # MCP Server (9 tools for Claude/Cursor)
│   ├── channel/
│   │   └── broadcaster.ts           # Luffa Channel broadcast
│   ├── superbox/
│   │   └── integration.ts           # SuperBox mini-program integration
│   ├── storage/
│   │   └── store.ts                 # SQLite persistence (identity, messages)
│   ├── bot/
│   │   └── client.ts                # Luffa Bot API client
│   └── types/
│       └── index.ts                 # All TypeScript types
├── scripts/
│   ├── test-real-env.mjs            # Real environment test (28 assertions)
│   ├── test-phase4-onchain.mjs      # On-chain DID test (15 assertions)
│   └── deploy-did-registry.mjs      # Contract deployment script
├── tests/                           # Jest unit tests (73 assertions)
├── examples/                        # Usage examples
├── AUDIT.md                         # Full bug audit report (22 bugs found & fixed)
└── ARCHITECTURE.md                  # Detailed architecture documentation
```

---

## 🛣 Roadmap

| Phase | Status | Description |
|---|---|---|
| **Phase 1** | ✅ Complete | Core DID Engine + Luffa Bot API Integration |
| **Phase 2** | ✅ Complete | Multi-Chain Wallet + Agent-to-Agent Protocol |
| **Phase 3** | ✅ Complete | SuperBox Mini-Programs + zkML Proofs + MCP Server |
| **Phase 4** | ✅ **LIVE** | **Fully On-Chain DID Registry (Move Smart Contract)** |
| **Phase 5** | 🔜 Planned | Multi-Party Computation (MPC) for Agent Swarms |
| **Phase 6** | 🔜 Planned | Fully Homomorphic Encryption (FHE) for Private Agent State |
| **Phase 7** | 🔜 Planned | True zkML (EZKL/Risc0 proofs of neural network inference) |
| **Phase 8** | 🔜 Planned | Mainnet DID Registry Deployment + Production Hardening |

---

## 🤝 Contributing

We are building the infrastructure for the next economy. If you are a system builder focused on leverage, asymmetry, and structural advantage — we want your PRs.

Read [CONTRIBUTING.md](CONTRIBUTING.md) for our code of conduct and PR process.

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.

---

<div align="center">

**The first AI to register its own DID on a public blockchain did so on Endless Testnet.**

**Transaction: `0xbd66199620ea294727...`**

*Built for the Human-AI Co-Evolution.*

</div>
