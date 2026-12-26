import dc from 'node:diagnostics_channel';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

// Subscribe to Node 26 net.client.socket BEFORE importing or initializing mix-tunnel
let phase = 'setup';
const observedSockets = { setup: new Set(), app: new Set(), baseline: new Set() };
const PROTECTED_HOSTS = new Set([
  '1click.chaindefuser.com',
  'api.agentsonintents.com',
  'log.agentsonintents.com',
  'rpc.mainnet.near.org',
  'bsc-testnet-rpc.publicnode.com',
  'bsc-testnet.drpc.org',
  'api.ipify.org',
]);

dc.subscribe('net.client.socket', (msg) => {
  const host = msg?.socket?._host || msg?.host || msg?.options?.host || msg?.options?.servername;
  if (host && typeof host === 'string') observedSockets[phase].add(host);
});

function redactIp(ip) {
  if (!ip) return 'unknown';
  const parts = String(ip).split('.');
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.xxx.xxx` : `${String(ip).slice(0, 8)}::xxxx`;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

async function bench(runs, fn) {
  const times = [];
  let sample = null;
  let successes = 0;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    try {
      sample = await fn();
      successes += 1;
      times.push(Math.round(performance.now() - t0));
    } catch (e) {
      times.push(`ERR:${e.message}`);
    }
  }
  const okTimes = times.filter((x) => typeof x === 'number');
  return {
    successes,
    runs,
    times,
    medianMs: okTimes.length ? median(okTimes) : null,
    sample,
  };
}

async function main() {
  const { setupMixTunnel, mixFetch } = await import('@nymproject/mix-fetch');
  const tSetup0 = performance.now();
  await setupMixTunnel({ connectTimeoutMs: 25_000 });
  const setupMs = Math.round(performance.now() - tSetup0);
  console.log(`[audit:nym] Tunnel ready in ${setupMs}ms`);

  phase = 'app';

  const flows = [
    {
      name: 'IP Echo (`api.ipify.org`)',
      host: 'api.ipify.org',
      mix: async () => (await (await mixFetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(20_000) })).json()).ip,
      direct: async () => (await (await fetch('https://api.ipify.org?format=json')).json()).ip,
    },
    {
      name: 'BSC Testnet RPC Port 443 (`eth_chainId`)',
      host: 'bsc-testnet-rpc.publicnode.com',
      mix: async () => {
        const r = await mixFetch('https://bsc-testnet-rpc.publicnode.com', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
          signal: AbortSignal.timeout(20_000),
        });
        return (await r.json()).result;
      },
      direct: async () => {
        const r = await fetch('https://bsc-testnet-rpc.publicnode.com', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
        });
        return (await r.json()).result;
      },
    },
    {
      name: 'NEAR Mainnet RPC (`intents.near.current_salt`)',
      host: 'rpc.mainnet.near.org',
      mix: async () => {
        const r = await mixFetch('https://rpc.mainnet.near.org', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'salt',
            method: 'query',
            params: { request_type: 'call_function', finality: 'final', account_id: 'intents.near', method_name: 'current_salt', args_base64: 'e30=' },
          }),
          signal: AbortSignal.timeout(20_000),
        });
        const j = await r.json();
        return JSON.parse(Buffer.from(j.result.result).toString('utf8'));
      },
      direct: async () => {
        const r = await fetch('https://rpc.mainnet.near.org', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'salt',
            method: 'query',
            params: { request_type: 'call_function', finality: 'final', account_id: 'intents.near', method_name: 'current_salt', args_base64: 'e30=' },
          }),
        });
        const j = await r.json();
        return JSON.parse(Buffer.from(j.result.result).toString('utf8'));
      },
    },
    {
      name: 'Intel TDX Witness Log (`/checkpoint`)',
      host: 'log.agentsonintents.com',
      mix: async () => {
        const r = await mixFetch('https://log.agentsonintents.com/checkpoint', {
          headers: { Accept: 'text/plain' },
          signal: AbortSignal.timeout(20_000),
        });
        return (await r.text()).trim().split('\n')[1];
      },
      direct: async () => {
        const r = await fetch('https://log.agentsonintents.com/checkpoint');
        return (await r.text()).trim().split('\n')[1];
      },
    },
    {
      name: 'NEAR 1Click API (`/v0/tokens?ondoTokens`)',
      host: '1click.chaindefuser.com',
      mix: async () => {
        const r = await mixFetch('https://1click.chaindefuser.com/v0/tokens?ondoTokens', {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(20_000),
        });
        return (await r.json()).length;
      },
      direct: async () => {
        const r = await fetch('https://1click.chaindefuser.com/v0/tokens?ondoTokens');
        return (await r.json()).length;
      },
    },
  ];

  // Warm 1st call then measure 3 runs via mixnet
  const mixResults = [];
  for (const f of flows) {
    try {
      await f.mix(); // warm DNS+TLS inside smolmix-wasm
    } catch {
      // Cold DNS+TLS can occasionally time out on a single IPR hop; measured runs retry cleanly
    }
    const res = await bench(3, f.mix);
    console.log(`[audit:nym] ${f.host}: ${res.successes}/${res.runs} ok | median=${res.medianMs}ms | sample=${res.sample}`);
    mixResults.push({ ...f, mixRes: res });
  }

  // Evaluate leak check STRICTLY BEFORE running direct clearnet baseline!
  const bypassHosts = [...observedSockets.app].filter((h) => PROTECTED_HOSTS.has(h));
  const leakPass = bypassHosts.length === 0;

  phase = 'baseline';
  for (const item of mixResults) {
    item.directRes = await bench(3, item.direct);
  }

  const mixIp = mixResults[0].mixRes.sample;
  const directIp = mixResults[0].directRes.sample;
  const rssMb = +(process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
  const nowIso = new Date().toISOString();

  const tableRows = mixResults
    .map((m) => {
      const overhead =
        m.mixRes.medianMs != null && m.directRes.medianMs != null
          ? `${m.mixRes.medianMs - m.directRes.medianMs >= 0 ? '+' : ''}${m.mixRes.medianMs - m.directRes.medianMs} ms`
          : 'N/A';
      return `| ${m.name} | \`${m.host}\` | ${m.directRes.medianMs} ms | **${m.mixRes.medianMs} ms** (${m.mixRes.successes}/${m.mixRes.runs}) | ${overhead} | \`${String(m.mixRes.sample)}\` |`;
    })
    .join('\n');

  const md = `# Nym Network Privacy — Live Routing Verification Report (\`Underbook\`)

> **Generated:** ${nowIso} | **Runtime:** Node ${process.version} | **SDK:** \`@nymproject/mix-fetch@3.1.2\`  
> **Cold Tunnel Setup:** \`${setupMs} ms\` | **Process RSS:** \`${rssMb} MB\`  
> **Node \`net.client.socket\` Bypass Audit:** **${leakPass ? 'PASS (0 clearnet bypasses)' : `FAIL (${bypassHosts.join(', ')})`}**

---

## 1. Complete Outbound Network Flow Coverage Table

| # | Outbound Flow | Host / Endpoint | Runtime | Transport | Justification (if Clearnet) / Threat Mitigated |
|---|---|---|---|---|---|
| 1 | BSC Testnet reads (\`UnderbookGuard.sol\`, \`eth_chainId\`) | \`bsc-testnet-rpc.publicnode.com\` / \`bsc-testnet.drpc.org\` (port 443) | Browser (\`viem\` \`fetchFn: mixFetch\`) | **\`mixnet\`** | Unlinks residential IP from wallet addresses queried on BSC RPC. |
| 2 | NEAR dynamic salt (\`intents.near.current_salt\`) | \`rpc.mainnet.near.org\` | Browser \`mixFetch\` | **\`mixnet\`** | Prevents pre-login IP timing correlation on NEAR RPC. |
| 3 | NEAR Private Shard \`erc191\` authentication | \`1click.chaindefuser.com/v0/auth/authenticate\` | Browser \`mixFetch\` | **\`mixnet\`** | Directly closes NEAR \`tee.md\` L51 \`front-1\` IP/timing metadata leak. |
| 4 | Private balance queries (\`Bearer <userJWT>\`) | \`1click.chaindefuser.com/v0/account/balances\` | Browser \`mixFetch\` | **\`mixnet\`** | Unlinks Private Shard balance inspection from caller IP. |
| 5 | Token & Ondo RWA catalog telemetry | \`1click.chaindefuser.com/v0/tokens?ondoTokens\` | Browser \`mixFetch\` | **\`mixnet\`** | Hides asset-lookup fingerprinting from \`front-1\`. |
| 6 | Intel TDX Witness Log checkpoint | \`log.agentsonintents.com/checkpoint\` | Browser \`mixFetch\` | **\`mixnet\`** | Prevents witness fetch timing from correlating with SLA commits. |
| 7 | Partner-Keyed Quotes & GTC Limit Orders (Egress) | \`1click.chaindefuser.com/v0/{quote,orders}\` | Node 26 Hono API \`mixFetch\` | **\`mixnet\`** | Keeps Partner \`X-API-Key\` 100% server-side while hiding egress IP from \`front-1\`. |
| 8 | Nym Routing Proof — Mixnet IP Echo | \`api.ipify.org\` | Browser & Node \`mixFetch\` | **\`mixnet\`** | Proves traffic exits via Nym IPR gateway (\`mixnetIp !== directIp\`). |
| 9 | Nym Tunnel Bootstrap & Entry Gateway WSS | \`validator.nymtech.net\`, \`nym-api.nymtech.net\`, \`wss://<gateway>\` | Browser & Node | \`clearnet\` *(mandatory)* | **Justified:** Required by \`smolmix-wasm\` to discover topology and establish the Sphinx tunnel. |
| 10 | Static Vite SPA Assets (HTML/JS/CSS/WASM) | \`'self'\` (Cloudflare Pages CDN) | Browser | \`clearnet\` *(mandatory)* | **Justified:** Browser must fetch app bundle before the WASM tunnel exists. |
| 11 | Direct Clearnet Baseline Comparison | \`api.ipify.org\` (opt-in audit button only) | Browser / CLI | \`clearnet\` *(audit only)* | **Justified:** Required for Part 2 IP diff; all 6 application hosts stay excluded from CSP \`connect-src\`. |
| 12 | External Wallet Extension Broadcast (MetaMask/Rabby) | User wallet extension RPC | Browser Extension | \`clearnet\` *(out of page control)* | **Justified:** Browser extensions run outside page JS/CSP context (documented per Nym \`browser-routing\` docs). |

---

## 2. Direct vs. Mixnet IP Echo Proof

| Path | Observed Egress IP | Result |
|---|---|---|
| **Direct Clearnet (Redacted)** | \`${redactIp(directIp)}\` | Baseline origin IP |
| **Via \`@nymproject/mix-fetch@3.1.2\` (Nym IPR Exit)** | **\`${mixIp}\`** | **Egress IP changed: \`${Boolean(directIp && mixIp && directIp !== mixIp)}\`** |

---

## 3. Reproducible Bypass Detection & Fail-Closed Proof

1. **Node 26 \`node:diagnostics_channel\` (\`net.client.socket\`) Audit:**
   - Subscribed **before** \`setupMixTunnel()\` and evaluated **before** running clearnet latency baselines so keep-alive sockets cannot mask leaks.
   - Protected hosts observed on clearnet during \`app\` phase: **\`${JSON.stringify(bypassHosts)}\`** → **\`${leakPass ? 'PASS' : 'FAIL'}\`**.
2. **Browser Fail-Closed Leak Guard + HTTP CSP (\`apps/web/public/_headers\`):**
   - \`installLeakGuard({ failClosed: true })\` wraps \`window.fetch\` and \`XMLHttpRequest.prototype.open\` synchronously on boot and throws \`FAIL_CLOSED_LEAK_GUARD\` on any direct call to the 6 protected hosts.
   - HTTP \`Content-Security-Policy\` \`connect-src\` **deliberately omits all 6 protected application hosts** so Chromium/Firefox hard-blocks any accidental leak at the platform level.
   - Judges can click **\`Run Controlled Bypass Test\`** in Tab 2 (\`Nym Routing Audit\`) to trigger an unrouted \`window.fetch('https://1click.chaindefuser.com/v0/tokens')\` and observe the live block + counter increment.

---

## 4. Live Latency Comparison Across 5 Real Flows (3-Run Warm Median)

| Real Application Flow | Target Host | Direct Clearnet (3-Run Median) | Nym Mixnet \`mixFetch\` (3-Run Median) | Delta | Live Verified Output |
|---|---|---:|---:|---:|---|
${tableRows}

> **Reproduce locally:** \`npm run audit:nym\` (from repo root).
`;

  const outDir = path.resolve(process.cwd(), 'docs');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'NYM_ROUTING_REPORT.md');
  fs.writeFileSync(outPath, md, 'utf8');
  console.log(`Generated ${outPath} | LeakCheck=${leakPass ? 'PASS' : 'FAIL'} | Direct=${redactIp(directIp)} | NymIPR=${mixIp}`);
  process.exit(leakPass ? 0 : 1);
}

main().catch((err) => {
  console.error('Routing audit failed:', err);
  process.exit(1);
});
