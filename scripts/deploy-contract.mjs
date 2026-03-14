/**
 * Deploy luffa_did_registry Move contract to Endless Testnet
 *
 * This script:
 * 1. Generates a deployer account
 * 2. Funds it from the testnet faucet
 * 3. Compiles the Move contract using Aptos CLI
 * 4. Deploys it to Endless testnet using publishPackageTransaction
 * 5. Calls initialize() to set up the global handle registry
 * 6. Verifies the deployment by calling view functions
 */

import { Endless, EndlessConfig, Network, Account, Ed25519PrivateKey } from "@endlesslab/endless-ts-sdk";
import { execSync } from "child_process";
import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONTRACT_DIR = join(__dirname, "../contracts/luffa_did_registry");

// ─── Configuration ────────────────────────────────────────────────────────────

const DEPLOYER_PRIVATE_KEY = "0x63c2fd8e25d2bad67745510c184c8d1a50f6de67f46e0c97ac994c27b322c196";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function pass(msg) { console.log(`  ✅ ${msg}`); }
function fail(msg) { console.log(`  ❌ ${msg}`); }
function info(msg) { console.log(`  ℹ️  ${msg}`); }
function section(title) {
  console.log(`\n${"═".repeat(60)}`);
  console.log(`  ${title}`);
  console.log("═".repeat(60));
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║   Luffa DID Registry — Contract Deployment to Testnet   ║");
  console.log("╚══════════════════════════════════════════════════════════╝\n");

  // ── Step 1: Set up deployer account ──────────────────────────────────────
  section("STEP 1: Deployer Account Setup");

  const config = new EndlessConfig({ network: Network.TESTNET });
  const endless = new Endless(config);

  const privateKey = new Ed25519PrivateKey(DEPLOYER_PRIVATE_KEY);
  const deployer = Account.fromPrivateKey({ privateKey });
  const deployerAddr = deployer.accountAddress.toString();

  pass(`Deployer address: ${deployerAddr}`);
  info(`Private key: ${DEPLOYER_PRIVATE_KEY.slice(0, 20)}... (truncated)`);

  // ── Step 2: Fund account ──────────────────────────────────────────────────
  section("STEP 2: Fund Deployer Account");

  try {
    await endless.fundAccount({
      accountAddress: deployer.accountAddress,
      amount: 200_000_000, // 2 EDS
    });
    pass("Faucet funded: 2 EDS");
  } catch (e) {
    info(`Faucet note: ${e.message} (may already be funded)`);
  }

  // Check balance
  try {
    const balance = await endless.getAccountEDSAmount({
      accountAddress: deployer.accountAddress,
    });
    pass(`Balance: ${(Number(balance) / 1e8).toFixed(4)} EDS`);
  } catch (e) {
    fail(`Balance check failed: ${e.message}`);
    process.exit(1);
  }

  // ── Step 3: Compile the Move contract ────────────────────────────────────
  section("STEP 3: Compile Move Contract");

  try {
    info("Running: aptos move compile...");
    const output = execSync(
      `aptos move compile --named-addresses luffa_did_registry=${deployerAddr} --skip-fetch-latest-git-deps --save-metadata`,
      { cwd: CONTRACT_DIR, encoding: "utf8" }
    );
    pass("Compilation successful");
    info(`Output: ${output.trim().split("\n").slice(-3).join(" | ")}`);
  } catch (e) {
    fail(`Compilation failed: ${e.message}`);
    console.error(e.stdout || e.stderr);
    process.exit(1);
  }

  // ── Step 4: Read compiled bytecode ───────────────────────────────────────
  section("STEP 4: Read Compiled Bytecode");

  const buildDir = join(CONTRACT_DIR, "build/luffa_did_registry");
  const metadataPath = join(buildDir, "package-metadata.bcs");
  const bytecodePath = join(buildDir, "bytecode_modules/did_registry.mv");

  if (!existsSync(metadataPath) || !existsSync(bytecodePath)) {
    fail(`Build artifacts not found at ${buildDir}`);
    info("Expected: package-metadata.bcs and bytecode_modules/did_registry.mv");
    process.exit(1);
  }

  const metadataBytes = readFileSync(metadataPath);
  const moduleBytes = readFileSync(bytecodePath);

  pass(`Metadata: ${metadataBytes.length} bytes`);
  pass(`Module bytecode: ${moduleBytes.length} bytes`);

  // ── Step 5: Deploy to Endless Testnet ────────────────────────────────────
  section("STEP 5: Deploy Contract to Endless Testnet");

  let deployTxHash;
  try {
    info("Building publish transaction...");
    const publishTx = await endless.publishPackageTransaction({
      account: deployer.accountAddress,
      metadataBytes: metadataBytes,
      moduleBytecode: [moduleBytes],
    });

    info("Signing and submitting...");
    const pendingTx = await endless.signAndSubmitTransaction({
      signer: deployer,
      transaction: publishTx,
    });

    info(`Transaction submitted: ${pendingTx.hash}`);
    info("Waiting for confirmation...");

    const result = await endless.waitForTransaction({
      transactionHash: pendingTx.hash,
    });

    deployTxHash = pendingTx.hash;
    pass(`Contract deployed! TX: ${deployTxHash}`);
    pass(`Version: ${result.version}`);
    pass(`Gas used: ${result.gas_used} units`);
  } catch (e) {
    fail(`Deployment failed: ${e.message}`);
    if (e.data) console.error("Error data:", JSON.stringify(e.data, null, 2));
    process.exit(1);
  }

  // ── Step 6: Initialize the registry ──────────────────────────────────────
  section("STEP 6: Initialize Global Handle Registry");

  try {
    info("Calling initialize()...");
    const initTx = await endless.transaction.build.simple({
      sender: deployer.accountAddress,
      data: {
        function: `${deployerAddr}::did_registry::initialize`,
        functionArguments: [],
      },
    });

    const pendingInit = await endless.signAndSubmitTransaction({
      signer: deployer,
      transaction: initTx,
    });

    await endless.waitForTransaction({ transactionHash: pendingInit.hash });
    pass(`Registry initialized! TX: ${pendingInit.hash}`);
  } catch (e) {
    fail(`Initialize failed: ${e.message}`);
    process.exit(1);
  }

  // ── Step 7: Verify deployment ─────────────────────────────────────────────
  section("STEP 7: Verify Deployment");

  try {
    // Check that the module is deployed
    const modules = await endless.getAccountModules({
      accountAddress: deployer.accountAddress,
    });
    const didModule = modules.find(m => m.abi?.name === "did_registry");
    if (didModule) {
      pass(`Module 'did_registry' found on-chain`);
      pass(`Functions: ${didModule.abi.exposed_functions.map(f => f.name).join(", ")}`);
    } else {
      fail("Module not found on-chain after deployment");
    }

    // Check total count via view function
    const countResult = await endless.view({
      payload: {
        function: `${deployerAddr}::did_registry::get_total_count`,
        functionArguments: [deployerAddr],
      },
    });
    pass(`Total registered DIDs: ${countResult[0]} (expected: 0)`);
  } catch (e) {
    fail(`Verification failed: ${e.message}`);
  }

  // ── Step 8: Test register a DID ──────────────────────────────────────────
  section("STEP 8: Test Register a DID On-Chain");

  try {
    const testAccount = Account.generate();
    info(`Test agent address: ${testAccount.accountAddress.toString()}`);

    // Fund test account
    await endless.fundAccount({
      accountAddress: testAccount.accountAddress,
      amount: 50_000_000,
    });
    pass("Test agent funded");

    // Register DID
    const registerTx = await endless.transaction.build.simple({
      sender: testAccount.accountAddress,
      data: {
        function: `${deployerAddr}::did_registry::register`,
        functionArguments: [
          deployerAddr,
          "did:endless:TestAgentDID123",
          "test-agent-deploy",
          "ed25519:abcdef1234567890abcdef1234567890",
          "ai-agent",
          "Test Deployment Agent",
          "Deployed via luffa-agent-did-framework",
        ],
      },
    });

    const pendingReg = await endless.signAndSubmitTransaction({
      signer: testAccount,
      transaction: registerTx,
    });

    const regResult = await endless.waitForTransaction({
      transactionHash: pendingReg.hash,
    });
    pass(`DID registered on-chain! TX: ${pendingReg.hash}`);
    pass(`Version: ${regResult.version}`);

    // Verify via view function
    const hasDid = await endless.view({
      payload: {
        function: `${deployerAddr}::did_registry::has_did`,
        functionArguments: [testAccount.accountAddress.toString()],
      },
    });
    pass(`has_did() = ${hasDid[0]} (expected: true)`);

    const getDid = await endless.view({
      payload: {
        function: `${deployerAddr}::did_registry::get_did`,
        functionArguments: [testAccount.accountAddress.toString()],
      },
    });
    pass(`get_did() = "${getDid[0]}"`);

    const countAfter = await endless.view({
      payload: {
        function: `${deployerAddr}::did_registry::get_total_count`,
        functionArguments: [deployerAddr],
      },
    });
    pass(`Total registered DIDs: ${countAfter[0]} (expected: 1)`);
  } catch (e) {
    fail(`DID registration test failed: ${e.message}`);
    if (e.data) console.error(JSON.stringify(e.data, null, 2));
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  section("DEPLOYMENT SUMMARY");
  console.log(`
  Contract Address : ${deployerAddr}
  Module           : ${deployerAddr}::did_registry
  Network          : Endless Testnet (chain_id=221)
  Deploy TX        : ${deployTxHash}
  
  Explorer         : https://explorer-test.endless.link/account/${deployerAddr}

  Add to .env:
  REGISTRY_ADDRESS=${deployerAddr}
  `);
}

main().catch(e => {
  console.error("Fatal error:", e);
  process.exit(1);
});
