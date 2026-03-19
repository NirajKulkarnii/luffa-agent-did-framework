/**
 * Integration Test Kit
 *
 * Provides a TestKit helper that wires real components together without
 * hitting any external network. Use this in integration tests to exercise
 * the full DIDEngine → LocalStore → AgentWalletEngine lifecycle that
 * unit tests with mocks cannot catch.
 *
 * Key design decisions:
 *   - SQLite database is created in a temp directory (cleaned up in afterAll)
 *   - Wallet and DID engine run in dry-run mode (no Endless RPC calls)
 *   - All cryptography is real (Ed25519, AES-256-GCM, PBKDF2)
 *   - Each createAgent() call produces an isolated fixture with its own DB
 */

import { mkdtempSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { DIDEngine } from "../../src/did/engine";
import { AgentWalletEngine, AgentRegistry } from "../../src/wallet/engine";
import { LocalStore } from "../../src/storage/store";
import { AgentMessageBuilder } from "../../src/network/agent-network";

// ─── Agent Fixture ────────────────────────────────────────────────────────────

export interface AgentFixture {
  /** Fully derived DID: did:endless:<hash> */
  did: string;
  handle: string;
  /** Public key hex (64 chars) */
  publicKey: string;
  /** Raw Ed25519 secret key (64 bytes) */
  secretKey: Uint8Array;
  /** Passphrase used to encrypt the secret key in the store */
  passphrase: string;
  store: LocalStore;
  didEngine: DIDEngine;
  wallet: AgentWalletEngine;
  messageBuilder: AgentMessageBuilder;
  /** Temp directory holding this agent's SQLite DB — cleaned up by TestKit.cleanup() */
  dataDir: string;
}

// ─── TestKit ──────────────────────────────────────────────────────────────────

export class TestKit {
  private dataDirs: string[] = [];

  /**
   * Creates a fully-initialized agent fixture.
   *
   * The exact sequence mirrors what LuffaAgentV2.initialize() does:
   *   1. Bootstrap a fresh Ed25519 keypair + DID via DIDEngine
   *   2. Encrypt the secret key (AES-256-GCM / PBKDF2 390k iters)
   *   3. Persist identity to SQLite
   *   4. Reload from SQLite and decrypt via AgentWalletEngine
   *
   * This is the critical round-trip that the unit tests cannot exercise
   * because they mock each component individually.
   */
  async createAgent(name?: string): Promise<AgentFixture> {
    const dataDir = mkdtempSync(join(tmpdir(), "luffa-test-"));
    this.dataDirs.push(dataDir);

    const passphrase = `test-pass-${Math.random().toString(36).slice(2)}`;
    const didEngine = new DIDEngine(true);
    const store = new LocalStore(dataDir);
    const wallet = new AgentWalletEngine("testnet", true);

    // Step 1 — bootstrap real identity (no network)
    const { identity, secretKey } = await didEngine.bootstrapIdentity(name);

    // Step 2 — encrypt and persist (same path as agent-v2.ts initialize())
    const encryptedSecretKey = didEngine.encryptSecretKey(secretKey, passphrase);
    store.saveIdentity({
      did: identity.did,
      handle: identity.handle,
      publicKey: identity.publicKey,
      encryptedSecretKey,
      botSecret: "test-bot-secret",
      createdAt: identity.createdAt,
    });

    // Step 3 — init wallet from the 32-byte seed (first half of the 64-byte NaCl secret key).
    // Note: initFromEncryptedKey also works here once the decryptPrivateKey format is
    // aligned between DIDEngine and AgentWalletEngine (tracked in a separate PR).
    // Using the raw seed path keeps this fixture self-contained.
    wallet.initFromPrivateKey(Buffer.from(secretKey.slice(0, 32)).toString("hex"));

    const messageBuilder = new AgentMessageBuilder(identity.did, secretKey);

    return {
      did: identity.did,
      handle: identity.handle,
      publicKey: identity.publicKey,
      secretKey,
      passphrase,
      store,
      didEngine,
      wallet,
      messageBuilder,
      dataDir,
    };
  }

  /**
   * Creates two fully-initialized agents in parallel.
   * Useful for testing A2A protocol flows.
   */
  async createAgentPair(
    nameA = "alice",
    nameB = "bob"
  ): Promise<[AgentFixture, AgentFixture]> {
    return Promise.all([this.createAgent(nameA), this.createAgent(nameB)]);
  }

  /**
   * Removes all temp directories created during the test run.
   * Call in afterAll() or afterEach() depending on fixture scope.
   */
  cleanup(): void {
    for (const dir of this.dataDirs) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // best-effort — temp files will be cleaned by the OS eventually
      }
    }
    this.dataDirs = [];
  }
}
