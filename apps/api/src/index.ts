import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import {
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  isAddress,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import {
  ensureNymTunnel,
  getTunnelTelemetry,
  nymMixFetch,
  PORT443_RPCS,
} from '@underbook/privacy-transport';
import {
  UNDERBOOK_GUARD_ABI,
  cancelConfidentialLimitOrder,
  createConfidentialLimitOrder,
  getConfidentialLimitOrder,
  requestVerifiedQuote,
} from '@underbook/intents-core';

// Load repo-root .env.local in development if present (NEVER log secret values!)
for (const candidate of [
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '../../.env.local'),
]) {
  if (fs.existsSync(candidate)) {
    for (const line of fs.readFileSync(candidate, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0) {
        const k = trimmed.slice(0, eq).trim();
        const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (!(k in process.env)) process.env[k] = v;
      }
    }
    break;
  }
}

const PORT = Number(process.env.PORT || 8787);
const PARTNER_API_KEY = process.env.NEAR_PARTNER_API_KEY?.trim() || '';
const FEE_RECIPIENT = (
  process.env.UNDERBOOK_FEE_RECIPIENT?.trim() || '0x270a4c4619de984cdb44cfc5d08c0d4fa07e3ceb'
).toLowerCase();
const GUARD_ADDRESS = (process.env.UNDERBOOK_GUARD_ADDRESS?.trim() || '') as Address | '';
const RELAYER_PK = (process.env.SANDBOX_RELAYER_PRIVATE_KEY?.trim() || '') as Hex | '';
const DAILY_GAS_CAP_WEI = BigInt(process.env.SANDBOX_RELAYER_DAILY_CAP_WEI || '5000000000000000'); // 0.005 tBNB/day
const POW_LEADING_ZERO_HEX = Number(process.env.SANDBOX_POW_ZEROS || 3); // 12 bits (~4096 hashes = ~15ms browser, blocks bots)
const SERVER_HMAC_SECRET =
  process.env.UNDERBOOK_HMAC_SECRET?.trim() ||
  (PARTNER_API_KEY
    ? crypto.createHmac('sha256', PARTNER_API_KEY).update('underbook-order-hmac-v1').digest('hex')
    : crypto.randomBytes(32).toString('hex'));

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  'https://underbook.faizzz.web.id,https://underbook-beta.vercel.app,http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((s) => s.trim())
  .filter((s) => Boolean(s) && s !== '*');

const VERIFIED_PREVIEW_ORIGIN_RE =
  /^https:\/\/underbook(?:-[a-z0-9-]+)?-faizabdurrachman61-5720s-projects\.vercel\.app$/;

function isAllowedOrigin(origin: string): boolean {
  if (origin === 'https://underbook-beta.vercel.app' || ALLOWED_ORIGINS.includes(origin)) return true;
  if (VERIFIED_PREVIEW_ORIGIN_RE.test(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.protocol !== 'https:') return false;
    return (
      u.hostname === 'underbook.app' ||
      u.hostname.endsWith('.underbook.app') ||
      u.hostname === 'faizzz.web.id' ||
      u.hostname.endsWith('.faizzz.web.id')
    );
  } catch {
    return false;
  }
}

// Stateless HMAC ownership token prevents cross-user IDOR on shared Partner X-API-Key namespace
function signOrderOwnership(trader: string, orderId: string): string {
  return crypto
    .createHmac('sha256', SERVER_HMAC_SECRET)
    .update(`${trader.toLowerCase()}:${orderId}`)
    .digest('hex');
}

function verifyOrderOwnership(trader: string, orderId: string, token: string | undefined): boolean {
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return false;
  const expected = signOrderOwnership(trader, orderId);
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(token, 'hex'));
}

// Lightweight Hashcash PoW verification (stops automated relayer drain without external CAPTCHA clearnet leaks!)
function verifyHashcashPow(trader: string, commitment: string, powNonce: string): boolean {
  if (!powNonce || powNonce.length > 64) return false;
  const hash = crypto
    .createHash('sha256')
    .update(`underbook-pow-v1:${trader.toLowerCase()}:${commitment.toLowerCase()}:${powNonce}`)
    .digest('hex');
  return hash.startsWith('0'.repeat(POW_LEADING_ZERO_HEX));
}

// Privacy-preserving zero-IP sliding window rate limiter for shared Partner API key protection
const INTENT_RATE_WINDOW_MS = 60_000;
const MAX_INTENT_CALLS_PER_MIN = Number(process.env.UNDERBOOK_MAX_INTENT_RPM || 40);
let intentCallTimestamps: number[] = [];

function allowPartnerIntentCall(): boolean {
  const now = Date.now();
  intentCallTimestamps = intentCallTimestamps.filter((ts) => now - ts < INTENT_RATE_WINDOW_MS);
  if (intentCallTimestamps.length >= MAX_INTENT_CALLS_PER_MIN) return false;
  intentCallTimestamps.push(now);
  return true;
}

// Anti-drain relayer quota tracking + async mutex (prevents TOCTOU race & nonce collisions; zero DB)
const MAX_SANDBOX_TX_GAS = 280_000n;
let dailyWindowStart = Date.now();
let dailyGasSpentWei = 0n;
const relayerRegisterUsed = new Set<string>();
const relayerBreachUsed = new Set<string>();
let relayerLockTail: Promise<void> = Promise.resolve();

async function withRelayerLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = relayerLockTail;
  let release!: () => void;
  relayerLockTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function resetDailyBudgetIfNeeded() {
  if (Date.now() - dailyWindowStart > 24 * 3600_000) {
    dailyWindowStart = Date.now();
    dailyGasSpentWei = 0n;
    relayerRegisterUsed.clear();
    relayerBreachUsed.clear();
  }
}

// Global sliding-window semaphore (caps concurrent single-threaded smolmix-wasm calls to 8)
let activeMixCalls = 0;
const MAX_CONCURRENT_MIX = 8;
async function withMixSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeMixCalls >= MAX_CONCURRENT_MIX) {
    throw new Error('Server Nym tunnel busy (max 8 concurrent calls); retry shortly.');
  }
  activeMixCalls += 1;
  try {
    return await fn();
  } finally {
    activeMixCalls -= 1;
  }
}

const bscServerTransport = fallback([
  http(PORT443_RPCS[bscTestnet.id][0], { timeout: 20_000 }),
  http('https://data-seed-prebsc-1-s1.bnbchain.org:8545', { timeout: 20_000 }),
]);

const bscPublicClient = createPublicClient({
  chain: bscTestnet,
  transport: bscServerTransport,
});

const relayerAccount = RELAYER_PK && /^0x[0-9a-fA-F]{64}$/.test(RELAYER_PK)
  ? privateKeyToAccount(RELAYER_PK)
  : null;

const bscRelayerWallet = relayerAccount
  ? createWalletClient({
      account: relayerAccount,
      chain: bscTestnet,
      transport: bscServerTransport,
    })
  : null;

const MIN_BSC_TESTNET_GAS_PRICE = 3_000_000_000n; // 3 gwei floor guarantees 1-2 block BSC Testnet inclusion
async function getReliableBscGasPrice(): Promise<bigint> {
  try {
    const netGas = await bscPublicClient.getGasPrice();
    const bumped = (netGas * 150n) / 100n;
    return bumped > MIN_BSC_TESTNET_GAS_PRICE ? bumped : MIN_BSC_TESTNET_GAS_PRICE;
  } catch {
    return MIN_BSC_TESTNET_GAS_PRICE;
  }
}

const app = new Hono();

// Strict CORS + zero IP logging + security headers
app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return '';
      return isAllowedOrigin(origin) ? origin : '';
    },
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: [
      'Content-Type',
      'X-Underbook-Owner-Token',
      'X-Underbook-Trader',
      'X-Underbook-Sandbox-Diagnostic',
    ],
  })
);

app.get('/api/health', async (c) => {
  resetDailyBudgetIfNeeded();
  const t = getTunnelTelemetry();
  if (t.status === 'idle') {
    void ensureNymTunnel({ warmUp: !process.env.VERCEL }).catch(() => {});
  }
  const rssMb = +(process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
  return c.json({
    ok: true,
    service: 'underbook-api',
    nodeVersion: process.version,
    rssMb,
    nymTunnel: getTunnelTelemetry(),
    partnerApiKeyConfigured: Boolean(PARTNER_API_KEY),
    guardContract: GUARD_ADDRESS || null,
    sandboxRelayerReady: Boolean(bscRelayerWallet && GUARD_ADDRESS && isAddress(GUARD_ADDRESS)),
    sandboxRelayerAddress: relayerAccount?.address || null,
    sandboxDailyRemainingWei: (DAILY_GAS_CAP_WEI > dailyGasSpentWei
      ? DAILY_GAS_CAP_WEI - dailyGasSpentWei
      : 0n
    ).toString(),
    powLeadingZeroHex: POW_LEADING_ZERO_HEX,
    timestamp: new Date().toISOString(),
  });
});

// -----------------------------------------------------------------------------
// Partner-Keyed NEAR 1Click Endpoints (X-API-Key stays 100% server-side; egress via Node mixFetch!)
// -----------------------------------------------------------------------------

const quoteSchema = z.object({
  originAsset: z.string().min(5),
  destinationAsset: z.string().min(5),
  amount: z.string().regex(/^\d+$/),
  refundTo: z.string().min(4),
  recipient: z.string().min(4),
  depositType: z.enum(['ORIGIN_CHAIN', 'CONFIDENTIAL_INTENTS']),
  recipientType: z.enum(['DESTINATION_CHAIN', 'CONFIDENTIAL_INTENTS']),
  refundType: z.enum(['ORIGIN_CHAIN', 'CONFIDENTIAL_INTENTS']),
  confidentiality: z.enum(['public', 'basic', 'advanced']).default('advanced'),
  slippageTolerance: z.number().int().min(10).max(500).default(100),
  includeAppFeeBps: z.number().int().min(0).max(20).optional(),
});

app.post('/api/intents/quote', async (c) => {
  if (!allowPartnerIntentCall()) {
    return c.json({ error: 'Rate limit exceeded; retry in a few seconds.' }, 429);
  }
  const parsed = quoteSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid quote request', issues: parsed.error.issues }, 400);
  }
  const input = parsed.data;
  const appFees =
    input.includeAppFeeBps && input.includeAppFeeBps > 0 && PARTNER_API_KEY
      ? [{ recipient: FEE_RECIPIENT, fee: input.includeAppFeeBps }]
      : undefined;

  try {
    const result = await withMixSlot(() =>
      requestVerifiedQuote({
        input: { ...input, appFees },
        fetchFn: (url, init) => nymMixFetch(url, { ...init, timeoutMs: 22_000 }),
        apiKey: PARTNER_API_KEY || undefined,
      })
    );
    return c.json({
      ...result,
      routedViaNodeMixnet: true,
      serverExitIp: getTunnelTelemetry().exitIp,
      partnerKeyUsed: Boolean(PARTNER_API_KEY),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: msg }, 502);
  }
});

const createOrderSchema = z.object({
  baseAsset: z.string().min(5),
  quoteAsset: z.string().min(5),
  quantity: z.string().regex(/^\d+$/),
  side: z.enum(['BUY', 'SELL']),
  price: z.string().regex(/^\d+(\.\d+)?$/),
  depositType: z.enum(['ORIGIN_CHAIN', 'CONFIDENTIAL_INTENTS']),
  refundTo: z.string().min(4),
  refundType: z.enum(['ORIGIN_CHAIN', 'CONFIDENTIAL_INTENTS']),
  recipient: z.string().min(4),
  recipientType: z.enum(['DESTINATION_CHAIN', 'CONFIDENTIAL_INTENTS']),
  confidentiality: z.enum(['basic', 'advanced']).default('advanced'),
  appFeeSubmitted: z.number().int().min(0).max(20).optional(),
});

app.post('/api/intents/orders', async (c) => {
  if (!allowPartnerIntentCall()) {
    return c.json({ error: 'Rate limit exceeded; retry in a few seconds.' }, 429);
  }
  if (!PARTNER_API_KEY) {
    return c.json(
      {
        error: 'NEAR_PARTNER_API_KEY not configured on server',
        code: 'partner-key-missing',
      },
      503
    );
  }
  const parsed = createOrderSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid limit order payload', issues: parsed.error.issues }, 400);
  }
  const input = parsed.data;
  const appFees =
    input.appFeeSubmitted && input.appFeeSubmitted > 0
      ? [{ recipient: FEE_RECIPIENT, fee: input.appFeeSubmitted }]
      : undefined;

  try {
    const order = await withMixSlot(() =>
      createConfidentialLimitOrder({
        input: { ...input, appFees },
        fetchFn: (url, init) => nymMixFetch(url, { ...init, timeoutMs: 22_000 }),
        apiKey: PARTNER_API_KEY,
      })
    );
    const ownershipToken = signOrderOwnership(input.refundTo, order.id);
    return c.json(
      {
        order,
        ownershipToken,
        routedViaNodeMixnet: true,
        serverExitIp: getTunnelTelemetry().exitIp,
      },
      201
    );
  } catch (err) {
    const e = err as Error & { code?: string; status?: number };
    return c.json({ error: e.message, code: e.code || 'order-error' }, (e.status as 400 | 502) || 502);
  }
});

app.get('/api/intents/orders/:id', async (c) => {
  if (!PARTNER_API_KEY) return c.json({ error: 'Partner key missing' }, 503);
  const orderId = c.req.param('id');
  const trader = c.req.header('X-Underbook-Trader') || '';
  const ownerToken = c.req.header('X-Underbook-Owner-Token');
  if (!verifyOrderOwnership(trader, orderId, ownerToken)) {
    return c.json({ error: 'Forbidden: invalid HMAC order ownership token' }, 403);
  }
  try {
    const order = await withMixSlot(() =>
      getConfidentialLimitOrder({
        orderId,
        fetchFn: (url, init) => nymMixFetch(url, { ...init, timeoutMs: 22_000 }),
        apiKey: PARTNER_API_KEY,
      })
    );
    return c.json({ order, routedViaNodeMixnet: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.post('/api/intents/orders/:id/cancel', async (c) => {
  if (!PARTNER_API_KEY) return c.json({ error: 'Partner key missing' }, 503);
  const orderId = c.req.param('id');
  const trader = c.req.header('X-Underbook-Trader') || '';
  const ownerToken = c.req.header('X-Underbook-Owner-Token');
  if (!verifyOrderOwnership(trader, orderId, ownerToken)) {
    return c.json({ error: 'Forbidden: invalid HMAC order ownership token' }, 403);
  }
  try {
    const result = await withMixSlot(() =>
      cancelConfidentialLimitOrder({
        orderId,
        fetchFn: (url, init) => nymMixFetch(url, { ...init, timeoutMs: 22_000 }),
        apiKey: PARTNER_API_KEY,
      })
    );
    return c.json({ ...result, routedViaNodeMixnet: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

// -----------------------------------------------------------------------------
// Anti-Drain Capped BSC Testnet EIP-712 Sandbox Relayer (Serialized Mutex + Pre-Flight Gas Cap)
// -----------------------------------------------------------------------------

const registerSigSchema = z.object({
  trader: z.string().refine((v) => isAddress(v), 'Invalid address'),
  orderCommitment: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  tdxCreationRoot: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  slaWindowSec: z.number().int().min(30).max(2_592_000),
  sigDeadline: z.string().regex(/^\d+$/),
  signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/),
  powNonce: z.string().min(1).max(64),
});

app.post('/api/sandbox/anchor', async (c) => {
  if (!bscRelayerWallet || !GUARD_ADDRESS || !isAddress(GUARD_ADDRESS)) {
    return c.json({ error: 'Testnet Sandbox Relayer not configured' }, 503);
  }
  const parsed = registerSigSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid EIP-712 anchor payload', issues: parsed.error.issues }, 400);

  const d = parsed.data;
  const traderKey = d.trader.toLowerCase();
  if (!verifyHashcashPow(d.trader, d.orderCommitment, d.powNonce)) {
    return c.json({ error: `Invalid Hashcash PoW (requires ${POW_LEADING_ZERO_HEX} leading hex zeros)` }, 429);
  }

  return withRelayerLock(async () => {
    resetDailyBudgetIfNeeded();
    if (relayerRegisterUsed.has(traderKey)) {
      return c.json({ error: 'Sandbox quota: max 1 gasless register per ephemeral key (use own wallet for unlimited)' }, 429);
    }
    if (dailyGasSpentWei >= DAILY_GAS_CAP_WEI) {
      return c.json({ error: 'Daily Sandbox Relayer gas cap reached; inspect pre-seeded verified BscScan orders instead' }, 429);
    }

    let broadcastStarted = false;
    try {
      const [gasPrice, relayerNonce] = await Promise.all([
        getReliableBscGasPrice(),
        bscPublicClient.getTransactionCount({ address: relayerAccount!.address, blockTag: 'pending' }),
      ]);
      const maxTxCost = MAX_SANDBOX_TX_GAS * gasPrice;
      if (dailyGasSpentWei + maxTxCost > DAILY_GAS_CAP_WEI) {
        return c.json({ error: 'Daily Sandbox Relayer gas budget insufficient for transaction' }, 429);
      }

      const { request } = await bscPublicClient.simulateContract({
        address: GUARD_ADDRESS,
        abi: UNDERBOOK_GUARD_ABI,
        functionName: 'registerOrderSLAWithSig',
        args: [
          d.trader as Address,
          d.orderCommitment as Hex,
          d.tdxCreationRoot as Hex,
          d.slaWindowSec,
          BigInt(d.sigDeadline),
          d.signature as Hex,
        ],
        account: relayerAccount!,
        gas: MAX_SANDBOX_TX_GAS,
        gasPrice,
        nonce: relayerNonce,
      });

      // Reserve quota atomically right before broadcast (prevents TOCTOU double-spend)
      relayerRegisterUsed.add(traderKey);
      broadcastStarted = true;
      const txHash = await bscRelayerWallet.writeContract(request);
      const receipt = await bscPublicClient.waitForTransactionReceipt({ hash: txHash, timeout: 45_000 });
      dailyGasSpentWei += receipt.gasUsed * receipt.effectiveGasPrice;

      return c.json({
        txHash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        explorerUrl: `https://testnet.bscscan.com/tx/${txHash}`,
      });
    } catch (err) {
      if (!broadcastStarted) {
        relayerRegisterUsed.delete(traderKey);
      }
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });
});

const breachSigSchema = z.object({
  trader: z.string().refine((v) => isAddress(v), 'Invalid address'),
  orderCommitment: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  breachEvidenceDigest: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  sigDeadline: z.string().regex(/^\d+$/),
  signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/),
  powNonce: z.string().min(1).max(64),
});

app.post('/api/sandbox/breach', async (c) => {
  if (!bscRelayerWallet || !GUARD_ADDRESS || !isAddress(GUARD_ADDRESS)) {
    return c.json({ error: 'Testnet Sandbox Relayer not configured' }, 503);
  }
  const parsed = breachSigSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid EIP-712 breach payload', issues: parsed.error.issues }, 400);

  const d = parsed.data;
  const traderKey = d.trader.toLowerCase();
  if (!verifyHashcashPow(d.trader, d.orderCommitment, d.powNonce)) {
    return c.json({ error: `Invalid Hashcash PoW (requires ${POW_LEADING_ZERO_HEX} leading hex zeros)` }, 429);
  }

  return withRelayerLock(async () => {
    resetDailyBudgetIfNeeded();
    if (relayerBreachUsed.has(traderKey)) {
      return c.json({ error: 'Sandbox quota: max 1 gasless breach per ephemeral key' }, 429);
    }
    if (dailyGasSpentWei >= DAILY_GAS_CAP_WEI) {
      return c.json({ error: 'Daily Sandbox Relayer gas cap reached' }, 429);
    }

    let broadcastStarted = false;
    try {
      const [gasPrice, relayerNonce] = await Promise.all([
        getReliableBscGasPrice(),
        bscPublicClient.getTransactionCount({ address: relayerAccount!.address, blockTag: 'pending' }),
      ]);
      const maxTxCost = MAX_SANDBOX_TX_GAS * gasPrice;
      if (dailyGasSpentWei + maxTxCost > DAILY_GAS_CAP_WEI) {
        return c.json({ error: 'Daily Sandbox Relayer gas budget insufficient for transaction' }, 429);
      }

      const { request } = await bscPublicClient.simulateContract({
        address: GUARD_ADDRESS,
        abi: UNDERBOOK_GUARD_ABI,
        functionName: 'triggerSlaBreachWithSig',
        args: [
          d.trader as Address,
          d.orderCommitment as Hex,
          d.breachEvidenceDigest as Hex,
          BigInt(d.sigDeadline),
          d.signature as Hex,
        ],
        account: relayerAccount!,
        gas: MAX_SANDBOX_TX_GAS,
        gasPrice,
        nonce: relayerNonce,
      });

      relayerBreachUsed.add(traderKey);
      broadcastStarted = true;
      const txHash = await bscRelayerWallet.writeContract(request);
      const receipt = await bscPublicClient.waitForTransactionReceipt({ hash: txHash, timeout: 45_000 });
      dailyGasSpentWei += receipt.gasUsed * receipt.effectiveGasPrice;

      return c.json({
        txHash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        explorerUrl: `https://testnet.bscscan.com/tx/${txHash}`,
      });
    } catch (err) {
      if (!broadcastStarted) {
        relayerBreachUsed.delete(traderKey);
      }
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });
});

// -----------------------------------------------------------------------------
// Quarantined Sandbox Diagnostic Relay (Red-Team Patch #3: Opt-in ONLY, NEVER auth tokens!)
// -----------------------------------------------------------------------------

const DIAGNOSTIC_READ_TARGETS: Record<string, { url: string; method: 'GET' | 'POST'; body?: string }> = {
  tdx_checkpoint: { url: 'https://log.agentsonintents.com/checkpoint', method: 'GET' },
  near_salt: {
    url: 'https://rpc.mainnet.near.org',
    method: 'POST',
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
  },
  bsc_chain_id: {
    url: 'https://bsc-testnet-rpc.publicnode.com',
    method: 'POST',
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
  },
  oneclick_tokens: { url: 'https://1click.chaindefuser.com/v0/tokens?ondoTokens', method: 'GET' },
  ip_echo: { url: 'https://api.ipify.org?format=json', method: 'GET' },
};

app.post('/api/relay/diagnostic', async (c) => {
  if (!allowPartnerIntentCall()) {
    return c.json({ error: 'Rate limit exceeded; retry in a few seconds.' }, 429);
  }
  if (c.req.header('X-Underbook-Sandbox-Diagnostic') !== 'acknowledged-server-sees-client-ip') {
    return c.json(
      {
        error:
          'Diagnostic relay is quarantined. Client must explicitly acknowledge Sandbox WSS-blocked mode.',
      },
      403
    );
  }
  const payload = (await c.req.json().catch(() => null)) as { target?: string } | null;
  const spec = payload?.target ? DIAGNOSTIC_READ_TARGETS[payload.target] : undefined;
  if (!spec) return c.json({ error: 'Unsupported diagnostic read target' }, 400);

  try {
    const t0 = performance.now();
    const res = await withMixSlot(() =>
      nymMixFetch(spec.url, {
        method: spec.method,
        headers: spec.body
          ? { 'Content-Type': 'application/json', Accept: 'application/json' }
          : { Accept: '*/*' },
        body: spec.body,
        timeoutMs: 22_000,
      })
    );
    const text = await res.text();
    c.header('X-Underbook-Mode', 'SANDBOX_DIAGNOSTIC_ONLY');
    return c.json({
      mode: 'SANDBOX_DIAGNOSTIC_ONLY',
      target: payload?.target,
      status: res.status,
      latencyMs: Math.round(performance.now() - t0),
      serverExitIp: getTunnelTelemetry().exitIp,
      body: text,
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

export { app };
export default app;

// Boot standalone Node server & warm singleton Nym tunnel when running outside Vercel Fluid Compute
if (!process.env.VERCEL) {
  console.log(`[underbook-api] Starting lean Hono Node ${process.version} server on port ${PORT}...`);
  ensureNymTunnel({ warmUp: true })
    .then(() => {
      const t = getTunnelTelemetry();
      console.log(
        `[underbook-api] Nym tunnel READY in ${t.setupMs}ms | exitIp=${t.exitIp} | RSS=${(
          process.memoryUsage().rss /
          (1024 * 1024)
        ).toFixed(1)} MB`
      );
    })
    .catch((err) => {
      console.error('[underbook-api] Nym tunnel warmup failed:', err);
    });

  serve({ fetch: app.fetch, port: PORT, overrideGlobalObjects: false });
}
