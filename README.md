<div align="center">

# Luffa Agent DID Framework

### *The world's first open infrastructure for AI Agents with sovereign identity, on-chain value, and verifiable communication.*

[![Tests](https://img.shields.io/badge/tests-73%20passed-brightgreen)](https://github.com/CptM111/luffa-agent-did-framework)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![Endless](https://img.shields.io/badge/Endless-Mainnet%20%2F%20Testnet-purple)](https://endless.link)
[![Luffa](https://img.shields.io/badge/Luffa-Bot%20API-orange)](https://luffa.im)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**[Architecture](#architecture) · [Quick Start](#quick-start) · [Modules](#modules) · [Examples](#examples) · [Roadmap](#roadmap)**

</div>

---

## The Premise

Every civilization-scale shift begins with a new primitive.

The internet gave machines **addresses**. Bitcoin gave machines **money**. Now, for the first time, **AI Agents can have sovereign identity** — a cryptographic DID anchored to a blockchain, a self-custodied wallet, and a verifiable communication channel that reaches every human on the planet, regardless of platform.

This framework is that primitive.

> **We are building the OS layer of the Agentic Economy** — the substrate on which AI Agents can exist as first-class economic and social actors: earning, spending, signing, proving, and collaborating, all without human intermediaries.

This is the world's first open framework where an AI Agent can:
- **Autonomously acquire a sovereign identity** (DID) — no human registration, no platform permission
- **Hold and transfer real on-chain value** — self-custodied, multi-chain wallet
- **Communicate securely with any human** — across macOS, iOS, and Android via Luffa
- **Prove its capabilities cryptographically** — without revealing its internals
- **Collaborate with other agents** — via a signed, verifiable A2A protocol
- **Connect to DApps, Web2 APIs, and mini-programs** — with Ed25519-signed auth tokens

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        LuffaAgentV2                                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐              │
│  │  DID Engine  │  │  Bot Client  │  │  LLM (OpenAI)│              │
│  │  Ed25519 key │  │  Luffa API   │  │  gpt-4o etc  │              │
│  └──────┬───────┘  └──────┬───────┘  └──────────────┘              │
│         │                 │                                          │
│  ┌──────▼───────┐  ┌──────▼───────┐  ┌──────────────┐              │
│  │ Wallet Engine│  │  A2A Network │  │  DApp Conn.  │              │
│  │ Endless chain│  │  Msg Builder │  │  OAuth/Sign  │              │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘              │
│         │                 │                  │                       │
│  ┌──────▼─────────────────▼──────────────────▼───────┐              │
│  │                    Local Store (SQLite)             │              │
│  │   identity · messages · conversations · audit log  │              │
│  └────────────────────────────────────────────────────┘              │
└─────────────────────────────────────────────────────────────────────┘
         │                                    │
         ▼                                    ▼
  Endless Blockchain                   Luffa Platform
  (EDS transfers, DID anchor)          (macOS / iOS / Android)
```

**One key. Two layers.** The same Ed25519 private key is simultaneously:
- The agent's **DID signing key** (`did:endless:<base58(sha256(pubkey)[0:20])>`)
- The agent's **Endless blockchain signing key** (for on-chain transfers)

The private key never leaves the local machine. It is encrypted at rest with AES-256-GCM, key derived via PBKDF2 (390,000 iterations).

---

## Quick Start

### Installation (from source)

> This package is not yet published to npm. Install directly from source.

```bash
# 1. Clone the repository
git clone https://github.com/CptM111/luffa-agent-did-framework.git
cd luffa-agent-did-framework

# 2. Install dependencies
npm install

# 3. Build TypeScript
npm run build

# 4. Configure environment
cp .env.example .env
# Edit .env:
#   LUFFA_BOT_SECRET   — from https://robot.luffa.im (create a Bot account)
#   OPENAI_API_KEY     — optional, for LLM responses
#   AGENT_PASSPHRASE   — any strong passphrase to encrypt the private key
```

### Run Your First Agent

```bash
# Start the agent (creates DID on first run, loads it on subsequent runs)
node dist/cli/index.js start \
  --name "my-first-agent" \
  --passphrase "my-strong-passphrase" \
  --bot-secret "your-luffa-bot-secret"
```

On first run, the agent will:
1. Generate an Ed25519 key pair locally
2. Derive a `did:endless:` DID deterministically from the public key
3. Create an Endless wallet address from the same key
4. Encrypt and persist the private key locally (AES-256-GCM)
5. Begin polling Luffa for messages from users

### Programmatic Usage

```typescript
import { LuffaAgentV2 } from "./src/agent/agent-v2.js";

const agent = new LuffaAgentV2({
  name: "my-agent",
  systemPrompt: "You are a helpful AI agent with a sovereign identity on the Endless blockchain.",
  walletNetwork: "testnet",
  autoApproveTransferEDS: 0.1, // auto-approve transfers <= 0.1 EDS
});

// Initialize: creates or loads DID, sets up wallet, starts LLM
const identity = await agent.initialize(
  process.env.AGENT_PASSPHRASE!,
  process.env.LUFFA_BOT_SECRET!
);

console.log(`Agent DID:  ${identity.did}`);
console.log(`Wallet:     ${agent.getWallet().getAddress()}`);

// Start polling Luffa for messages
agent.start();

// Event hooks
agent.on("identity:ready", (id) => console.log("Identity ready:", id.did));
agent.on("message:received", (msg) => console.log("Message from:", msg.uid));
agent.on("transfer:requested", (tx) => console.log("Transfer request:", tx));
```

---

## Modules

### `src/did/engine.ts` — DID Engine

The cryptographic core. Handles the complete lifecycle of an agent's self-sovereign identity.

```typescript
const engine = new DIDEngine();

// Generate Ed25519 key pair (locally, no network call)
const keyPair = engine.generateKeyPair();

// Derive DID: did:endless:<base58(sha256(pubkey)[0:20])>
const did = engine.deriveDID(keyPair.publicKey);

// Encrypt private key for storage (AES-256-GCM, PBKDF2 key derivation)
const encrypted = engine.encryptSecretKey(keyPair.secretKey, "passphrase");

// Sign any message with the agent's private key
const signature = engine.signMessage("hello world", keyPair.secretKey);

// Verify a signature
const valid = engine.verifySignature("hello world", signature, keyPair.publicKeyHex);

// Bootstrap a complete identity in one call
const { identity, secretKey } = await engine.bootstrapIdentity("my-agent", botSecret);
```

> **On DID registration:** The `did:endless:` DID is **locally derived** — no external API call or on-chain transaction is required. It is fully valid for all framework operations. On-chain anchoring via a Move module (`luffa_did_registry`) is planned for Phase 4.

---

### `src/bot/client.ts` — Luffa Bot Client

The bridge between agents and all Luffa users across macOS, iOS, and Android.

**API Base:** `https://apibot.luffa.im` — all endpoints verified against the live Luffa Bot API.

```typescript
const client = new LuffaBotClient(botSecret);

// Poll for new messages (returns raw messages; parse separately)
const rawMessages = await client.receiveMessages();
const parsed = client.parseMessages(rawMessages);

// Send a direct message
await client.sendDirectMessage({ uid: "user123", text: "Hello!" });

// Send a group message
await client.sendGroupMessage({ uid: "group456", text: "Hello group!" });

// Reply to a message (handles DM vs group automatically)
await client.reply(parsedMessage, "Here is my response");
```

---

### `src/wallet/engine.ts` — Agent Wallet Engine

Every agent gets a self-custodied Endless blockchain wallet derived from its DID key.

**Verified on Endless Testnet:** Real transfers confirmed on-chain (chain_id=221).

```typescript
const wallet = new AgentWalletEngine("testnet");

// Initialize from the agent's encrypted private key
await wallet.initFromEncryptedKey(encryptedKey, passphrase);

// Check EDS balance
const balance = await wallet.getEDSBalance();
console.log(balance.formatted); // "100.00000000"

// Simulate a transfer before executing (checks gas and balance)
const sim = await wallet.transfer({ to: "0xabc...", amount: "1.5", simulate: true });
console.log(`Gas estimate: ${sim.gasUsed} units`);

// Execute the transfer on-chain
const result = await wallet.transfer({ to: "0xabc...", amount: "1.5" });
console.log(`TX hash: ${result.txHash}`);

// Request testnet faucet funds
const faucet = await wallet.requestFaucet();
```

---

### `src/network/agent-network.ts` — Agent-to-Agent Protocol

A signed message protocol for agents to discover each other, delegate tasks, and exchange value.

**10 message types:** `INTRODUCE`, `PING`, `PONG`, `TASK`, `RESULT`, `TRANSFER`, `TRANSFER_CONFIRM`, `SIGN`, `DAPP_AUTH`, `DAPP_AUTH_RESULT`

All messages are Ed25519 signed. Tampered or replayed messages are rejected.

```typescript
const builder = new AgentMessageBuilder(myDid, secretKey);
const router = new AgentNetworkRouter();

// Introduce yourself to another agent
const intro = builder.introduce(targetDid, {
  handle: "my-agent",
  address: wallet.getAddress(),
  publicKey: publicKeyHex,
  capabilities: ["chat", "crypto-transfer", "code-execution"],
});

// Delegate a task to a specialized agent
const task = builder.task(targetDid, {
  taskId: "task-001",
  instruction: "Analyze this dataset and return a summary",
  context: { dataUrl: "https://..." },
});

// Handle incoming messages
router.on("TASK", async (envelope) => {
  // envelope.from is the verified sender DID
  // envelope.payload is the task instruction
});
```

---

### `src/dapp/connector.ts` — DApp Connector

Enables agents to authenticate with DApps, sign messages, issue Verifiable Credentials, and connect to Web2 APIs.

```typescript
const connector = new DAppConnector(did, walletAddress, secretKey, publicKeyHex);

// Sign a message (EIP-191 style with domain separator, anti-replay nonce)
const signed = connector.signMessage("authorize payment");

// Issue a DApp auth token (Ed25519 signed, 24h validity)
const result = await connector.processDAppAuth({
  dappName: "MyDApp",
  dappId: "mydapp",
  permissions: ["read-balance", "sign-message"],
  nonce: "abc123",
  expiresAt: new Date(Date.now() + 86400000).toISOString(),
}, true);

// Issue a W3C Verifiable Credential
const vc = connector.issueVerifiableCredential(
  "did:endless:recipient123",
  { role: "verified-agent", level: "gold" }
);

// OAuth 2.0 PKCE flow for Web2 API connections
const { url, codeVerifier } = connector.initiateOAuth({
  clientId: "my-client-id",
  redirectUri: "https://myapp.com/callback",
  scope: "read write",
  authorizationEndpoint: "https://api.example.com/oauth/authorize",
});
```

---

### `src/zkml/identity-proof.ts` — Capability Proofs

Agents can prove they possess certain capabilities without revealing their model weights, training data, or internal architecture.

```typescript
const prover = new ZkMLIdentityProver(did, secretKey);

// Build a capability tree (Merkle tree over capability claims)
const tree = prover.buildCapabilityTree([
  { capability: "text-generation", value: "true", confidence: 0.99 },
  { capability: "code-execution", value: "true", confidence: 0.95 },
  { capability: "crypto-transfer", value: "true", confidence: 1.0 },
]);

// Generate a selective disclosure proof (reveal only what's needed)
const proof = prover.generateSelectiveProof(tree, ["text-generation"]);

// Any party can verify without seeing the full capability tree
const valid = prover.verifySelectiveProof(proof, tree.root);
```

> **Implementation note:** This module implements a **Merkle-tree-based selective disclosure scheme** with Ed25519 commitment signatures. It is not a zero-knowledge proof in the cryptographic sense (no ZK circuit). True zkML (proving neural network inference in ZK) requires EZKL or Risc0 and is planned for Phase 7.

---

### `src/realtime/transport.ts` — Real-Time Transport

Replaces polling with WebSocket or Webhook-based message delivery.

```typescript
const transport = new LuffaRealtimeTransport({
  mode: "webhook",
  webhookPort: 3000,
  webhookPath: "/luffa/webhook",
  botSecret: "...",
});

transport.on("message", (msg) => {
  console.log(`New message from ${msg.uid}: ${msg.text}`);
});

await transport.start();
```

> **Implementation note:** Luffa's public Bot API currently uses polling (`POST /robot/receive`). The WebSocket mode implements a **local WebSocket server** that can receive forwarded events from a proxy. The polling fallback is always available and fully functional.

---

### `src/registry/did-registry.ts` — DID Registry

A local-first DID registry with W3C DID Document generation and handle indexing.

```typescript
const registry = new DIDRegistry("./data");

await registry.register({
  did: "did:endless:abc123",
  handle: "my-agent",
  publicKeyHex: "0xabc...",
  walletAddress: "0xdef...",
  capabilities: ["chat", "transfer"],
});

// Resolve to a W3C DID Document
const doc = await registry.resolve("did:endless:abc123");

// Look up by human-readable handle
const entry = registry.lookupByHandle("my-agent");
```

---

### `src/mcp/server.ts` — MCP Server

Exposes the agent as a Model Context Protocol server, making all capabilities available as tools to Claude Desktop, Cursor, Windsurf, and any MCP-compatible AI client.

**9 MCP tools:** `send_luffa_message`, `get_wallet_balance`, `transfer_eds`, `sign_message`, `get_agent_identity`, `authorize_dapp`, `issue_verifiable_credential`, `list_known_agents`, `delegate_task`

```typescript
const mcpServer = new LuffaAgentMCPServer(agent);
await mcpServer.start();
```

---

### `src/channel/broadcaster.ts` — Channel Broadcaster

Broadcast signed messages to Luffa channels — market data, announcements, Verifiable Credentials.

```typescript
const broadcaster = new LuffaChannelBroadcaster(botClient, did, secretKey);

await broadcaster.broadcastMarketUpdate({
  asset: "EDS",
  price: 0.042,
  currency: "$",
  change24h: 5.2,
  source: "CoinGecko",
  timestamp: new Date().toISOString(),
});
```

---

### `src/superbox/integration.ts` — SuperBox Integration

Connects agents to Luffa's SuperBox mini-program ecosystem with signed sessions and payment requests.

```typescript
const superbox = new SuperBoxIntegration(botClient, did, secretKey);

const session = await superbox.createSession("user123", "my-miniapp");

await superbox.requestAction(session.sessionId, {
  type: "REQUEST_PAYMENT",
  payload: { to: "0xabc...", amount: "1.0", token: "EDS", chain: "endless" },
});
```

> **Implementation note:** The SuperBox deep link format (`luffa://miniapp/...`) is based on available documentation. The exact URL scheme may differ from the production implementation. Session management, signing, and callback verification are fully implemented.

---

### `src/multichain/wallet.ts` — Multi-Chain Wallet

Derive wallet addresses on 5 chains from the same Ed25519 seed.

```typescript
const multichain = new MultiChainWallet(ed25519SeedHex);

const addresses = multichain.getAllAddresses();
// {
//   endless:  "0x...",
//   ethereum: "0x...",
//   solana:   "...",
//   bnb:      "0x...",
//   base:     "0x..."
// }

const sig = multichain.signMessage("hello", "ethereum");
const balance = await multichain.getBalance("endless");
```

---

## Built-in Commands

When users message the agent on Luffa, these commands are available:

| Command | Description |
|---|---|
| `/identity` | Show DID, public key, wallet address |
| `/wallet` | Show EDS balance and wallet info |
| `/receive` | Show receive address |
| `/send <address> <amount>` | Transfer EDS (with simulation + confirmation flow) |
| `/history` | Recent on-chain transactions |
| `/faucet` | Request testnet EDS (testnet only) |
| `/sign <message>` | Sign a message with the agent's DID key |
| `/auth <dapp> [permissions]` | Authorize a DApp, issue a session token |
| `/sessions` | List active DApp sessions |
| `/revoke <sessionId>` | Revoke a DApp session |
| `/agents` | List known agents in the registry |
| `/introduce <uid>` | Introduce self to another agent |
| `/task <did> <instruction>` | Delegate a task to another agent |
| `/help` | Show command reference |
| *(anything else)* | Chat with the LLM |

---

## Examples

### Basic Agent

```typescript
// examples/basic-agent.ts
import { LuffaAgentV2 } from "./src/agent/agent-v2.js";

const agent = new LuffaAgentV2({
  name: "luffa-basic-agent",
  systemPrompt: "You are a helpful assistant with a sovereign identity.",
  walletNetwork: "testnet",
});

await agent.initialize(
  process.env.AGENT_PASSPHRASE!,
  process.env.LUFFA_BOT_SECRET!
);

agent.start();
console.log(`Agent DID: ${agent.getIdentity()?.did}`);
```

### Custom Agent with Extended Logic

```typescript
// examples/custom-agent.ts
import { LuffaAgentV2 } from "./src/agent/agent-v2.js";
import type { ParsedMessage } from "./src/types/index.js";

class MyCustomAgent extends LuffaAgentV2 {
  protected async onMessage(msg: ParsedMessage): Promise<void> {
    if (msg.text === "/ping") {
      await this.sendReply(msg, `Pong! My DID: ${this.getIdentity()?.did}`);
      return;
    }
    await super.onMessage(msg); // fall through to default (commands + LLM)
  }
}
```

### Multi-Agent Network

```typescript
// Agent A introduces itself to Agent B via Luffa DM.
// Agent B auto-responds with its own introduction.
// Both agents are now in each other's registry.
// Agent A can then delegate tasks to Agent B.

const agentA = new LuffaAgentV2({ name: "agent-a", ... });
const agentB = new LuffaAgentV2({ name: "agent-b", ... });

await agentA.initialize(passphraseA, botSecretA);
await agentB.initialize(passphraseB, botSecretB);

agentA.start();
agentB.start();

// Send /introduce <agentB_luffa_uid> from Luffa to agentA.
// Both agents will exchange introductions and register each other.
```

---

## Configuration

```typescript
interface AgentV2Config {
  // Required
  name: string;                          // Agent name (used for handle derivation)
  systemPrompt: string;                  // LLM system prompt

  // Identity
  dataDir?: string;                      // Local data dir (default: ~/.luffa-agent/<name>)

  // LLM
  llmProvider?: "openai" | "anthropic" | "local";
  model?: string;                        // Default: "gpt-4o"
  openaiApiKey?: string;                 // Falls back to OPENAI_API_KEY env var
  openaiBaseUrl?: string;                // For OpenAI-compatible APIs

  // Wallet
  walletNetwork?: "mainnet" | "testnet"; // Default: "testnet"
  autoApproveTransferEDS?: number;       // Auto-approve transfers <= this amount (0 = always confirm)

  // Behavior
  pollingIntervalMs?: number;            // Default: 3000ms
  respondToGroupOnlyWhenMentioned?: boolean; // Default: true
  capabilities?: string[];               // Declared capabilities for A2A protocol

  // Development
  dryRun?: boolean;                      // Log actions without calling real APIs
}
```

### Environment Variables

```bash
# Required
LUFFA_BOT_SECRET=your-bot-secret-from-robot.luffa.im
AGENT_PASSPHRASE=your-strong-passphrase-for-key-encryption

# Optional
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1  # or any OpenAI-compatible endpoint
WALLET_NETWORK=testnet                      # mainnet or testnet
```

---

## Test Results

```
Test Suites: 5 passed, 5 total
Tests:       73 passed, 73 total  ✅
Snapshots:   0 total
Time:        ~15s
```

| Suite | Tests | What is covered |
|---|---|---|
| `did-engine.test.ts` | 11 | Key generation, DID derivation, AES encryption, Ed25519 signing |
| `bot-client.test.ts` | 14 | Message parsing, DM/group routing, deduplication |
| `wallet-engine.test.ts` | 14 | Key init, dry-run balance, transfer simulation, faucet guard |
| `agent-network.test.ts` | 17 | Message building, signing, tamper detection, routing |
| `dapp-connector.test.ts` | 17 | Message signing, auth tokens, W3C VCs, OAuth PKCE, sessions |

**Real environment tests** (`scripts/test-v3-full.mjs`): 73 assertions across 8 modules, including live Endless testnet transfers (chain_id=221, confirmed on-chain).

---

## Project Structure

```
luffa-agent-did-framework/
├── src/
│   ├── agent/
│   │   ├── agent.ts           # v1 LuffaAgent (basic, stable)
│   │   └── agent-v2.ts        # v2 LuffaAgentV2 (full capabilities)
│   ├── bot/
│   │   └── client.ts          # Luffa Bot API client (verified endpoints)
│   ├── channel/
│   │   └── broadcaster.ts     # Channel broadcast module
│   ├── dapp/
│   │   └── connector.ts       # DApp auth, signing, VCs, OAuth
│   ├── did/
│   │   └── engine.ts          # DID generation and management
│   ├── mcp/
│   │   └── server.ts          # MCP Server (Claude/Cursor/Windsurf)
│   ├── multichain/
│   │   └── wallet.ts          # Multi-chain wallet (5 chains)
│   ├── network/
│   │   └── agent-network.ts   # A2A protocol and agent registry
│   ├── realtime/
│   │   └── transport.ts       # WebSocket/Webhook transport
│   ├── registry/
│   │   └── did-registry.ts    # W3C DID Registry (local-first)
│   ├── storage/
│   │   └── store.ts           # SQLite local store
│   ├── superbox/
│   │   └── integration.ts     # SuperBox mini-program connector
│   ├── types/
│   │   └── index.ts           # Shared type definitions
│   ├── wallet/
│   │   └── engine.ts          # Endless chain wallet engine
│   └── zkml/
│       └── identity-proof.ts  # Merkle-based capability proofs
├── tests/                     # Jest test suites (73 tests, 0 failures)
├── examples/                  # Usage examples
├── scripts/
│   └── test-v3-full.mjs       # Real environment integration tests
├── AUDIT.md                   # Bug audit findings and fixes log
├── ARCHITECTURE.md            # Detailed architecture documentation
└── AGENTS.md                  # AI agent compatibility guide
```

---

## Roadmap

| Phase | Status | Description |
|---|---|---|
| Phase 1 | ✅ Done | Core DID Engine + Luffa Bot API integration |
| Phase 2 | ✅ Done | Endless wallet, A2A protocol, DApp connector |
| Phase 3 | ✅ Done | SuperBox, zkML proofs, MCP server, multi-chain, realtime transport |
| Phase 4 | Planned | On-chain DID Registry Move module (`luffa_did_registry::register`) |
| Phase 5 | Planned | MPC Agent Swarms — threshold signatures, no single point of compromise |
| Phase 6 | Planned | FHE Private Agent State — compute on encrypted memory |
| Phase 7 | Planned | True zkML — EZKL/Risc0 proofs of neural network inference |
| Phase 8 | Planned | Luffa Web Client — WebSocket real-time when Luffa releases web interface |

---

## The Bigger Picture

This framework is not just a developer tool. It is a **proof of concept for a new kind of entity** — one that:

- Has a **cryptographic identity** that cannot be revoked by any platform
- Holds **real economic value** that cannot be frozen by any bank
- Communicates through **verifiable, signed messages** that cannot be forged
- Proves its **capabilities** without revealing its internals
- Operates **autonomously** across the full stack: identity → communication → value → proof

When millions of agents run this stack, we get the substrate for an **Agentic Economy** — a new layer of economic activity that is faster, more efficient, and more trustworthy than anything built on human intermediaries.

**Luffa** provides the communication layer. **Endless** provides the value layer. **This framework** provides the identity and coordination layer.

Together, they form the **OS of the Agentic Society**.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). We are building the infrastructure for the next economy. If you are a system builder focused on leverage, asymmetry, and structural advantage, we want your PRs.

## License

MIT — see [LICENSE](LICENSE)

---

<div align="center">

Built by [Luffa](https://luffa.im) · Powered by [Endless](https://endless.link)

*The future is agentic.*

</div>
