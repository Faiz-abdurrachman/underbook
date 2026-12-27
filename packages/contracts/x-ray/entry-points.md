# Entry Point Map

> UnderbookGuard | 8 entry points | 8 permissionless | 0 role-gated | 0 admin-only

---

## Protocol Flow Paths

### Direct Wallet Flow (Trader)

`constructor(minSlaWindow, maxSlaWindow)` → `registerOrderSLA(commitment, tdxRoot, slaWindowSec)`
├─→ `confirmSettlement(commitment, settlementProofDigest)`  ◄── status == ACTIVE
├─→ `cancelOrderSLA(commitment, cancelDigest)`              ◄── status == ACTIVE
└─→ `triggerSlaBreach(commitment, breachEvidenceDigest)`    ◄── status == ACTIVE, block.timestamp >= slaDeadline

### Gasless EIP-712 Relayer Flow (Relayer submitting Trader signature)

`[constructor above]` → `registerOrderSLAWithSig(trader, commitment, tdxRoot, slaWindowSec, sigDeadline, sig)`  ◄── valid EIP-712 sig, block.timestamp <= sigDeadline
├─→ `confirmSettlementWithSig(trader, commitment, settlementProofDigest, sigDeadline, sig)`  ◄── status == ACTIVE, fresh nonce
├─→ `cancelOrderSLAWithSig(trader, commitment, cancelDigest, sigDeadline, sig)`              ◄── status == ACTIVE, fresh nonce
└─→ `triggerSlaBreachWithSig(trader, commitment, breachEvidenceDigest, sigDeadline, sig)`    ◄── status == ACTIVE, block.timestamp >= slaDeadline, fresh nonce

---

## Permissionless

### `UnderbookGuard.registerOrderSLA()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Trader (`msg.sender`) |
| Parameters | `orderCommitment` (user-controlled), `tdxCreationRoot` (user-controlled), `slaWindowSec` (user-controlled) |
| Call chain | `→ UnderbookGuard._registerOrderSLA() → UnderbookGuard.computeRecordId()` |
| State modified | `_orders[recordId]`, `_traderCommitments[msg.sender]`, `totalCommitments` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

### `UnderbookGuard.confirmSettlement()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Trader (`msg.sender`) |
| Parameters | `orderCommitment` (user-controlled), `settlementProofDigest` (user-controlled) |
| Call chain | `→ UnderbookGuard._confirmSettlement() → UnderbookGuard._requireActiveOrder()` |
| State modified | `_orders[recordId].status`, `_orders[recordId].resolvedAt`, `_orders[recordId].resolutionDigest` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

### `UnderbookGuard.cancelOrderSLA()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Trader (`msg.sender`) |
| Parameters | `orderCommitment` (user-controlled), `cancelDigest` (user-controlled) |
| Call chain | `→ UnderbookGuard._cancelOrderSLA() → UnderbookGuard._requireActiveOrder()` |
| State modified | `_orders[recordId].status`, `_orders[recordId].resolvedAt`, `_orders[recordId].resolutionDigest` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

### `UnderbookGuard.triggerSlaBreach()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Trader (`msg.sender`) |
| Parameters | `orderCommitment` (user-controlled), `breachEvidenceDigest` (user-controlled) |
| Call chain | `→ UnderbookGuard._triggerSlaBreach() → UnderbookGuard._requireActiveOrder()` |
| State modified | `_orders[recordId].status`, `_orders[recordId].resolvedAt`, `_orders[recordId].resolutionDigest` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

### `UnderbookGuard.registerOrderSLAWithSig()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Any relayer (authorized by `trader` EIP-712 signature) |
| Parameters | `trader` (user-signed), `orderCommitment` (user-signed), `tdxCreationRoot` (user-signed), `slaWindowSec` (user-signed), `sigDeadline` (user-signed), `signature` (user-signed) |
| Call chain | `→ Nonces._useNonce() → UnderbookGuard._verifySigner() → ECDSA.tryRecoverCalldata() → UnderbookGuard._registerOrderSLA()` |
| State modified | `_nonces[trader]`, `_orders[recordId]`, `_traderCommitments[trader]`, `totalCommitments` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

### `UnderbookGuard.confirmSettlementWithSig()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Any relayer (authorized by `trader` EIP-712 signature) |
| Parameters | `trader` (user-signed), `orderCommitment` (user-signed), `settlementProofDigest` (user-signed), `sigDeadline` (user-signed), `signature` (user-signed) |
| Call chain | `→ Nonces._useNonce() → UnderbookGuard._verifySigner() → ECDSA.tryRecoverCalldata() → UnderbookGuard._confirmSettlement()` |
| State modified | `_nonces[trader]`, `_orders[recordId].status`, `_orders[recordId].resolvedAt`, `_orders[recordId].resolutionDigest` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

### `UnderbookGuard.cancelOrderSLAWithSig()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Any relayer (authorized by `trader` EIP-712 signature) |
| Parameters | `trader` (user-signed), `orderCommitment` (user-signed), `cancelDigest` (user-signed), `sigDeadline` (user-signed), `signature` (user-signed) |
| Call chain | `→ Nonces._useNonce() → UnderbookGuard._verifySigner() → ECDSA.tryRecoverCalldata() → UnderbookGuard._cancelOrderSLA()` |
| State modified | `_nonces[trader]`, `_orders[recordId].status`, `_orders[recordId].resolvedAt`, `_orders[recordId].resolutionDigest` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

### `UnderbookGuard.triggerSlaBreachWithSig()`

| Aspect | Detail |
|--------|--------|
| Visibility | `external` |
| Caller | Any relayer (authorized by `trader` EIP-712 signature) |
| Parameters | `trader` (user-signed), `orderCommitment` (user-signed), `breachEvidenceDigest` (user-signed), `sigDeadline` (user-signed), `signature` (user-signed) |
| Call chain | `→ Nonces._useNonce() → UnderbookGuard._verifySigner() → ECDSA.tryRecoverCalldata() → UnderbookGuard._triggerSlaBreach()` |
| State modified | `_nonces[trader]`, `_orders[recordId].status`, `_orders[recordId].resolvedAt`, `_orders[recordId].resolutionDigest` |
| Value flow | None |
| Reentrancy guard | No (zero external calls) |

---

## Role-Gated

None — all 8 state-changing functions are permissionless per-trader or EIP-712 signature-scoped.

---

## Admin-Only

None — zero owner, zero admin roles, zero upgradeability, zero pause controls.
