/**
 * Example: Basic Luffa Agent
 *
 * The simplest possible agent. Creates a DID, starts listening for messages,
 * and responds using an LLM.
 *
 * Prerequisites:
 *   1. Set LUFFA_BOT_SECRET in your .env file (from robot.luffa.im)
 *   2. Set OPENAI_API_KEY in your .env file
 *   3. Set LUFFA_AGENT_PASSPHRASE in your .env file (or enter it at the prompt)
 *
 * Run:
 *   npx ts-node examples/basic-agent.ts
 */

import "dotenv/config";
import { LuffaAgent } from "../src/index.js";

async function main() {
  const agent = new LuffaAgent({
    name: "luffa-basic-bot",
    description: "A simple AI assistant on the Luffa platform",
    llmProvider: "openai",
    model: "gpt-4o-mini",
    systemPrompt: `You are a helpful, concise AI assistant on the Luffa Web3×AI platform.
You have your own decentralized identity (DID) on the Endless protocol.
Keep responses brief and friendly. You can discuss Web3, AI, crypto, and general topics.`,
    pollingIntervalMs: 3_000,
    respondToGroupOnlyWhenMentioned: true,
  });

  // Initialize (creates DID if first run, loads existing if not)
  const identity = await agent.initialize(
    process.env.LUFFA_AGENT_PASSPHRASE ?? "my-secure-passphrase",
    process.env.LUFFA_BOT_SECRET
  );

  console.log(`Agent ready: ${identity.did} (@${identity.handle})`);

  // Start listening for messages
  agent.start();

  // Handle graceful shutdown
  process.on("SIGINT", () => {
    agent.stop();
    process.exit(0);
  });
}

main().catch(console.error);
