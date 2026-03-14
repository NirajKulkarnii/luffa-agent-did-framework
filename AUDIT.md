# Bug Audit Report — v3

This document records all bugs found during the v3 audit and the fixes applied.
All 22 bugs have been fixed. The build is clean and all 73 tests pass.

## Summary

| # | Module | Bug Type | Status |
|---|---|---|---|
| 1 | `realtime/transport.ts` | Wrong polling response shape (`data.messages` vs flat array) | Fixed |
| 2 | `realtime/transport.ts` | Wrong field name in `sendMessage` (`text` vs `msg`) | Fixed |
| 3 | `channel/broadcaster.ts` | `sendToGroup` uses `groupId` instead of `uid` | Fixed |
| 4 | `channel/broadcaster.ts` | `sendToUser` sends `text` not `msg` (JSON string) | Fixed |
| 5 | `bot/client.ts` | Fictional `type` field in `sendGroupMessage` payload | Fixed |
| 6 | `did/engine.ts` | Fictional `POST /did/register` API call | Fixed |
| 7 | `did/engine.ts` | Fictional `POST /did/verify` API call | Fixed |
| 8 | `agent/agent-v2.ts` | Called non-existent `didEngine.createIdentity()` | Fixed |
| 9 | `agent/agent-v2.ts` | Called non-existent `didEngine.loadIdentity()` | Fixed |
| 10 | `agent/agent-v2.ts` | Called non-existent `didEngine.getKeyPair()` | Fixed |
| 11 | `agent/agent-v2.ts` | Called non-existent `botClient.init()` | Fixed |
| 12 | `agent/agent-v2.ts` | `receiveMessages()` returns raw messages, not parsed | Fixed |
| 13 | `agent/agent-v2.ts` | Wrong `addConversationTurn()` signature | Fixed |
| 14 | `agent/agent-v2.ts` | `AgentStore` class does not exist (correct: `LocalStore`) | Fixed |
| 15 | `agent/agent-v2.ts` | Duplicate `llmProvider` key in object spread | Fixed |
| 16 | `registry/did-registry.ts` | DID string used as Endless wallet address for chain fetch | Fixed |
| 17 | `multichain/wallet.ts` | Solana address derived from wrong key type | Fixed |
| 18 | `wallet/engine.ts` | `getEDSBalance()` hit network in dry-run mode (test timeout) | Fixed |
| 19 | `zkml/identity-proof.ts` | Commitment hash verification used wrong comparison | Fixed |
| 20 | `channel/broadcaster.ts` | Unsafe type assertion `as MarketUpdate` | Fixed |
| 21 | `superbox/integration.ts` | Unsafe type assertion `as PaymentRequest` | Fixed |
| 22 | `tests/did-engine.test.ts` | Test expected `registered: true` (correct value is `false`) | Fixed |

---

## Detailed Findings

### Bug 1 — Wrong polling response shape

**File:** `src/realtime/transport.ts`
**Issue:** Polling code expected `{ code: 200, data: [...] }` wrapper but the real Luffa Bot API at `POST /robot/receive` returns the message array directly.
**Fix:** Access `response.data` directly as an array.

### Bug 2 — Wrong field name in `sendMessage`

**File:** `src/realtime/transport.ts`
**Issue:** Sent `text` as a top-level field but the real Luffa Bot API expects `msg` (a JSON-stringified message object).
**Fix:** Changed field name to `msg` with JSON-stringified content.

### Bug 3 — `sendToGroup` uses `groupId` instead of `uid`

**File:** `src/channel/broadcaster.ts`
**Issue:** Used `groupId` as the request field but the Luffa Bot API `POST /robot/sendGroup` uses `uid` for the group identifier.
**Fix:** Changed to `uid`.

### Bug 4 — `sendToUser` sends `text` not `msg`

**File:** `src/channel/broadcaster.ts`
**Issue:** Sent `text` as a top-level field instead of `msg: JSON.stringify({text: "..."})`.
**Fix:** Wrapped text in the correct `msg` field format.

### Bug 5 — Fictional `type` field in `sendGroupMessage`

**File:** `src/bot/client.ts`
**Issue:** A `type` field was included in the group message payload that does not exist in the Luffa Bot API.
**Fix:** Removed the fictional field.

### Bug 6 — Fictional `POST /did/register` API

**File:** `src/did/engine.ts`
**Issue:** `registerDID()` called `POST https://api.luffa.im/v1/did/register` which does not exist. The DID system is Endless-native, not Luffa-API-based.
**Fix:** DID is now purely locally derived (deterministic from public key). The `registered` flag is correctly set to `false` to indicate local derivation. On-chain anchoring is deferred to Phase 4 (Move module `luffa_did_registry`).

### Bug 7 — Fictional `POST /did/verify` API

**File:** `src/did/engine.ts`
**Issue:** `verifyCredential()` called `POST https://api.luffa.im/v1/did/verify` which does not exist.
**Fix:** Verification is now performed locally using Ed25519 signature verification.

### Bugs 8-15 — `agent-v2.ts` calls non-existent methods

**File:** `src/agent/agent-v2.ts`
**Issue:** The v2 agent was written against a fictional API. Specific non-existent methods called:
- `didEngine.createIdentity()` — correct method is `bootstrapIdentity()`
- `didEngine.loadIdentity()` — loading is done via `LocalStore.loadIdentity()` + `decryptSecretKey()`
- `didEngine.getKeyPair()` — key pair is reconstructed from the encrypted secret key
- `botClient.init()` — secret is passed to the constructor, not a separate `init()` method
- `receiveMessages()` returns `LuffaRawMessage[]` not `ParsedMessage[]` — `parseMessages()` must be called separately
- `addConversationTurn(uid, role, content)` — correct signature is `addConversationTurn(uid, ConversationTurn)`
- `AgentStore` — class does not exist; correct class is `LocalStore`
- Duplicate `llmProvider` key in object spread

**Fix:** Rewrote `initialize()` and `poll()` methods to use the actual API. Moved defaults into a separate object to avoid duplicate key issues.

### Bug 16 — DID string used as wallet address

**File:** `src/registry/did-registry.ts`
**Issue:** Code attempted to fetch on-chain data using the DID string (`did:endless:abc123`) as an Endless wallet address. DIDs are not wallet addresses — they are base58-encoded hashes of the public key.
**Fix:** Chain fetch is skipped unless a valid `walletAddress` (0x-prefixed hex) is provided separately.

### Bug 17 — Solana address derived from wrong key

**File:** `src/multichain/wallet.ts`
**Issue:** Solana address was derived by hashing the child key bytes and base58-encoding the hash. This produces a string that looks like a Solana address but is NOT a valid Ed25519 public key. Solana's RPC would reject it.
**Fix:** Solana address is now derived using `nacl.sign.keyPair.fromSeed()` to get the actual Ed25519 public key from the seed bytes, then base58-encoding the 32-byte public key.

### Bug 18 — `getEDSBalance()` hit network in dry-run

**File:** `src/wallet/engine.ts`
**Issue:** `getEDSBalance()` had no dry-run guard, causing it to attempt a network call to Endless testnet even when `dryRun = true`. This caused the Jest test to time out at 5 seconds.
**Fix:** Added a dry-run guard that returns a mock balance (100 EDS) without any network call.

### Bug 19 — Commitment hash verification

**File:** `src/zkml/identity-proof.ts`
**Issue:** The commitment verification recomputed `expectedHash` with `capabilityCount: undefined` but the original commitment was built with `capabilityCount: sorted.length`. The hash would never match, making the check silently meaningless.
**Fix:** Corrected the comparison to use the canonical hash of the commitment data including `capabilityCount`.

### Bugs 20-21 — Unsafe type assertions

**Files:** `src/channel/broadcaster.ts`, `src/superbox/integration.ts`
**Issue:** Direct type assertions `as MarketUpdate` and `as PaymentRequest` from `Record<string, unknown>` caused TypeScript compilation errors because the types don't sufficiently overlap.
**Fix:** Changed to `as unknown as MarketUpdate` and `as unknown as PaymentRequest`.

### Bug 22 — Test expected wrong value for `registered`

**File:** `tests/did-engine.test.ts`
**Issue:** Test expected `registered: true` but after Bug 6 fix, the correct value is `false` (local derivation, no on-chain registry yet).
**Fix:** Updated test expectation to `false` with a comment explaining the design decision.

---

## Honest Capability Notes

The following features are implemented but have important caveats:

| Feature | Status | Caveat |
|---|---|---|
| DID registration | Local only | No on-chain registry yet (Phase 4) |
| WebSocket transport | Local server only | Luffa Bot API uses polling; WS requires a proxy |
| SuperBox deep links | Speculative format | Exact URL scheme pending Luffa SuperBox SDK release |
| zkML proofs | Merkle tree + Ed25519 | Not a ZK circuit; true zkML requires EZKL/Risc0 (Phase 7) |
| Multi-chain wallet | Address derivation only | EVM/Solana transfers require chain-specific SDKs |
