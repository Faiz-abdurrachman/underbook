import dc from 'node:diagnostics_channel';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { verifyQuoteSignature } from '@defuse-protocol/one-click-sdk-typescript';

// Load .env.local if present (NEVER log secrets!)
const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

// 1. Subscribe to Node 26 net.client.socket BEFORE importing/initializing mix-tunnel!
let auditPhase = 'setup';
const socketHosts = { setup: new Set(), app: new Set(), baseline: new Set() };
const APP_ROUTED_HOSTS = new Set([
  '1click.chaindefuser.com',
  'rpc.mainnet.near.org',
  'log.agentsonintents.com',
  'api.agentsonintents.com',
  'bsc-testnet-rpc.publicnode.com',
  'bsc-testnet.drpc.org',
  'api.ipify.org',
]);

dc.subscribe('net.client.socket', (msg) => {
  const host = msg?.socket?._host || msg?.host || msg?.options?.host || msg?.options?.servername;
  if (host && typeof host === 'string') {
    socketHosts[auditPhase].add(host);
  }
});

// Pure Base58 encoder (zero extra deps)
const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Encode(bytes) {
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  let out = '';
  while (num > 0n) {
    out = B58_ALPHABET[Number(num % 58n)] + out;
    num /= 58n;
  }
  for (const b of bytes) {
    if (b === 0) out = '1' + out;
    else break;
  }
  return out;
}

function buildVersionedNonce(saltHex, deadlineMs) {
  const buf = Buffer.alloc(32);
  // Exact Defuse VersionedNonce (32B): [4B magic 5628f6c6][1B version 0x00][4B salt][8B deadline_ns LE][8B now_ns LE][7B random]
  buf[0] = 0x56;
  buf[1] = 0x28;
  buf[2] = 0xf6;
  buf[3] = 0xc6;
  buf[4] = 0x00;
  const saltBytes = Buffer.from(saltHex.replace(/^0x/, ''), 'hex');
  if (saltBytes.length !== 4) throw new Error(`Unexpected salt length: ${saltHex}`);
  saltBytes.copy(buf, 5);
  buf.writeBigUInt64LE(BigInt(deadlineMs) * 1_000_000n, 9);
  buf.writeBigUInt64LE(BigInt(Date.now()) * 1_000_000n, 17);
  crypto.randomBytes(7).copy(buf, 25);
  return buf.toString('base64');
}

function redactIp(ip) {
  if (!ip || typeof ip !== 'string') return 'unknown';
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.xxx.xxx`;
  return ip.slice(0, 8) + '::xxxx';
}

function rssMb() {
  return +(process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
}

function median(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function timed(fn) {
  const t0 = performance.now();
  try {
    const value = await fn();
    return { ok: true, ms: Math.round(performance.now() - t0), value };
  } catch (err) {
    return { ok: false, ms: Math.round(performance.now() - t0), error: String(err?.message || err) };
  }
}

async function main() {
  const report = {
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    rssStartMb: rssMb(),
    setup: {},
    probe1_endpoints: {},
    probe2a_bearer_flow: {},
    probe2b_quote_and_partner: {},
    probe4_leak_and_baseline: {},
  };

  console.log(`\n=== UNDERBOOK DAY-1 TECHNICAL SPIKE (${report.timestamp}) ===`);
  console.log(`Node: ${report.nodeVersion} | Start RSS: ${report.rssStartMb} MB`);

  // Import & initialize Nym mix-fetch
  const { setupMixTunnel, mixFetch } = await import('@nymproject/mix-fetch');
  console.log('\n[SETUP] Initializing @nymproject/mix-fetch@3.1.2 tunnel...');
  const setupRes = await timed(() => setupMixTunnel({ connectTimeoutMs: 20_000 }));
  report.setup = { ok: setupRes.ok, ms: setupRes.ms, rssAfterSetupMb: rssMb(), error: setupRes.error || null };
  console.log(`[SETUP] ok=${setupRes.ok} | time=${setupRes.ms}ms | RSS=${report.setup.rssAfterSetupMb} MB`);
  if (!setupRes.ok) {
    console.error('[FATAL] setupMixTunnel failed:', setupRes.error);
    process.exit(1);
  }

  // Switch diagnostics channel to 'app' phase!
  auditPhase = 'app';

  // PROBE 1: Test all 5 real endpoints via mixFetch (3 warm runs each, after 1st cold DNS+TLS)
  const endpoints = [
    {
      name: 'ip_echo',
      fn: async () => {
        const r = await mixFetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(25_000) });
        const j = await r.json();
        return { status: r.status, ip: j.ip };
      },
    },
    {
      name: 'bsc_testnet_rpc_443',
      fn: async () => {
        const r = await mixFetch('https://bsc-testnet-rpc.publicnode.com', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
          signal: AbortSignal.timeout(25_000),
        });
        const j = await r.json();
        return { status: r.status, chainId: j.result };
      },
    },
    {
      name: 'near_rpc_salt',
      fn: async () => {
        const r = await mixFetch('https://rpc.mainnet.near.org', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'salt',
            method: 'query',
            params: {
              request_type: 'call_function',
              finality: 'final',
              account_id: 'intents.near',
              method_name: 'current_salt',
              args_base64: 'e30=',
            },
          }),
          signal: AbortSignal.timeout(25_000),
        });
        const j = await r.json();
        const salt = JSON.parse(Buffer.from(j.result.result).toString('utf8'));
        return { status: r.status, salt };
      },
    },
    {
      name: 'tdx_witness_checkpoint',
      fn: async () => {
        const r = await mixFetch('https://log.agentsonintents.com/checkpoint', {
          headers: { Accept: 'text/plain' },
          signal: AbortSignal.timeout(25_000),
        });
        const text = await r.text();
        const lines = text.trim().split('\n');
        return { status: r.status, origin: lines[0], treeSize: lines[1], rootHash: lines[2] };
      },
    },
    {
      name: 'oneclick_tokens_ondo',
      fn: async () => {
        const r = await mixFetch('https://1click.chaindefuser.com/v0/tokens?ondoTokens', {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(25_000),
        });
        const arr = await r.json();
        const bscTokens = Array.isArray(arr) ? arr.filter((t) => t.blockchain === 'bsc') : [];
        const bnbToken = bscTokens.find((t) => t.symbol === 'BNB');
        const usdtToken = bscTokens.find((t) => t.symbol === 'USDT');
        const ondoBsc = bscTokens.filter((t) => t.symbol?.endsWith('on'));
        return {
          status: r.status,
          totalTokens: Array.isArray(arr) ? arr.length : 0,
          bscCount: bscTokens.length,
          ondoBscCount: ondoBsc.length,
          bnbAssetId: bnbToken?.assetId,
          usdtAssetId: usdtToken?.assetId,
        };
      },
    },
  ];

  console.log('\n[PROBE 1] Testing 5 real endpoints via @nymproject/mix-fetch@3.1.2 (3 runs each)...');
  let liveSalt = '252812b3';
  let bnbAssetId = 'nep141:bsc.omft.near';
  let usdtAssetId = 'nep141:bsc-0x55d398326f99059ff775485246999027b3197955.omft.near';
  let mixnetExitIp = null;

  for (const ep of endpoints) {
    const runs = [];
    let lastVal = null;
    for (let i = 0; i < 3; i++) {
      const res = await timed(ep.fn);
      runs.push(res);
      if (res.ok) lastVal = res.value;
    }
    const okRuns = runs.filter((r) => r.ok);
    const medMs = okRuns.length ? median(okRuns.map((r) => r.ms)) : null;
    report.probe1_endpoints[ep.name] = {
      passed: `${okRuns.length}/3`,
      timesMs: runs.map((r) => (r.ok ? r.ms : `ERR:${r.error}`)),
      medianMs: medMs,
      sample: lastVal,
    };
    if (ep.name === 'ip_echo' && lastVal?.ip) mixnetExitIp = lastVal.ip;
    if (ep.name === 'near_rpc_salt' && lastVal?.salt) liveSalt = lastVal.salt;
    if (ep.name === 'oneclick_tokens_ondo' && lastVal?.bnbAssetId) {
      bnbAssetId = lastVal.bnbAssetId;
      usdtAssetId = lastVal.usdtAssetId;
    }
    console.log(
      `  - ${ep.name}: ${okRuns.length}/3 ok | median=${medMs}ms | runs=${JSON.stringify(runs.map((r) => (r.ok ? r.ms : r.error)))} | sample=${JSON.stringify(lastVal)}`
    );
  }

  // PROBE 2A: Ephemeral secp256k1 erc191 auth + balances + Bearer-first POST /v0/orders via mixFetch!
  console.log('\n[PROBE 2A] Live erc191 Auth -> Balances -> Bearer-First POST /v0/orders via mixFetch...');
  const privKey = generatePrivateKey();
  const account = privateKeyToAccount(privKey);
  const deadlineMs = Date.now() + 5 * 60_000;
  const deadlineIso = new Date(deadlineMs).toISOString();
  const nonceB64 = buildVersionedNonce(liveSalt, deadlineMs);

  const erc191PayloadObj = {
    signer_id: account.address.toLowerCase(),
    verifying_contract: 'intents.near',
    deadline: deadlineIso,
    nonce: nonceB64,
    intents: [],
  };
  const erc191PayloadStr = JSON.stringify(erc191PayloadObj);
  const sigHex = await account.signMessage({ message: erc191PayloadStr });
  const sigBytes = Buffer.from(sigHex.slice(2), 'hex');
  if (sigBytes[64] >= 27) sigBytes[64] -= 27;
  const nearSig = 'secp256k1:' + base58Encode(sigBytes);

  const authRes = await timed(async () => {
    const r = await mixFetch('https://1click.chaindefuser.com/v0/auth/authenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        signedData: {
          standard: 'erc191',
          payload: erc191PayloadStr,
          signature: nearSig,
        },
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const body = await r.json();
    return { status: r.status, hasAccessToken: Boolean(body?.accessToken), expiresIn: body?.expiresIn, body };
  });
  const accessToken = authRes.value?.body?.accessToken || null;
  report.probe2a_bearer_flow.auth = {
    ok: authRes.ok && authRes.value?.status === 201,
    ms: authRes.ms,
    status: authRes.value?.status,
    ephemeralAddress: account.address.toLowerCase(),
    hasAccessToken: Boolean(accessToken),
    error: authRes.ok ? (accessToken ? null : authRes.value?.body) : authRes.error,
  };
  console.log(`  - POST /v0/auth/authenticate: HTTP ${authRes.value?.status} (${authRes.ms}ms) | token=${Boolean(accessToken)}`);

  if (accessToken) {
    // GET /v0/account/balances via mixFetch
    const balRes = await timed(async () => {
      const r = await mixFetch('https://1click.chaindefuser.com/v0/account/balances', {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(25_000),
      });
      return { status: r.status, body: await r.json() };
    });
    report.probe2a_bearer_flow.balances = { ms: balRes.ms, status: balRes.value?.status, body: balRes.value?.body };
    console.log(`  - GET /v0/account/balances: HTTP ${balRes.value?.status} (${balRes.ms}ms) | ${JSON.stringify(balRes.value?.body)}`);

    // Test Bearer-First POST /v0/orders (CONFIDENTIAL_INTENTS & ORIGIN_CHAIN) WITHOUT X-API-Key!
    for (const depositType of ['CONFIDENTIAL_INTENTS', 'ORIGIN_CHAIN']) {
      const orderPayload = {
        data: {
          type: 'orders',
          attributes: {
            orderType: 'LIMIT',
            baseAsset: bnbAssetId,
            quoteAsset: usdtAssetId,
            quantity: '100000000000000000', // 0.1 BNB (~$60+)
            side: 'BUY',
            price: '450',
            depositType,
            refundTo: account.address.toLowerCase(),
            refundType: depositType,
            recipient: account.address.toLowerCase(),
            recipientType: depositType === 'CONFIDENTIAL_INTENTS' ? 'CONFIDENTIAL_INTENTS' : 'DESTINATION_CHAIN',
            confidentiality: 'advanced',
            timeInForce: 'GTC',
            deadline: new Date(Date.now() + 24 * 3600_000).toISOString(),
          },
        },
      };
      const ordRes = await timed(async () => {
        const r = await mixFetch('https://1click.chaindefuser.com/v0/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(orderPayload),
          signal: AbortSignal.timeout(25_000),
        });
        const text = await r.text();
        let parsed = text;
        try { parsed = JSON.parse(text); } catch {}
        return { status: r.status, body: parsed };
      });
      report.probe2a_bearer_flow[`orders_bearer_${depositType}`] = {
        ms: ordRes.ms,
        status: ordRes.value?.status,
        body: ordRes.value?.body,
      };
      console.log(
        `  - POST /v0/orders (Bearer ONLY, ${depositType}): HTTP ${ordRes.value?.status} (${ordRes.ms}ms) | ${JSON.stringify(ordRes.value?.body).slice(0, 300)}`
      );

      // If created (201), immediately test GET + CANCEL so we leave zero dangling orders!
      const createdId = ordRes.value?.body?.data?.id;
      if (createdId) {
        const getRes = await timed(async () => {
          const r = await mixFetch(`https://1click.chaindefuser.com/v0/orders/${createdId}`, {
            headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
            signal: AbortSignal.timeout(25_000),
          });
          return { status: r.status, body: await r.json() };
        });
        const cancelRes = await timed(async () => {
          const r = await mixFetch(`https://1click.chaindefuser.com/v0/orders/${createdId}/cancel`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
            signal: AbortSignal.timeout(25_000),
          });
          const text = await r.text();
          let parsed = text;
          try { parsed = JSON.parse(text); } catch {}
          return { status: r.status, body: parsed };
        });
        report.probe2a_bearer_flow[`orders_bearer_${depositType}_lifecycle`] = {
          getStatus: getRes.value?.status,
          getMs: getRes.ms,
          cancelStatus: cancelRes.value?.status,
          cancelMs: cancelRes.ms,
          cancelBody: cancelRes.value?.body,
        };
        console.log(`    -> GET order: HTTP ${getRes.value?.status} (${getRes.ms}ms) | CANCEL: HTTP ${cancelRes.value?.status} (${cancelRes.ms}ms)`);
      }
    }
  }

  // PROBE 2B: Public Dry POST /v0/quote + verifyQuoteSignature() via mixFetch
  console.log('\n[PROBE 2B] Live Dry POST /v0/quote + Ed25519 verifyQuoteSignature() via mixFetch...');
  const partnerKey = process.env.NEAR_PARTNER_API_KEY?.trim() || '';
  const quoteHeaders = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (partnerKey) quoteHeaders['X-API-Key'] = partnerKey;

  const dryQuoteBody = {
    dry: true,
    swapType: 'EXACT_INPUT',
    slippageTolerance: 100,
    originAsset: usdtAssetId,
    depositType: partnerKey ? 'CONFIDENTIAL_INTENTS' : 'ORIGIN_CHAIN',
    destinationAsset: bnbAssetId,
    amount: '100000000000000000000', // 100 USDT (18 dec on BSC!)
    refundTo: account.address.toLowerCase(),
    refundType: partnerKey ? 'CONFIDENTIAL_INTENTS' : 'ORIGIN_CHAIN',
    recipient: account.address.toLowerCase(),
    recipientType: partnerKey ? 'CONFIDENTIAL_INTENTS' : 'DESTINATION_CHAIN',
    deadline: new Date(Date.now() + 10 * 60_000).toISOString(),
    ...(partnerKey
      ? {
          confidentiality: 'advanced',
          appFees: [{ recipient: '0x270a4c4619de984cdb44cfc5d08c0d4fa07e3ceb', fee: 16 }],
        }
      : {}),
  };

  const quoteRes = await timed(async () => {
    const r = await mixFetch('https://1click.chaindefuser.com/v0/quote', {
      method: 'POST',
      headers: quoteHeaders,
      body: JSON.stringify(dryQuoteBody),
      signal: AbortSignal.timeout(25_000),
    });
    const body = await r.json();
    let sigValid = null;
    if (r.status === 200 || r.status === 201) {
      try {
        sigValid = verifyQuoteSignature(body);
      } catch (e) {
        sigValid = `ERR:${e.message}`;
      }
    }
    return { status: r.status, sigValid, body };
  });
  report.probe2b_quote_and_partner.dryQuote = {
    withPartnerKey: Boolean(partnerKey),
    ms: quoteRes.ms,
    status: quoteRes.value?.status,
    verifyQuoteSignature: quoteRes.value?.sigValid,
    amountInFormatted: quoteRes.value?.body?.quote?.amountInFormatted,
    amountOutFormatted: quoteRes.value?.body?.quote?.amountOutFormatted,
    signaturePrefix: quoteRes.value?.body?.signature?.slice(0, 24),
    error: quoteRes.value?.status >= 400 ? quoteRes.value?.body : null,
  };
  console.log(
    `  - POST /v0/quote (partnerKey=${Boolean(partnerKey)}): HTTP ${quoteRes.value?.status} (${quoteRes.ms}ms) | verifyQuoteSignature=${quoteRes.value?.sigValid} | out=${quoteRes.value?.body?.quote?.amountOutFormatted}`
  );

  // If partnerKey is present, ALSO test X-API-Key POST /v0/orders + appFees (#7426)!
  if (partnerKey) {
    console.log('\n[PROBE 3] Live X-API-Key POST /v0/orders + #7426 appFees (fee: 16)...');
    for (const depositType of ['CONFIDENTIAL_INTENTS', 'ORIGIN_CHAIN']) {
      const ordPayload = {
        data: {
          type: 'orders',
          attributes: {
            orderType: 'LIMIT',
            baseAsset: bnbAssetId,
            quoteAsset: usdtAssetId,
            quantity: '100000000000000000',
            side: 'BUY',
            price: '450',
            depositType,
            refundTo: account.address.toLowerCase(),
            refundType: depositType,
            recipient: account.address.toLowerCase(),
            recipientType: depositType === 'CONFIDENTIAL_INTENTS' ? 'CONFIDENTIAL_INTENTS' : 'DESTINATION_CHAIN',
            confidentiality: 'advanced',
            timeInForce: 'GTC',
            appFees: [{ recipient: '0x270a4c4619de984cdb44cfc5d08c0d4fa07e3ceb', fee: 16 }],
            deadline: new Date(Date.now() + 24 * 3600_000).toISOString(),
          },
        },
      };
      const rOrd = await timed(async () => {
        const r = await mixFetch('https://1click.chaindefuser.com/v0/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-API-Key': partnerKey },
          body: JSON.stringify(ordPayload),
          signal: AbortSignal.timeout(25_000),
        });
        const text = await r.text();
        let parsed = text;
        try { parsed = JSON.parse(text); } catch {}
        return { status: r.status, body: parsed };
      });
      report.probe2b_quote_and_partner[`orders_xapikey_${depositType}`] = {
        ms: rOrd.ms,
        status: rOrd.value?.status,
        body: rOrd.value?.body,
      };
      console.log(`  - POST /v0/orders (X-API-Key, ${depositType}): HTTP ${rOrd.value?.status} (${rOrd.ms}ms)`);
      const cid = rOrd.value?.body?.data?.id;
      if (cid) {
        const rCancel = await mixFetch(`https://1click.chaindefuser.com/v0/orders/${cid}/cancel`, {
          method: 'POST',
          headers: { 'X-API-Key': partnerKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(25_000),
        });
        console.log(`    -> Cancelled test order ${cid}: HTTP ${rCancel.status}`);
      }
    }
  } else {
    console.log('  (Note: NEAR_PARTNER_API_KEY not yet set in .env.local — skipping Probe 3 X-API-Key & #7426 appFees until key is added)');
  }

  // PROBE 4: Check bypassHosts BEFORE running direct clearnet baseline!
  const bypassHosts = [...socketHosts.app].filter((h) => APP_ROUTED_HOSTS.has(h));
  auditPhase = 'baseline';

  console.log('\n[PROBE 4] Running Direct Clearnet Baseline AFTER app phase + Leak Audit...');
  const directIpRes = await timed(async () => {
    const r = await fetch('https://api.ipify.org?format=json');
    return (await r.json()).ip;
  });
  const directBscRes = await timed(async () => {
    const r = await fetch('https://bsc-testnet-rpc.publicnode.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
    });
    return (await r.json()).result;
  });
  const directNearRes = await timed(async () => {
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
    return r.status;
  });
  const directTdxRes = await timed(async () => (await fetch('https://log.agentsonintents.com/checkpoint')).status);
  const direct1ClickRes = await timed(async () => (await fetch('https://1click.chaindefuser.com/v0/tokens?ondoTokens')).status);

  report.probe4_leak_and_baseline = {
    bypassCheckPass: bypassHosts.length === 0,
    bypassHosts,
    appPhaseSocketHosts: [...socketHosts.app],
    setupPhaseSocketHosts: [...socketHosts.setup],
    directIpRedacted: redactIp(directIpRes.value),
    mixnetExitIp,
    ipChangedThroughMixnet: Boolean(directIpRes.value && mixnetExitIp && directIpRes.value !== mixnetExitIp),
    directLatenciesMs: {
      ip_echo: directIpRes.ms,
      bsc_testnet_rpc_443: directBscRes.ms,
      near_rpc_salt: directNearRes.ms,
      tdx_witness_checkpoint: directTdxRes.ms,
      oneclick_tokens_ondo: direct1ClickRes.ms,
    },
    rssEndMb: rssMb(),
  };

  console.log(`  - Leak Check (bypassHosts === 0): ${report.probe4_leak_and_baseline.bypassCheckPass ? 'PASS' : 'FAIL'} (app sockets: ${JSON.stringify([...socketHosts.app])})`);
  console.log(`  - Direct IP (redacted): ${report.probe4_leak_and_baseline.directIpRedacted} vs Nym Exit IP: ${mixnetExitIp} (changed=${report.probe4_leak_and_baseline.ipChangedThroughMixnet})`);
  console.log(`  - Direct Baseline Latencies (ms): ${JSON.stringify(report.probe4_leak_and_baseline.directLatenciesMs)}`);
  console.log(`  - Final RSS: ${report.probe4_leak_and_baseline.rssEndMb} MB`);

  fs.mkdirSync(path.resolve(process.cwd(), 'docs'), { recursive: true });
  fs.writeFileSync(
    path.resolve(process.cwd(), 'docs/day1-spike-result.json'),
    JSON.stringify(report, null, 2)
  );
  console.log('\nSaved structured report -> docs/day1-spike-result.json');
  process.exit(0);
}

main().catch((err) => {
  console.error('Spike crashed:', err);
  process.exit(1);
});
