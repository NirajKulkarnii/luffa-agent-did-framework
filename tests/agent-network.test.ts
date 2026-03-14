/**
 * Agent Network Protocol Tests
 */

import nacl from "tweetnacl";
import {
  AgentMessageBuilder,
  AgentNetworkRouter,
  PendingRequestTracker,
} from "../src/network/agent-network.js";
import { AgentRegistry } from "../src/wallet/engine.js";

describe("AgentMessageBuilder", () => {
  let keyPair: nacl.SignKeyPair;
  let builder: AgentMessageBuilder;
  const fromDID = "did:endless:agent-alice";
  const toDID = "did:endless:agent-bob";

  beforeEach(() => {
    keyPair = nacl.sign.keyPair();
    builder = new AgentMessageBuilder(fromDID, keyPair.secretKey);
  });

  it("should build a signed INTRODUCE envelope", () => {
    const envelope = builder.introduce(toDID, {
      handle: "@alice",
      address: "0xabc",
      publicKey: Buffer.from(keyPair.publicKey).toString("hex"),
      capabilities: ["chat", "crypto-transfer"],
    });

    expect(envelope.type).toBe("INTRODUCE");
    expect(envelope.from).toBe(fromDID);
    expect(envelope.to).toBe(toDID);
    expect(envelope.sig).toBeTruthy();
    expect(envelope.v).toBe("1");
  });

  it("should verify a valid signature", () => {
    const envelope = builder.ping(toDID);
    const publicKeyHex = Buffer.from(keyPair.publicKey).toString("hex");
    expect(AgentMessageBuilder.verify(envelope, publicKeyHex)).toBe(true);
  });

  it("should reject a tampered envelope", () => {
    const envelope = builder.ping(toDID);
    const publicKeyHex = Buffer.from(keyPair.publicKey).toString("hex");
    // Tamper with payload
    envelope.payload = { timestamp: 0 };
    expect(AgentMessageBuilder.verify(envelope, publicKeyHex)).toBe(false);
  });

  it("should serialize and parse envelopes", () => {
    const envelope = builder.ping(toDID);
    const serialized = AgentMessageBuilder.serialize(envelope);
    expect(serialized.startsWith("AGENT_MSG:")).toBe(true);

    const parsed = AgentMessageBuilder.parse(serialized);
    expect(parsed).toBeTruthy();
    expect(parsed!.type).toBe("PING");
    expect(parsed!.from).toBe(fromDID);
  });

  it("should return null for non-agent messages", () => {
    expect(AgentMessageBuilder.parse("Hello, how are you?")).toBeNull();
    expect(AgentMessageBuilder.parse("")).toBeNull();
  });

  it("should build TRANSFER request", () => {
    const envelope = builder.transferRequest(toDID, {
      amount: "1.5",
      asset: "EDS",
      fromAddress: "0xabc",
      toAddress: "0xdef",
      requestId: "req-001",
    });
    expect(envelope.type).toBe("TRANSFER");
    expect(envelope.payload.amount).toBe("1.5");
  });

  it("should build TASK envelope", () => {
    const envelope = builder.task(toDID, {
      taskId: "task-001",
      instruction: "Search for the latest ETH price",
    });
    expect(envelope.type).toBe("TASK");
    expect(envelope.payload.instruction).toBe("Search for the latest ETH price");
  });

  it("should build DAPP_AUTH envelope", () => {
    const envelope = builder.dappAuth(toDID, {
      dappName: "TestDApp",
      dappId: "testdapp",
      permissions: ["read-balance", "sign-message"],
      nonce: "abc123",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    expect(envelope.type).toBe("DAPP_AUTH");
    expect(envelope.payload.dappName).toBe("TestDApp");
  });

  it("should generate unique message IDs", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const env = builder.ping(toDID);
      ids.add(env.id);
    }
    expect(ids.size).toBe(100);
  });
});

describe("AgentNetworkRouter", () => {
  let router: AgentNetworkRouter;
  let builder: AgentMessageBuilder;
  const fromDID = "did:endless:router-test-agent";

  beforeEach(() => {
    (AgentRegistry as unknown as { instance: undefined }).instance = undefined;
    router = new AgentNetworkRouter();
    builder = new AgentMessageBuilder(fromDID);
  });

  it("should return handled=false for plain chat messages", async () => {
    const { handled } = await router.route("Hello, how are you?");
    expect(handled).toBe(false);
  });

  it("should route PING to registered handler", async () => {
    let received = false;
    router.on("PING", async () => {
      received = true;
      return null;
    });

    const ping = builder.ping("did:endless:target");
    const serialized = AgentMessageBuilder.serialize(ping);
    const { handled } = await router.route(serialized);

    expect(handled).toBe(true);
    expect(received).toBe(true);
  });

  it("should auto-register agent on INTRODUCE", async () => {
    const registry = AgentRegistry.getInstance();
    const introBuilder = new AgentMessageBuilder("did:endless:new-agent");
    const intro = introBuilder.introduce("did:endless:me", {
      handle: "@newagent",
      address: "0xnewaddress",
      publicKey: "deadbeef",
      capabilities: ["chat"],
    });

    await router.route(AgentMessageBuilder.serialize(intro));

    const entry = registry.lookup("did:endless:new-agent");
    expect(entry).toBeTruthy();
    expect(entry!.address).toBe("0xnewaddress");
  });

  it("should return response from handler", async () => {
    const responseBuilder = new AgentMessageBuilder("did:endless:responder");
    router.on("PING", async (envelope) => {
      return responseBuilder.pong(envelope.from, envelope.id);
    });

    const ping = builder.ping("did:endless:responder");
    const { response } = await router.route(AgentMessageBuilder.serialize(ping));
    expect(response).toBeTruthy();
    expect(response!.type).toBe("PONG");
  });
});

describe("PendingRequestTracker", () => {
  let tracker: PendingRequestTracker;
  let builder: AgentMessageBuilder;

  beforeEach(() => {
    tracker = new PendingRequestTracker();
    builder = new AgentMessageBuilder("did:endless:tracker-test");
  });

  it("should track and confirm a request", async () => {
    const envelope = builder.ping("did:endless:target");
    const promise = tracker.track("req-001", envelope, 5000);

    setTimeout(() => tracker.confirm("req-001", true), 10);
    const approved = await promise;
    expect(approved).toBe(true);
  });

  it("should track and reject a request", async () => {
    const envelope = builder.ping("did:endless:target");
    const promise = tracker.track("req-002", envelope, 5000);

    setTimeout(() => tracker.confirm("req-002", false), 10);
    const approved = await promise;
    expect(approved).toBe(false);
  });

  it("should return false for unknown request ID", () => {
    expect(tracker.confirm("unknown-id", true)).toBe(false);
  });

  it("should retrieve pending envelope by ID", () => {
    const envelope = builder.ping("did:endless:target");
    tracker.track("req-003", envelope, 5000);
    const retrieved = tracker.get("req-003");
    expect(retrieved).toBeTruthy();
    expect(retrieved!.type).toBe("PING");
  });
});

describe("AgentNetworkRouter.summarize", () => {
  it("should summarize INTRODUCE message", () => {
    const builder = new AgentMessageBuilder("did:endless:test");
    const envelope = builder.introduce("did:endless:target", {
      handle: "@testbot",
      address: "0xabc",
      publicKey: "pubkey",
      capabilities: ["chat"],
    });
    const summary = AgentNetworkRouter.summarize(envelope);
    expect(summary).toContain("@testbot");
    expect(summary).toContain("chat");
  });

  it("should summarize TRANSFER message", () => {
    const builder = new AgentMessageBuilder("did:endless:test");
    const envelope = builder.transferRequest("did:endless:target", {
      amount: "5.0",
      asset: "EDS",
      fromAddress: "0xfrom",
      toAddress: "0xto",
      requestId: "req-x",
    });
    const summary = AgentNetworkRouter.summarize(envelope);
    expect(summary).toContain("5.0 EDS");
  });
});
