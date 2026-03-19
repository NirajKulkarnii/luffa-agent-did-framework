/**
 * Agent Wallet Engine
 *
 * Provides every AI Agent with a sovereign, self-custodied wallet on the
 * Endless blockchain. The same Ed25519 key pair used for the DID is also
 * the on-chain signing key — one identity, one key, two layers (DID + wallet).
 *
 * Capabilities:
 *   - Derive Endless account from the agent's DID private key
 *   - Check EDS (native coin) and FA-token balances
 *   - Send EDS or any Fungible Asset to any address or DID
 *   - Receive assets (just expose the address — no action needed)
 *   - Request testnet faucet funds
 *   - Build, simulate, sign, and submit transactions
 *   - Query transaction history
 *   - Approve / reject incoming transfer requests via Luffa chat
 */

import {
  Endless,
  EndlessConfig,
  Network,
  Account,
  Ed25519PrivateKey,
  AccountAddress,
} from "@endlesslab/endless-ts-sdk";
import { createCipheriv, createDecipheriv, randomBytes, pbkdf2Sync } from "crypto";

// ─── Types ────────────────────────────────────────────────────────────────────

export type WalletNetwork = "mainnet" | "testnet" | "devnet";

export interface WalletConfig {
  network: WalletNetwork;
  /** AES-256-GCM encrypted private key hex (same as DID engine stores) */
  encryptedPrivateKeyHex: string;
  /** Optional: override RPC URL */
  rpcUrl?: string;
}

export interface TokenBalance {
  symbol: string;
  name: string;
  amount: bigint;
  decimals: number;
  /** Human-readable amount */
  formatted: string;
  assetType: string;
}

export interface TransferRequest {
  /** Endless address OR did:endless: identifier */
  to: string;
  /** Amount in human-readable units (e.g., "1.5" for 1.5 EDS) */
  amount: string;
  /** Asset type — defaults to EDS native coin */
  assetType?: string;
  /** Optional memo stored in transaction payload */
  memo?: string;
  /** If true, simulate only — do not submit */
  simulate?: boolean;
}

export interface TransferResult {
  success: boolean;
  txHash?: string;
  version?: string;
  gasUsed?: number;
  error?: string;
  simulated?: boolean;
}

export interface WalletInfo {
  address: string;
  did: string;
  network: WalletNetwork;
  balances: TokenBalance[];
}

// ─── Constants ────────────────────────────────────────────────────────────────

const NETWORK_MAP: Record<WalletNetwork, Network> = {
  mainnet: Network.MAINNET,
  testnet: Network.TESTNET,
  devnet: Network.DEVNET,
};

const EDS_DECIMALS = 8;
const EDS_ASSET_TYPE = "0x1::endless_coin::EndlessCoin";

// ─── Wallet Engine ────────────────────────────────────────────────────────────

export class AgentWalletEngine {
  private endless: Endless;
  private account: Account | null = null;
  private network: WalletNetwork;
  private dryRun: boolean;

  constructor(network: WalletNetwork = "testnet", dryRun = false) {
    this.network = network;
    this.dryRun = dryRun;
    const config = new EndlessConfig({ network: NETWORK_MAP[network] });
    this.endless = new Endless(config);
  }

  // ─── Key Management ──────────────────────────────────────────────────────────

  /**
   * Initialises the wallet from an AES-256-GCM encrypted private key.
   * The same passphrase used by the DID engine must be provided.
   */
  async initFromEncryptedKey(encryptedHex: string, passphrase: string): Promise<void> {
    const decrypted = this.decryptPrivateKey(encryptedHex, passphrase);
    // DIDEngine stores the full 64-byte NaCl secret key (seed + public key).
    // Ed25519PrivateKey expects only the 32-byte seed (first half).
    const seedHex = decrypted.slice(0, 64);
    const privateKey = new Ed25519PrivateKey(seedHex);
    this.account = Account.fromPrivateKey({ privateKey });
  }

  /**
   * Initialises the wallet directly from a raw private key hex.
   * Use only in secure server-side contexts.
   */
  initFromPrivateKey(privateKeyHex: string): void {
    const privateKey = new Ed25519PrivateKey(privateKeyHex);
    this.account = Account.fromPrivateKey({ privateKey });
  }

  /**
   * Initialises the wallet from a BIP-39 mnemonic and derivation path.
   */
  initFromMnemonic(mnemonic: string, path = "m/44'/637'/0'/0'/0'"): void {
    this.account = Account.fromDerivationPath({ path, mnemonic });
  }

  getAddress(): string {
    this.assertInit();
    return this.account!.accountAddress.toString();
  }

  getPublicKey(): string {
    this.assertInit();
    return this.account!.publicKey.toString();
  }

  // ─── Balance ─────────────────────────────────────────────────────────────────

  /**
   * Returns the EDS (native coin) balance.
   */
  async getEDSBalance(address?: string): Promise<TokenBalance> {
    const addr = address ?? this.getAddress();

    // In dry-run mode, return a mock balance without hitting the network
    if (this.dryRun) {
      return {
        symbol: "EDS",
        name: "Endless Coin",
        amount: 100_00000000n, // 100 EDS
        decimals: EDS_DECIMALS,
        formatted: "100.00000000",
        assetType: EDS_ASSET_TYPE,
      };
    }

    try {
      const raw = await this.endless.getAccountEDSAmount({
        accountAddress: addr,
      });
      return {
        symbol: "EDS",
        name: "Endless Coin",
        amount: BigInt(raw.toString()),
        decimals: EDS_DECIMALS,
        formatted: this.formatAmount(BigInt(raw.toString()), EDS_DECIMALS),
        assetType: EDS_ASSET_TYPE,
      };
    } catch {
      return {
        symbol: "EDS",
        name: "Endless Coin",
        amount: 0n,
        decimals: EDS_DECIMALS,
        formatted: "0.00000000",
        assetType: EDS_ASSET_TYPE,
      };
    }
  }

  /**
   * Returns all coin/FA balances for the account.
   */
  async getAllBalances(address?: string): Promise<TokenBalance[]> {
    const addr = address ?? this.getAddress();

    // In dry-run mode, return mock balances without hitting the network
    if (this.dryRun) {
      return [await this.getEDSBalance(addr)]; // getEDSBalance already handles dry-run
    }

    const balances: TokenBalance[] = [];

    // Native EDS
    balances.push(await this.getEDSBalance(addr));

    // FA tokens via account coins data
    try {
      const coinsData = await this.endless.getAccountCoinsData({
        accountAddress: addr,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const coinsArray = Array.isArray(coinsData) ? coinsData : Array.from((coinsData as unknown) as Iterable<Record<string, unknown>>);
      for (const coin of coinsArray) {
        if (coin.asset_type === EDS_ASSET_TYPE) continue; // already added
        const decimals = coin.metadata?.decimals ?? 8;
        const amount = BigInt(coin.amount?.toString() ?? "0");
        balances.push({
          symbol: coin.metadata?.symbol ?? "???",
          name: coin.metadata?.name ?? "Unknown Token",
          amount,
          decimals,
          formatted: this.formatAmount(amount, decimals),
          assetType: coin.asset_type ?? "",
        });
      }
    } catch {
      // Non-fatal — account may not have any FA tokens yet
    }

    return balances;
  }

  // ─── Transfer ────────────────────────────────────────────────────────────────

  /**
   * Transfers EDS or any FA token to a recipient.
   * The recipient can be an Endless address (0x...) or a did:endless: identifier.
   *
   * @example
   *   await wallet.transfer({ to: "0xabc...", amount: "1.5" });
   *   await wallet.transfer({ to: "did:endless:3xwD...", amount: "0.5" });
   */
  async transfer(req: TransferRequest): Promise<TransferResult> {
    this.assertInit();

    if (this.dryRun) {
      console.log(`[DRY-RUN] Would transfer ${req.amount} EDS to ${req.to}`);
      return { success: true, simulated: true };
    }

    try {
      // Resolve DID to address if needed
      const toAddress = req.to.startsWith("did:endless:")
        ? await this.resolveDIDToAddress(req.to)
        : req.to;

      const assetType = req.assetType ?? EDS_ASSET_TYPE;
      const decimals = assetType === EDS_ASSET_TYPE ? EDS_DECIMALS : 8;
      const amountOctas = this.parseAmount(req.amount, decimals);

      // Build transaction
      const txn = await this.endless.transaction.build.simple({
        sender: this.account!.accountAddress,
        data: {
          function: "0x1::endless_coin::transfer",
          typeArguments: [],
          functionArguments: [AccountAddress.from(toAddress), amountOctas],
        },
      });

      // Simulate first
      const [sim] = await this.endless.transaction.simulate.simple({
        signerPublicKey: this.account!.publicKey,
        transaction: txn,
      });

      if (!sim.success) {
        return {
          success: false,
          error: `Simulation failed: ${JSON.stringify(sim.vm_status)}`,
          simulated: true,
        };
      }

      if (req.simulate) {
        return {
          success: true,
          gasUsed: parseInt(sim.gas_used),
          simulated: true,
        };
      }

      // Submit
      const submitted = await this.endless.signAndSubmitTransaction({
        signer: this.account!,
        transaction: txn,
      });

      return {
        success: true,
        txHash: submitted.hash,
        gasUsed: parseInt(sim.gas_used),
        simulated: false,
      };
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Requests testnet faucet funds (testnet only).
   */
  async requestFaucet(amount = 100_000_000): Promise<TransferResult> {
    this.assertInit();
    if (this.network !== "testnet") {
      return { success: false, error: "Faucet only available on testnet" };
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await (this.endless as any).fundAccount({
        signer: this.account!,
        amount,
      });
      return { success: true, txHash: (result as { hash: string }).hash };
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // ─── Transaction History ──────────────────────────────────────────────────────

  /**
   * Returns recent transactions for the account.
   */
  async getTransactionHistory(
    address?: string,
    limit = 10
  ): Promise<Array<{
    hash: string;
    type: string;
    success: boolean;
    timestamp: string;
    version: string;
  }>> {
    const addr = address ?? this.getAddress();
    try {
      const txns = await this.endless.getAccountTransactions({
        accountAddress: addr,
        options: { limit },
      });
      return txns.map((tx: Record<string, unknown>) => ({
        hash: (tx.hash as string) ?? "",
        type: (tx.type as string) ?? "",
        success: Boolean(tx.success),
        timestamp: (tx.timestamp as string) ?? "",
        version: (tx.version as string) ?? "",
      }));
    } catch {
      return [];
    }
  }

  /**
   * Returns a transaction by its hash.
   */
  async getTransaction(hash: string): Promise<Record<string, unknown> | null> {
    try {
      return (await this.endless.getTransactionByHash({
        transactionHash: hash,
      })) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  // ─── DID Resolution ───────────────────────────────────────────────────────────

  /**
   * Resolves a did:endless: identifier to an Endless blockchain address.
   *
   * The DID is derived from the public key, so the address IS the DID document
   * verification method. We use the Endless name service or a local registry
   * to resolve DID → address.
   *
   * For now: the DID encodes the public key hash, and the address is derived
   * from the same key — so we store the mapping in the local agent registry.
   */
  async resolveDIDToAddress(did: string): Promise<string> {
    // In production: query the Endless DID registry contract
    // For now: look up in local agent registry (populated when agents introduce themselves)
    const registry = AgentRegistry.getInstance();
    const entry = registry.lookup(did);
    if (entry) return entry.address;
    throw new Error(`Cannot resolve DID to address: ${did}. Agent not in registry.`);
  }

  // ─── Wallet Info ─────────────────────────────────────────────────────────────

  async getWalletInfo(did: string): Promise<WalletInfo> {
    this.assertInit();
    const balances = await this.getAllBalances();
    return {
      address: this.getAddress(),
      did,
      network: this.network,
      balances,
    };
  }

  // ─── Message Formatting ───────────────────────────────────────────────────────

  /**
   * Formats a wallet info card for display in Luffa chat.
   */
  formatWalletCard(info: WalletInfo): string {
    const lines = [
      `💼 *Agent Wallet*`,
      ``,
      `🔑 DID: \`${info.did}\``,
      `📍 Address: \`${info.address}\``,
      `🌐 Network: ${info.network}`,
      ``,
      `💰 *Balances:*`,
    ];
    for (const bal of info.balances) {
      lines.push(`  • ${bal.formatted} ${bal.symbol}`);
    }
    return lines.join("\n");
  }

  /**
   * Formats a transfer confirmation message for Luffa chat.
   */
  formatTransferConfirmation(req: TransferRequest, result: TransferResult): string {
    if (!result.success) {
      return `❌ Transfer failed: ${result.error}`;
    }
    const lines = [
      `✅ *Transfer ${result.simulated ? "(simulated)" : "confirmed"}*`,
      ``,
      `📤 To: \`${req.to}\``,
      `💸 Amount: ${req.amount} EDS`,
    ];
    if (result.txHash) {
      lines.push(`🔗 TX: \`${result.txHash}\``);
    }
    if (result.gasUsed) {
      lines.push(`⛽ Gas: ${result.gasUsed} units`);
    }
    return lines.join("\n");
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────

  private formatAmount(amount: bigint, decimals: number): string {
    const divisor = BigInt(10 ** decimals);
    const whole = amount / divisor;
    const frac = amount % divisor;
    return `${whole}.${frac.toString().padStart(decimals, "0")}`;
  }

  private parseAmount(human: string, decimals: number): bigint {
    const [whole, frac = ""] = human.split(".");
    const fracPadded = frac.padEnd(decimals, "0").slice(0, decimals);
    return BigInt(whole) * BigInt(10 ** decimals) + BigInt(fracPadded);
  }

  private decryptPrivateKey(encryptedHex: string, passphrase: string): string {
    const encrypted = Buffer.from(encryptedHex, "hex");
    const salt = encrypted.slice(0, 32);
    const iv = encrypted.slice(32, 48);
    const tag = encrypted.slice(48, 64);
    const ciphertext = encrypted.slice(64);
    const key = pbkdf2Sync(passphrase, salt, 100_000, 32, "sha256");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("hex");
  }

  private assertInit(): void {
    if (!this.account) {
      throw new Error(
        "Wallet not initialized. Call initFromEncryptedKey(), initFromPrivateKey(), or initFromMnemonic() first."
      );
    }
  }
}

// ─── Agent Registry (in-memory, persisted to SQLite by the store) ─────────────

/**
 * Singleton registry mapping DID → { address, handle, publicKey }.
 * Populated when agents exchange introduction messages.
 */
export class AgentRegistry {
  private static instance: AgentRegistry;
  private entries = new Map<string, { did: string; address: string; handle: string; publicKey: string }>();

  static getInstance(): AgentRegistry {
    if (!AgentRegistry.instance) {
      AgentRegistry.instance = new AgentRegistry();
    }
    return AgentRegistry.instance;
  }

  register(did: string, address: string, handle: string, publicKey: string): void {
    this.entries.set(did, { did, address, handle, publicKey });
  }

  lookup(did: string): { did: string; address: string; handle: string; publicKey: string } | undefined {
    return this.entries.get(did);
  }

  lookupByAddress(address: string): { did: string; address: string; handle: string; publicKey: string } | undefined {
    for (const entry of this.entries.values()) {
      if (entry.address.toLowerCase() === address.toLowerCase()) return entry;
    }
    return undefined;
  }

  all(): Array<{ did: string; address: string; handle: string; publicKey: string }> {
    return Array.from(this.entries.values());
  }

  size(): number {
    return this.entries.size;
  }
}
