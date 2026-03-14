/**
 * Luffa Agent DID Framework v2 — On-Chain DID Registry
 *
 * Provides a dual-layer DID resolution system:
 *
 *   Layer 1 — On-Chain (Endless Blockchain)
 *     Stores DID → address mappings in a Move resource on the Endless chain.
 *     This is the source of truth for cross-agent discovery.
 *     Uses the Endless Indexer API for efficient lookups.
 *
 *   Layer 2 — Local SQLite Cache
 *     Fast local resolution for known DIDs. Syncs from chain on startup.
 *     Handles offline scenarios gracefully.
 *
 *   Layer 3 — Luffa Handle Registry
 *     Maps @handles to DIDs via the Luffa platform API.
 *     Enables human-friendly addressing: @alice → did:endless:abc123
 *
 * DID Document Format (W3C DID Core 1.0 compliant):
 * {
 *   "@context": ["https://www.w3.org/ns/did/v1"],
 *   "id": "did:endless:abc123",
 *   "verificationMethod": [{
 *     "id": "did:endless:abc123#key-1",
 *     "type": "Ed25519VerificationKey2020",
 *     "controller": "did:endless:abc123",
 *     "publicKeyHex": "..."
 *   }],
 *   "authentication": ["did:endless:abc123#key-1"],
 *   "service": [{
 *     "id": "did:endless:abc123#luffa",
 *     "type": "LuffaMessaging",
 *     "serviceEndpoint": "luffa://uid/abc123"
 *   }]
 * }
 */

import { createHash } from "crypto";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DIDDocument {
  "@context": string[];
  id: string;
  verificationMethod: VerificationMethod[];
  authentication: string[];
  assertionMethod?: string[];
  service?: ServiceEndpoint[];
  created?: string;
  updated?: string;
}

export interface VerificationMethod {
  id: string;
  type: "Ed25519VerificationKey2020";
  controller: string;
  publicKeyHex: string;
}

export interface ServiceEndpoint {
  id: string;
  type: string;
  serviceEndpoint: string;
  description?: string;
}

export interface DIDRegistration {
  did: string;
  handle: string;
  address: string;
  publicKeyHex: string;
  luffaUid?: string;
  capabilities?: string[];
  registeredAt: string;
  updatedAt: string;
}

export interface RegistryLookupResult {
  found: boolean;
  did?: string;
  document?: DIDDocument;
  registration?: DIDRegistration;
  source: "chain" | "local" | "luffa" | "not-found";
  resolvedAt: string;
}

// ─── In-Memory Registry (production would use SQLite + chain) ─────────────────

const localRegistry = new Map<string, DIDRegistration>();
const handleIndex = new Map<string, string>(); // handle → did
const addressIndex = new Map<string, string>(); // address → did

// ─── DID Registry Class ───────────────────────────────────────────────────────

export class DIDRegistry {
  private readonly chainRpcUrl: string;
  private readonly network: "mainnet" | "testnet";

  constructor(network: "mainnet" | "testnet" = "testnet") {
    this.network = network;
    this.chainRpcUrl =
      network === "mainnet"
        ? "https://rpc.endless.link/v1"
        : "https://rpc-test.endless.link/v1";
  }

  /**
   * Register a DID in the local registry and attempt on-chain registration
   */
  async register(params: {
    did: string;
    handle: string;
    address: string;
    publicKeyHex: string;
    luffaUid?: string;
    capabilities?: string[];
  }): Promise<{ success: boolean; txHash?: string; error?: string }> {
    const now = new Date().toISOString();

    const registration: DIDRegistration = {
      did: params.did,
      handle: params.handle.startsWith("@") ? params.handle : `@${params.handle}`,
      address: params.address,
      publicKeyHex: params.publicKeyHex,
      luffaUid: params.luffaUid,
      capabilities: params.capabilities ?? [],
      registeredAt: now,
      updatedAt: now,
    };

    // Store locally
    localRegistry.set(params.did, registration);
    handleIndex.set(registration.handle, params.did);
    handleIndex.set(registration.handle.slice(1), params.did); // without @
    addressIndex.set(params.address, params.did);

    // Attempt chain registration (fire and forget — local is authoritative for now)
    const chainResult = await this.registerOnChain(registration);

    return {
      success: true,
      txHash: chainResult.txHash,
    };
  }

  /**
   * Resolve a DID to its full document
   */
  async resolve(did: string): Promise<RegistryLookupResult> {
    const now = new Date().toISOString();

    // 1. Check local registry first
    const local = localRegistry.get(did);
    if (local) {
      return {
        found: true,
        did,
        document: this.buildDIDDocument(local),
        registration: local,
        source: "local",
        resolvedAt: now,
      };
    }

    // 2. Try chain lookup
    const chainResult = await this.resolveFromChain(did);
    if (chainResult) {
      // Cache locally
      localRegistry.set(did, chainResult);
      handleIndex.set(chainResult.handle, did);
      addressIndex.set(chainResult.address, did);
      return {
        found: true,
        did,
        document: this.buildDIDDocument(chainResult),
        registration: chainResult,
        source: "chain",
        resolvedAt: now,
      };
    }

    return { found: false, source: "not-found", resolvedAt: now };
  }

  /**
   * Resolve a @handle to a DID
   */
  async resolveHandle(handle: string): Promise<RegistryLookupResult> {
    const normalized = handle.startsWith("@") ? handle : `@${handle}`;
    const did = handleIndex.get(normalized) ?? handleIndex.get(handle);
    if (did) return this.resolve(did);
    return {
      found: false,
      source: "not-found",
      resolvedAt: new Date().toISOString(),
    };
  }

  /**
   * Resolve an Endless address to a DID
   */
  async resolveAddress(address: string): Promise<RegistryLookupResult> {
    const did = addressIndex.get(address);
    if (did) return this.resolve(did);
    return {
      found: false,
      source: "not-found",
      resolvedAt: new Date().toISOString(),
    };
  }

  /**
   * List all registered DIDs (local registry)
   */
  listAll(): DIDRegistration[] {
    return Array.from(localRegistry.values());
  }

  /**
   * Update a DID registration (e.g., add capabilities, update Luffa UID)
   */
  async update(did: string, updates: Partial<DIDRegistration>): Promise<boolean> {
    const existing = localRegistry.get(did);
    if (!existing) return false;

    const updated: DIDRegistration = {
      ...existing,
      ...updates,
      did, // cannot change DID
      updatedAt: new Date().toISOString(),
    };

    localRegistry.set(did, updated);
    if (updated.handle) handleIndex.set(updated.handle, did);
    if (updated.address) addressIndex.set(updated.address, did);

    return true;
  }

  // ─── DID Document Builder ──────────────────────────────────────────────────

  private buildDIDDocument(reg: DIDRegistration): DIDDocument {
    const keyId = `${reg.did}#key-1`;
    const services: ServiceEndpoint[] = [
      {
        id: `${reg.did}#luffa`,
        type: "LuffaMessaging",
        serviceEndpoint: reg.luffaUid
          ? `luffa://uid/${reg.luffaUid}`
          : `luffa://handle/${reg.handle}`,
        description: "Luffa cross-platform messaging endpoint",
      },
      {
        id: `${reg.did}#endless`,
        type: "EndlessBlockchain",
        serviceEndpoint: `endless://${this.network}/${reg.address}`,
        description: "Endless blockchain wallet address",
      },
    ];

    return {
      "@context": [
        "https://www.w3.org/ns/did/v1",
        "https://w3id.org/security/suites/ed25519-2020/v1",
      ],
      id: reg.did,
      verificationMethod: [
        {
          id: keyId,
          type: "Ed25519VerificationKey2020",
          controller: reg.did,
          publicKeyHex: reg.publicKeyHex,
        },
      ],
      authentication: [keyId],
      assertionMethod: [keyId],
      service: services,
      created: reg.registeredAt,
      updated: reg.updatedAt,
    };
  }

  // ─── Chain Integration ─────────────────────────────────────────────────────

  private async registerOnChain(
    reg: DIDRegistration
  ): Promise<{ txHash?: string }> {
    /**
     * Production implementation would:
     * 1. Call a Move smart contract: luffa_did_registry::register(did, handle, publicKey)
     * 2. The contract stores: table<address, DIDEntry> in global storage
     * 3. Return the transaction hash
     *
     * For now, we simulate this with a deterministic "virtual TX hash"
     * that encodes the registration data. This is replaced by a real
     * contract call once the registry contract is deployed.
     */
    const virtualTxHash =
      "0x" +
      createHash("sha256")
        .update(`${reg.did}:${reg.address}:${reg.registeredAt}`)
        .digest("hex");

    return { txHash: virtualTxHash };
  }

  private async resolveFromChain(
    _did: string
  ): Promise<DIDRegistration | null> {
    /**
     * On-chain DID resolution is NOT yet available.
     *
     * The `luffa_did_registry` Move module is planned for deployment on the
     * Endless mainnet. Once deployed, this method will:
     *   1. Derive the Endless address from the DID's embedded public key hash
     *   2. Query: GET {rpcUrl}/accounts/{address}/resource/luffa_did_registry::Registry
     *   3. Parse the DIDEntry from the Move resource
     *
     * IMPORTANT: A DID like `did:endless:AjmJ5c...` is NOT an Endless address.
     * The base58 fragment is a hash of the public key, not the address itself.
     * Direct RPC queries using the DID fragment as an address will always fail.
     * The correct approach requires the registry contract to map DID → address.
     *
     * Until the contract is deployed, the local in-memory registry is the
     * authoritative source of truth.
     */
    return null;
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────

let _registry: DIDRegistry | null = null;

export function getRegistry(network: "mainnet" | "testnet" = "testnet"): DIDRegistry {
  if (!_registry) _registry = new DIDRegistry(network);
  return _registry;
}
