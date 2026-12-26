import { verifyQuoteSignature } from '@defuse-protocol/one-click-sdk-typescript';
import { ONECLICK_BASE_URL } from './chains.js';
import type { FetchLike } from './near-auth.js';

export interface CatalogSummary {
  totalTokens: number;
  bscCount: number;
  ondoBscCount: number;
  ondoSampleSymbols: string[];
  arbitrumCount: number;
  robinhoodCount: number;
  fetchedAt: string;
  latencyMs: number;
}

export interface DryQuoteInput {
  originAsset: string;
  destinationAsset: string;
  amount: string;
  refundTo: string;
  recipient: string;
  depositType: 'ORIGIN_CHAIN' | 'CONFIDENTIAL_INTENTS';
  recipientType: 'DESTINATION_CHAIN' | 'CONFIDENTIAL_INTENTS';
  refundType: 'ORIGIN_CHAIN' | 'CONFIDENTIAL_INTENTS';
  confidentiality?: 'public' | 'basic' | 'advanced';
  slippageTolerance?: number;
  appFees?: Array<{ recipient: string; fee: number }>;
}

export interface VerifiedQuoteResult {
  raw: Record<string, unknown>;
  signatureVerified: boolean;
  signature: string;
  amountInFormatted: string;
  amountOutFormatted: string;
  minAmountOut?: string;
  timeEstimate?: number;
  confidentialityUsed: string;
  latencyMs: number;
}

export interface LimitOrderInput {
  baseAsset: string;
  quoteAsset: string;
  quantity: string;
  side: 'BUY' | 'SELL';
  price: string;
  depositType: 'ORIGIN_CHAIN' | 'CONFIDENTIAL_INTENTS';
  refundTo: string;
  refundType: 'ORIGIN_CHAIN' | 'CONFIDENTIAL_INTENTS';
  recipient: string;
  recipientType: 'DESTINATION_CHAIN' | 'CONFIDENTIAL_INTENTS';
  confidentiality: 'basic' | 'advanced';
  timeInForce?: 'GTC';
  deadlineIso?: string;
  appFees?: Array<{ recipient: string; fee: number }>;
}

export interface LimitOrderRecord {
  id: string;
  fillStatus: string;
  payoutStatus: string;
  isPayoutStatusFinal: boolean;
  depositAddress?: string;
  depositMemo?: string;
  swapView?: Record<string, unknown>;
  raw: Record<string, unknown>;
  latencyMs: number;
}

export async function fetchTokenCatalogSummary(fetchFn: FetchLike): Promise<CatalogSummary> {
  const t0 = performance.now();
  const res = await fetchFn(`${ONECLICK_BASE_URL}/v0/tokens?ondoTokens`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`1Click token catalog failed: HTTP ${res.status}`);
  const arr = (await res.json()) as Array<{ blockchain?: string; symbol?: string }>;
  const bsc = arr.filter((t) => t.blockchain === 'bsc');
  const ondoBsc = bsc.filter((t) => typeof t.symbol === 'string' && t.symbol.endsWith('on'));
  const arb = arr.filter((t) => t.blockchain === 'arb');
  const hood = arr.filter((t) => t.blockchain === 'hood');

  return {
    totalTokens: arr.length,
    bscCount: bsc.length,
    ondoBscCount: ondoBsc.length,
    ondoSampleSymbols: ondoBsc.slice(0, 6).map((t) => t.symbol || ''),
    arbitrumCount: arb.length,
    robinhoodCount: hood.length,
    fetchedAt: new Date().toISOString(),
    latencyMs: Math.round(performance.now() - t0),
  };
}

export async function requestVerifiedQuote(params: {
  input: DryQuoteInput;
  fetchFn: FetchLike;
  apiKey?: string;
}): Promise<VerifiedQuoteResult> {
  const t0 = performance.now();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (params.apiKey) headers['X-API-Key'] = params.apiKey;

  const body: Record<string, unknown> = {
    dry: true,
    swapType: 'EXACT_INPUT',
    slippageTolerance: params.input.slippageTolerance ?? 100,
    originAsset: params.input.originAsset,
    depositType: params.input.depositType,
    destinationAsset: params.input.destinationAsset,
    amount: params.input.amount,
    refundTo: params.input.refundTo,
    refundType: params.input.refundType,
    recipient: params.input.recipient,
    recipientType: params.input.recipientType,
    deadline: new Date(Date.now() + 10 * 60_000).toISOString(),
  };

  if (params.apiKey && params.input.confidentiality && params.input.confidentiality !== 'public') {
    body.confidentiality = params.input.confidentiality;
  }
  if (params.input.appFees?.length) {
    body.appFees = params.input.appFees;
  }

  const res = await params.fetchFn(`${ONECLICK_BASE_URL}/v0/quote`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`1Click quote failed (HTTP ${res.status}): ${JSON.stringify(json)}`);
  }

  let signatureVerified = false;
  try {
    signatureVerified = verifyQuoteSignature(json as Parameters<typeof verifyQuoteSignature>[0]);
  } catch {
    signatureVerified = false;
  }

  const quoteObj = (json.quote ?? {}) as Record<string, unknown>;
  return {
    raw: json,
    signatureVerified,
    signature: String(json.signature ?? ''),
    amountInFormatted: String(quoteObj.amountInFormatted ?? ''),
    amountOutFormatted: String(quoteObj.amountOutFormatted ?? ''),
    minAmountOut: quoteObj.minAmountOut ? String(quoteObj.minAmountOut) : undefined,
    timeEstimate: typeof quoteObj.timeEstimate === 'number' ? quoteObj.timeEstimate : undefined,
    confidentialityUsed: String(body.confidentiality ?? 'public'),
    latencyMs: Math.round(performance.now() - t0),
  };
}

export async function createConfidentialLimitOrder(params: {
  input: LimitOrderInput;
  fetchFn: FetchLike;
  apiKey: string;
}): Promise<LimitOrderRecord> {
  const t0 = performance.now();
  const payload = {
    data: {
      type: 'orders',
      attributes: {
        orderType: 'LIMIT',
        baseAsset: params.input.baseAsset,
        quoteAsset: params.input.quoteAsset,
        quantity: params.input.quantity,
        side: params.input.side,
        price: params.input.price,
        depositType: params.input.depositType,
        refundTo: params.input.refundTo,
        refundType: params.input.refundType,
        recipient: params.input.recipient,
        recipientType: params.input.recipientType,
        confidentiality: params.input.confidentiality,
        timeInForce: params.input.timeInForce ?? 'GTC',
        deadline: params.input.deadlineIso ?? new Date(Date.now() + 24 * 3600_000).toISOString(),
        ...(params.input.appFees?.length ? { appFees: params.input.appFees } : {}),
      },
    },
  };

  const res = await params.fetchFn(`${ONECLICK_BASE_URL}/v0/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-API-Key': params.apiKey,
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as {
    data?: { id?: string; attributes?: Record<string, unknown> };
    errors?: Array<{ code?: string; detail?: string; title?: string }>;
  };
  if (!res.ok || !json.data?.id) {
    const errCode = json.errors?.[0]?.code ?? `HTTP_${res.status}`;
    const errDetail = json.errors?.[0]?.detail ?? json.errors?.[0]?.title ?? JSON.stringify(json);
    const err = new Error(`${errCode}: ${errDetail}`) as Error & { code?: string; status?: number };
    err.code = errCode;
    err.status = res.status;
    throw err;
  }

  const attrs = json.data.attributes ?? {};
  return {
    id: json.data.id,
    fillStatus: String(attrs.fillStatus ?? 'UNKNOWN'),
    payoutStatus: String(attrs.payoutStatus ?? 'NOT_STARTED'),
    isPayoutStatusFinal: Boolean(attrs.isPayoutStatusFinal),
    depositAddress: attrs.depositAddress ? String(attrs.depositAddress) : undefined,
    depositMemo: attrs.depositMemo ? String(attrs.depositMemo) : undefined,
    swapView: (attrs.swapView as Record<string, unknown>) ?? undefined,
    raw: json as unknown as Record<string, unknown>,
    latencyMs: Math.round(performance.now() - t0),
  };
}

export async function getConfidentialLimitOrder(params: {
  orderId: string;
  fetchFn: FetchLike;
  apiKey: string;
}): Promise<LimitOrderRecord> {
  const t0 = performance.now();
  const res = await params.fetchFn(`${ONECLICK_BASE_URL}/v0/orders/${encodeURIComponent(params.orderId)}`, {
    headers: { Accept: 'application/json', 'X-API-Key': params.apiKey },
  });
  const json = (await res.json()) as {
    data?: { id?: string; attributes?: Record<string, unknown> };
  };
  if (!res.ok || !json.data?.id) {
    throw new Error(`Get order failed (HTTP ${res.status}): ${JSON.stringify(json)}`);
  }
  const attrs = json.data.attributes ?? {};
  return {
    id: json.data.id,
    fillStatus: String(attrs.fillStatus ?? 'UNKNOWN'),
    payoutStatus: String(attrs.payoutStatus ?? 'NOT_STARTED'),
    isPayoutStatusFinal: Boolean(attrs.isPayoutStatusFinal),
    depositAddress: attrs.depositAddress ? String(attrs.depositAddress) : undefined,
    depositMemo: attrs.depositMemo ? String(attrs.depositMemo) : undefined,
    swapView: (attrs.swapView as Record<string, unknown>) ?? undefined,
    raw: json as unknown as Record<string, unknown>,
    latencyMs: Math.round(performance.now() - t0),
  };
}

export async function cancelConfidentialLimitOrder(params: {
  orderId: string;
  fetchFn: FetchLike;
  apiKey: string;
}): Promise<{ ok: boolean; status: number; body: unknown; latencyMs: number }> {
  const t0 = performance.now();
  const res = await params.fetchFn(
    `${ONECLICK_BASE_URL}/v0/orders/${encodeURIComponent(params.orderId)}/cancel`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-API-Key': params.apiKey },
    }
  );
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // plain text
  }
  return {
    ok: res.ok,
    status: res.status,
    body,
    latencyMs: Math.round(performance.now() - t0),
  };
}
