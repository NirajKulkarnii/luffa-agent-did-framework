# AGENTS.md — AI Agent Integration Guide

This file provides instructions for AI coding agents (OpenAI Codex, Claude, Cursor, etc.)
working with this repository.

## Project Overview

This is a TypeScript/Node.js framework that enables AI Agents to:
1. Create their own `did:endless:` DID on the Endless protocol
2. Communicate with users on the Luffa platform (macOS, iOS, Android)

## Key Files

| File | Purpose |
|---|---|
| `src/did/engine.ts` | DID generation, registration, signing |
| `src/bot/client.ts` | Luffa Bot API client (receive/send messages) |
| `src/agent/agent.ts` | Core agent orchestrator |
| `src/storage/store.ts` | SQLite persistence (identity, conversations) |
| `src/cli/index.ts` | CLI tool |
| `src/types/index.ts` | All TypeScript types |

## Development Commands

```bash
npm install          # Install dependencies
npm run build        # Compile TypeScript
npm test             # Run tests (dry-run, no credentials needed)
npx luffa-agent start  # Start the agent
```

## Environment Variables

Required:
- `LUFFA_BOT_SECRET` — From robot.luffa.im
- `OPENAI_API_KEY` — For LLM responses
- `LUFFA_AGENT_PASSPHRASE` — For private key encryption

## API Endpoints Used

- `https://apibot.luffa.im/robot/receive` — Poll for messages
- `https://apibot.luffa.im/robot/send` — Send direct messages
- `https://apibot.luffa.im/robot/sendGroup` — Send group messages
- `https://api.luffa.im/v1/did/register` — Register DID (optional)

## Testing

All tests run in dry-run mode. No real API credentials are needed for testing.
Run `npm test` to verify all functionality.

## Code Conventions

- TypeScript strict mode
- JSDoc comments on all public methods
- Error handling with graceful fallbacks
- Local-first: no cloud storage of private keys
