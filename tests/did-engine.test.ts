/**
 * Tests for the DID Engine
 *
 * Run: npm test
 */

import { DIDEngine } from "../src/did/engine";

describe("DIDEngine", () => {
  let engine: DIDEngine;

  beforeEach(() => {
    engine = new DIDEngine(true); // dry-run mode
  });

  // ── Key Generation ──────────────────────────────────────────────────────

  describe("generateKeyPair", () => {
    it("should generate a valid Ed25519 key pair", () => {
      const keyPair = engine.generateKeyPair();
      expect(keyPair.publicKey).toBeInstanceOf(Uint8Array);
      expect(keyPair.secretKey).toBeInstanceOf(Uint8Array);
      expect(keyPair.publicKey.length).toBe(32);
      expect(keyPair.secretKey.length).toBe(64);
      expect(keyPair.publicKeyHex).toMatch(/^[0-9a-f]{64}$/);
      expect(keyPair.secretKeyHex).toMatch(/^[0-9a-f]{128}$/);
    });

    it("should generate unique key pairs on each call", () => {
      const kp1 = engine.generateKeyPair();
      const kp2 = engine.generateKeyPair();
      expect(kp1.publicKeyHex).not.toBe(kp2.publicKeyHex);
    });
  });

  // ── DID Derivation ──────────────────────────────────────────────────────

  describe("deriveDID", () => {
    it("should derive a DID with the correct prefix", () => {
      const keyPair = engine.generateKeyPair();
      const did = engine.deriveDID(keyPair.publicKey);
      expect(did).toMatch(/^did:endless:/);
    });

    it("should produce deterministic DIDs for the same public key", () => {
      const keyPair = engine.generateKeyPair();
      const did1 = engine.deriveDID(keyPair.publicKey);
      const did2 = engine.deriveDID(keyPair.publicKey);
      expect(did1).toBe(did2);
    });

    it("should produce different DIDs for different public keys", () => {
      const kp1 = engine.generateKeyPair();
      const kp2 = engine.generateKeyPair();
      expect(engine.deriveDID(kp1.publicKey)).not.toBe(engine.deriveDID(kp2.publicKey));
    });
  });

  // ── Handle Derivation ───────────────────────────────────────────────────

  describe("deriveHandle", () => {
    it("should derive a handle with the correct format", () => {
      const keyPair = engine.generateKeyPair();
      const handle = engine.deriveHandle(keyPair.publicKey);
      expect(handle).toMatch(/^agent-[0-9a-f]{8}$/);
    });
  });

  // ── Encryption / Decryption ─────────────────────────────────────────────

  describe("encryptSecretKey / decryptSecretKey", () => {
    it("should encrypt and decrypt a secret key correctly", () => {
      const keyPair = engine.generateKeyPair();
      const passphrase = "test-passphrase-123";

      const encrypted = engine.encryptSecretKey(keyPair.secretKey, passphrase);
      expect(typeof encrypted).toBe("string");
      expect(encrypted.split(":").length).toBe(4); // salt:iv:authTag:ciphertext

      const decrypted = engine.decryptSecretKey(encrypted, passphrase);
      expect(decrypted).toEqual(keyPair.secretKey);
    });

    it("should fail to decrypt with a wrong passphrase", () => {
      const keyPair = engine.generateKeyPair();
      const encrypted = engine.encryptSecretKey(keyPair.secretKey, "correct-passphrase");

      expect(() => {
        engine.decryptSecretKey(encrypted, "wrong-passphrase");
      }).toThrow();
    });

    it("should produce different ciphertexts for the same key (due to random salt/iv)", () => {
      const keyPair = engine.generateKeyPair();
      const passphrase = "same-passphrase";
      const enc1 = engine.encryptSecretKey(keyPair.secretKey, passphrase);
      const enc2 = engine.encryptSecretKey(keyPair.secretKey, passphrase);
      expect(enc1).not.toBe(enc2);
    });
  });

  // ── Message Signing ─────────────────────────────────────────────────────

  describe("signMessage / verifySignature", () => {
    it("should sign and verify a message correctly", () => {
      const keyPair = engine.generateKeyPair();
      const message = "Hello, Luffa!";

      const signature = engine.signMessage(message, keyPair.secretKey);
      expect(typeof signature).toBe("string");

      const isValid = engine.verifySignature(message, signature, keyPair.publicKeyHex);
      expect(isValid).toBe(true);
    });

    it("should reject a tampered message", () => {
      const keyPair = engine.generateKeyPair();
      const signature = engine.signMessage("original message", keyPair.secretKey);
      const isValid = engine.verifySignature("tampered message", signature, keyPair.publicKeyHex);
      expect(isValid).toBe(false);
    });

    it("should reject a signature from a different key", () => {
      const kp1 = engine.generateKeyPair();
      const kp2 = engine.generateKeyPair();
      const message = "Hello!";
      const signature = engine.signMessage(message, kp1.secretKey);
      const isValid = engine.verifySignature(message, signature, kp2.publicKeyHex);
      expect(isValid).toBe(false);
    });
  });

  // ── DID Registration (dry-run) ──────────────────────────────────────────

  describe("registerDID (dry-run)", () => {
    it("should return a mock registration result in dry-run mode", async () => {
      const keyPair = engine.generateKeyPair();
      const result = await engine.registerDID("test-agent", keyPair.publicKeyHex);

      expect(result.did).toMatch(/^did:endless:/);
      expect(result.handle).toBe("test-agent");
      // registered is false: DID is locally derived (on-chain registry is a future phase)
      expect(result.registered).toBe(false);
    });
  });

  // ── Full Bootstrap ──────────────────────────────────────────────────────

  describe("bootstrapIdentity (dry-run)", () => {
    it("should create a complete identity", async () => {
      const { identity, secretKey } = await engine.bootstrapIdentity("my-test-agent");

      expect(identity.did).toMatch(/^did:endless:/);
      expect(identity.handle).toBe("my-test-agent");
      expect(identity.publicKey).toMatch(/^[0-9a-f]{64}$/);
      expect(secretKey).toBeInstanceOf(Uint8Array);
      expect(secretKey.length).toBe(64);
    });
  });
});
