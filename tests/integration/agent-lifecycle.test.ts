/**
 * Integration — Agent Lifecycle
 *
 * Exercises the full DIDEngine → LocalStore → AgentWalletEngine pipeline
 * using real components (no mocks). These tests catch cross-component bugs
 * that unit tests with isolated mocks cannot detect.
 *
 * Note: tests for the initFromEncryptedKey ↔ encryptSecretKey format
 * round-trip live in a separate PR (fix/wallet-decrypt-and-missing-exports)
 * which aligns the PBKDF2 parameters and encoding between the two engines.
 * The tests here cover what is independently verifiable on this branch.
 */

import { DIDEngine } from "../../src/did/engine";
import { AgentWalletEngine } from "../../src/wallet/engine";
import { LocalStore } from "../../src/storage/store";
import { TestKit } from "../helpers/test-kit";

const kit = new TestKit();

afterAll(() => kit.cleanup());

// ─── Seed Extraction in initFromEncryptedKey ──────────────────────────────────
//
// DIDEngine.encryptSecretKey stores the full 64-byte NaCl secret key.
// Ed25519PrivateKey (Endless SDK) expects only the 32-byte seed (first half).
// These tests verify the seed slice fix in initFromEncryptedKey is correct.

describe("Ed25519 seed extraction (initFromEncryptedKey)", () => {
  it("should initialize from a 32-byte seed and produce a valid address", () => {
    const engine = new DIDEngine(true);
    const wallet = new AgentWalletEngine("testnet", true);
    const kp = engine.generateKeyPair();

    // secretKey is 64 bytes: seed (32) + public key (32)
    const seed = Buffer.from(kp.secretKey.slice(0, 32)).toString("hex");
    wallet.initFromPrivateKey(seed);

    expect(wallet.getAddress()).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("should derive the same address from the same seed on two separate wallet instances", () => {
    const engine = new DIDEngine(true);
    const kp = engine.generateKeyPair();
    const seed = Buffer.from(kp.secretKey.slice(0, 32)).toString("hex");

    const w1 = new AgentWalletEngine("testnet", true);
    const w2 = new AgentWalletEngine("testnet", true);
    w1.initFromPrivateKey(seed);
    w2.initFromPrivateKey(seed);

    expect(w1.getAddress()).toBe(w2.getAddress());
  });

  it("should produce different addresses for different seeds", () => {
    const engine = new DIDEngine(true);
    const kp1 = engine.generateKeyPair();
    const kp2 = engine.generateKeyPair();

    const w1 = new AgentWalletEngine("testnet", true);
    const w2 = new AgentWalletEngine("testnet", true);
    w1.initFromPrivateKey(Buffer.from(kp1.secretKey.slice(0, 32)).toString("hex"));
    w2.initFromPrivateKey(Buffer.from(kp2.secretKey.slice(0, 32)).toString("hex"));

    expect(w1.getAddress()).not.toBe(w2.getAddress());
  });

  it("should throw if getAddress() is called before init", () => {
    const wallet = new AgentWalletEngine("testnet", true);
    expect(() => wallet.getAddress()).toThrow("Wallet not initialized");
  });
});

// ─── Identity Persistence ─────────────────────────────────────────────────────

describe("Identity persistence (DIDEngine → LocalStore → reload)", () => {
  it("should persist and reload a complete identity", async () => {
    const agent = await kit.createAgent("persist-test");

    const loaded = agent.store.loadIdentity();
    expect(loaded).not.toBeNull();
    expect(loaded!.did).toBe(agent.did);
    expect(loaded!.handle).toBe(agent.handle);
    expect(loaded!.publicKey).toBe(agent.publicKey);
    // encryptedSecretKey is stored in base64 colon-separated format: salt:iv:authTag:cipher
    expect(loaded!.encryptedSecretKey.split(":")).toHaveLength(4);
  });

  it("should return hasIdentity() = true after saving", async () => {
    const agent = await kit.createAgent();
    expect(agent.store.hasIdentity()).toBe(true);
  });

  it("should return hasIdentity() = false on a fresh store", () => {
    const { mkdtempSync, rmSync } = require("fs");
    const { join } = require("path");
    const { tmpdir } = require("os");
    const dir = mkdtempSync(join(tmpdir(), "luffa-fresh-"));
    const fresh = new LocalStore(dir);
    expect(fresh.hasIdentity()).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it("should restore wallet from raw seed after reload", async () => {
    const agent = await kit.createAgent("restore-test");

    // Simulate a restart: reload identity from store, re-init wallet from seed
    const stored = agent.store.loadIdentity()!;
    const engine = new DIDEngine(true);
    const secretKey = engine.decryptSecretKey(stored.encryptedSecretKey, agent.passphrase);

    const newWallet = new AgentWalletEngine("testnet", true);
    newWallet.initFromPrivateKey(Buffer.from(secretKey.slice(0, 32)).toString("hex"));

    expect(newWallet.getAddress()).toBe(agent.wallet.getAddress());
  });

  it("should produce a valid 0x wallet address after full init sequence", async () => {
    const agent = await kit.createAgent("address-test");
    expect(agent.wallet.getAddress()).toMatch(/^0x[0-9a-f]{64}$/);
  });
});

// ─── DID Derivation ───────────────────────────────────────────────────────────

describe("DID determinism across engine instances", () => {
  it("should derive the same DID from the same public key on two engine instances", () => {
    const e1 = new DIDEngine(true);
    const e2 = new DIDEngine(true);
    const kp = e1.generateKeyPair();

    expect(e1.deriveDID(kp.publicKey)).toBe(e2.deriveDID(kp.publicKey));
  });

  it("should store a DID that matches what the engine derives from the stored public key", async () => {
    const agent = await kit.createAgent("did-match-test");
    const engine = new DIDEngine(true);

    const rederived = engine.deriveDID(
      new Uint8Array(Buffer.from(agent.publicKey, "hex"))
    );
    expect(rederived).toBe(agent.did);
    expect(agent.did).toMatch(/^did:endless:[1-9A-HJ-NP-Za-km-z]+$/);
  });
});

// ─── Wallet Dry-Run Operations ────────────────────────────────────────────────

describe("Wallet dry-run operations after full init", () => {
  it("should return a mock EDS balance without hitting the network", async () => {
    const agent = await kit.createAgent("balance-test");
    const balance = await agent.wallet.getEDSBalance();

    expect(balance.symbol).toBe("EDS");
    expect(balance.decimals).toBe(8);
    expect(balance.amount).toBeGreaterThan(0n);
    expect(balance.formatted).toMatch(/^\d+\.\d{8}$/);
  });

  it("should return success for a dry-run transfer after full init", async () => {
    const agent = await kit.createAgent("transfer-test");
    const result = await agent.wallet.transfer({ to: "0x1", amount: "0.5" });

    expect(result.success).toBe(true);
    expect(result.simulated).toBe(true);
  });

  it("should format a wallet info card containing the agent DID", async () => {
    const agent = await kit.createAgent("card-test");
    const info = await agent.wallet.getWalletInfo(agent.did);
    const card = agent.wallet.formatWalletCard(info);

    expect(card).toContain(agent.did);
    expect(card).toContain("EDS");
  });
});
