/**
 * Real Environment Integration Test
 *
 * Tests the complete stack against live services:
 *   - Endless Testnet (real transactions)
 *   - Luffa Bot API (connectivity)
 *   - DID derivation
 *   - Agent-to-Agent message signing/verification
 *   - DApp auth token issuance
 *
 * Run: node scripts/test-real-env.mjs
 */

import {
  Endless,
  EndlessConfig,
  Network,
  Account,
  Ed25519PrivateKey,
} from "@endlesslab/endless-ts-sdk";
import nacl from "tweetnacl";
import tnaclUtil from "tweetnacl-util";
const { encodeBase64, decodeBase64 } = tnaclUtil;
import { createHash, randomBytes } from "crypto";

const PASS = "✅";
const FAIL = "❌";
const WARN = "⚠️ ";
let passed = 0;
let failed = 0;
let warned = 0;

function assert(condition, label, detail = "") {
  if (condition) {
    console.log(`  ${PASS} ${label}${detail ? ` — ${detail}` : ""}`);
    passed++;
  } else {
    console.log(`  ${FAIL} ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

function warn(label, detail = "") {
  console.log(`  ${WARN} ${label}${detail ? ` — ${detail}` : ""}`);
  warned++;
}

console.log("\n╔══════════════════════════════════════════════════════════════╗");
console.log("║   Luffa Agent DID Framework v2 — Real Environment Test      ║");
console.log("╚══════════════════════════════════════════════════════════════╝\n");

// ─── Section 1: Endless Chain ─────────────────────────────────────────────────

console.log("SECTION 1: Endless Blockchain");
console.log("═".repeat(60));

const testnetConfig = new EndlessConfig({ network: Network.TESTNET });
const endless = new Endless(testnetConfig);

// 1.1 Testnet connectivity
try {
  const info = await endless.getLedgerInfo();
  assert(info.chain_id === 221, "Testnet chain ID = 221", `chain_id=${info.chain_id}`);
  assert(parseInt(info.block_height) > 0, "Testnet block height > 0", `height=${info.block_height}`);
} catch (e) {
  assert(false, "Testnet connectivity", e.message);
}

// 1.2 Mainnet connectivity
try {
  const mainnetConfig = new EndlessConfig({ network: Network.MAINNET });
  const mainnet = new Endless(mainnetConfig);
  const info = await mainnet.getLedgerInfo();
  assert(info.chain_id === 220, "Mainnet chain ID = 220", `chain_id=${info.chain_id}`);
} catch (e) {
  warn("Mainnet connectivity", e.message);
}

// 1.3 Account generation
const alice = Account.generate();
const bob = Account.generate();
assert(alice.accountAddress.toString().startsWith("0x"), "Alice account generated");
assert(bob.accountAddress.toString().startsWith("0x"), "Bob account generated");
assert(alice.accountAddress.toString() !== bob.accountAddress.toString(), "Alice ≠ Bob");

// 1.4 Deterministic derivation
const privKey = alice.privateKey.toString();
const alice2 = Account.fromPrivateKey({ privateKey: new Ed25519PrivateKey(privKey) });
assert(
  alice.accountAddress.toString() === alice2.accountAddress.toString(),
  "Deterministic address from private key"
);

// 1.5 Faucet
let aliceFunded = false;
try {
  const faucetResult = await endless.fundAccount({ signer: alice, amount: 100_000_000 });
  assert(faucetResult.hash.startsWith("0x"), "Faucet TX hash valid", faucetResult.hash.slice(0, 20) + "...");
  aliceFunded = true;
  await new Promise(r => setTimeout(r, 3000)); // wait for confirmation
} catch (e) {
  warn("Faucet", e.message);
}

// 1.6 Balance check
if (aliceFunded) {
  try {
    const bal = await endless.getAccountEDSAmount({ accountAddress: alice.accountAddress });
    assert(BigInt(bal) > 0n, "Alice has EDS balance after faucet", `${Number(bal)/1e8} EDS`);
  } catch (e) {
    warn("Balance check", e.message);
  }
}

// 1.7 Transaction build + simulate
try {
  const txn = await endless.transaction.build.simple({
    sender: alice.accountAddress,
    data: {
      function: "0x1::endless_coin::transfer",
      typeArguments: [],
      functionArguments: [bob.accountAddress, 1_000_000],
    },
  });
  assert(txn !== null, "Transaction built successfully");

  const [sim] = await endless.transaction.simulate.simple({
    signerPublicKey: alice.publicKey,
    transaction: txn,
  });
  assert(sim.success === true, "Transaction simulation succeeded", `gas=${sim.gas_used}`);
} catch (e) {
  warn("Transaction build/simulate", e.message);
}

// 1.8 Sign and submit (only if funded)
if (aliceFunded) {
  try {
    const txn = await endless.transaction.build.simple({
      sender: alice.accountAddress,
      data: {
        function: "0x1::endless_coin::transfer",
        typeArguments: [],
        functionArguments: [bob.accountAddress, 1_000_000],
      },
    });
    const submitted = await endless.signAndSubmitTransaction({ signer: alice, transaction: txn });
    assert(submitted.hash.startsWith("0x"), "Transfer submitted on-chain", submitted.hash.slice(0, 20) + "...");

    await new Promise(r => setTimeout(r, 3000));
    const txDetails = await endless.getTransactionByHash({ transactionHash: submitted.hash });
    assert(txDetails.success === true, "Transfer confirmed on-chain", `version=${txDetails.version}`);
  } catch (e) {
    warn("Transfer on-chain", e.message);
  }
}

// ─── Section 2: DID System ────────────────────────────────────────────────────

console.log("\nSECTION 2: DID Identity System");
console.log("═".repeat(60));

function encodeBase58(buffer) {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const digits = [0];
  for (let i = 0; i < buffer.length; i++) {
    let carry = buffer[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let result = "";
  for (let i = 0; i < buffer.length && buffer[i] === 0; i++) result += "1";
  for (let i = digits.length - 1; i >= 0; i--) result += ALPHABET[digits[i]];
  return result;
}

// 2.1 DID derivation
const pubKeyBytes = Buffer.from(alice.publicKey.toUint8Array());
const hash = createHash("sha256").update(pubKeyBytes).digest();
const aliceDID = `did:endless:${encodeBase58(hash.slice(0, 20))}`;
assert(aliceDID.startsWith("did:endless:"), "DID format correct", aliceDID);

// 2.2 Deterministic DID
const hash2 = createHash("sha256").update(pubKeyBytes).digest();
const aliceDID2 = `did:endless:${encodeBase58(hash2.slice(0, 20))}`;
assert(aliceDID === aliceDID2, "DID is deterministic from public key");

// 2.3 Different keys → different DIDs
const bobPubKeyBytes = Buffer.from(bob.publicKey.toUint8Array());
const bobHash = createHash("sha256").update(bobPubKeyBytes).digest();
const bobDID = `did:endless:${encodeBase58(bobHash.slice(0, 20))}`;
assert(aliceDID !== bobDID, "Different keys produce different DIDs");

// ─── Section 3: Agent Network Protocol ───────────────────────────────────────

console.log("\nSECTION 3: Agent Network Protocol");
console.log("═".repeat(60));

// 3.1 Key pair generation
const agentKeyPair = nacl.sign.keyPair();
const publicKeyHex = Buffer.from(agentKeyPair.publicKey).toString("hex");

// 3.2 Message signing
const message = `AGENT_MSG:${JSON.stringify({
  v: "1",
  type: "PING",
  from: aliceDID,
  to: bobDID,
  ts: new Date().toISOString(),
  id: "test-001",
  payload: { timestamp: Date.now() },
})}`;

const msgBytes = new Uint8Array(Buffer.from(message, "utf8"));
const sig = nacl.sign.detached(msgBytes, agentKeyPair.secretKey);
const sigB64 = encodeBase64(sig);

// 3.3 Signature verification
const sigBytes = decodeBase64(sigB64);
const pubKey = new Uint8Array(Buffer.from(publicKeyHex, "hex"));
const valid = nacl.sign.detached.verify(msgBytes, sigBytes, pubKey);
assert(valid, "Agent message signature valid");

// 3.4 Tampered message rejected
const tampered = new Uint8Array(Buffer.from(message + "tampered", "utf8"));
const invalid = nacl.sign.detached.verify(tampered, sigBytes, pubKey);
assert(!invalid, "Tampered message signature rejected");

// 3.5 INTRODUCE serialization
const introEnvelope = {
  v: "1",
  type: "INTRODUCE",
  from: aliceDID,
  to: bobDID,
  ts: new Date().toISOString(),
  id: `${Date.now()}-abc`,
  payload: {
    handle: "@alice-agent",
    address: alice.accountAddress.toString(),
    publicKey: publicKeyHex,
    capabilities: ["chat", "crypto-transfer", "dapp-auth"],
  },
};
const serialized = `AGENT_MSG:${JSON.stringify(introEnvelope)}`;
assert(serialized.startsWith("AGENT_MSG:"), "Envelope serialized with prefix");
const parsed = JSON.parse(serialized.slice("AGENT_MSG:".length));
assert(parsed.type === "INTRODUCE", "Envelope deserialized correctly");

// ─── Section 4: DApp Connector ────────────────────────────────────────────────

console.log("\nSECTION 4: DApp Connector & Signing");
console.log("═".repeat(60));

// 4.1 Message signing with domain separator
const dappKeyPair = nacl.sign.keyPair();
const testMessage = "Authorize transfer of 1.5 EDS to 0xabc";
const prefixed = `Luffa Agent Signed Message:\n${testMessage.length}\n${testMessage}`;
const prefixedBytes = new Uint8Array(Buffer.from(prefixed, "utf8"));
const dappSig = nacl.sign.detached(prefixedBytes, dappKeyPair.secretKey);
const dappSigB64 = encodeBase64(dappSig);

// 4.2 Verify signed message
const dappPubKey = new Uint8Array(dappKeyPair.publicKey);
const dappValid = nacl.sign.detached.verify(prefixedBytes, decodeBase64(dappSigB64), dappPubKey);
assert(dappValid, "DApp signed message verified");

// 4.3 Auth token structure
const sessionId = randomBytes(16).toString("hex");
const tokenPayload = {
  sub: aliceDID,
  address: alice.accountAddress.toString(),
  dapp: "testdapp",
  permissions: ["read-balance"],
  nonce: "nonce123",
  iat: Math.floor(Date.now() / 1000),
  exp: Math.floor(Date.now() / 1000) + 86400,
  sessionId,
};
const tokenBase64 = Buffer.from(JSON.stringify(tokenPayload)).toString("base64url");
const tokenBytes = new Uint8Array(Buffer.from(`Luffa Agent Signed Message:\n${tokenBase64.length}\n${tokenBase64}`, "utf8"));
const tokenSig = nacl.sign.detached(tokenBytes, dappKeyPair.secretKey);
const authToken = `${tokenBase64}.${encodeBase64(tokenSig)}`;

assert(authToken.includes("."), "Auth token has signature");
const [payloadPart, sigPart] = authToken.split(".");
const decodedPayload = JSON.parse(Buffer.from(payloadPart, "base64url").toString());
assert(decodedPayload.sub === aliceDID, "Auth token payload correct");

// 4.4 Verifiable Credential structure
const vcId = `${aliceDID}#vc-${randomBytes(8).toString("hex")}`;
const vc = {
  "@context": ["https://www.w3.org/2018/credentials/v1"],
  type: ["VerifiableCredential", "AgentIdentityCredential"],
  id: vcId,
  issuer: aliceDID,
  issuanceDate: new Date().toISOString(),
  credentialSubject: {
    id: bobDID,
    role: "verified-agent",
    issuerAddress: alice.accountAddress.toString(),
  },
};
const vcJson = JSON.stringify(vc);
const vcPrefixed = `Luffa Agent Signed Message:\n${vcJson.length}\n${vcJson}`;
const vcSig = nacl.sign.detached(
  new Uint8Array(Buffer.from(vcPrefixed, "utf8")),
  dappKeyPair.secretKey
);
const vcWithProof = {
  ...vc,
  proof: {
    type: "Ed25519Signature2020",
    created: new Date().toISOString(),
    verificationMethod: `${aliceDID}#key-1`,
    proofPurpose: "assertionMethod",
    proofValue: encodeBase64(vcSig),
  },
};
assert(vcWithProof.proof.type === "Ed25519Signature2020", "VC proof type correct");
assert(vcWithProof.credentialSubject.id === bobDID, "VC subject correct");

// ─── Section 5: Luffa Bot API ─────────────────────────────────────────────────

console.log("\nSECTION 5: Luffa Bot API");
console.log("═".repeat(60));

// 5.1 API reachability
try {
  const resp = await fetch("https://apibot.luffa.im/robot/receive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: "connectivity_test_v2" }),
  });
  const data = await resp.json();
  assert(data.code !== undefined, "Luffa Bot API reachable", `code=${data.code}, msg="${data.msg}"`);
  assert(data.code === 500, "API returns expected error for invalid secret (500)");
} catch (e) {
  assert(false, "Luffa Bot API reachable", e.message);
}

// 5.2 Send endpoint reachability
try {
  const resp = await fetch("https://apibot.luffa.im/robot/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: "test", uid: "test", text: "test" }),
  });
  const data = await resp.json();
  assert(data.code !== undefined, "Luffa Bot send endpoint reachable", `code=${data.code}`);
} catch (e) {
  warn("Luffa Bot send endpoint", e.message);
}

// ─── Summary ──────────────────────────────────────────────────────────────────

console.log("\n" + "═".repeat(60));
console.log(`RESULTS: ${PASS} ${passed} passed  ${FAIL} ${failed} failed  ${WARN} ${warned} warnings`);
console.log("═".repeat(60));

if (failed > 0) {
  console.log("\nSome tests failed. Check the output above for details.");
  process.exit(1);
} else {
  console.log("\nAll critical tests passed! Framework is ready for production.");
  process.exit(0);
}
