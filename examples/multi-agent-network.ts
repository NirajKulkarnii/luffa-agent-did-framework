/**
 * Example: Multi-Agent Network via Luffa DIDs
 *
 * Demonstrates how multiple AI Agents can each have their own DID identity
 * and communicate with each other through the Luffa platform.
 *
 * This example creates two agents:
 *   - OrchestratorAgent: Receives user requests and delegates to specialists
 *   - SpecialistAgent: Handles specific domain tasks (e.g., Web3 analysis)
 *
 * Each agent has its own DID, stored in separate data directories.
 * They communicate via the Luffa Bot API, just like human users would.
 *
 * Run:
 *   npx ts-node examples/multi-agent-network.ts
 */

import "dotenv/config";
import { LuffaAgent, AgentConfig, ParsedMessage } from "../src/index.js";

// ─── Orchestrator Agent ───────────────────────────────────────────────────────

class OrchestratorAgent extends LuffaAgent {
  private specialistUid?: string;

  setSpecialistUid(uid: string): void {
    this.specialistUid = uid;
  }

  async onMessage(message: ParsedMessage): Promise<void> {
    const text = message.text.toLowerCase();

    // If the message is about Web3/crypto, delegate to the specialist
    if (
      this.specialistUid &&
      (text.includes("web3") || text.includes("crypto") || text.includes("defi") || text.includes("nft"))
    ) {
      console.log(`[Orchestrator] Delegating to specialist agent: ${this.specialistUid}`);
      await this.sendMessage(
        this.specialistUid,
        `[DELEGATED FROM USER ${message.uid}]: ${message.text}`
      );
      await this.sendMessage(
        message.uid,
        "I've forwarded your Web3 question to our specialist agent. You'll receive a response shortly!"
      );
    } else {
      // Handle directly with LLM
      await super.onMessage(message);
    }
  }
}

// ─── Specialist Agent ─────────────────────────────────────────────────────────

class Web3SpecialistAgent extends LuffaAgent {
  async onMessage(message: ParsedMessage): Promise<void> {
    // Parse delegated messages from the orchestrator
    const delegatedMatch = message.text.match(/\[DELEGATED FROM USER (.+?)\]: (.+)/s);

    if (delegatedMatch) {
      const [, originalUserUid, originalText] = delegatedMatch;
      console.log(`[Specialist] Handling delegated query from user ${originalUserUid}: ${originalText}`);

      // Generate a specialist response
      const response = await this.generateResponse({
        ...message,
        text: originalText,
        uid: originalUserUid,
      });

      if (response) {
        // Send response directly to the original user
        await this.sendMessage(originalUserUid, `🔬 Web3 Specialist: ${response}`);
      }
    } else {
      // Direct message to specialist
      await super.onMessage(message);
    }
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const passphrase = process.env.LUFFA_AGENT_PASSPHRASE ?? "my-secure-passphrase";
  const botSecret = process.env.LUFFA_BOT_SECRET;

  // Create orchestrator agent
  const orchestratorConfig: AgentConfig = {
    name: "luffa-orchestrator",
    description: "Orchestrator agent that routes requests to specialists",
    llmProvider: "openai",
    model: "gpt-4o-mini",
    systemPrompt: `You are an orchestrator AI agent on the Luffa platform. 
You route user requests to specialist agents when appropriate.
For general questions, answer directly. For Web3/crypto questions, delegate to the specialist.`,
    dataDir: "./.luffa-agent-data/orchestrator",
    pollingIntervalMs: 3_000,
    dryRun: process.env.DRY_RUN === "true",
  };

  // Create specialist agent
  const specialistConfig: AgentConfig = {
    name: "luffa-web3-specialist",
    description: "Web3 and DeFi specialist agent",
    llmProvider: "openai",
    model: "gpt-4o",
    systemPrompt: `You are a Web3 and DeFi specialist AI agent on the Luffa platform.
You have deep expertise in blockchain technology, DeFi protocols, NFTs, tokenomics, and crypto markets.
Provide accurate, insightful, and concise answers.`,
    dataDir: "./.luffa-agent-data/specialist",
    pollingIntervalMs: 3_000,
    dryRun: process.env.DRY_RUN === "true",
  };

  const orchestrator = new OrchestratorAgent(orchestratorConfig);
  const specialist = new Web3SpecialistAgent(specialistConfig);

  // Initialize both agents (each gets their own unique DID)
  const [orchIdentity, specIdentity] = await Promise.all([
    orchestrator.initialize(passphrase, botSecret),
    specialist.initialize(passphrase + "-specialist", botSecret),
  ]);

  console.log(`\n🌐 Multi-Agent Network Ready:`);
  console.log(`  Orchestrator: ${orchIdentity.did} (@${orchIdentity.handle})`);
  console.log(`  Specialist:   ${specIdentity.did} (@${specIdentity.handle})`);

  // Link the orchestrator to the specialist's UID
  if (specIdentity.uid) {
    orchestrator.setSpecialistUid(specIdentity.uid);
    console.log(`  Orchestrator linked to specialist UID: ${specIdentity.uid}`);
  }

  // Start both agents
  orchestrator.start();
  specialist.start();

  console.log(`\n✅ Both agents are now listening for messages on Luffa.\n`);

  process.on("SIGINT", () => {
    orchestrator.stop();
    specialist.stop();
    process.exit(0);
  });
}

main().catch(console.error);
