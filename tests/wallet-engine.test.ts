/**
 * Wallet Engine Tests
 *
 * Tests the AgentWalletEngine and AgentRegistry with real Endless testnet.
 * All on-chain tests use testnet — no mainnet funds are ever touched.
 */

import { AgentWalletEngine, AgentRegistry } from "../src/wallet/engine.js";
import { Account } from "@endlesslab/endless-ts-sdk";

describe("AgentWalletEngine", () => {
  let wallet: AgentWalletEngine;

  beforeEach(() => {
    wallet = new AgentWalletEngine("testnet", true); // dry-run
  });

  describe("Key Initialization", () => {
    it("should initialize from a raw private key", () => {
      const account = Account.generate();
      const privKeyHex = account.privateKey.toString().replace("0x", "");
      wallet.initFromPrivateKey(privKeyHex);
      expect(wallet.getAddress()).toBeTruthy();
      expect(wallet.getAddress()).toMatch(/^0x[0-9a-f]{64}$/);
    });

    it("should derive deterministic address from same private key", () => {
      const account = Account.generate();
      const privKeyHex = account.privateKey.toString().replace("0x", "");

      const wallet1 = new AgentWalletEngine("testnet", true);
      const wallet2 = new AgentWalletEngine("testnet", true);
      wallet1.initFromPrivateKey(privKeyHex);
      wallet2.initFromPrivateKey(privKeyHex);

      expect(wallet1.getAddress()).toBe(wallet2.getAddress());
    });

    it("should throw if getAddress() called before init", () => {
      expect(() => wallet.getAddress()).toThrow("Wallet not initialized");
    });
  });

  describe("Balance Formatting", () => {
    it("should format EDS balance correctly", async () => {
      const account = Account.generate();
      wallet.initFromPrivateKey(account.privateKey.toString().replace("0x", ""));
      const balance = await wallet.getEDSBalance();
      expect(balance.symbol).toBe("EDS");
      expect(balance.decimals).toBe(8);
      expect(balance.formatted).toMatch(/^\d+\.\d{8}$/);
    });
  });

  describe("Transfer (dry-run)", () => {
    it("should return success in dry-run mode", async () => {
      const account = Account.generate();
      wallet.initFromPrivateKey(account.privateKey.toString().replace("0x", ""));

      const result = await wallet.transfer({
        to: "0x1",
        amount: "1.0",
      });

      expect(result.success).toBe(true);
      expect(result.simulated).toBe(true);
    });
  });

  describe("Faucet (dry-run)", () => {
    it("should return error on mainnet", async () => {
      const mainnetWallet = new AgentWalletEngine("mainnet", true);
      const account = Account.generate();
      mainnetWallet.initFromPrivateKey(account.privateKey.toString().replace("0x", ""));
      const result = await mainnetWallet.requestFaucet();
      expect(result.success).toBe(false);
      expect(result.error).toContain("testnet");
    });
  });

  describe("Wallet Card Formatting", () => {
    it("should format wallet card for Luffa chat", async () => {
      const account = Account.generate();
      wallet.initFromPrivateKey(account.privateKey.toString().replace("0x", ""));
      const info = await wallet.getWalletInfo("did:endless:testDID");
      const card = wallet.formatWalletCard(info);
      expect(card).toContain("Agent Wallet");
      expect(card).toContain("did:endless:testDID");
      expect(card).toContain("EDS");
    });
  });
});

describe("AgentRegistry", () => {
  let registry: AgentRegistry;

  beforeEach(() => {
    // Reset singleton for tests
    (AgentRegistry as unknown as { instance: undefined }).instance = undefined;
    registry = AgentRegistry.getInstance();
  });

  it("should register and lookup agents", () => {
    registry.register(
      "did:endless:agent1",
      "0xabc123",
      "@agent1",
      "pubkey1"
    );
    const entry = registry.lookup("did:endless:agent1");
    expect(entry).toBeTruthy();
    expect(entry!.address).toBe("0xabc123");
    expect(entry!.handle).toBe("@agent1");
  });

  it("should return undefined for unknown DID", () => {
    expect(registry.lookup("did:endless:unknown")).toBeUndefined();
  });

  it("should lookup by address", () => {
    registry.register("did:endless:agent2", "0xdef456", "@agent2", "pubkey2");
    const entry = registry.lookupByAddress("0xdef456");
    expect(entry).toBeTruthy();
    expect(entry!.did).toBe("did:endless:agent2");
  });

  it("should return all registered agents", () => {
    registry.register("did:endless:a1", "0x1", "@a1", "pk1");
    registry.register("did:endless:a2", "0x2", "@a2", "pk2");
    expect(registry.all().length).toBeGreaterThanOrEqual(2);
  });
});
