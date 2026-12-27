# X-Ray Report

> UnderbookGuard | 383 nSLOC | `9013cd4` (`master`) | Foundry | 27/12/26

---

## 1. Protocol Overview

**What it does:** Non-custodial, blinded cryptographic SLA timestamp notary on EVM chains that anchors `bytes32` commitments for confidential cross-chain limit orders and records immutable payout breaches without storing plaintext trade data on-chain.

- **Users**: Traders anchoring dark limit-order payout deadlines (direct EOA or gasless EIP-712 relayer), plus arbitrators verifying disclosed preimages via `verifyPreimage()`.
- **Core flow**: Register blinded `keccak256` commitment + Intel TDX root + SLA window → resolve as `SETTLED`, `CANCELLED`, or post-deadline `BREACHED` → prove order terms off-chain via `verifyPreimage()`.
- **Key mechanism**: Trader-namespaced `recordId = keccak256(abi.encode(trader, orderCommitment))` commitment store with OpenZeppelin `EIP712` + `ECDSA` + `Nonces` meta-transaction parity.
- **Token model**: None — zero ETH custody, zero ERC-20 interactions, zero fee extraction on-chain.
- **Admin model**: Fully immutable and ownerless — no admin roles, no setters, no proxy upgradeability, no pause switch.

For a visual overview of the protocol's architecture, see the [architecture diagram](architecture.svg).

### Contracts in Scope

| Subsystem | Key Contracts | nSLOC | Role |
|-----------|--------------|------:|------|
| Core Notary | `UnderbookGuard` | 383 | Blinded commitment storage, EIP-712 gasless relay verification, SLA state machine, preimage verifier |

### How It Fits Together

The core trick: every order is bound to `recordId = keccak256(abi.encode(trader, orderCommitment))` so mempool observers can neither read trade parameters nor front-run another trader's registration.

### Direct SLA Anchor & Breach Lifecycle
```
Trader
 ├─→ UnderbookGuard.registerOrderSLA(commitment, tdxRoot, slaWindowSec)
 │    └─ _registerOrderSLA()  // creates ACTIVE record, slaDeadline = block.timestamp + slaWindowSec
 ├─→ [wait >= slaWindowSec]
 └─→ UnderbookGuard.triggerSlaBreach(commitment, breachEvidenceDigest)
      └─ _triggerSlaBreach()  // enforces nowTs >= slaDeadline; sets terminal BREACHED state
```

### Gasless EIP-712 Relayer Lifecycle
```
Sandbox Relayer (carrying Trader EIP-712 sig)
 └─→ UnderbookGuard.registerOrderSLAWithSig(...) / triggerSlaBreachWithSig(...)
      ├─ Nonces._useNonce(trader)          // consumes sequential per-trader nonce
      ├─ _verifySigner(trader, deadline)   // ECDSA.tryRecoverCalldata + sigDeadline check
      └─ _registerOrderSLA() / _triggerSlaBreach()
```

### Selective-Disclosure Preimage Verification
```
Arbitrator / Dispute Verifier (view call, 0 gas)
 └─→ UnderbookGuard.verifyPreimage(trader, commitment, salt, orderDigest, quoteSigDigest, tdxRoot)
      ├─ computeOrderCommitment(...)       // binds chainid + address(this) + trader + preimage
      └─ compares expected == commitment && status != NONE && stored tdxCreationRoot == tdxRoot
```

---

## 2. Threat & Trust Model

### Protocol Threat Profile

> Protocol classified as: **Cryptographic Notary / Meta-Transaction Registry** with **Bridge-Adjacent Off-Chain Attestation** characteristics

`UnderbookGuard` holds no funds on-chain and makes zero external calls, shifting the primary risk surface to EIP-712 signature validation, commitment preimage integrity, mempool front-running/griefing, and pagination/view arithmetic.

### Actors & Adversary Model

| Actor | Trust Level | Capabilities |
|-------|-------------|-------------|
| Trader (`msg.sender` / EIP-712 signer) | Bounded (self-scoped) | Can anchor commitments and transition only their own `ACTIVE` records to `SETTLED`, `CANCELLED`, or post-deadline `BREACHED`. |
| Sandbox Relayer | Untrusted (bounded by EIP-712) | Can only submit valid trader-signed `*WithSig` payloads before `sigDeadline` using sequential nonces; cannot forge or alter signed fields. |
| Off-chain Arbitrator | Read-only | Calls `verifyPreimage()` to verify disclosed preimages against immutable on-chain timestamps and status. |

**Adversary Ranking**:
1. **Signature Replay / Front-Run Attacker** — Attempts to replay signed `*WithSig` payloads across chains, contracts, or nonces, or front-run mempool commitments to DoS a trader.
2. **State-Machine / Timestamp Manipulator** — Attempts to prematurely trigger `BREACHED`, overwrite terminal states, or bypass SLA bounds.
3. **Pagination / View Griefing Caller** — Passes extreme `offset`/`limit` inputs or spams unbounded `_traderCommitments[trader]` pushes to break off-chain readers.

See [entry-points.md](entry-points.md) for the full permissionless entry point map.

### Trust Boundaries

- **EIP-712 Relayer Boundary** — Unprivileged relayers submit `*WithSig` transactions; trust is bounded strictly by OpenZeppelin `EIP712` domain separation (`chainid` + verifying contract), `Nonces`, `sigDeadline`, and `ECDSA.tryRecoverCalldata` (`UnderbookGuard.sol:144-241, 449-464`).
- **Off-chain TDX & Evidence Digest Boundary** — `tdxCreationRoot` and `resolutionDigest` are opaque `bytes32` values verified off-chain against Intel TDX logs; the contract guarantees timestamp immutability, not on-chain TDX quote verification (`UnderbookGuard.sol:349, 369, 392, 409, 430`).

### Key Attack Surfaces

- **Pagination addition overflow in `getTraderCommitments`** &nbsp;&#91;[I-6](invariants.md#i-6)&#93; — `UnderbookGuard.sol:294` adds `offset + limit` before clamping against `total`; worth checking behavior for `offset > 0` and `limit = type(uint256).max`.

- **EIP-712 EOA-only signer recovery** &nbsp;&#91;[G-11](invariants.md#g-11)&#93; — `UnderbookGuard.sol:460` uses `ECDSA.tryRecoverCalldata` rather than `ERC-1271` `SignatureChecker`; worth confirming whether smart contract wallets (Safe / EIP-7702) are expected to use `*WithSig`.

- **`uint64(block.timestamp)` narrowing cast & deadline arithmetic** &nbsp;&#91;[I-2](invariants.md#i-2), [I-4](invariants.md#i-4)&#93; — `UnderbookGuard.sol:359-360, 423-424` cast `block.timestamp` to `uint64` and compute `nowTs + uint64(slaWindowSec)`; worth confirming overflow safety and exact boundary semantics (`<` vs `<=`).

- **Nonce griefing via mempool ordering on `*WithSig`** &nbsp;&#91;[G-10](invariants.md#g-10), [G-11](invariants.md#g-11)&#93; — `UnderbookGuard.sol:152-241` uses sequential `Nonces`; worth checking whether a third party holding a signed payload can submit it before a competing signed payload with the same nonce.

- **Self-reported `resolutionDigest` / `tdxCreationRoot` authenticity** &nbsp;&#91;[G-4](invariants.md#g-4), [G-7](invariants.md#g-7)&#93; — `UnderbookGuard.sol:349, 385, 402, 419` only require non-zero `bytes32`; worth verifying that off-chain dispute verifiers check both `verifyPreimage()` and the external Intel TDX log root independently.

### Protocol-Type Concerns

**As a Cryptographic Notary / Meta-Transaction Registry:**
- `UnderbookGuard.sol:321-330`: `verifyPreimage()` checks both `expected == orderCommitment` and `order.tdxCreationRoot == tdxCreationRoot`, preventing mismatched-root preimage claims.
- `UnderbookGuard.sol:372`: `_traderCommitments[trader]` is append-only; unbounded growth is mitigated by paginated reads (`getTraderCommitments`), though `offset + limit` clamping requires care.

### Temporal Risk Profile

**Deployment & Initialization:**
- `DeployUnderbookGuard.s.sol:10-14`: constructor arguments read from `MIN_SLA_WINDOW_SEC` / `MAX_SLA_WINDOW_SEC` env vars cast to `uint32`; silent truncation occurs if an env var exceeds `type(uint32).max`.

### Composability & Dependency Risks

**Dependency Risk Map:**

> **OpenZeppelin Contracts (`EIP712`, `ECDSA`, `Nonces`)** — via `UnderbookGuard.sol:4-6`
> - Assumes: Standard EIP-712 domain caching across hardfork `chainid` changes and non-malleable low-`s` ECDSA recovery.
> - Validates: `err == ECDSA.RecoverError.NoError && recovered == trader`.
> - Mutability: Immutable compiled bytecode.
> - On failure: Reverts with `InvalidSignature()`.

---

## 3. Invariants

> ### 📋 Full invariant map: **[invariants.md](invariants.md)**
>
> A dedicated reference file contains the complete invariant analysis — do not look here for the catalog.
>
> - **11 Enforced Guards** (`G-1` … `G-11`) — per-call preconditions with `Check` / `Location` / `Purpose`
> - **6 Single-Contract Invariants** (`I-1` … `I-6`) — Conservation, Bound, StateMachine, Temporal (1 On-chain=No gap: `I-6`)
> - **0 Cross-Contract Invariants** — standalone zero-external-call contract
> - **0 Economic Invariants** — non-custodial notary holding zero funds

---

## 4. Documentation Quality

| Aspect | Status | Notes |
|--------|--------|-------|
| README | Present | `packages/contracts/README.md` + monorepo `README.md` |
| NatSpec | Minimal (3 blocks) | Contract-level `@notice/@dev`, constructor `@param`, `verifyPreimage` `@notice/@dev`; entrypoints lack full per-function NatSpec |
| Spec/Whitepaper | Present | Monorepo `README.md` + `docs/DAY1_SPIKE_VERIFICATION.md` |
| Inline Comments | Adequate | Clear storage slot layout packing comments and section dividers |

---

## 5. Test Analysis

| Metric | Value | Source |
|--------|-------|--------|
| Test files | 1 | File scan (`test/UnderbookGuard.t.sol`) |
| Test functions | 11 | File scan (10 unit + 1 stateless fuzz) |
| Line coverage | 95.61% (109/114) | `forge coverage` |
| Branch coverage | 41.18% (7/17) | `forge coverage` |

### Test Depth

| Category | Count | Contracts Covered |
|----------|-------|-------------------|
| Unit | 10 | `UnderbookGuard` |
| Stateless Fuzz | 1 (256 runs) | `UnderbookGuard` (`testFuzz_SlaWindowAndBreachTiming`) |
| Stateful Fuzz (Foundry / Echidna / Medusa) | 0 | None (pre-audit baseline) |
| Formal Verification | 0 | None |

### Gaps

- **Missing Stateful Invariant / Fuzz Suite (Foundry / Medusa / Echidna):** No multi-actor randomized call sequence testing yet (`foundry_invariant=0`, `medusa=0:0`, `echidna=0:0`).
- **Low Branch Coverage (`41.18%`):** Several revert branches (`ZeroTrader`, `ZeroCommitment`, `ZeroDigest`, `InvalidSlaWindow`, `CommitmentAlreadyExists`, `OrderNotFound`, `getTraderCommitments` edge bounds) are not explicitly hit by unit tests.

---

## 6. Developer & Git History

> Repo shape: `squashed_import` — Analyzed branch: `master` at `9013cd4`. All 465 source lines of `UnderbookGuard.sol` arrived in a single initial commit (`6f55b2a`); no multi-commit contract development history exists on this branch.

### Contributors

| Author | Commits | Source Lines (+/-) | % of Source Changes |
|--------|--------:|--------------------|--------------------:|
| Faiz-Abdurrachman | 27 (1 contract-touching) | +465 / -0 | 100% |

### Review & Process Signals

| Signal | Value | Assessment |
|--------|-------|------------|
| Unique contributors | 1 | Solo developer |
| Merge commits | 0 of 27 (0%) | Direct commits, no PR merge trail |
| Repo age | 2026-12-27 | Single-day build sprint |
| Recent source activity (30d) | 1 commit (`6f55b2a`) | Initial contract import |
| Test co-change rate | 100% | Contract commit included full initial Foundry test suite |

### Security Observations

- **Single-developer codebase** — 100% of contract lines authored by 1 contributor without merge reviews (`6f55b2a`).
- **Zero tech-debt markers** — 0 `TODO`/`FIXME`/`HACK` markers in `src/UnderbookGuard.sol`.
- **Clean dependency hygiene** — Standard OpenZeppelin v5 submodule imports (`EIP712`, `ECDSA`, `Nonces`), zero internalized forks.

### Cross-Reference Synthesis

- **Low branch coverage (`41.18%`) + zero stateful fuzzing align with `I-6`** — pagination overflow (`offset + limit`) and negative-branch revert paths were never exercised by randomized inputs → high-leverage action: add stateful invariant suite (`fizz` / Foundry + Medusa) and complete branch tests.

---

## X-Ray Verdict

**ADEQUATE** — `UnderbookGuard` has clean non-custodial zero-admin architecture with unit + stateless fuzz tests (95.61% line coverage) and clear inline docs, but lacks stateful invariant testing and branch coverage (41.18%) prior to full security audit.

**Structural facts:**
1. 383 nSLOC in 1 immutable, ownerless, zero-external-call Solidity 0.8.24 contract (`UnderbookGuard.sol`).
2. 8 permissionless entry points (4 direct wallet + 4 EIP-712 `*WithSig` parity), 0 admin roles, 0 upgrade proxies.
3. 11 test functions (10 unit + 1 stateless fuzz at 256 runs), 95.61% line coverage, 41.18% branch coverage, 0 stateful invariant suites (pre-audit).
4. 100% of contract code authored by 1 developer in 1 commit (`6f55b2a`) with 0 `TODO`/`FIXME` markers.
