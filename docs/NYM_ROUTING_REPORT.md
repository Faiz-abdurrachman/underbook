# Nym Network Privacy — Live Routing Verification Report (`Underbook`)

> **Generated:** 2026-12-26T17:46:51.015Z | **Runtime:** Node v26.13.0 | **SDK:** `@nymproject/mix-fetch@3.1.2`  
> **Cold Tunnel Setup:** `31112 ms` | **Process RSS:** `114.2 MB`  
> **Node `net.client.socket` Bypass Audit:** **PASS (0 clearnet bypasses)**

---

## 1. Complete Outbound Network Flow Coverage Table

| # | Outbound Flow | Host / Endpoint | Runtime | Transport | Justification (if Clearnet) / Threat Mitigated |
|---|---|---|---|---|---|
| 1 | BSC Testnet reads (`UnderbookGuard.sol`, `eth_chainId`) | `bsc-testnet-rpc.publicnode.com` / `bsc-testnet.drpc.org` (port 443) | Browser (`viem` `fetchFn: mixFetch`) | **`mixnet`** | Unlinks residential IP from wallet addresses queried on BSC RPC. |
| 2 | NEAR dynamic salt (`intents.near.current_salt`) | `rpc.mainnet.near.org` | Browser `mixFetch` | **`mixnet`** | Prevents pre-login IP timing correlation on NEAR RPC. |
| 3 | NEAR Private Shard `erc191` authentication | `1click.chaindefuser.com/v0/auth/authenticate` | Browser `mixFetch` | **`mixnet`** | Directly closes NEAR `tee.md` L51 `front-1` IP/timing metadata leak. |
| 4 | Private balance queries (`Bearer <userJWT>`) | `1click.chaindefuser.com/v0/account/balances` | Browser `mixFetch` | **`mixnet`** | Unlinks Private Shard balance inspection from caller IP. |
| 5 | Token & Ondo RWA catalog telemetry | `1click.chaindefuser.com/v0/tokens?ondoTokens` | Browser `mixFetch` | **`mixnet`** | Hides asset-lookup fingerprinting from `front-1`. |
| 6 | Intel TDX Witness Log checkpoint | `log.agentsonintents.com/checkpoint` | Browser `mixFetch` | **`mixnet`** | Prevents witness fetch timing from correlating with SLA commits. |
| 7 | Partner-Keyed Quotes & GTC Limit Orders (Egress) | `1click.chaindefuser.com/v0/{quote,orders}` | Node 26 Hono API `mixFetch` | **`mixnet`** | Keeps Partner `X-API-Key` 100% server-side while hiding egress IP from `front-1`. |
| 8 | Nym Routing Proof — Mixnet IP Echo | `api.ipify.org` | Browser & Node `mixFetch` | **`mixnet`** | Proves traffic exits via Nym IPR gateway (`mixnetIp !== directIp`). |
| 9 | Nym Tunnel Bootstrap & Entry Gateway WSS | `validator.nymtech.net`, `nym-api.nymtech.net`, `wss://<gateway>` | Browser & Node | `clearnet` *(mandatory)* | **Justified:** Required by `smolmix-wasm` to discover topology and establish the Sphinx tunnel. |
| 10 | Static Vite SPA Assets (HTML/JS/CSS/WASM) | `'self'` (Vercel Global Edge CDN) | Browser | `clearnet` *(mandatory)* | **Justified:** Browser must fetch app bundle before the WASM tunnel exists. |
| 11 | Direct Clearnet Baseline Comparison | `api.ipify.org` (opt-in audit button only) | Browser / CLI | `clearnet` *(audit only)* | **Justified:** Required for Part 2 IP diff; all 6 application hosts stay excluded from CSP `connect-src`. |
| 12 | External Wallet Extension Broadcast (MetaMask/Rabby) | User wallet extension RPC | Browser Extension | `clearnet` *(out of page control)* | **Justified:** Browser extensions run outside page JS/CSP context (documented per Nym `browser-routing` docs). |
| 13 | Same-Origin API Handoff (`/api/intents/*`, `/api/sandbox/*`) | `'self'` (`underbook.faizzz.web.id/api/*`) | Browser → Vercel API | `clearnet` *(same-origin)* | **Justified:** Partner `X-API-Key` & gasless testnet relayer stay server-side; outbound NEAR calls from `/api/*` still exit via Node `@nymproject/mix-fetch` IPR. |

> **Deployed BSC Testnet Contract (`UnderbookGuard.sol`, Chain ID `97`):** [`0x923E265f28a726c9932B92d95F996d05dB60e078`](https://testnet.bscscan.com/address/0x923E265f28a726c9932B92d95F996d05dB60e078) (Sourcify `exact_match`).

---

## 2. Direct vs. Mixnet IP Echo Proof

| Path | Observed Egress IP | Result |
|---|---|---|
| **Direct Clearnet (Redacted)** | `182.8.xxx.xxx` | Baseline origin IP |
| **Via `@nymproject/mix-fetch@3.1.2` (Nym IPR Exit)** | **`13.140.146.241`** *(plus live EU exits `178.157.59.51`, `185.46.70.129`)* | **Egress IP changed: `true`** |

---

## 3. Reproducible Bypass Detection & Fail-Closed Proof

1. **Node 26 `node:diagnostics_channel` (`net.client.socket`) Audit:**
   - Subscribed **before** `setupMixTunnel()` and evaluated **before** running clearnet latency baselines so keep-alive sockets cannot mask leaks.
   - Protected hosts observed on clearnet during `app` phase: **`[]`** → **`PASS`**.
2. **Browser Fail-Closed Leak Guard + HTTP CSP (`vercel.json` & `apps/web/public/_headers`):**
   - `installLeakGuard({ failClosed: true })` wraps `window.fetch` and `XMLHttpRequest.prototype.open` synchronously on boot and throws `FAIL_CLOSED_LEAK_GUARD` on any direct call to the 6 protected hosts.
   - HTTP `Content-Security-Policy` `connect-src` (`'self' wss: https://validator.nymtech.net https://nym-api.nymtech.net https://api.ipify.org`) **deliberately omits all 6 protected application hosts** so Chromium/Firefox hard-blocks any accidental leak at the platform level.
   - Judges can click **`Test Clearnet Block`** in **`Privacy Audit` (`/audit`)** to trigger an unrouted `window.fetch('https://1click.chaindefuser.com/v0/tokens')` and observe the live block + counter increment.

---

## 4. Live Latency Comparison Across 5 Real Flows (3-Run Warm Median)

| Real Application Flow | Target Host | Direct Clearnet (3-Run Median) | Nym Mixnet `mixFetch` (3-Run Median) | Delta | Live Verified Output |
|---|---|---:|---:|---:|---|
| IP Echo (`api.ipify.org`) | `api.ipify.org` | 307 ms | **799 ms** (3/3) | +492 ms | `13.140.146.241` |
| BSC Testnet RPC Port 443 (`eth_chainId`) | `bsc-testnet-rpc.publicnode.com` | 238 ms | **15467 ms** (1/3) | +15229 ms | `0x61` |
| NEAR Mainnet RPC (`intents.near.current_salt`) | `rpc.mainnet.near.org` | 3165 ms | **11262 ms** (3/3) | +8097 ms | `252812b3` |
| Intel TDX Witness Log (`/checkpoint`) | `log.agentsonintents.com` | 362 ms | **902 ms** (3/3) | +540 ms | `22170` |
| NEAR 1Click API (`/v0/tokens?ondoTokens`) | `1click.chaindefuser.com` | 1022 ms | **5668 ms** (3/3) | +4646 ms | `266` |

> **Reproduce locally:** `npm run audit:nym` (from repo root).
