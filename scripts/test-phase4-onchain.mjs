/**
 * Phase 4 End-to-End Test: On-Chain DID Registry
 *
 * Tests the full lifecycle of on-chain DID operations:
 *   1. Connect to the deployed registry contract
 *   2. Register a new DID for a test agent
 *   3. Resolve the DID from chain
 *   4. Update the DID record
 *   5. Add a service endpoint
 *   6. Verify all operations via view functions
 *   7. Check total count
 *
 * Contract: 0x7a10399d5b3a096f67de7ae23399f77aac2ce5eab90909d47992730cb45ca2d0
 * Network:  Endless Testnet (chain_id=221)
 */

import { Endless, EndlessConfig, Network, Account, Ed25519PrivateKey } from "@endlesslab/endless-ts-sdk";

const CONTRACT_ADDR = "0x7a10399d5b3a096f67de7ae23399f77aac2ce5eab90909d47992730cb45ca2d0";
const RPC_URL = "https://rpc-test.endless.link/v1";

const config = new EndlessConfig({ network: Network.TESTNET });
const endless = new Endless(config);

let passed = 0;
let failed = 0;

function ok(label, value) {
  console.log(`  ✅ ${label}: ${JSON.stringify(value)}`);
  passed++;
}

function fail(label, err) {
  console.log(`  ❌ ${label}: ${err}`);
  failed++;
}

async function viewFn(fn, args) {
  const resp = await fetch(`${RPC_URL}/view`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ function: `${CONTRACT_ADDR}::did_registry::${fn}`, type_arguments: [], arguments: args }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
  return resp.json();
}

async function callFn(signer, fn, args) {
  const txn = await endless.transaction.build.simple({
    sender: signer.accountAddress,
    data: {
      function: `${CONTRACT_ADDR}::did_registry::${fn}`,
      functionArguments: args,
    },
  });
  const pending = await endless.signAndSubmitTransaction({ signer, transaction: txn });
  const result = await endless.waitForTransaction({ transactionHash: pending.hash });
  return { hash: pending.hash, success: result.success, version: result.version, gas: result.gas_used };
}

async function main() {
  console.log("╔══════════════════════════════════════════════════════════════╗");
  console.log("║   Phase 4: On-Chain DID Registry — End-to-End Test          ║");
  console.log("╠══════════════════════════════════════════════════════════════╣");
  console.log(`║   Contract: ${CONTRACT_ADDR.slice(0, 20)}...                    ║`);
  console.log("║   Network:  Endless Testnet (chain_id=221)                   ║");
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  // ── Test 1: Verify contract is deployed ──────────────────────────────────
  console.log("Test 1: Verify contract deployment");
  try {
    const modules = await endless.getAccountModules({ accountAddress: CONTRACT_ADDR });
    const didMod = modules.find(m => m.abi?.name === "did_registry");
    if (!didMod) throw new Error("Module not found");
    const fns = didMod.abi?.exposed_functions?.map(f => f.name) ?? [];
    ok("Module deployed", `${fns.length} functions: ${fns.slice(0, 5).join(", ")}...`);
  } catch (e) { fail("Module deployment check", e.message); }

  // ── Test 2: Check total count (should be >= 1 from previous test) ────────
  console.log("\nTest 2: Get total DID count from chain");
  try {
    const count = await viewFn("get_total_count", [CONTRACT_ADDR]);
    ok("Total DIDs on chain", count[0]);
  } catch (e) { fail("get_total_count", e.message); }

  // ── Test 3: Create a fresh test agent and fund it ────────────────────────
  console.log("\nTest 3: Create and fund test agent");
  const agent = Account.generate();
  const agentAddr = agent.accountAddress.toString();
  try {
    await endless.fundAccount({ signer: agent, amount: 200_000_000 });
    await new Promise(r => setTimeout(r, 3000));
    ok("Agent created & funded", agentAddr.slice(0, 20) + "...");
  } catch (e) { fail("Fund agent", e.message); }

  // ── Test 4: Register DID on-chain ────────────────────────────────────────
  console.log("\nTest 4: Register DID on-chain");
  const testDID = `did:endless:${agentAddr.slice(2, 30)}`;
  let registerTxHash;
  try {
    const result = await callFn(agent, "register", [
      CONTRACT_ADDR,
      testDID,
      `phase4-test-${Date.now()}`,
      agent.publicKey.toString(),
      "ai-agent",
      "Phase 4 Test Agent",
      "Automated Phase 4 end-to-end test for Luffa Agent DID Framework",
    ]);
    registerTxHash = result.hash;
    ok("DID registered on-chain", `TX: ${result.hash.slice(0, 20)}... | Gas: ${result.gas}`);
  } catch (e) { fail("Register DID", e.message); }

  // ── Test 5: Verify has_did ───────────────────────────────────────────────
  console.log("\nTest 5: Verify has_did view function");
  try {
    const hasDid = await viewFn("has_did", [agentAddr]);
    if (hasDid[0] !== true) throw new Error(`Expected true, got ${hasDid[0]}`);
    ok("has_did", hasDid[0]);
  } catch (e) { fail("has_did", e.message); }

  // ── Test 6: Resolve DID from chain ──────────────────────────────────────
  console.log("\nTest 6: Resolve DID from chain");
  try {
    const getDid = await viewFn("get_did", [agentAddr]);
    if (!getDid[0].startsWith("did:endless:")) throw new Error(`Invalid DID: ${getDid[0]}`);
    ok("get_did", getDid[0]);
  } catch (e) { fail("get_did", e.message); }

  // ── Test 7: Get handle from chain ────────────────────────────────────────
  console.log("\nTest 7: Get handle from chain");
  try {
    const getHandle = await viewFn("get_handle", [agentAddr]);
    ok("get_handle", getHandle[0]);
  } catch (e) { fail("get_handle", e.message); }

  // ── Test 8: Get public key from chain ────────────────────────────────────
  console.log("\nTest 8: Get public key from chain");
  try {
    const getPk = await viewFn("get_public_key", [agentAddr]);
    ok("get_public_key", getPk[0].slice(0, 20) + "...");
  } catch (e) { fail("get_public_key", e.message); }

  // ── Test 9: Check is_active ──────────────────────────────────────────────
  console.log("\nTest 9: Check is_active");
  try {
    const isActive = await viewFn("is_active", [agentAddr]);
    if (isActive[0] !== true) throw new Error(`Expected true, got ${isActive[0]}`);
    ok("is_active", isActive[0]);
  } catch (e) { fail("is_active", e.message); }

  // ── Test 10: Update DID record ───────────────────────────────────────────
  console.log("\nTest 10: Update DID record on-chain");
  try {
    const result = await callFn(agent, "update", [
      "Updated Phase 4 Test Agent",
      "Updated description — Phase 4 complete!",
    ]);
    ok("DID updated on-chain", `TX: ${result.hash.slice(0, 20)}... | Gas: ${result.gas}`);
  } catch (e) { fail("Update DID", e.message); }

  // ── Test 11: Add service endpoint ────────────────────────────────────────
  console.log("\nTest 11: Add service endpoint on-chain");
  try {
    const result = await callFn(agent, "add_service", [
      `${testDID}#luffa`,
      "LuffaMessaging",
      `luffa://agent/${agentAddr.slice(2, 20)}`,
    ]);
    ok("Service endpoint added", `TX: ${result.hash.slice(0, 20)}... | Gas: ${result.gas}`);
  } catch (e) { fail("Add service", e.message); }

  // ── Test 12: Set zkML commitment ─────────────────────────────────────────
  console.log("\nTest 12: Set zkML commitment on-chain");
  try {
    const mockCommitment = "0x" + "a".repeat(64); // 32-byte mock commitment
    const result = await callFn(agent, "set_zkml_commitment", [mockCommitment]);
    ok("zkML commitment set", `TX: ${result.hash.slice(0, 20)}... | Gas: ${result.gas}`);
  } catch (e) { fail("Set zkML commitment", e.message); }

  // ── Test 13: Verify zkML commitment ─────────────────────────────────────
  console.log("\nTest 13: Verify zkML commitment from chain");
  try {
    const commitment = await viewFn("get_zkml_commitment", [agentAddr]);
    // commitment[0] is a vector<u8> returned as an array of numbers
    const commitHex = Array.isArray(commitment[0])
      ? '0x' + Buffer.from(commitment[0]).toString('hex').slice(0, 20) + '...'
      : String(commitment[0]).slice(0, 20) + '...';
    ok("get_zkml_commitment", commitHex);
  } catch (e) { fail("get_zkml_commitment", e.message); }

  // ── Test 14: Get version (update counter) ───────────────────────────────
  console.log("\nTest 14: Get version (update counter)");
  try {
    const version = await viewFn("get_version", [agentAddr]);
    ok("get_version", version[0]);
  } catch (e) { fail("get_version", e.message); }

  // ── Test 15: Final count check ───────────────────────────────────────────
  console.log("\nTest 15: Final total count check");
  try {
    const count = await viewFn("get_total_count", [CONTRACT_ADDR]);
    ok("Final total DIDs", count[0]);
  } catch (e) { fail("Final count", e.message); }

  // ── Summary ──────────────────────────────────────────────────────────────
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log(`║   Results: ${passed} passed, ${failed} failed                              ║`);
  console.log("╠══════════════════════════════════════════════════════════════╣");
  console.log(`║   Contract: ${CONTRACT_ADDR.slice(0, 20)}...                    ║`);
  if (registerTxHash) {
    console.log(`║   Register TX: ${registerTxHash.slice(0, 20)}...                  ║`);
  }
  console.log("║   Explorer: https://explorer.endless.link/account/           ║");
  console.log("║             ...7a10399d5b3a096f67de7ae23399f77aac2ce5ea       ║");
  console.log("║             ?network=testnet                                  ║");
  console.log("╚══════════════════════════════════════════════════════════════╝");

  if (failed > 0) process.exit(1);
}

main().catch(e => {
  console.error("Fatal:", e.message);
  process.exit(1);
});
