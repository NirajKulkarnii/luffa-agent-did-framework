export * from "./types/index.js";
export * from "./did/engine.js";
export * from "./bot/client.js";
export * from "./storage/store.js";
export * from "./agent/agent.js";
export * from "./agent/agent-v2.js";
export * from "./wallet/engine.js";
export * from "./network/agent-network.js";
export * from "./dapp/connector.js";
export * from "./multichain/wallet.js";
// Exclude types already exported from ./types/index.js
export {
  REGISTRY_CONTRACT,
  REGISTRY_RPC,
  DIDRegistration,
  RegistryLookupResult,
  OnChainRegisterParams,
  DIDRegistry,
  getRegistry,
} from "./registry/did-registry.js";
// Exclude AgentCapability — conflicts with ./network/agent-network.js
export {
  CapabilityCommitment,
  IdentityProof,
  MerkleProof,
  ProofVerificationResult,
  ZkMLIdentityProver,
  ZkMLIdentityVerifier,
  DEFAULT_AGENT_CAPABILITIES,
} from "./zkml/identity-proof.js";
export * from "./channel/broadcaster.js";
export * from "./superbox/integration.js";
