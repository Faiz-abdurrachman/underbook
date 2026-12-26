# Underbook

**Confidential GTC Limit-Order Desk & Cryptographic Payout-SLA Notary for BNB Chain**

> Built for **BNB Privacy Hackathon** — **NEAR Intents (`Confidential DeFi`)** + **Nym (`Network Privacy`)**  
> **Live App:** [`https://underbook-beta.vercel.app`](https://underbook-beta.vercel.app) · **Verified BSC Testnet Guard:** [`0x3078B4434F3cf774608EfA676E86f464Cc2A3203`](https://testnet.bscscan.com/address/0x3078B4434F3cf774608EfA676E86f464Cc2A3203)  
> Architecture designed for ~85% modular reuse on **Arbitrum One + Robinhood Chain (`USDG`)**.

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
| **2. Network Privacy (Nym Mixnet)** | `@nymproject/mix-fetch@3.1.2` across Browser Web Worker & lean Hono Node 26 server + `viem` port-443 BSC Testnet RPC (`publicnode` / `drpc`) + **Fail-Closed Leak Guard** + strict HTTP CSP omitting all 6 routed hosts | Multi-hour resting GTC limit orders tolerate mixnet latency cleanly (squarely inside Nym scope; excludes fast MEV swaps). Closes NEAR `tee.md` L51 `front-1` IP leak with live in-app IP echo, bypass block test, and downloadable [`docs/NYM_ROUTING_REPORT.md`](./docs/NYM_ROUTING_REPORT.md). |
| **3. Blinded SLA Notary (`UnderbookGuard.sol`)** | Non-custodial Solidity `0.8.24` (OpenZeppelin `v5.7.0` `EIP712` + `Nonces` + `ECDSA`) on **BSC Testnet (Chain ID 97)** + wallet-derived deterministic `traderSalt` + **Intel TDX Witness Log** (`log.agentsonintents.com/checkpoint`) | Unlike completed-payment receipts (`AOTrust`), Underbook notarizes a **trader-bound SLA deadline for unpaid/stalled payouts**. BscScan reveals zero asset, price, or size; `recordId = keccak256(abi.encode(trader, orderCommitment))` eliminates mempool front-running; deterministic wallet-signed salt survives browser cache wipes. |

### Verified On-Chain Deployment (BNB Smart Chain Testnet — Chain ID `97`)

- **Contract (`UnderbookGuard.sol`):** [`0x3078B4434F3cf774608EfA676E86f464Cc2A3203`](https://testnet.bscscan.com/address/0x3078B4434F3cf774608EfA676E86f464Cc2A3203)
- **Source Verification:** [Sourcify `exact_match` (Chain 97)](https://repo.sourcify.dev/97/0x3078B4434F3cf774608EfA676E86f464Cc2A3203)
- **Deploy Transaction:** [`0x4f6b654b348ec5526dbc9bbc1616f456bd6ebab5afdd6e9dd4b9186ac42f3709`](https://testnet.bscscan.com/tx/0x4f6b654b348ec5526dbc9bbc1616f456bd6ebab5afdd6e9dd4b9186ac42f3709) (Block `150785912`, `MIN_SLA_WINDOW = 30s`, `MAX_SLA_WINDOW = 30 days`)
- **Live E2E Blinded Anchor Tx (`registerOrderSLAWithSig`):** [`0x971ed0e1b6643dc3edbfd384728aef967efcca5f3cd0db17b8e00ab37cd2b643`](https://testnet.bscscan.com/tx/0x971ed0e1b6643dc3edbfd384728aef967efcca5f3cd0db17b8e00ab37cd2b643) (`On-Chain verifyPreimage === true` via Nym `viem` transport; `0` plaintext asset/price/size on-chain)
- **Live E2E SLA Breach Tx (`triggerSlaBreachWithSig`):** [`0x9533b558febe40b29ddea2cd7fea8980a66215ccebe48cb71a4c0b89d6d6c21a`](https://testnet.bscscan.com/tx/0x9533b558febe40b29ddea2cd7fea8980a66215ccebe48cb71a4c0b89d6d6c21a) (30s Testnet window expiry + Intel TDX Witness root `22,217` leaves)
- **Zero Admin Keys / Zero Custody:** Contract holds `0` user funds and has no `owner` or pause backdoor.

---

## 60-Second Judge Walkthrough (Zero MetaMask, Zero tBNB Needed)

1. Open the live app and click **`1-Click Judge Sandbox`** (top bar).
2. Watch Browser `@nymproject/mix-fetch@3.1.2` connect to a live Nym IPR exit gateway, fetch `intents.near.current_salt()`, sign an ephemeral `erc191` intent, and return **`HTTP 201 · private-bus`** + **`GET /v0/account/balances`** (`HTTP 200`).
3. Toggle **`Resting GTC (Private Shard)`** vs **`1-Hop Foreign Swap`** to observe the deterministic **NEAR ToS §7.1 Correlation Gauge** swing live.
4. Click **`Fetch Verified Quote & TDX Witness`** to verify a live Ed25519 quote signature (`verifyQuoteSignature() === true`) alongside the live Intel TDX Witness Log checkpoint (`22,170+` leaves).
5. Click **`Anchor Blinded SLA (30s Testnet Window)`** to inspect the **Split-Proof Notary Panel** (`What BscScan Sees: 0x... bytes32 hash` vs `What Your Wallet-Derived Salt Unlocks`), wait 30 seconds, click **`Trigger SLA Breach (Replay Dec-2026 t/42926)`**, and download the verifiable **Selective-Disclosure Dispute Evidence Bundle (`.json`)**.
6. Switch to **Tab 2 (`Nym Routing Audit`)** to run the live Clearnet vs Nym IP Echo diff, fire the live Fail-Closed Leak Guard Bypass Test (`BLOCKED`), execute all 4 real browser mixnet flows, and export `NYM_ROUTING_REPORT.md`.

---

## Monorepo Architecture

```text
bnb-privacy-hackathon/
├── packages/
│   ├── contracts/           # Foundry Solidity 0.8.24 + OZ v5.7.0 — UnderbookGuard.sol (11/11 tests + 256-run fuzz)
│   ├── privacy-transport/   # @nymproject/mix-fetch@3.1.2 singleton + viem port-443 mixnet transport + Fail-Closed Leak Guard + CLI routing audit
│   └── intents-core/        # NEAR erc191 auth + Defuse VersionedNonce + verifyQuoteSignature + POST /v0/orders + TDX witness + ToS §7.1 scorer + BSC/Arb configs
├── apps/
│   ├── web/                 # Static Vite + React + Tailwind v4 SPA (Cloudflare Pages, strict CSP _headers, zero Wagmi/WalletConnect telemetry)
│   └── api/                 # Lean Hono Node 26 API (overrideGlobalObjects: false for smolmix-wasm, HMAC anti-IDOR order guard, PoW-capped Testnet EIP-712 relayer)
├── scripts/
│   └── day1-spike.mjs       # Live multi-endpoint Nym + NEAR verification runner
└── docs/
    ├── DAY1_SPIKE_VERIFICATION.md
    └── NYM_ROUTING_REPORT.md
```

---

## Verification & Local Run

```bash
# 1. Install dependencies & build all 4 TypeScript workspaces
npm install
npm run build

# 2. Run Foundry smart contract unit, EIP-712, front-running regression, privacy-invariance & 256-run fuzz tests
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
- **NEAR ToS §7.1 Honesty:** Underbook never claims 1-hop foreign-to-foreign swaps break timing/amount linkability; the ToS §7.1 Correlation Gauge explicitly flags 1-hop clearnet swaps as `HIGH RISK` and guides traders to resting `CONFIDENTIAL_INTENTS` GTC orders.
- **Zero Custody / Zero Mainnet Trap:** `UnderbookGuard.sol` holds `$0` user funds and zero admin keys; v2 (`#15` Arbitrum Open House `USDC ↔ USDG`) extends this audited notary base with an optional bonded `USDG` parametric SLA vault.
