import { Endless, EndlessConfig, Network, Account, Ed25519PrivateKey } from "@endlesslab/endless-ts-sdk";
import { execSync } from "child_process";
import { readFileSync, existsSync } from "fs";

const DEPLOYER_PRIV = "0x4ecea3dfce856a0eb0c47bc6ac5243ef3149470a887d0fa3a656340ad77b81ac";
const CONTRACT_DIR = "/home/ubuntu/luffa-agent-did-framework/contracts/luffa_did_registry";

const config = new EndlessConfig({ network: Network.TESTNET });
const endless = new Endless(config);
const privateKey = new Ed25519PrivateKey(DEPLOYER_PRIV);
const deployer = Account.fromPrivateKey({ privateKey });
const deployerAddr = deployer.accountAddress.toString();

console.log("Deployer:", deployerAddr);

// Check balance using coins data (the correct API)
const coinsData = await endless.getAccountCoinsData({ accountAddress: deployer.accountAddress });
const edsBalance = coinsData.data?.[0]?.balance || "0";
console.log("Balance:", edsBalance, "units =", (Number(edsBalance)/1e8).toFixed(4), "EDS");

if (Number(edsBalance) < 1_000_000) {
  console.error("Insufficient balance for deployment");
  process.exit(1);
}

// Compile with correct address
console.log("\nCompiling Move contract...");
execSync(
  `aptos move compile --named-addresses luffa_did_registry=${deployerAddr} --skip-fetch-latest-git-deps --save-metadata`,
  { cwd: CONTRACT_DIR, stdio: "inherit" }
);
console.log("✅ Compiled!");

// Read bytecode
const metadataPath = `${CONTRACT_DIR}/build/luffa_did_registry/package-metadata.bcs`;
const bytecodePath = `${CONTRACT_DIR}/build/luffa_did_registry/bytecode_modules/did_registry.mv`;
const metadataBytes = readFileSync(metadataPath);
const moduleBytes = readFileSync(bytecodePath);
console.log(`Metadata: ${metadataBytes.length}B, Module: ${moduleBytes.length}B`);

// Deploy
console.log("\nDeploying to Endless Testnet...");
const publishTx = await endless.publishPackageTransaction({
  account: deployer.accountAddress,
  metadataBytes,
  moduleBytecode: [moduleBytes],
});
const pendingTx = await endless.signAndSubmitTransaction({ signer: deployer, transaction: publishTx });
console.log("TX submitted:", pendingTx.hash);
const result = await endless.waitForTransaction({ transactionHash: pendingTx.hash });
console.log("✅ Deployed! Version:", result.version, "Gas:", result.gas_used);

// Initialize
console.log("\nInitializing registry...");
const initTx = await endless.transaction.build.simple({
  sender: deployer.accountAddress,
  data: { function: `${deployerAddr}::did_registry::initialize`, functionArguments: [] },
});
const pendingInit = await endless.signAndSubmitTransaction({ signer: deployer, transaction: initTx });
await endless.waitForTransaction({ transactionHash: pendingInit.hash });
console.log("✅ Initialized! TX:", pendingInit.hash);

// Verify
console.log("\nVerifying...");
const modules = await endless.getAccountModules({ accountAddress: deployer.accountAddress });
const didMod = modules.find(m => m.abi?.name === "did_registry");
console.log("Module found:", !!didMod);
console.log("Functions:", didMod?.abi?.exposed_functions?.map(f => f.name).join(", "));

const count = await endless.view({
  payload: { function: `${deployerAddr}::did_registry::get_total_count`, functionArguments: [deployerAddr] }
});
console.log("Total DIDs:", count[0]);

// Test register
console.log("\nTesting DID registration...");
const testAgent = Account.generate();
await endless.fundAccount({ signer: testAgent, amount: 200_000_000 });
await new Promise(r => setTimeout(r, 3000));

const regTx = await endless.transaction.build.simple({
  sender: testAgent.accountAddress,
  data: {
    function: `${deployerAddr}::did_registry::register`,
    functionArguments: [deployerAddr, "did:endless:TestAgentLuffa001", "luffa-test-agent", "ed25519:abc123", "ai-agent", "Luffa Test Agent", "Phase 4 deployment test"],
  },
});
const pendingReg = await endless.signAndSubmitTransaction({ signer: testAgent, transaction: regTx });
await endless.waitForTransaction({ transactionHash: pendingReg.hash });
console.log("✅ DID registered! TX:", pendingReg.hash);

const hasDid = await endless.view({
  payload: { function: `${deployerAddr}::did_registry::has_did`, functionArguments: [testAgent.accountAddress.toString()] }
});
console.log("has_did:", hasDid[0]);

const getDid = await endless.view({
  payload: { function: `${deployerAddr}::did_registry::get_did`, functionArguments: [testAgent.accountAddress.toString()] }
});
console.log("get_did:", getDid[0]);

console.log(`
╔══════════════════════════════════════════════════════════╗
║              DEPLOYMENT COMPLETE ✅                      ║
╠══════════════════════════════════════════════════════════╣
║ Contract: ${deployerAddr.slice(0,20)}...
║ Module:   ::did_registry
║ Network:  Endless Testnet (chain_id=221)
║ Deploy TX: ${pendingTx.hash.slice(0,20)}...
╚══════════════════════════════════════════════════════════╝

REGISTRY_ADDRESS=${deployerAddr}
`);
