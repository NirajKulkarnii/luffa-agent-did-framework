/**
 * Example: Custom Agent with Extended Behavior
 *
 * Demonstrates how to subclass LuffaAgent to implement custom message handling,
 * command parsing, and proactive messaging.
 *
 * This agent supports slash commands:
 *   /identity  — Returns the agent's DID and handle
 *   /sign <msg> — Signs a message and returns the signature
 *   /help      — Lists available commands
 *
 * Run:
 *   npx ts-node examples/custom-agent.ts
 */

import "dotenv/config";
import { LuffaAgent, ParsedMessage } from "../src/index.js";

class LuffaCommandAgent extends LuffaAgent {
  /**
   * Override onMessage to handle slash commands before falling back to LLM.
   */
  async onMessage(message: ParsedMessage): Promise<void> {
    const text = message.text.trim();

    // Handle slash commands
    if (text.startsWith("/")) {
      await this.handleCommand(message, text);
      return;
    }

    // Fall back to LLM for everything else
    await super.onMessage(message);
  }

  private async handleCommand(message: ParsedMessage, text: string): Promise<void> {
    const [command, ...args] = text.split(" ");

    switch (command.toLowerCase()) {
      case "/identity": {
        const identity = this.getIdentity();
        if (!identity) {
          await this.replyTo(message, "No identity found.");
          return;
        }
        const response = [
          `🆔 My Identity:`,
          `DID: ${identity.did}`,
          `Handle: @${identity.handle}`,
          `Public Key: ${identity.publicKey.slice(0, 16)}...`,
        ].join("\n");
        await this.replyTo(message, response);
        break;
      }

      case "/sign": {
        const msgToSign = args.join(" ");
        if (!msgToSign) {
          await this.replyTo(message, "Usage: /sign <message>");
          return;
        }
        const signature = this.signMessage(msgToSign);
        const identity = this.getIdentity();
        const response = [
          `✍️ Signature:`,
          `Message: ${msgToSign}`,
          `Signer: ${identity?.did}`,
          `Signature: ${signature?.slice(0, 32)}...`,
        ].join("\n");
        await this.replyTo(message, response);
        break;
      }

      case "/help": {
        const helpText = [
          "🤖 Available Commands:",
          "/identity — Show my DID and handle",
          "/sign <msg> — Sign a message with my private key",
          "/help — Show this help message",
          "",
          "Or just chat with me naturally!",
        ].join("\n");
        await this.replyTo(message, helpText);
        break;
      }

      default:
        await this.replyTo(message, `Unknown command: ${command}. Try /help`);
    }
  }

  private async replyTo(message: ParsedMessage, text: string): Promise<void> {
    if (message.isGroupMessage) {
      const { LuffaBotClient } = await import("../src/index.js");
      const identity = this.getIdentity();
      if (!identity) return;
      const client = new LuffaBotClient(identity.botSecret, identity.uid, this.config.dryRun);
      await client.reply(message, text);
    } else {
      await this.sendMessage(message.uid, text);
    }
  }
}

async function main() {
  const agent = new LuffaCommandAgent({
    name: "luffa-command-bot",
    description: "A command-enabled AI agent on Luffa",
    llmProvider: "openai",
    model: "gpt-4o-mini",
    systemPrompt: `You are a helpful AI assistant on the Luffa Web3×AI platform with your own DID identity.
Be concise and helpful. You support slash commands (/identity, /sign, /help).`,
    pollingIntervalMs: 3_000,
    respondToGroupOnlyWhenMentioned: true,
  });

  const identity = await agent.initialize(
    process.env.LUFFA_AGENT_PASSPHRASE ?? "my-secure-passphrase",
    process.env.LUFFA_BOT_SECRET
  );

  console.log(`Command agent ready: ${identity.did} (@${identity.handle})`);
  agent.start();

  process.on("SIGINT", () => {
    agent.stop();
    process.exit(0);
  });
}

main().catch(console.error);
