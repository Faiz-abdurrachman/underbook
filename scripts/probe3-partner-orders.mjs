import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { verifyQuoteSignature } from '@defuse-protocol/one-click-sdk-typescript';

// Load .env.local safely (NEVER print or write secret values!)
const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq > 0) {
      const k = t.slice(0, eq).trim();
      const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

const API_KEY = process.env.NEAR_PARTNER_API_KEY?.trim() || '';
const FEE_RECIPIENT = (
  process.env.UNDERBOOK_FEE_RECIPIENT?.trim() || '0x270a4c4619de984cdb44cfc5d08c0d4fa07e3ceb'
).toLowerCase();

if (!API_KEY) {
  console.error('ERROR: NEAR_PARTNER_API_KEY is empty in .env.local');
  process.exit(1);
}

const BNB_ASSET = 'nep141:bnb.omdep.near';
const USDT_BSC_ASSET = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';
const USDC_ARB_ASSET = 'nep141:arb-0xaf88d065e77c8cc2239327c5edb3a432268e5831.omft.near';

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
  console.log(`\n=== PROBE 3: LIVE PARTNER X-API-KEY + POST /v0/orders + #7426 appFees ===`);
  console.log(`Partner key loaded: true (length=${API_KEY.length}, masked)`);

  const { setupMixTunnel, mixFetch } = await import('@nymproject/mix-fetch');
  const setup = await timed(() => setupMixTunnel({ connectTimeoutMs: 25_000 }));
  console.log(`[NYM] tunnel ok=${setup.ok} in ${setup.ms}ms`);
  if (!setup.ok) throw new Error(setup.error);

  const account = privateKeyToAccount(generatePrivateKey());
  const addr = account.address.toLowerCase();
  const results = { timestamp: new Date().toISOString(), ephemeralTrader: addr, tests: {} };

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-API-Key': API_KEY,
  };

  // Helper to run quote tests
  async function runQuote(name, body) {
    const r = await timed(async () => {
      const resp = await mixFetch('https://1click.chaindefuser.com/v0/quote', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
      const json = await resp.json();
      let sigOk = null;
      if (resp.ok) {
        try {
          sigOk = verifyQuoteSignature(json);
        } catch (e) {
          sigOk = `ERR:${e.message}`;
        }
      }
      return { status: resp.status, sigOk, json };
    });
    const q = r.value?.json?.quote;
    const summary = {
      status: r.value?.status,
      ms: r.ms,
      verifyQuoteSignature: r.value?.sigOk,
      amountInFormatted: q?.amountInFormatted,
      amountOutFormatted: q?.amountOutFormatted,
      minAmountOut: q?.minAmountOut,
      error: r.value?.status >= 400 ? r.value?.json : r.ok ? null : r.error,
    };
    results.tests[name] = summary;
    console.log(`  [${name}] HTTP ${summary.status} (${summary.ms}ms) | sig=${summary.verifyQuoteSignature} | out=${summary.amountOutFormatted} | err=${summary.error ? JSON.stringify(summary.error).slice(0, 180) : 'none'}`);
    return summary;
  }

  // Test 1A & 1B: CONFIDENTIAL_INTENTS advanced quote WITHOUT vs WITH appFees (fee: 16) -> proves #7426!
  const baseQuote = {
    dry: true,
    swapType: 'EXACT_INPUT',
    slippageTolerance: 100,
    originAsset: USDT_BSC_ASSET,
    destinationAsset: BNB_ASSET,
    amount: '100000000000000000000', // 100 USDT
    depositType: 'CONFIDENTIAL_INTENTS',
    refundTo: addr,
    refundType: 'CONFIDENTIAL_INTENTS',
    recipient: addr,
    recipientType: 'CONFIDENTIAL_INTENTS',
    confidentiality: 'advanced',
    deadline: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
  await runQuote('quote_conf_no_fee', baseQuote);
  await runQuote('quote_conf_fee16', { ...baseQuote, appFees: [{ recipient: FEE_RECIPIENT, fee: 16 }] });

  // Test 1C: Stable route (BSC USDT -> Arb USDC) with fee: 6
  await runQuote('quote_stable_conf_fee6', {
    ...baseQuote,
    destinationAsset: USDC_ARB_ASSET,
    appFees: [{ recipient: FEE_RECIPIENT, fee: 6 }],
  });

  // Test 2A & 2B: Live POST /v0/orders ($0 capital!) for ORIGIN_CHAIN and CONFIDENTIAL_INTENTS + GET + CANCEL
  async function runOrderLifecycle(name, depositType, includeFee) {
    const payload = {
      data: {
        type: 'orders',
        attributes: {
          orderType: 'LIMIT',
          baseAsset: BNB_ASSET,
          quoteAsset: USDT_BSC_ASSET,
          quantity: '100000000000000000', // 0.1 BNB (~$45-60)
          side: 'BUY',
          price: '420',
          depositType,
          refundTo: addr,
          refundType: depositType,
          recipient: addr,
          recipientType: depositType === 'CONFIDENTIAL_INTENTS' ? 'CONFIDENTIAL_INTENTS' : 'DESTINATION_CHAIN',
          confidentiality: 'advanced',
          timeInForce: 'GTC',
          deadline: new Date(Date.now() + 24 * 3600_000).toISOString(),
          ...(includeFee ? { appFees: [{ recipient: FEE_RECIPIENT, fee: 16 }] } : {}),
        },
      },
    };

    const createRes = await timed(async () => {
      const resp = await mixFetch('https://1click.chaindefuser.com/v0/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await resp.text();
      let parsed = text;
      try { parsed = JSON.parse(text); } catch {}
      return { status: resp.status, body: parsed };
    });

    const createdId = createRes.value?.body?.data?.id || null;
    const attrs = createRes.value?.body?.data?.attributes || null;
    const entry = {
      createStatus: createRes.value?.status,
      createMs: createRes.ms,
      orderId: createdId,
      fillStatus: attrs?.fillStatus,
      payoutStatus: attrs?.payoutStatus,
      isPayoutStatusFinal: attrs?.isPayoutStatusFinal,
      depositAddress: attrs?.depositAddress,
      swapView: attrs?.swapView,
      error: createRes.value?.status >= 400 ? createRes.value?.body : createRes.ok ? null : createRes.error,
    };

    console.log(
      `  [${name}] CREATE HTTP ${entry.createStatus} (${entry.createMs}ms) | id=${entry.orderId} | fill=${entry.fillStatus} | payout=${entry.payoutStatus} | swapView=${JSON.stringify(entry.swapView)} | err=${entry.error ? JSON.stringify(entry.error).slice(0, 220) : 'none'}`
    );

    if (createdId) {
      const getRes = await timed(async () => {
        const resp = await mixFetch(`https://1click.chaindefuser.com/v0/orders/${createdId}`, {
          headers: { Accept: 'application/json', 'X-API-Key': API_KEY },
          signal: AbortSignal.timeout(30_000),
        });
        return { status: resp.status, body: await resp.json() };
      });
      const cancelRes = await timed(async () => {
        const resp = await mixFetch(`https://1click.chaindefuser.com/v0/orders/${createdId}/cancel`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'X-API-Key': API_KEY },
          signal: AbortSignal.timeout(30_000),
        });
        const text = await resp.text();
        let parsed = text;
        try { parsed = JSON.parse(text); } catch {}
        return { status: resp.status, body: parsed };
      });
      entry.getStatus = getRes.value?.status;
      entry.getMs = getRes.ms;
      entry.cancelStatus = cancelRes.value?.status;
      entry.cancelMs = cancelRes.ms;
      entry.cancelFillStatus = cancelRes.value?.body?.data?.attributes?.fillStatus;
      console.log(
        `    -> GET HTTP ${entry.getStatus} (${entry.getMs}ms) | CANCEL HTTP ${entry.cancelStatus} (${entry.cancelMs}ms) | afterCancel=${entry.cancelFillStatus}`
      );
    }

    results.tests[name] = entry;
  }

  await runOrderLifecycle('order_conf_no_fee', 'CONFIDENTIAL_INTENTS', false);
  await runOrderLifecycle('order_conf_fee16', 'CONFIDENTIAL_INTENTS', true);
  await runOrderLifecycle('order_origin_fee16', 'ORIGIN_CHAIN', true);

  fs.writeFileSync(
    path.resolve(process.cwd(), 'docs/probe3-partner-result.json'),
    JSON.stringify(results, null, 2)
  );
  console.log('\nSaved -> docs/probe3-partner-result.json');
  process.exit(0);
}

main().catch((err) => {
  console.error('Probe 3 failed:', err);
  process.exit(1);
});
