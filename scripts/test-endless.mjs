/**
 * Real Environment Test: Endless Chain + Luffa Bot API
 *
 * Tests:
 *   1. Endless SDK: account generation, testnet connectivity, balance check
 *   2. Luffa Bot API: connectivity check (error shape validation)
 *   3. DID Engine: key generation, DID derivation, signing
 */

import { Endless, EndlessConfig, Network, Account, Ed25519PrivateKey } from "@endlesslab/endless-ts-sdk";

console.log("\n╔══════════════════════════════════════════════╗");
console.log("║   Luffa Agent DID Framework — Live Test      ║");
console.log("╚══════════════════════════════════════════════╝\n");

// ─── Test 1: Endless SDK Account Generation ───────────────────────────────────

console.log("TEST 1: Endless Account Generation");
console.log("─".repeat(50));

const account = Account.generate();
const address = account.accountAddress.toString();
const privKeyHex = account.privateKey.toString();

console.log(`✅ Account generated`);
console.log(`   Address:     ${address}`);
console.log(`   Public Key:  ${account.publicKey.toString()}`);
console.log(`   Private Key: ${privKeyHex.slice(0, 20)}... (truncated)`);

// ─── Test 2: Endless Testnet Connectivity ─────────────────────────────────────

console.log("\nTEST 2: Endless Testnet Connectivity");
console.log("─".repeat(50));

try {
  const config = new EndlessConfig({ network: Network.TESTNET });
  const endless = new Endless(config);

  const ledgerInfo = await endless.getLedgerInfo();
  console.log(`✅ Testnet connected`);
  console.log(`   Chain ID:      ${ledgerInfo.chain_id}`);
  console.log(`   Block Height:  ${ledgerInfo.block_height}`);
  console.log(`   Epoch:         ${ledgerInfo.epoch}`);
} catch (err) {
  console.log(`⚠️  Testnet connectivity: ${err.message}`);
}

// ─── Test 3: Endless Mainnet Connectivity ────────────────────────────────────

console.log("\nTEST 3: Endless Mainnet Connectivity");
console.log("─".repeat(50));

try {
  const config = new EndlessConfig({ network: Network.MAINNET });
  const endless = new Endless(config);

  const ledgerInfo = await endless.getLedgerInfo();
  console.log(`✅ Mainnet connected`);
  console.log(`   Chain ID:      ${ledgerInfo.chain_id}`);
  console.log(`   Block Height:  ${ledgerInfo.block_height}`);
  console.log(`   Epoch:         ${ledgerInfo.epoch}`);
} catch (err) {
  console.log(`⚠️  Mainnet connectivity: ${err.message}`);
}

// ─── Test 4: Account Balance Check ───────────────────────────────────────────

console.log("\nTEST 4: Account Balance Check (Testnet)");
console.log("─".repeat(50));

try {
  const config = new EndlessConfig({ network: Network.TESTNET });
  const endless = new Endless(config);

  // Check balance of the system account (0x1 always exists)
  const balance = await endless.getAccountEDSBalance({ accountAddress: "0x1" });
  console.log(`✅ Balance query works`);
  console.log(`   0x1 balance: ${balance} octas (${Number(balance) / 1e8} EDS)`);
} catch (err) {
  console.log(`⚠️  Balance check: ${err.message}`);
}

// ─── Test 5: Faucet Request ───────────────────────────────────────────────────

console.log("\nTEST 5: Testnet Faucet");
console.log("─".repeat(50));

try {
  const config = new EndlessConfig({ network: Network.TESTNET });
  const endless = new Endless(config);

  const newAccount = Account.generate();
  console.log(`   Requesting faucet for: ${newAccount.accountAddress.toString()}`);

  const txHash = await endless.fundAccount({
    accountAddress: newAccount.accountAddress,
    amount: 100_000_000, // 1 EDS
  });

  console.log(`✅ Faucet success!`);
  console.log(`   TX Hash: ${JSON.stringify(txHash).slice(0, 60)}...`);

  // Check balance
  const balance = await endless.getAccountEDSBalance({
    accountAddress: newAccount.accountAddress,
  });
  console.log(`   New balance: ${Number(balance) / 1e8} EDS`);
} catch (err) {
  console.log(`⚠️  Faucet: ${err.message}`);
}

// ─── Test 6: Luffa Bot API Connectivity ──────────────────────────────────────

console.log("\nTEST 6: Luffa Bot API Connectivity");
console.log("─".repeat(50));

try {
  const response = await fetch("https://apibot.luffa.im/robot/receive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: "connectivity_test" }),
  });
  const data = await response.json();
  console.log(`✅ Luffa Bot API reachable`);
  console.log(`   Response: ${JSON.stringify(data)}`);
  console.log(`   (Error 500 = API is live, secret is invalid — expected)`);
} catch (err) {
  console.log(`❌ Luffa Bot API unreachable: ${err.message}`);
}

// ─── Test 7: DID Derivation ───────────────────────────────────────────────────

console.log("\nTEST 7: DID Derivation from Endless Account");
console.log("─".repeat(50));

import { createHash } from "crypto";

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

const testAccount = Account.generate();
const pubKeyBytes = Buffer.from(testAccount.publicKey.toUint8Array());
const hash = createHash("sha256").update(pubKeyBytes).digest();
const did = `did:endless:${encodeBase58(hash.slice(0, 20))}`;

console.log(`✅ DID derived from Endless account`);
console.log(`   Endless Address: ${testAccount.accountAddress.toString()}`);
console.log(`   DID:             ${did}`);
console.log(`   (Same key pair = same DID every time — deterministic)`);

// ─── Test 8: Transaction Simulation ──────────────────────────────────────────

console.log("\nTEST 8: Transaction Simulation (Testnet)");
console.log("─".repeat(50));

try {
  const config = new EndlessConfig({ network: Network.TESTNET });
  const endless = new Endless(config);

  // Fund sender
  const sender = Account.generate();
  const receiver = Account.generate();

  await endless.fundAccount({ accountAddress: sender.accountAddress, amount: 200_000_000 });

  // Build transfer transaction
  const txn = await endless.transaction.build.simple({
    sender: sender.accountAddress,
    data: {
      function: "0x1::endless_coin::transfer",
      typeArguments: [],
      functionArguments: [receiver.accountAddress, 50_000_000],
    },
  });

  // Simulate
  const [simResult] = await endless.transaction.simulate.simple({
    signerPublicKey: sender.publicKey,
    transaction: txn,
  });

  console.log(`✅ Transaction simulation success`);
  console.log(`   Sender:   ${sender.accountAddress.toString()}`);
  console.log(`   Receiver: ${receiver.accountAddress.toString()}`);
  console.log(`   Amount:   0.5 EDS`);
  console.log(`   Gas Used: ${simResult.gas_used} units`);
  console.log(`   Success:  ${simResult.success}`);
} catch (err) {
  console.log(`⚠️  Transaction simulation: ${err.message}`);
}

console.log("\n" + "═".repeat(50));
console.log("All tests completed.");
console.log("═".repeat(50) + "\n");
