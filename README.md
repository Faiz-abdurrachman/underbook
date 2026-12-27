# Underbook

**Confidential GTC Limit-Order Desk & Cryptographic Payout-SLA Notary for BNB Chain**

> Built for **BNB Privacy Hackathon** — **NEAR Intents (`Confidential DeFi`)** + **Nym (`Network Privacy`)**  
> **Live App:** [`https://underbook.faizzz.web.id`](https://underbook.faizzz.web.id) · **Audited BSC Testnet Guard:** [`0x923E265f28a726c9932B92d95F996d05dB60e078`](https://testnet.bscscan.com/address/0x923E265f28a726c9932B92d95F996d05dB60e078) · **Audit Report:** [`docs/SECURITY_AUDIT.md`](./docs/SECURITY_AUDIT.md)

---

## Why Underbook Exists (Verified December 2026 Receipts)

BSC upgraded to ~750ms blocks and Goodwill Alliance, cutting mempool sandwich attacks by over 95%. Two harder problems now hurt `$20K–$500K` BNB Chain swing traders:

1. **Post-inclusion order-book surveillance:** Public PancakeSwap limit orders expose wallet size, target price, and resting inventory to copy-trading bots seconds after block inclusion.
2. **Private-shard payout stalls without independent proof:** Moving into NEAR Confidential Intents hides resting orders, yet `intents.far` has no public block explorer, and NEAR's own `api-orders.md` notes that fill completion does not guarantee payout arrival.
   - **Dec 8, 2026 (`gov.near.org/t/42926`):** A `$25,800.00` USDC confidential limit order filled 100% into BTC, stalled 25 hours, and flipped to `"Payout failed"` with no refund.
   - **Dec 23, 2026 (`gov.near.org/t/42994`):** A `$998.21` USDT confidential withdrawal stalled 9+ days while the public 1Click status endpoint returned `HTTP 404`, six tickets auto-closed, and forum scammers (`Ryan26`, `NearModerator`) hunted the victim with phishing links.
3. **Network-layer IP tracking (`tee.md` line 51):** NEAR's own TEE documentation confirms `front-1` observes caller IP, hostname, traffic size, and timing.

---

## How Underbook Solves All Three Layers

| Layer | Implementation | Exact Differentiator |
|---|---|---|
| **1. Dark GTC Limit Orders (NEAR Intents)** | `intents.near.current_salt()` → `erc191` Private Shard auth (`POST /v0/auth/authenticate`) → `GET /v0/account/balances` → Ed25519-verified `POST /v0/quote` (`verifyQuoteSignature()`) → `POST /v0/orders` + deterministic **ToS §7.1 Correlation Gauge** | `0/39` NEAR track entries target `POST /v0/orders` Confidential Limit Orders. Permissionless `BNB ↔ USDT` primary execution + live read-only catalog telemetry indexing `29` Ondo BSC equities (with mandatory Ondo Global Markets US/CA disclaimer). |
| **2. Network Privacy (Nym Mixnet)** | `@nymproject/mix-fetch@3.1.2` across Browser Web Worker & lean Hono Node API + `viem` port-443 BSC Testnet RPC (`publicnode` / `drpc`) + **Fail-Closed Leak Guard** + strict HTTP CSP omitting all 6 routed hosts | Multi-hour resting GTC limit orders tolerate mixnet latency cleanly (squarely inside Nym scope; excludes fast MEV swaps). Closes NEAR `tee.md` L51 `front-1` IP leak with live in-app IP echo, bypass block test, and downloadable [`docs/NYM_ROUTING_REPORT.md`](./docs/NYM_ROUTING_REPORT.md). |
| **3. Blinded SLA Notary (`UnderbookGuard.sol`)** | Non-custodial Solidity `0.8.24` (OpenZeppelin `v5.7.0` `EIP712` + `Nonces` + `ECDSA`) on **BSC Testnet (Chain ID 97)** + wallet-derived deterministic `traderSalt` + **Intel TDX Witness Log** (`log.agentsonintents.com/checkpoint`) | Unlike completed-payment receipts (`AOTrust`), Underbook notarizes a **trader-bound SLA deadline for unpaid/stalled payouts**. BscScan reveals zero asset, price, or size; `recordId = keccak256(abi.encode(trader, orderCommitment))` eliminates mempool front-running; deterministic wallet-signed salt survives browser cache wipes. |

### Verified On-Chain Deployment (BNB Smart Chain Testnet — Chain ID `97`)

- **Audited Contract (`UnderbookGuard.sol`):** [`0x923E265f28a726c9932B92d95F996d05dB60e078`](https://testnet.bscscan.com/address/0x923E265f28a726c9932B92d95F996d05dB60e078)
- **Source Verification:** [Sourcify `exact_match` (Chain 97)](https://repo.sourcify.dev/97/0x923E265f28a726c9932B92d95F996d05dB60e078)
- **Deploy Transaction:** [`0x59367706304f42c7140d05568db13e38196466118eb7d8a4dd273b8c547d4ca5`](https://testnet.bscscan.com/tx/0x59367706304f42c7140d05568db13e38196466118eb7d8a4dd273b8c547d4ca5) (Block `150892983`, `MIN_SLA_WINDOW = 30s`, `MAX_SLA_WINDOW = 30 days`)
- **Formal Security Audit & Fuzzing:** [`docs/SECURITY_AUDIT.md`](./docs/SECURITY_AUDIT.md) — `17/17` Foundry (`100%` line / `93.75%` branch coverage + `512,000` stateful invariant calls), **Medusa `3/3`** (`22,347` calls), **Echidna `3/3`** (`10,000` calls), **Slither `0` vulnerabilities**, full [`packages/contracts/x-ray/`](./packages/contracts/x-ray/x-ray.md) threat model.
- **Zero Admin Keys / Zero Custody:** Contract holds `0` user funds and has no `owner` or pause backdoor.

---

## 60-Second Judge Walkthrough (Connect Wallet OR 1-Click Demo)

1. Open [`https://underbook.faizzz.web.id`](https://underbook.faizzz.web.id) and click **`Launch App`** (to choose **Connect Wallet** on BSC Testnet `97` OR **Try 1-Click Demo**), or click **`Try 1-Click Demo`** directly if reviewing inside a wallet-less sandbox browser.
2. Watch Browser `@nymproject/mix-fetch@3.1.2` connect to a live Nym IPR exit gateway, fetch `intents.near.current_salt()`, sign an `ERC-191` session, and return **`HTTP 201 · private-bus`** + **`GET /v0/account/balances`** (`HTTP 200`).
3. Toggle **`Direct Swap`** vs **`Private Limit`** to observe the deterministic **NEAR ToS §7.1 Privacy Score** jump from `75/100` to `100/100 Private`.
4. Click **`Get Live Price`** to verify a live Ed25519 quote signature (`verifyQuoteSignature() === true`) alongside the live Intel TDX Witness Log checkpoint (`TDX #22,282+`).
5. Click **`Lock Private Order (30s)`** to anchor one blinded `bytes32` commitment on **BSC Testnet `97`**, inspect the **Split-Proof Receipt** (`Public: 0 bytes leaked` vs `Private: BUY 0.20 BNB @ 450 USDT`), wait 30 seconds, click **`Report Missed Payout`** (sandbox replay of Dec 2026 `t/42926`), and click **`Download Claim Proof (.json)`**.
6. Switch to **`Privacy Audit` (`/audit`)** to run **`Test Clearnet Block`** (`FAIL_CLOSED`, `0 B` leaked), **`IP Mask Check`** (Clearnet vs live EU Nym Exit IP), **`Run 4 Live Flows`** (`12/12 Coverage`), and **`Download Report (.md)`**.

---

## Monorepo Architecture

```text
bnb-privacy-hackathon/
├── packages/
│   ├── contracts/           # Foundry Solidity 0.8.24 + OZ v5.7.0 — UnderbookGuard.sol (17/17 tests, 512k invariants, Medusa + Echidna)
│   ├── privacy-transport/   # @nymproject/mix-fetch@3.1.2 singleton + viem port-443 mixnet transport + Fail-Closed Leak Guard + CLI routing audit
│   └── intents-core/        # NEAR erc191 auth + Defuse VersionedNonce + verifyQuoteSignature + POST /v0/orders + TDX witness + ToS §7.1 scorer
├── apps/
│   ├── web/                 # Static Vite + React + Tailwind v4 SPA (Vercel strict CSP, zero Wagmi/WalletConnect telemetry, direct EIP-1193 + 1-Click Demo)
│   └── api/                 # Lean Hono API (overrideGlobalObjects: false for smolmix-wasm, HMAC anti-IDOR order guard, mutex-locked PoW-capped BSC97 relayer)
├── scripts/
│   └── day1-spike.mjs       # Live multi-endpoint Nym + NEAR verification runner
└── docs/
    ├── SECURITY_AUDIT.md
    ├── DAY1_SPIKE_VERIFICATION.md
    └── NYM_ROUTING_REPORT.md
```

---

## Verification & Local Run

```bash
# 1. Install dependencies & build all 4 TypeScript workspaces
npm install
npm run build

# 2. Run Foundry smart contract unit, EIP-712, front-running regression, privacy-invariance & 512k stateful invariant tests
npm run test:contracts

# 3. Reproduce live Node 26 Nym Routing Verification Report (zero clearnet leaks via net.client.socket)
npm run audit:nym

# 4. Run local API (Node 26) and SPA preview
cp .env.example .env.local   # Add server-side NEAR_PARTNER_API_KEY & UNDERBOOK_GUARD_ADDRESS
PORT=8799 node apps/api/dist/index.js
npm --workspace @underbook/web run preview -- --port 5173
```

---

## Compliance & Honest Privacy Boundaries

- **Ondo RWA Notice:** Ondo tokenised equities on BSC are issued by Ondo Global Markets and are unavailable to US and Canadian residents. Underbook restricts default live execution to permissionless `BNB ↔ USDT` and displays Ondo equities strictly as read-only catalog telemetry.
- **NEAR ToS §7.1 Honesty:** Underbook never claims 1-hop foreign-to-foreign swaps break timing/amount linkability; the ToS §7.1 Privacy Score explicitly flags direct swaps and guides traders to resting `CONFIDENTIAL_INTENTS` GTC limit orders.
- **Live vs. Sandbox Honesty:** BSC Testnet contract calls (`registerOrderSLA` / `triggerSlaBreach`), Nym 3-hop Mixnet routing, NEAR `ERC-191` Private Shard auth, Ed25519 quote verification, and Intel TDX witness checkpoints all execute live. Mainnet fund locking uses `dry: true` quotes and a 30-second BSC Testnet breach replay of Dec 8 `t/42926` so judges can test the complete E2E dispute flow with `$0` mainnet risk.
- **Zero Custody / BNB Chain Mainnet Ready:** `UnderbookGuard.sol` holds `$0` user funds and zero admin keys, ready for direct deployment to BNB Smart Chain Mainnet (`Chain ID 56`) and opBNB.
