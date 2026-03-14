import { Endless, EndlessConfig, Network, Account, Ed25519PrivateKey } from "@endlesslab/endless-ts-sdk";
import { readFileSync } from "fs";

// Funded deployer account (10 EDS from testnet faucet, seq=1)
const DEPLOYER_PRIVATE_KEY = "0x63c2fd8e25d2bad67745510c184c8d1a50f6de67f46e0c97ac994c27b322c196";

const config = new EndlessConfig({ network: Network.TESTNET });
const endless = new Endless(config);

async function deploy() {
  console.log("=== Luffa DID Registry Contract Deployment ===\n");
  
  // Create account from private key
  const privateKey = new Ed25519PrivateKey(DEPLOYER_PRIVATE_KEY);
  const account = Account.fromPrivateKey({ privateKey });
  const addr = account.accountAddress.toString();
  console.log("Deployer address:", addr);
  
  // Check balance
  try {
    const balance = await endless.getAccountEDSAmount({ accountAddress: account.accountAddress });
    console.log("Balance:", balance, "EDS");
  } catch (e) {
    console.log("Balance check error:", e.message);
  }
  
  // Read the compiled bytecode
  const CONTRACT_DIR = "/home/ubuntu/luffa-agent-did-framework/contracts/luffa_did_registry";
  const metadataBytes = readFileSync(`${CONTRACT_DIR}/build/luffa_did_registry/package-metadata.bcs`);
  const moduleBytes = readFileSync(`${CONTRACT_DIR}/build/luffa_did_registry/bytecode_modules/did_registry.mv`);
  
  console.log("\nPackage metadata:", metadataBytes.length, "bytes");
  console.log("Module bytecode:", moduleBytes.length, "bytes");
  const bytecodeVersion = moduleBytes.readUInt32LE(4);
  console.log("Bytecode version:", bytecodeVersion, bytecodeVersion === 6 ? "(OK - Endless compatible)" : "(WARNING: may not be compatible)");
  
  // Build the publish transaction
  console.log("\nBuilding publish transaction...");
  const txn = await endless.publishPackageTransaction({
    account: account.accountAddress,
    metadataBytes: metadataBytes,
    moduleBytecode: [moduleBytes],
  });
  
  console.log("Signing and submitting...");
  const committedTxn = await endless.signAndSubmitTransaction({
    signer: account,
    transaction: txn,
  });
  
  console.log("Transaction submitted:", committedTxn.hash);
  console.log("Waiting for confirmation...");
  
  const result = await endless.waitForTransaction({ transactionHash: committedTxn.hash });
  
  if (result.success) {
    console.log("\n✅ CONTRACT DEPLOYED SUCCESSFULLY!");
    console.log("Transaction hash:", committedTxn.hash);
    console.log("Block version:", result.version);
    console.log("Gas used:", result.gas_used);
    console.log("\nContract address:", addr);
    console.log("Module: " + addr + "::did_registry");
    console.log("\nExplorer: https://explorer.endless.link/txn/" + committedTxn.hash + "?network=testnet");
  } else {
    console.log("❌ Deployment failed:", result.vm_status);
  }
}

deploy().catch(console.error);
