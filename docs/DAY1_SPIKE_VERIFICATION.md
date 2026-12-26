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
- **Foundry Smart Contract Suite (`UnderbookGuard.sol`):** **`11/11` tests PASS** (including 256-run fuzz test, anti-front-running regression test, full EIP-712 `*WithSig` replay protection, and privacy-invariance log test).

---

## 4. Pending Live Items (Awaiting Local `.env.local` & Testnet `tBNB`)

1. **Probe 3 (`X-API-Key` Live `POST /v0/orders` + `#7426` `appFees` `fee: 16` / `fee: 6`):** Ready to run via `npm run spike` the moment `NEAR_PARTNER_API_KEY` (`Faiz Labs` Distribution Channel key) is saved into local `.env.local` (gitignored).
2. **Probe 5 (`UnderbookGuard.sol` Live BSC Testnet Chain ID 97 Deploy & BscScan Verification):** Ready to broadcast the moment `≥ 0.1–0.3 tBNB` lands on `0x270A4C4619dE984cdb44CfC5D08C0D4fa07e3Ceb`.
