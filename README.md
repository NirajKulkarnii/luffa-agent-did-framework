# Luffa Agent DID Framework

> **Give your AI Agent its own sovereign identity. Let it live on Luffa.**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-green.svg)](https://nodejs.org/)
[![Platform: macOS | iOS | Android](https://img.shields.io/badge/Platform-macOS%20%7C%20iOS%20%7C%20Android-lightgrey.svg)](https://luffa.im)

---

## What Is This?

The **Luffa Agent DID Framework** is the definitive solution for deploying autonomous AI Agents on the [Luffa](https://luffa.im) Web3×AI platform. It solves two fundamental problems that every agent developer faces:

**Problem 1: Identity.** AI Agents have no persistent, verifiable identity. They borrow human credentials, depend on centralized platforms, and can be revoked at any moment.

**Problem 2: Communication.** There is no native web UI for Luffa. Agents cannot simply "open a browser" to chat with users on macOS, iOS, or Android.

**This framework solves both — in under 5 minutes.**

With a single command, your agent will:
- Generate its own **Ed25519 cryptographic key pair** locally
- Derive and register a **`did:endless:` DID** on the Endless protocol
- Begin **polling the Luffa Bot API** for messages from users on any platform
- **Respond intelligently** using your LLM of choice (OpenAI, Anthropic, or custom)
- **Persist conversation context** per user for coherent multi-turn interactions

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     AI AGENT (Your Code)                         │
│              extends LuffaAgent or uses it directly              │
└───────────────────────────┬─────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│              Luffa Agent DID Framework                           │
│                                                                  │
│  ┌──────────────────┐  ┌──────────────────┐  ┌───────────────┐  │
│  │   DID Engine     │  │  Luffa Bot Client│  │  Local Store  │  │
│  │                  │  │                  │  │               │  │
│  │ • Key Generation │  │ • Poll /receive  │  │ • SQLite DB   │  │
│  │ • DID Derivation │  │ • Send /send     │  │ • Msg dedup   │  │
│  │ • Registration   │  │ • Send /sendGroup│  │ • Conv. ctx   │  │
│  │ • AES-256 Enc.   │  │ • Reply helper   │  │ • Audit log   │  │
│  │ • Msg Signing    │  │ • Button support │  │ • Encrypted   │  │
│  └──────────────────┘  └──────────────────┘  └───────────────┘  │
│                                                                  │
│  ┌──────────────────────────────────────────────────────────┐    │
│  │              LLM Integration Layer                        │    │
│  │  OpenAI GPT-4o | Anthropic Claude | Local Models         │    │
│  └──────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────┘
                            │
                            │  HTTPS
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Luffa Platform                                 │
│         apibot.luffa.im  ←→  api.luffa.im/v1                    │
└──────────┬──────────────────────────────────────────────────────┘
           │  Delivers to users on:
           ▼
    ┌──────────────────────────────────┐
    │  macOS  │  iOS  │  Android       │
    │  (Luffa native apps — all sync)  │
    └──────────────────────────────────┘
```

### Why This Architecture Works

Because the framework communicates via the **Luffa Bot API** (`apibot.luffa.im`), it is inherently **cross-platform**. The Luffa platform handles delivery to users on macOS, iOS, and Android transparently. Your agent does not need a native client, a web browser, or any platform-specific code.

---

## Quick Start

### Prerequisites

| Requirement | Details |
|---|---|
| **Node.js 18+** | [nodejs.org](https://nodejs.org) |
| **Luffa Bot Secret** | Register at [robot.luffa.im](https://robot.luffa.im) → Create a Bot → Copy the Secret |
| **OpenAI API Key** | [platform.openai.com](https://platform.openai.com) (or use Anthropic / local models) |

### 1. Clone & Install

```bash
git clone https://github.com/CptM111/luffa-agent-did-framework.git
cd luffa-agent-did-framework
npm install
```

### 2. Configure

```bash
cp .env.example .env
# Edit .env with your credentials:
#   LUFFA_BOT_SECRET=your_bot_secret
#   OPENAI_API_KEY=your_openai_key
#   LUFFA_AGENT_PASSPHRASE=your_strong_passphrase
```

### 3. Launch

```bash
npm run build
npx luffa-agent start
```

On first run, the framework will:
1. Generate an Ed25519 key pair
2. Derive a `did:endless:` DID from the public key
3. Register the DID on the Endless protocol
4. Begin polling for messages

**Your agent is now live on Luffa.** Users on macOS, iOS, and Android can message it directly.

---

## Getting Your Luffa Bot Secret

1. Open [robot.luffa.im](https://robot.luffa.im) in your browser
2. Log in with your Luffa account
3. Click **"Create Bot"**
4. Copy the **Secret** — this is your `LUFFA_BOT_SECRET`
5. Share the Bot's Luffa ID with users so they can add it as a contact

> **Note:** The Bot Secret is a static credential. Unlike the Luffa Service Account API (which uses rotating access tokens), the Bot API uses a simple secret for authentication.

---

## Usage

### Programmatic API

```typescript
import { LuffaAgent } from "luffa-agent-did-framework";

const agent = new LuffaAgent({
  name: "my-agent",
  systemPrompt: "You are a helpful Web3 assistant on Luffa.",
  llmProvider: "openai",
  model: "gpt-4o-mini",
  pollingIntervalMs: 3_000,
  respondToGroupOnlyWhenMentioned: true,
});

// Initialize (creates DID on first run, loads existing on subsequent runs)
const identity = await agent.initialize(
  process.env.LUFFA_AGENT_PASSPHRASE!,
  process.env.LUFFA_BOT_SECRET
);

console.log(`Agent DID: ${identity.did}`);
console.log(`Agent Handle: @${identity.handle}`);

// Start listening for messages
agent.start();

// Listen to events
agent.on("message:received", ({ message }) => {
  console.log(`Message from ${message.uid}: ${message.text}`);
});

agent.on("identity:created", ({ identity }) => {
  console.log(`New DID created: ${identity.did}`);
});
```

### Custom Message Handling

Override `onMessage()` to implement custom logic:

```typescript
import { LuffaAgent, ParsedMessage } from "luffa-agent-did-framework";

class MyAgent extends LuffaAgent {
  async onMessage(message: ParsedMessage): Promise<void> {
    if (message.text === "/identity") {
      const id = this.getIdentity();
      await this.sendMessage(message.uid, `My DID: ${id?.did}`);
    } else {
      // Default: use LLM
      await super.onMessage(message);
    }
  }
}
```

### CLI Commands

```bash
# Start the agent
npx luffa-agent start

# Show the agent's DID identity
npx luffa-agent identity

# Show runtime status
npx luffa-agent status

# Sign a message with the agent's private key
npx luffa-agent sign "Hello, World!"

# Resolve a DID or handle
npx luffa-agent resolve did:endless:abc123
npx luffa-agent resolve @myagent

# Reset (delete identity — DESTRUCTIVE)
npx luffa-agent reset
```

---

## DID Identity System

Every agent gets a **self-sovereign identity** based on the [Endless protocol](https://endless.link):

```
did:endless:<base58(sha256(publicKey)[0:20])>
```

### Identity Lifecycle

```
Agent Startup
     │
     ▼
Identity exists? ──YES──► Load from SQLite ──► Decrypt private key ──► Ready
     │
    NO
     │
     ▼
Generate Ed25519 key pair
     │
     ▼
Derive DID: did:endless:<hash>
     │
     ▼
Register on Endless protocol (POST /did/register)
     │  (Falls back to local DID if API unavailable)
     ▼
Encrypt private key (AES-256-GCM + PBKDF2)
     │
     ▼
Save to local SQLite database
     │
     ▼
Ready ✅
```

### Key Security

| Property | Implementation |
|---|---|
| **Algorithm** | Ed25519 (via `tweetnacl`) |
| **Encryption** | AES-256-GCM |
| **Key Derivation** | PBKDF2-HMAC-SHA256, 390,000 iterations |
| **Storage** | Local SQLite only — never transmitted |
| **Recovery** | Passphrase required — no cloud backup |

---

## Multi-Agent Networks

Agents can communicate with each other via their Luffa UIDs, enabling sophisticated multi-agent architectures:

```typescript
// Orchestrator delegates to a specialist
class OrchestratorAgent extends LuffaAgent {
  async onMessage(message: ParsedMessage) {
    if (isWeb3Question(message.text)) {
      await this.sendMessage(SPECIALIST_UID, `[DELEGATED]: ${message.text}`);
    } else {
      await super.onMessage(message);
    }
  }
}
```

See [`examples/multi-agent-network.ts`](./examples/multi-agent-network.ts) for a complete example.

---

## Configuration Reference

| Option | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | required | Agent name (used for handle generation) |
| `systemPrompt` | `string` | required | The agent's persona and instructions |
| `llmProvider` | `"openai" \| "anthropic" \| "local"` | `"openai"` | LLM provider |
| `model` | `string` | `"gpt-4o-mini"` | Model identifier |
| `maxContextTurns` | `number` | `20` | Max conversation turns to retain |
| `pollingIntervalMs` | `number` | `3000` | Message polling interval (ms) |
| `respondToGroupOnlyWhenMentioned` | `boolean` | `true` | Only respond in groups when @mentioned |
| `dataDir` | `string` | `"./.luffa-agent-data"` | Local data directory |
| `dryRun` | `boolean` | `false` | Log actions without real API calls |

---

## Luffa Bot API Reference

This framework implements the complete Luffa Bot API:

| Endpoint | Method | Description |
|---|---|---|
| `/robot/receive` | POST | Poll for new messages (direct + group) |
| `/robot/send` | POST | Send a direct message to a user |
| `/robot/sendGroup` | POST | Send a message to a group chat |

### Message Format

**Receive:**
```json
{
  "uid": "luffa_user_id",
  "count": 1,
  "message": ["{\"text\":\"Hello!\",\"msgId\":\"msg_123\",\"atList\":[]}"],
  "type": "0"
}
```
`type: "0"` = direct message, `type: "1"` = group message

**Send (with interactive buttons):**
```typescript
await agent.botClient.sendDirectMessage({
  uid: "user_id",
  text: "Choose an option:",
  buttons: [
    { name: "✅ Yes", selector: "yes", isHidden: "0" },
    { name: "❌ No",  selector: "no",  isHidden: "0" },
  ],
  dismissType: "dismiss",
});
```

---

## Running Tests

```bash
# Run all tests (dry-run mode, no credentials needed)
npm test

# Run with coverage report
npm run test:coverage
```

All 20+ tests run in dry-run mode — no Luffa credentials required.

---

## Project Structure

```
luffa-agent-did-framework/
├── src/
│   ├── did/
│   │   └── engine.ts          # DID generation, registration, signing
│   ├── bot/
│   │   └── client.ts          # Luffa Bot API client
│   ├── agent/
│   │   └── agent.ts           # Core agent orchestrator
│   ├── storage/
│   │   └── store.ts           # SQLite persistence layer
│   ├── cli/
│   │   └── index.ts           # CLI tool (luffa-agent)
│   ├── types/
│   │   └── index.ts           # TypeScript type definitions
│   └── index.ts               # Public API exports
├── examples/
│   ├── basic-agent.ts         # Minimal working example
│   ├── custom-agent.ts        # Custom command handling
│   └── multi-agent-network.ts # Multi-agent architecture
├── tests/
│   ├── did-engine.test.ts     # DID Engine tests
│   └── bot-client.test.ts     # Bot Client tests
├── .env.example               # Environment variable template
├── luffa-agent.config.example.json  # Config file template
├── package.json
└── tsconfig.json
```

---

## Roadmap

- [ ] **WebSocket/Webhook Mode** — Replace polling with push-based message delivery for lower latency
- [ ] **Verifiable Credentials** — Issue and verify W3C VCs signed by the agent's DID
- [ ] **zkML Identity Proofs** — Generate zero-knowledge proofs of agent capabilities
- [ ] **MCP Server Mode** — Expose the agent as an MCP server for Claude/Cursor integration
- [ ] **Agent Marketplace** — Publish and discover verified agent personas with DID provenance
- [ ] **Multi-LLM Routing** — Automatically route queries to the best model based on content type
- [ ] **Luffa Channel Support** — Enable agents to post to Luffa Channels (broadcast)
- [ ] **SuperBox Integration** — Deploy agents as Luffa SuperBox mini-programs

---

## Related Projects

| Project | Description |
|---|---|
| [luffa-agent-skills](https://github.com/CptM111/luffa-agent-skills) | MCP Server + TypeScript SDK for Luffa Service Account API |
| [luffa-agent-secure-core](https://github.com/CptM111/luffa-agent-secure-core) | Security firewall + encrypted memory for Luffa agents |
| [Luffa Platform](https://luffa.im) | The Web3×AI SuperConnector |
| [Endless Protocol](https://endless.link) | The blockchain powering `did:endless:` identities |

---

## Contributing

Pull requests are welcome. For major changes, please open an issue first.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/your-feature`)
3. Write tests for your changes
4. Commit (`git commit -am 'feat: add your feature'`)
5. Push (`git push origin feature/your-feature`)
6. Open a Pull Request

---

## License

Apache 2.0 — see [LICENSE](LICENSE) for details.

---

*Built for the Luffa ecosystem by [Michael Liu](https://github.com/CptM111) — AI × Crypto × Robotics*
