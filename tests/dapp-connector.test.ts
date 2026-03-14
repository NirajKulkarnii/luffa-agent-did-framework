/**
 * DApp Connector Tests
 */

import nacl from "tweetnacl";
import { DAppConnector } from "../src/dapp/connector.js";

describe("DAppConnector", () => {
  let connector: DAppConnector;
  let keyPair: nacl.SignKeyPair;
  const agentDID = "did:endless:test-agent";
  const agentAddress = "0xabc123def456";

  beforeEach(() => {
    keyPair = nacl.sign.keyPair();
    const publicKeyHex = Buffer.from(keyPair.publicKey).toString("hex");
    connector = new DAppConnector(
      agentDID,
      agentAddress,
      keyPair.secretKey,
      publicKeyHex,
      true // dry-run
    );
  });

  describe("Message Signing", () => {
    it("should sign a message", () => {
      const signed = connector.signMessage("Hello, World!");
      expect(signed.message).toBe("Hello, World!");
      expect(signed.signerDID).toBe(agentDID);
      expect(signed.signerAddress).toBe(agentAddress);
      expect(signed.signature).toBeTruthy();
      expect(signed.publicKey).toBeTruthy();
      expect(signed.messageHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it("should verify a valid signed message", () => {
      const signed = connector.signMessage("Test message");
      expect(DAppConnector.verifySignedMessage(signed)).toBe(true);
    });

    it("should reject a tampered signed message", () => {
      const signed = connector.signMessage("Original message");
      const tampered = { ...signed, message: "Tampered message" };
      expect(DAppConnector.verifySignedMessage(tampered)).toBe(false);
    });

    it("should produce different signatures for different messages", () => {
      const sig1 = connector.signMessage("Message 1");
      const sig2 = connector.signMessage("Message 2");
      expect(sig1.signature).not.toBe(sig2.signature);
    });

    it("should produce same signature for same message (deterministic)", () => {
      const sig1 = connector.signMessage("Same message");
      const sig2 = connector.signMessage("Same message");
      expect(sig1.signature).toBe(sig2.signature);
    });
  });

  describe("DApp Authentication", () => {
    const authRequest = {
      dappName: "TestDApp",
      dappId: "testdapp",
      permissions: ["read-balance" as const, "sign-message" as const],
      nonce: "test-nonce-123",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    };

    it("should reject auth when not approved", async () => {
      const result = await connector.processDAppAuth(authRequest, false);
      expect(result.approved).toBe(false);
      expect(result.nonce).toBe("test-nonce-123");
    });

    it("should issue auth token when approved", async () => {
      const result = await connector.processDAppAuth(authRequest, true);
      expect(result.approved).toBe(true);
      expect(result.authToken).toBeTruthy();
      expect(result.address).toBe(agentAddress);
    });

    it("should verify issued auth token", async () => {
      const result = await connector.processDAppAuth(authRequest, true);
      const verified = connector.verifyAuthToken(result.authToken!);
      expect(verified.valid).toBe(true);
      expect(verified.payload?.sub).toBe(agentDID);
    });

    it("should reject invalid auth token", () => {
      const verified = connector.verifyAuthToken("invalid.token");
      expect(verified.valid).toBe(false);
    });

    it("should list active sessions after auth", async () => {
      await connector.processDAppAuth(authRequest, true);
      const sessions = connector.listSessions();
      expect(sessions.length).toBe(1);
      expect(sessions[0].dappName).toBe("TestDApp");
    });

    it("should revoke a session", async () => {
      await connector.processDAppAuth(authRequest, true);
      const sessions = connector.listSessions();
      const sessionId = sessions[0].sessionId;
      expect(connector.revokeSession(sessionId)).toBe(true);
      expect(connector.listSessions().length).toBe(0);
    });
  });

  describe("Verifiable Credentials", () => {
    it("should issue a verifiable credential", () => {
      const vc = connector.issueCredential(
        "did:endless:subject",
        { name: "Test User", role: "developer" },
        ["AgentCredential"]
      );

      expect(vc["@context"]).toContain("https://www.w3.org/2018/credentials/v1");
      expect(vc.type).toContain("VerifiableCredential");
      expect(vc.type).toContain("AgentCredential");
      expect(vc.issuer).toBe(agentDID);
      expect(vc.credentialSubject.id).toBe("did:endless:subject");
      expect(vc.credentialSubject.name).toBe("Test User");
      expect(vc.proof.type).toBe("Ed25519Signature2020");
    });

    it("should verify a valid credential", () => {
      const vc = connector.issueCredential(
        "did:endless:subject",
        { name: "Test" },
        ["TestCredential"]
      );
      const publicKeyHex = Buffer.from(keyPair.publicKey).toString("hex");
      const result = DAppConnector.verifyCredential(vc, publicKeyHex);
      expect(result.valid).toBe(true);
    });

    it("should reject a tampered credential", () => {
      const vc = connector.issueCredential(
        "did:endless:subject",
        { name: "Test" },
        ["TestCredential"]
      );
      // Tamper with the subject
      vc.credentialSubject.name = "Tampered";
      const publicKeyHex = Buffer.from(keyPair.publicKey).toString("hex");
      const result = DAppConnector.verifyCredential(vc, publicKeyHex);
      expect(result.valid).toBe(false);
    });
  });

  describe("Mini-Program Connector (dry-run)", () => {
    it("should return dry-run response", async () => {
      const result = await connector.connectMiniProgram(
        {
          appId: "test-app",
          action: "getBalance",
          params: { address: agentAddress },
        },
        "https://api.example.com",
        "test-token"
      );
      expect(result.success).toBe(true);
      expect((result.data as Record<string, unknown>)?.dryRun).toBe(true);
    });
  });

  describe("OAuth 2.0 PKCE", () => {
    it("should generate a valid OAuth URL with PKCE", () => {
      const config = {
        clientId: "test-client",
        authorizationUrl: "https://auth.example.com/authorize",
        tokenUrl: "https://auth.example.com/token",
        redirectUri: "https://app.example.com/callback",
        scopes: ["openid", "profile"],
      };

      const { url, codeVerifier, state } = connector.generateOAuthUrl(config);

      expect(url).toContain("https://auth.example.com/authorize");
      expect(url).toContain("code_challenge_method=S256");
      expect(url).toContain("response_type=code");
      expect(codeVerifier).toBeTruthy();
      expect(state).toBeTruthy();
    });
  });

  describe("Chat Formatting", () => {
    it("should format signed message for Luffa chat", () => {
      const signed = connector.signMessage("Test");
      const formatted = connector.formatSignedMessage(signed);
      expect(formatted).toContain("Signed Message");
      expect(formatted).toContain(agentDID);
    });

    it("should format auth request for Luffa chat", () => {
      const formatted = connector.formatAuthRequest({
        dappName: "MyDApp",
        dappId: "mydapp",
        permissions: ["read-balance"],
        nonce: "xyz",
        expiresAt: new Date().toISOString(),
      });
      expect(formatted).toContain("MyDApp");
      expect(formatted).toContain("read-balance");
      expect(formatted).toContain("approve");
    });
  });
});
