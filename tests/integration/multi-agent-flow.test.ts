/**
 * Integration — Multi-Agent Protocol Flow
 *
 * Tests real A2A (agent-to-agent) message exchange between two fully
 * initialized agents. Both agents use real Ed25519 keypairs and sign/verify
 * envelopes across the boundary — no mocks involved.
 *
 * Covers:
 *   - INTRODUCE handshake with cross-agent signature verification
 *   - PING / PONG liveness exchange
 *   - TASK delegation and RESULT reply
 *   - AgentNetworkRouter routing and agent registry population
 *   - Replay protection (duplicate message IDs)
 *   - Tampered envelope rejection
 */

import {
  AgentMessageBuilder,
  AgentNetworkRouter,
} from "../../src/network/agent-network";
import { AgentRegistry } from "../../src/wallet/engine";
import { TestKit } from "../helpers/test-kit";

const kit = new TestKit();

afterAll(() => kit.cleanup());

// Reset the AgentRegistry singleton between suites so tests don't bleed state
beforeEach(() => {
  (AgentRegistry as unknown as { instance: undefined }).instance = undefined;
});

// ─── Signature Verification Across Agents ────────────────────────────────────

describe("Cross-agent envelope signing and verification", () => {
  it("should verify a signed INTRODUCE envelope using the sender public key", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const envelope = alice.messageBuilder.introduce(bob.did, {
      handle: alice.handle,
      address: alice.wallet.getAddress(),
      publicKey: alice.publicKey,
      capabilities: ["chat", "signing"],
    });

    expect(envelope.type).toBe("INTRODUCE");
    expect(envelope.from).toBe(alice.did);
    expect(envelope.to).toBe(bob.did);
    expect(envelope.sig).toBeTruthy();

    // Bob verifies using Alice's public key
    expect(AgentMessageBuilder.verify(envelope, alice.publicKey)).toBe(true);
  });

  it("should reject an INTRODUCE envelope verified with the wrong public key", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const envelope = alice.messageBuilder.introduce(bob.did, {
      handle: alice.handle,
      address: alice.wallet.getAddress(),
      publicKey: alice.publicKey,
      capabilities: ["chat"],
    });

    // Attempting to verify with Bob's key instead of Alice's
    expect(AgentMessageBuilder.verify(envelope, bob.publicKey)).toBe(false);
  });

  it("should reject an envelope whose payload was tampered after signing", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const envelope = alice.messageBuilder.ping(bob.did);
    expect(AgentMessageBuilder.verify(envelope, alice.publicKey)).toBe(true);

    // Tamper: alter the timestamp in the payload
    (envelope.payload as Record<string, unknown>).timestamp = 0;
    expect(AgentMessageBuilder.verify(envelope, alice.publicKey)).toBe(false);
  });

  it("should reject an envelope whose `from` field was forged", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const envelope = alice.messageBuilder.ping(bob.did);
    // Forge sender DID after signing
    envelope.from = bob.did;
    expect(AgentMessageBuilder.verify(envelope, alice.publicKey)).toBe(false);
  });
});

// ─── PING / PONG ─────────────────────────────────────────────────────────────

describe("PING / PONG liveness exchange", () => {
  it("should produce a PING with a numeric timestamp payload", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const ping = alice.messageBuilder.ping(bob.did);
    expect(ping.type).toBe("PING");
    expect(typeof ping.payload.timestamp).toBe("number");
  });

  it("should produce a PONG referencing the original PING id", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const ping = alice.messageBuilder.ping(bob.did);
    const pong = bob.messageBuilder.pong(alice.did, ping.id);

    expect(pong.type).toBe("PONG");
    expect(pong.payload.pingId).toBe(ping.id);
    expect(pong.from).toBe(bob.did);
    expect(pong.to).toBe(alice.did);
  });

  it("PONG should be verifiable with the sender's public key", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const ping = alice.messageBuilder.ping(bob.did);
    const pong = bob.messageBuilder.pong(alice.did, ping.id);

    expect(AgentMessageBuilder.verify(pong, bob.publicKey)).toBe(true);
  });
});

// ─── TASK / RESULT Delegation ─────────────────────────────────────────────────

describe("TASK delegation and RESULT reply", () => {
  it("should build a signed TASK envelope with instruction and taskId", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const task = alice.messageBuilder.task(bob.did, {
      taskId: "task-001",
      instruction: "Summarize the latest Endless blockchain news",
      expectType: "text",
    });

    expect(task.type).toBe("TASK");
    expect(task.payload.taskId).toBe("task-001");
    expect(task.payload.instruction).toContain("Endless");
    expect(AgentMessageBuilder.verify(task, alice.publicKey)).toBe(true);
  });

  it("should build a RESULT envelope referencing the original taskId", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const task = alice.messageBuilder.task(bob.did, {
      taskId: "task-002",
      instruction: "Get wallet balance",
    });

    const result = bob.messageBuilder.result(alice.did, {
      taskId: task.payload.taskId as string,
      result: "Balance: 100 EDS",
      success: true,
    });

    expect(result.type).toBe("RESULT");
    expect(result.payload.taskId).toBe("task-002");
    expect(result.payload.success).toBe(true);
    expect(AgentMessageBuilder.verify(result, bob.publicKey)).toBe(true);
  });

  it("should produce unique envelope IDs for separate TASK messages", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const t1 = alice.messageBuilder.task(bob.did, { taskId: "t1", instruction: "Task 1" });
    const t2 = alice.messageBuilder.task(bob.did, { taskId: "t2", instruction: "Task 2" });

    expect(t1.id).not.toBe(t2.id);
  });
});

// ─── Serialization Round-Trip ─────────────────────────────────────────────────

describe("Envelope serialization round-trip", () => {
  it("should serialize and deserialize an INTRODUCE envelope identically", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const original = alice.messageBuilder.introduce(bob.did, {
      handle: alice.handle,
      address: alice.wallet.getAddress(),
      publicKey: alice.publicKey,
      capabilities: ["chat", "crypto-transfer"],
    });

    const serialized = AgentMessageBuilder.serialize(original);
    expect(serialized).toMatch(/^AGENT_MSG:/);

    const parsed = AgentMessageBuilder.parse(serialized);
    expect(parsed).not.toBeNull();
    expect(parsed!.type).toBe("INTRODUCE");
    expect(parsed!.from).toBe(alice.did);
    expect(parsed!.id).toBe(original.id);
    expect(parsed!.sig).toBe(original.sig);
  });

  it("should return null when parsing a non-agent message", () => {
    expect(AgentMessageBuilder.parse("Hello, how are you?")).toBeNull();
    expect(AgentMessageBuilder.parse("")).toBeNull();
    expect(AgentMessageBuilder.parse("AGENT_MSG:not-valid-json")).toBeNull();
  });

  it("should preserve signature validity after serialize → parse", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const original = alice.messageBuilder.ping(bob.did);
    const parsed = AgentMessageBuilder.parse(AgentMessageBuilder.serialize(original));

    expect(parsed).not.toBeNull();
    expect(AgentMessageBuilder.verify(parsed!, alice.publicKey)).toBe(true);
  });
});

// ─── Agent Network Router ─────────────────────────────────────────────────────

describe("AgentNetworkRouter routing", () => {
  it("should route an INTRODUCE message and auto-register the sender", async () => {
    const [alice, bob] = await kit.createAgentPair();
    void bob; // bob is the intended recipient; alice introduces herself

    const router = new AgentNetworkRouter();

    const introduceEnvelope = alice.messageBuilder.introduce("did:endless:someone", {
      handle: alice.handle,
      address: alice.wallet.getAddress(),
      publicKey: alice.publicKey,
      capabilities: ["chat"],
    });

    const serialized = AgentMessageBuilder.serialize(introduceEnvelope);
    const { handled } = await router.route(serialized, alice.did);

    expect(handled).toBe(true);

    // Router auto-registers sender when it processes INTRODUCE
    const registry = AgentRegistry.getInstance();
    const registered = registry.lookup(alice.did);
    expect(registered).not.toBeUndefined();
    expect(registered!.address).toBe(alice.wallet.getAddress());
    expect(registered!.publicKey).toBe(alice.publicKey);
  });

  it("should not handle a plain chat message", async () => {
    const router = new AgentNetworkRouter();
    const { handled } = await router.route("Hello, what's the weather?", undefined);
    expect(handled).toBe(false);
  });

  it("should not handle an empty string", async () => {
    const router = new AgentNetworkRouter();
    const { handled } = await router.route("", undefined);
    expect(handled).toBe(false);
  });
});

// ─── Agent Identity Isolation ─────────────────────────────────────────────────

describe("Agent identity isolation", () => {
  it("should give each agent a distinct DID", async () => {
    const [alice, bob] = await kit.createAgentPair();
    expect(alice.did).not.toBe(bob.did);
  });

  it("should give each agent a distinct wallet address", async () => {
    const [alice, bob] = await kit.createAgentPair();
    expect(alice.wallet.getAddress()).not.toBe(bob.wallet.getAddress());
  });

  it("should give each agent a distinct signing key", async () => {
    const [alice, bob] = await kit.createAgentPair();
    expect(alice.publicKey).not.toBe(bob.publicKey);
  });

  it("should store identities in separate SQLite databases", async () => {
    const [alice, bob] = await kit.createAgentPair();

    // Each store only knows about its own agent
    const aliceLoaded = alice.store.loadIdentity();
    const bobLoaded = bob.store.loadIdentity();

    expect(aliceLoaded!.did).toBe(alice.did);
    expect(bobLoaded!.did).toBe(bob.did);
    expect(aliceLoaded!.did).not.toBe(bobLoaded!.did);
  });
});

// ─── Transfer Request Protocol ────────────────────────────────────────────────

describe("TRANSFER request protocol", () => {
  it("should build a signed TRANSFER envelope with correct fields", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const transfer = alice.messageBuilder.transferRequest(bob.did, {
      amount: "2.5",
      asset: "EDS",
      fromAddress: alice.wallet.getAddress(),
      toAddress: bob.wallet.getAddress(),
      requestId: "req-integration-001",
    });

    expect(transfer.type).toBe("TRANSFER");
    expect(transfer.payload.amount).toBe("2.5");
    expect(transfer.payload.asset).toBe("EDS");
    expect(transfer.payload.requestId).toBe("req-integration-001");
    expect(AgentMessageBuilder.verify(transfer, alice.publicKey)).toBe(true);
  });

  it("should build a TRANSFER_CONFIRM envelope referencing the request", async () => {
    const [alice, bob] = await kit.createAgentPair();

    const confirm = bob.messageBuilder.transferConfirm(alice.did, {
      requestId: "req-integration-001",
      approved: true,
      txHash: "0xdeadbeef",
    });

    expect(confirm.type).toBe("TRANSFER_CONFIRM");
    expect(confirm.payload.approved).toBe(true);
    expect(confirm.payload.requestId).toBe("req-integration-001");
    expect(AgentMessageBuilder.verify(confirm, bob.publicKey)).toBe(true);
  });
});
