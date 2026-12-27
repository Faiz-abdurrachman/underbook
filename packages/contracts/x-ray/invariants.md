# Invariant Map

> UnderbookGuard | 11 guards | 6 inferred | 1 not enforced on-chain

---

## 1. Enforced Guards (Reference)

Per-call preconditions. Heading IDs below (`G-N`) are anchor targets from `x-ray.md` attack surfaces.

#### G-1
`if (minSlaWindow == 0 || maxSlaWindow < minSlaWindow) revert InvalidWindowConfig(minSlaWindow, maxSlaWindow);` · `UnderbookGuard.sol:109` · Guarantees non-zero, monotonically ordered immutable SLA window bounds at deployment.

#### G-2
`if (trader == address(0)) revert ZeroTrader();` · `UnderbookGuard.sol:347, 455` · Blocks registering commitments or authenticating EIP-712 signatures for the zero address.

#### G-3
`if (orderCommitment == bytes32(0)) revert ZeroCommitment();` · `UnderbookGuard.sol:348` · Prevents empty zero-hash commitments from occupying storage slots.

#### G-4
`if (tdxCreationRoot == bytes32(0)) revert ZeroDigest();` · `UnderbookGuard.sol:349` · Requires a non-zero Intel TDX witness checkpoint root at order anchor time.

#### G-5
`if (slaWindowSec < MIN_SLA_WINDOW || slaWindowSec > MAX_SLA_WINDOW) revert InvalidSlaWindow(...);` · `UnderbookGuard.sol:350` · Keeps every registered SLA window inside the immutable constructor bounds.

#### G-6
`if (_orders[recordId].status != OrderStatus.NONE) revert CommitmentAlreadyExists(trader, orderCommitment);` · `UnderbookGuard.sol:355` · Prevents a trader from overwriting an already-anchored commitment record.

#### G-7
`if (settlementProofDigest == bytes32(0)) / if (cancelDigest == bytes32(0)) / if (breachEvidenceDigest == bytes32(0)) revert ZeroDigest();` · `UnderbookGuard.sol:385, 402, 419` · Ensures every terminal resolution carries a non-zero evidence digest.

#### G-8
`if (order.status == OrderStatus.NONE) revert OrderNotFound(...); if (order.status != OrderStatus.ACTIVE) revert InvalidOrderStatus(...);` · `UnderbookGuard.sol:441, 444` · Enforces that only existing `ACTIVE` records may transition to a terminal state.

#### G-9
`if (nowTs < order.slaDeadline) revert SlaNotExpired(nowTs, order.slaDeadline);` · `UnderbookGuard.sol:424` · Blocks premature breach assertions before the immutable `slaDeadline` timestamp elapses.

#### G-10
`if (block.timestamp > sigDeadline) revert SignatureExpired(block.timestamp, sigDeadline);` · `UnderbookGuard.sol:456` · Prevents stale EIP-712 signatures from executing after their signed expiry timestamp.

#### G-11
`if (err != ECDSA.RecoverError.NoError || recovered != trader) revert InvalidSignature();` · `UnderbookGuard.sol:461` · Binds `*WithSig` execution strictly to a valid non-malleable ECDSA signature from `trader`.

---

## 2. Inferred Invariants (Single-Contract)

---

#### I-1

`Conservation` · On-chain: **Yes**

> `totalCommitments == Σ_trader _traderCommitments[trader].length` holds after every transaction.

**Derivation** — Δ-pair: `UnderbookGuard.sol:372` (`_traderCommitments[trader].push(orderCommitment)`) ↔ `UnderbookGuard.sol:374` (`++totalCommitments`), the sole write site for both variables.

**If violated** — Global commitment accounting would diverge from per-trader commitment arrays.

---

#### I-2

`Bound` · On-chain: **Yes**

> Every stored record with `status != OrderStatus.NONE` satisfies `MIN_SLA_WINDOW <= slaWindowSec <= MAX_SLA_WINDOW`, `createdAt > 0`, and `slaDeadline == createdAt + slaWindowSec`.

**Derivation** — guard-lift: `UnderbookGuard.sol:350` (`slaWindowSec < MIN_SLA_WINDOW || slaWindowSec > MAX_SLA_WINDOW`) + single write site `_registerOrderSLA` (`UnderbookGuard.sol:359-371`).

**If violated** — A trader could anchor unbounded or instant-breach SLA windows outside protocol bounds.

---

#### I-3

`StateMachine` · On-chain: **Yes**

> Each `recordId` follows a strictly acyclic one-way lifecycle: `NONE → ACTIVE → {SETTLED | CANCELLED | BREACHED}` with terminal states immutable forever.

**Derivation** — edge: `NONE@355 → ACTIVE@368`, `ACTIVE@444 → SETTLED@390`, `ACTIVE@444 → CANCELLED@407`, `ACTIVE@444 → BREACHED@428` (zero reverse transitions in codebase).

**If violated** — Resolved or breached SLA records could be rewritten or erased post-dispute.

---

#### I-4

`Temporal` · On-chain: **Yes**

> Every record in `OrderStatus.BREACHED` satisfies `resolvedAt >= slaDeadline` and `resolutionDigest != bytes32(0)`.

**Derivation** — temporal: `UnderbookGuard.sol:424` (`if (nowTs < order.slaDeadline) revert SlaNotExpired(...)`) + single breach write site `UnderbookGuard.sol:428-430`.

**If violated** — Traders could forge on-chain breach records before the promised payout window elapsed.

---

#### I-5

`Bound` · On-chain: **Yes**

> Storage keys `recordId = keccak256(abi.encode(trader, orderCommitment))` isolate each trader's namespace so an attacker copying `orderCommitment` from the mempool cannot block or overwrite `trader`'s anchor.

**Derivation** — NatSpec: `UnderbookGuard.sol:14-15` + single record key computation `computeRecordId` (`UnderbookGuard.sol:247-249, 354`).

**If violated** — Mempool front-runners could DoS legitimate SLA registrations by pre-registering observed commitments.

---

#### I-6

`Bound` · On-chain: **No**

> `getTraderCommitments(trader, offset, limit)` returns a bounded slice without arithmetic overflow for any `offset < total` and any `limit <= type(uint256).max`.

**Derivation** — guard-lift gap: `UnderbookGuard.sol:294` computes `uint256 end = offset + limit;` under checked arithmetic without clamping `limit` against `total - offset`.

**If violated** — Off-chain indexers or callers passing `offset > 0` with `limit = type(uint256).max` hit Panic `0x11` arithmetic overflow revert instead of returning the tail slice.

---

## 3. Inferred Invariants (Cross-Contract)

None — `UnderbookGuard.sol` is a standalone single-contract notary with zero runtime calls to external contracts.

---

## 4. Economic Invariants

None — `UnderbookGuard.sol` holds zero ETH and zero ERC-20 tokens (non-custodial timestamp & commitment notary).
