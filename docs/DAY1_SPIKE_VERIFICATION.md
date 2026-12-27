# Day-1 Technical Spike Verification Report — `Underbook`

> **Executed:** 2026-12-26 (Node `v26.13.0`, Foundry `forge 1.5.1-stable`, `@nymproject/mix-fetch@3.1.2`, `@defuse-protocol/one-click-sdk-typescript@0.1.26`)  
> **Raw Transcript Artifact:** [`docs/day1-spike-result.json`](./day1-spike-result.json)  
> **Overall Kill-Gate Verdict (`KILL-1`):** **`PASS` — Dual-Track (`NEAR Intents $10K` + `Nym $10K`) GREEN-LIT**

---

## 1. Probe 1 — `@nymproject/mix-fetch@3.1.2` WAF/JA3 & Multi-IPR Stability

Tested live across **3 independent Nym Mainnet IPR exit gateways** with **zero Cloudflare `403/429` blocks** and **100% endpoint pass rate (`30/30` requests across Spike Run #1 & Run #2)**:

| Run | Nym IPR Exit IP | Cold Setup | `api.ipify.org` (Warm) | `bsc-testnet-rpc.publicnode.com` (Port 443, `0x61`) | `rpc.mainnet.near.org` (`current_salt`) | `log.agentsonintents.com/checkpoint` (`22,170` leaves) | `1click.chaindefuser.com/v0/tokens?ondoTokens` (`266` tokens / `29` Ondo BSC) | Final RSS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **Run #1** | `13.140.190.166` | `17,005 ms` | `644–779 ms` (`3/3`) | `730–1,110 ms` (`3/3`) | `3,800–3,939 ms` (`3/3`) | `709–1,026 ms` (`3/3`) | `3,820–4,425 ms` (`3/3`) | **`148.7 MB`** |
| **Run #2** | `185.46.70.129` | `9,809 ms` | `641–938 ms` (`3/3`) | `831–844 ms` (`3/3`) | `3,561–3,913 ms` (`3/3`) | `983–1,122 ms` (`3/3`) | `3,908–4,113 ms` (`3/3`) | **`171.5 MB`** |

- **KILL-1 Threshold Check:** Required `≥80%` pass rate and warm single-hop p95 `<10s` with zero WAF `403/429`. **Actual:** `100%` pass rate, warm single-hop `0.64s–4.4s` (faster than direct clearnet on `rpc.mainnet.near.org` and `log.agentsonintents.com/checkpoint`!).
- **Process RAM Check (`KILL-3`):** Measured **`148.7–171.5 MB`** RSS total on Node 26 (well below CTO's `225 MB` estimate).

---

## 2. Probe 2A & 2B — Live NEAR Private Shard `erc191` Auth, Quote Ed25519 Verify & `POST /v0/orders` Auth Boundary

1. **Live `POST /v0/auth/authenticate` (`erc191` through Nym `mixFetch`):**
   - Exact 32-byte Defuse `VersionedNonce` verified: `[4B magic 5628f6c6][1B version 0x00][4B live salt "252812b3"][8B deadline_ns LE][8B now_ns LE][7B random]`.
   - Result: **`HTTP 201` in `1,206 ms`**, returning RS256 Private Shard `accessToken` (`iss: "private-bus"`).
2. **Live `GET /v0/account/balances` (through Nym `mixFetch`):**
   - Result: **`HTTP 200` in `1,081 ms`** (`{"balances":[]}`).
3. **Live `POST /v0/quote` + `verifyQuoteSignature()` (through Nym `mixFetch`):**
   - `100 USDT (BSC) → BNB`: **`HTTP 201` in `1,028–1,266 ms`** (`out = 0.213458 BNB`), **`verifyQuoteSignature() === true`** (live Ed25519 verified!).
4. **Live `POST /v0/orders` Auth Boundary Discovery (Red-Team Patch #3 Answered!):**
   - Tested `POST /v0/orders` with User-Session `Authorization: Bearer <accessToken>` (no `X-API-Key`) on both `CONFIDENTIAL_INTENTS` and `ORIGIN_CHAIN`: returned **`HTTP 401 authentication-required ("Invalid token")`**.
   - **Architectural Conclusion:** `POST /v0/orders` strictly requires a **Partner Identity (`X-API-Key` from `Faiz Labs` Distribution Channel)** held server-side in `apps/api/`. Therefore, `apps/api/` enforces our **stateless HMAC-SHA256 `orderId → traderAddress` ownership guard** (`crypto.timingSafeEqual`) so no user can ever read or cancel another user's order under the shared Partner key.

---

## 3. Probe 4 — Node 26 `net.client.socket` Leak Check & Hono Runtime Fix

- **Node 26 `node:diagnostics_channel` (`net.client.socket`) Audit:**
  - Subscribed prior to `setupMixTunnel()` and evaluated strictly prior to clearnet baseline.
  - Observed clearnet app-phase sockets to protected hosts: **`[]` (`bypassCheckPass: true`, `PASS`)**.
  - IP Diff Proof: Direct clearnet `182.8.xxx.xxx` vs Nym IPR Exit `185.46.70.129` (`ipChangedThroughMixnet: true`).
- **Production Runtime Catch Fixed Live:** `@hono/node-server`'s default `overrideGlobalObjects: true` monkey-patches `global.Request`/`global.Response`, which breaks `smolmix-wasm`'s `reqwest` client on Node 26 (`gateway selection error`). Passing **`overrideGlobalObjects: false`** to `serve(...)` resolves it cleanly.
- **Foundry Smart Contract Suite (`UnderbookGuard.sol`):** **`17/17` tests PASS** (`13` unit/stateless fuzz + `4` stateful invariant campaigns totaling `512,000` calls, `100%` line coverage, Medusa `3/3`, Echidna `3/3`, Slither `0` findings — see [`docs/SECURITY_AUDIT.md`](./SECURITY_AUDIT.md)).

---

## 4. Probe 3 — Live Partner `X-API-Key`, `POST /v0/orders` Lifecycle & `#7426` `appFees` Proof (`KILL-2` = **`PASS`**)

Executed live via `node scripts/probe3-partner-orders.mjs` over Nym Mainnet IPR (`5Gg4Bbra...`, `12.4s` setup, `$0` mainnet capital; raw redacted artifact in [`docs/probe3-partner-result.json`](./probe3-partner-result.json)):

| Live Test (All via `@nymproject/mix-fetch@3.1.2`) | HTTP Status | Latency | Verified Cryptographic Result |
|---|---|---:|---|
| `POST /v0/quote` (`CONFIDENTIAL_INTENTS`, `advanced`, `0` fee) | **`201`** | `14,036 ms` (cold) | `verifyQuoteSignature() === true` · `out = 0.213282 BNB` |
| `POST /v0/quote` (`CONFIDENTIAL_INTENTS`, `advanced`, `appFees: fee: 16`) | **`201`** | **`1,772 ms`** | `verifyQuoteSignature() === true` · `out = 0.212895 BNB` (**`#7426` SOLVED:** live fee delta confirmed on `CONFIDENTIAL_INTENTS`!) |
| `POST /v0/quote` (`BSC USDT → Cross-Chain USDC`, `CONFIDENTIAL_INTENTS`, `fee: 6`) | **`201`** | **`1,680 ms`** | `verifyQuoteSignature() === true` · `out = 99.836938 USDC` (cross-chain private route verified!) |
| `POST /v0/orders` (`CONFIDENTIAL_INTENTS`, `advanced`, `$0` bal) | **`201 → 200 → 201`** | `5.7s / 736ms / 943ms` | Created `order_kiWZOivZN38UmCfyqlNFq` (`AWAITING_DEPOSIT`) → `GET` → `CANCEL` (`PENDING_CANCEL`) |
| `POST /v0/orders` (`CONFIDENTIAL_INTENTS`, `advanced`, `appFees: fee: 16`, `$0` bal) | **`201 → 200 → 201`** | `3.1s / 1.2s / 1.4s` | Created `order_bTkzh5hXs5Fl4sLWwYkc1` (`AWAITING_DEPOSIT`) → `GET` → `CANCEL` (`PENDING_CANCEL`) |
| `POST /v0/orders` (`ORIGIN_CHAIN`, `advanced`, `appFees: fee: 16`, `$0` bal) | **`201 → 200 → 201`** | `4.1s / 2.9s / 4.2s` | Created `order_113szrNINX4IZ4aL3bNMN` (`AWAITING_DEPOSIT`) → `GET` → `CANCEL` (`PENDING_CANCEL`) |

## 5. Probe 5 — Live BSC Testnet Deployment & Formal Verification (**`COMPLETE`**)

- **Audited Contract (`UnderbookGuard.sol`, BSC Testnet Chain ID `97`):** [`0x923E265f28a726c9932B92d95F996d05dB60e078`](https://testnet.bscscan.com/address/0x923E265f28a726c9932B92d95F996d05dB60e078)
- **Source Verification:** [Sourcify `exact_match`](https://repo.sourcify.dev/97/0x923E265f28a726c9932B92d95F996d05dB60e078) · Deploy Tx `0x59367706304f42c7140d05568db13e38196466118eb7d8a4dd273b8c547d4ca5` (Block `150892983`)
- **Live Breach E2E Proof:** Tx `0xf91e686b0e26c75a46980529106e839690f9f783c179540f4adf3efacfaf4795` (Block `#150,901,941`, `64,998` gas, `0` bytes plaintext exposed on-chain)
