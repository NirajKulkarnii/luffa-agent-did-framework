/**
 * Luffa Agent DID Framework v2 — MCP Server Mode
 *
 * Exposes the Luffa Agent as a Model Context Protocol (MCP) server,
 * allowing Claude, Cursor, Windsurf, and any MCP-compatible AI system
 * to use the agent's capabilities as tools.
 *
 * Tools exposed:
 *   - luffa_send_message      — Send a message to a Luffa user
 *   - luffa_get_identity      — Get the agent's DID and public key
 *   - luffa_get_wallet        — Get wallet address and balances
 *   - luffa_transfer_eds      — Transfer EDS to an address or DID
 *   - luffa_sign_message      — Sign a message with the agent's key
 *   - luffa_issue_vc          — Issue a Verifiable Credential
 *   - luffa_resolve_did       — Resolve a DID to its document
 *   - luffa_generate_proof    — Generate a zkML capability proof
 *   - luffa_list_agents       — List known agents in the network
 *
 * Usage (stdio transport — compatible with Claude Desktop, Cursor):
 *   node dist/mcp/server.js
 *
 * Usage (HTTP transport — for web integrations):
 *   LUFFA_MCP_PORT=8080 node dist/mcp/server.js
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// ─── Tool Definitions ─────────────────────────────────────────────────────────

const TOOLS = [
  {
    name: "luffa_send_message",
    description:
      "Send a message to a Luffa user or group. The agent will deliver it via the Luffa platform to the recipient's macOS, iOS, or Android device.",
    inputSchema: {
      type: "object",
      properties: {
        uid: {
          type: "string",
          description: "The Luffa user ID or DID of the recipient",
        },
        text: {
          type: "string",
          description: "The message text to send",
        },
        groupId: {
          type: "string",
          description: "Optional: group ID to send to a group chat",
        },
      },
      required: ["uid", "text"],
    },
  },
  {
    name: "luffa_get_identity",
    description:
      "Get the agent's decentralized identity (DID), public key, Endless blockchain address, and Luffa handle.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
  },
  {
    name: "luffa_get_wallet",
    description:
      "Get the agent's Endless blockchain wallet address and current token balances (EDS and FA-tokens).",
    inputSchema: {
      type: "object",
      properties: {
        network: {
          type: "string",
          enum: ["mainnet", "testnet"],
          description: "Which network to query. Default: testnet",
        },
      },
      required: [],
    },
  },
  {
    name: "luffa_transfer_eds",
    description:
      "Transfer EDS (Endless native token) from the agent's wallet to another address or DID. Requires confirmation for amounts above the auto-approve threshold.",
    inputSchema: {
      type: "object",
      properties: {
        to: {
          type: "string",
          description: "Recipient address (0x...) or DID (did:endless:...)",
        },
        amount: {
          type: "number",
          description: "Amount of EDS to transfer (e.g., 1.5 for 1.5 EDS)",
        },
        memo: {
          type: "string",
          description: "Optional memo/note for the transfer",
        },
      },
      required: ["to", "amount"],
    },
  },
  {
    name: "luffa_sign_message",
    description:
      "Sign an arbitrary message with the agent's Ed25519 private key. The signature proves the message came from this specific agent DID.",
    inputSchema: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "The message to sign",
        },
        domain: {
          type: "string",
          description: "Optional domain separator for the signature (prevents cross-protocol replay)",
        },
      },
      required: ["message"],
    },
  },
  {
    name: "luffa_issue_vc",
    description:
      "Issue a W3C Verifiable Credential to a subject DID. The credential is signed by this agent's DID and can be verified by anyone.",
    inputSchema: {
      type: "object",
      properties: {
        subjectDid: {
          type: "string",
          description: "The DID of the credential subject",
        },
        claims: {
          type: "object",
          description: "The claims to include in the credential",
        },
        credentialType: {
          type: "string",
          description: "The type of credential (e.g., 'AgentIdentityCredential')",
        },
        expiresInDays: {
          type: "number",
          description: "Number of days until the credential expires. Default: 365",
        },
      },
      required: ["subjectDid", "claims"],
    },
  },
  {
    name: "luffa_resolve_did",
    description:
      "Resolve a DID or @handle to its full DID Document, including public keys, service endpoints, and blockchain address.",
    inputSchema: {
      type: "object",
      properties: {
        identifier: {
          type: "string",
          description: "A DID (did:endless:...) or @handle to resolve",
        },
      },
      required: ["identifier"],
    },
  },
  {
    name: "luffa_generate_proof",
    description:
      "Generate a zkML-style capability proof that cryptographically proves what this agent can do, with selective disclosure of specific capabilities.",
    inputSchema: {
      type: "object",
      properties: {
        revealCapabilities: {
          type: "array",
          items: { type: "string" },
          description: "List of capability IDs to reveal in the proof",
        },
        expiresInHours: {
          type: "number",
          description: "Proof validity period in hours. Default: 24",
        },
      },
      required: [],
    },
  },
  {
    name: "luffa_list_agents",
    description:
      "List all known AI agents registered in the local DID registry, including their DIDs, handles, and capabilities.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
  },
];

// ─── MCP Server ───────────────────────────────────────────────────────────────

export interface MCPServerConfig {
  agentName: string;
  agentDid?: string;
  agentAddress?: string;
  agentHandle?: string;
  /** Handlers for each tool — injected by the agent */
  handlers: {
    sendMessage?: (uid: string, text: string, groupId?: string) => Promise<boolean>;
    getIdentity?: () => { did: string; publicKey: string; address: string; handle: string } | null;
    getWallet?: (network: string) => Promise<{ address: string; balances: Array<{ symbol: string; amount: string }> }>;
    transferEds?: (to: string, amount: number, memo?: string) => Promise<{ success: boolean; txHash?: string; error?: string }>;
    signMessage?: (message: string, domain?: string) => string | null;
    issueVc?: (subjectDid: string, claims: Record<string, unknown>, type: string, days: number) => Record<string, unknown>;
    resolveDid?: (identifier: string) => Promise<Record<string, unknown> | null>;
    generateProof?: (revealCapabilities: string[], expiresInHours: number) => Record<string, unknown>;
    listAgents?: () => Array<{ did: string; handle: string; capabilities: string[] }>;
  };
}

export class LuffaMCPServer {
  private server: Server;
  private config: MCPServerConfig;

  constructor(config: MCPServerConfig) {
    this.config = config;
    this.server = new Server(
      {
        name: `luffa-agent-${config.agentName}`,
        version: "2.0.0",
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
  }

  private setupHandlers(): void {
    // List tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: TOOLS,
    }));

    // Call tool
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      const safeArgs = (args ?? {}) as Record<string, unknown>;

      try {
        const result = await this.handleToolCall(name, safeArgs);
        return {
          content: [
            {
              type: "text",
              text: typeof result === "string" ? result : JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Error: ${message}` }],
          isError: true,
        };
      }
    });
  }

  private async handleToolCall(
    name: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const h = this.config.handlers;

    switch (name) {
      case "luffa_send_message": {
        const uid = String(args.uid);
        const text = String(args.text);
        const groupId = args.groupId ? String(args.groupId) : undefined;
        const success = h.sendMessage ? await h.sendMessage(uid, text, groupId) : false;
        return { success, uid, text };
      }

      case "luffa_get_identity": {
        const identity = h.getIdentity ? h.getIdentity() : null;
        if (!identity) return { error: "Agent not initialized" };
        return identity;
      }

      case "luffa_get_wallet": {
        const network = String(args.network ?? "testnet");
        const wallet = h.getWallet ? await h.getWallet(network) : null;
        if (!wallet) return { error: "Wallet not initialized" };
        return wallet;
      }

      case "luffa_transfer_eds": {
        const to = String(args.to);
        const amount = Number(args.amount);
        const memo = args.memo ? String(args.memo) : undefined;
        if (!h.transferEds) return { error: "Transfer not available" };
        return await h.transferEds(to, amount, memo);
      }

      case "luffa_sign_message": {
        const message = String(args.message);
        const domain = args.domain ? String(args.domain) : undefined;
        const sig = h.signMessage ? h.signMessage(message, domain) : null;
        if (!sig) return { error: "Signing not available" };
        return { message, domain, signature: sig };
      }

      case "luffa_issue_vc": {
        const subjectDid = String(args.subjectDid);
        const claims = (args.claims ?? {}) as Record<string, unknown>;
        const credentialType = String(args.credentialType ?? "AgentCredential");
        const expiresInDays = Number(args.expiresInDays ?? 365);
        if (!h.issueVc) return { error: "VC issuance not available" };
        return h.issueVc(subjectDid, claims, credentialType, expiresInDays);
      }

      case "luffa_resolve_did": {
        const identifier = String(args.identifier);
        const doc = h.resolveDid ? await h.resolveDid(identifier) : null;
        if (!doc) return { error: `Could not resolve: ${identifier}` };
        return doc;
      }

      case "luffa_generate_proof": {
        const revealCapabilities = Array.isArray(args.revealCapabilities)
          ? (args.revealCapabilities as string[])
          : [];
        const expiresInHours = Number(args.expiresInHours ?? 24);
        if (!h.generateProof) return { error: "Proof generation not available" };
        return h.generateProof(revealCapabilities, expiresInHours);
      }

      case "luffa_list_agents": {
        const agents = h.listAgents ? h.listAgents() : [];
        return { agents, count: agents.length };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  /** Start the MCP server with stdio transport (for Claude Desktop / Cursor) */
  async startStdio(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
  }

  /** Get the underlying MCP Server instance */
  get mcpServer(): Server {
    return this.server;
  }
}

// ─── Standalone Entry Point ───────────────────────────────────────────────────

// When run directly, start a minimal MCP server with demo handlers
if (process.argv[1]?.endsWith("server.js") || process.argv[1]?.endsWith("server.ts")) {
  const demoServer = new LuffaMCPServer({
    agentName: "demo",
    handlers: {
      getIdentity: () => ({
        did: "did:endless:demo",
        publicKey: "demo-public-key",
        address: "0x0000000000000000000000000000000000000000",
        handle: "@demo-agent",
      }),
      listAgents: () => [],
    },
  });
  demoServer.startStdio().catch(console.error);
}
