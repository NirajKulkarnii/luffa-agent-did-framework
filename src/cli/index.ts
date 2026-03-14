#!/usr/bin/env node
/**
 * Luffa Agent DID Framework — CLI
 *
 * A command-line interface for managing and running Luffa AI Agents.
 *
 * Commands:
 *   start     — Start the agent (creates identity if needed, then begins polling)
 *   identity  — Show the agent's current DID identity
 *   status    — Show the agent's runtime status
 *   sign      — Sign a message with the agent's private key
 *   resolve   — Resolve a DID or handle to a DID Document
 *   reset     — Delete the local identity and start fresh (DESTRUCTIVE)
 *
 * Usage:
 *   npx luffa-agent start
 *   npx luffa-agent identity
 *   npx luffa-agent status
 *   npx luffa-agent sign "Hello, World!"
 *   npx luffa-agent resolve did:endless:abc123
 *   npx luffa-agent resolve @myagent
 */

import { Command } from "commander";
import chalk from "chalk";
import { readFileSync, existsSync, unlinkSync } from "fs";
import { join } from "path";
import * as readline from "readline";
import { LuffaAgent } from "../agent/agent.js";
import { DIDEngine } from "../did/engine.js";
import { LocalStore } from "../storage/store.js";
import { AgentConfig } from "../types/index.js";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function loadConfig(configPath?: string): Partial<AgentConfig> {
  const paths = [
    configPath,
    "./luffa-agent.config.json",
    "./luffa-agent.config.js",
    join(process.env.HOME ?? "~", ".luffa-agent", "config.json"),
  ].filter(Boolean) as string[];

  for (const p of paths) {
    if (existsSync(p)) {
      try {
        return JSON.parse(readFileSync(p, "utf-8"));
      } catch {
        console.warn(chalk.yellow(`Warning: Could not parse config at ${p}`));
      }
    }
  }

  return {};
}

async function promptPassphrase(prompt = "Enter passphrase: "): Promise<string> {
  // If running in non-interactive mode, use env var
  if (process.env.LUFFA_AGENT_PASSPHRASE) {
    return process.env.LUFFA_AGENT_PASSPHRASE;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(chalk.cyan(prompt), (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function printBanner(): void {
  console.log(chalk.bold.cyan(`
╔═══════════════════════════════════════════╗
║     Luffa Agent DID Framework v1.0.0      ║
║     AI × Web3 × Decentralized Identity    ║
╚═══════════════════════════════════════════╝
`));
}

// ─── CLI Program ──────────────────────────────────────────────────────────────

const program = new Command();

program
  .name("luffa-agent")
  .description("CLI for managing and running Luffa AI Agents with self-sovereign DID identities")
  .version("1.0.0")
  .option("-c, --config <path>", "Path to config file")
  .option("--dry-run", "Run in dry-run mode (no real API calls)", false)
  .option("--data-dir <path>", "Path to local data directory", "./.luffa-agent-data");

// ─── start command ────────────────────────────────────────────────────────────

program
  .command("start")
  .description("Start the Luffa AI Agent (creates DID if needed, then begins listening for messages)")
  .option("--name <name>", "Agent name (used for handle generation)")
  .option("--bot-secret <secret>", "Luffa Bot API secret (overrides env var)")
  .action(async (options) => {
    printBanner();

    const globalOpts = program.opts();
    const fileConfig = loadConfig(globalOpts.config);

    const config: AgentConfig = {
      name: options.name ?? fileConfig.name ?? process.env.LUFFA_AGENT_NAME ?? "luffa-agent",
      description: fileConfig.description ?? "An autonomous AI Agent on the Luffa platform",
      llmProvider: fileConfig.llmProvider ?? "openai",
      model: fileConfig.model ?? "gpt-4o-mini",
      systemPrompt:
        fileConfig.systemPrompt ??
        `You are a helpful AI Agent operating on the Luffa Web3×AI platform. 
You have your own decentralized identity (DID) on the Endless protocol.
Be concise, helpful, and friendly. You can discuss Web3, crypto, AI, and general topics.`,
      maxContextTurns: fileConfig.maxContextTurns ?? 20,
      pollingIntervalMs: fileConfig.pollingIntervalMs ?? 3_000,
      respondToGroupOnlyWhenMentioned: fileConfig.respondToGroupOnlyWhenMentioned ?? true,
      dataDir: globalOpts.dataDir ?? fileConfig.dataDir ?? "./.luffa-agent-data",
      dryRun: globalOpts.dryRun ?? fileConfig.dryRun ?? false,
    };

    const agent = new LuffaAgent(config);

    const passphrase = await promptPassphrase("Enter passphrase to unlock/create identity: ");
    const botSecret = options.botSecret ?? process.env.LUFFA_BOT_SECRET;

    try {
      const identity = await agent.initialize(passphrase, botSecret);

      console.log(chalk.green(`\n✅ Agent identity ready:`));
      console.log(`   DID:    ${chalk.bold(identity.did)}`);
      console.log(`   Handle: ${chalk.bold(`@${identity.handle}`)}`);
      console.log(`   Public Key: ${identity.publicKey.slice(0, 16)}...`);
      console.log(`\n${chalk.yellow("📡 Starting message listener...")}\n`);

      agent.start();

      // Graceful shutdown
      process.on("SIGINT", () => {
        console.log(chalk.yellow("\n\nShutting down agent..."));
        agent.stop();
        process.exit(0);
      });

      process.on("SIGTERM", () => {
        agent.stop();
        process.exit(0);
      });
    } catch (err: unknown) {
      console.error(chalk.red(`\n❌ Failed to start agent: ${(err as Error).message}`));
      process.exit(1);
    }
  });

// ─── identity command ─────────────────────────────────────────────────────────

program
  .command("identity")
  .description("Show the agent's current DID identity")
  .action(async () => {
    const globalOpts = program.opts();
    const store = new LocalStore(globalOpts.dataDir ?? "./.luffa-agent-data");

    if (!store.hasIdentity()) {
      console.log(chalk.yellow("No identity found. Run `luffa-agent start` to create one."));
      store.close();
      return;
    }

    const stored = store.loadIdentity();
    if (!stored) {
      console.log(chalk.red("Error loading identity."));
      store.close();
      return;
    }

    console.log(chalk.bold.cyan("\n🆔 Agent Identity\n"));
    console.log(`  DID:          ${chalk.bold(stored.did)}`);
    console.log(`  Handle:       ${chalk.bold(`@${stored.handle}`)}`);
    console.log(`  Public Key:   ${stored.publicKey}`);
    console.log(`  UID:          ${stored.uid ?? chalk.gray("(not yet assigned by Luffa)")}`);
    console.log(`  Created:      ${stored.createdAt}`);
    console.log(`  Last Verified: ${stored.lastVerifiedAt ?? chalk.gray("never")}`);
    console.log(`\n  ${chalk.green("✅ Private key is encrypted and stored locally.")}`);

    store.close();
  });

// ─── status command ───────────────────────────────────────────────────────────

program
  .command("status")
  .description("Show the agent's runtime status and statistics")
  .action(async () => {
    const globalOpts = program.opts();
    const store = new LocalStore(globalOpts.dataDir ?? "./.luffa-agent-data");

    console.log(chalk.bold.cyan("\n📊 Agent Status\n"));

    if (!store.hasIdentity()) {
      console.log(chalk.yellow("  Status: NOT INITIALIZED"));
      console.log(`  Run ${chalk.bold("luffa-agent start")} to create an identity and start the agent.`);
    } else {
      const stored = store.loadIdentity();
      console.log(`  Status:               ${chalk.green("IDENTITY READY")}`);
      console.log(`  DID:                  ${stored?.did}`);
      console.log(`  Active Conversations: ${store.getActiveConversationCount()}`);
      console.log(`\n  ${chalk.bold("Recent Audit Log:")}`);
      const logs = store.getRecentAuditLog(5);
      for (const log of logs) {
        console.log(`    [${log.timestamp}] ${chalk.cyan(log.event_type)}`);
      }
    }

    store.close();
  });

// ─── sign command ─────────────────────────────────────────────────────────────

program
  .command("sign <message>")
  .description("Sign a message with the agent's private key")
  .action(async (message: string) => {
    const globalOpts = program.opts();
    const fileConfig = loadConfig(globalOpts.config);

    const config: AgentConfig = {
      name: "signer",
      systemPrompt: "",
      llmProvider: "openai",
      dataDir: globalOpts.dataDir ?? "./.luffa-agent-data",
      dryRun: true,
    };

    const agent = new LuffaAgent(config);
    const passphrase = await promptPassphrase("Enter passphrase: ");

    try {
      await agent.initialize(passphrase);
      const signature = agent.signMessage(message);
      const identity = agent.getIdentity();

      console.log(chalk.bold.cyan("\n✍️  Message Signature\n"));
      console.log(`  Message:   ${message}`);
      console.log(`  Signer:    ${identity?.did}`);
      console.log(`  Signature: ${chalk.bold(signature)}`);
    } catch (err: unknown) {
      console.error(chalk.red(`Error: ${(err as Error).message}`));
      process.exit(1);
    }
  });

// ─── resolve command ──────────────────────────────────────────────────────────

program
  .command("resolve <didOrHandle>")
  .description("Resolve a DID or @handle to a DID Document")
  .action(async (didOrHandle: string) => {
    const engine = new DIDEngine(false);
    console.log(chalk.cyan(`\nResolving: ${didOrHandle}...`));

    const doc = await engine.resolveDID(didOrHandle);
    if (doc) {
      console.log(chalk.bold.green("\n✅ DID Document:\n"));
      console.log(JSON.stringify(doc, null, 2));
    } else {
      console.log(chalk.red("\n❌ Could not resolve DID. It may not be registered yet."));
    }
  });

// ─── reset command ────────────────────────────────────────────────────────────

program
  .command("reset")
  .description("Delete the local identity and all data (DESTRUCTIVE — cannot be undone)")
  .action(async () => {
    const globalOpts = program.opts();
    const dataDir = globalOpts.dataDir ?? "./.luffa-agent-data";
    const dbPath = join(dataDir, "agent.db");

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(
      chalk.red.bold("⚠️  This will permanently delete your agent identity. Type 'RESET' to confirm: "),
      (answer) => {
        rl.close();
        if (answer === "RESET") {
          if (existsSync(dbPath)) {
            unlinkSync(dbPath);
            console.log(chalk.green("✅ Identity deleted. Run `luffa-agent start` to create a new one."));
          } else {
            console.log(chalk.yellow("No identity found to delete."));
          }
        } else {
          console.log(chalk.yellow("Reset cancelled."));
        }
      }
    );
  });

// ─── Run ──────────────────────────────────────────────────────────────────────

program.parse(process.argv);

if (!process.argv.slice(2).length) {
  printBanner();
  program.outputHelp();
}
