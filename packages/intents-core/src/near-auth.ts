import { NEAR_RPC_URL, ONECLICK_BASE_URL } from './chains.js';

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Encode(bytes: Uint8Array): string {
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

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) throw new Error('Invalid hex length');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * Fetches live 4-byte dynamic salt from `intents.near.current_salt()` on NEAR Mainnet RPC.
 * Never hardcodes stale doc salts (`e110f317`).
 */
export async function fetchLiveIntentsSalt(fetchFn: FetchLike): Promise<string> {
  const res = await fetchFn(NEAR_RPC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'underbook-salt',
      method: 'query',
      params: {
        request_type: 'call_function',
        finality: 'final',
        account_id: 'intents.near',
        method_name: 'current_salt',
        args_base64: 'e30=',
      },
    }),
  });
  if (!res.ok) throw new Error(`NEAR RPC salt query failed: HTTP ${res.status}`);
  const data = (await res.json()) as { result?: { result?: number[] } };
  const rawBytes = data?.result?.result;
  if (!Array.isArray(rawBytes)) throw new Error('Malformed NEAR RPC salt response');
  const text = new TextDecoder().decode(new Uint8Array(rawBytes));
  return JSON.parse(text) as string;
}

/**
 * Builds the exact 32-byte NEAR Defuse VersionedNonce (browser & Node Web Crypto compatible):
 * [4B magic 5628f6c6][1B version 0x00][4B salt][8B deadline_ns LE][8B now_ns LE][7B random]
 */
export function buildVersionedNonce(saltHex: string, deadlineMs: number): string {
  const buf = new Uint8Array(32);
  const view = new DataView(buf.buffer);
  buf[0] = 0x56;
  buf[1] = 0x28;
  buf[2] = 0xf6;
  buf[3] = 0xc6;
  buf[4] = 0x00;

  const saltBytes = hexToBytes(saltHex);
  if (saltBytes.length !== 4) throw new Error(`Expected 4-byte NEAR salt, got ${saltHex}`);
  buf.set(saltBytes, 5);

  view.setBigUint64(9, BigInt(deadlineMs) * 1_000_000n, true);
  view.setBigUint64(17, BigInt(Date.now()) * 1_000_000n, true);

  const rand = new Uint8Array(7);
  globalThis.crypto.getRandomValues(rand);
  buf.set(rand, 25);
  return bytesToBase64(buf);
}

export function encodeErc191SignatureToNear(hexSignature: `0x${string}`): string {
  const sigBytes = hexToBytes(hexSignature);
  if (sigBytes.length !== 65) throw new Error(`Expected 65-byte secp256k1 signature, got ${sigBytes.length}`);
  if (sigBytes[64] >= 27) sigBytes[64] -= 27;
  return `secp256k1:${base58Encode(sigBytes)}`;
}

export interface PrivateAuthResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  salt: string;
  signerAddress: string;
  issuer: string | null;
  signedPayloadPreview: string;
  latencyMs: number;
}

function decodeJwtIssuer(token: string): string | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const norm = part.replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr =
      typeof Buffer !== 'undefined'
        ? Buffer.from(norm, 'base64').toString('utf8')
        : atob(norm);
    const payload = JSON.parse(jsonStr) as { iss?: string };
    return payload.iss ?? null;
  } catch {
    return null;
  }
}

export async function authenticatePrivateShard(params: {
  address: `0x${string}`;
  signMessage: (message: string) => Promise<`0x${string}`>;
  fetchFn: FetchLike;
  saltOverride?: string;
}): Promise<PrivateAuthResult> {
  const t0 = performance.now();
  const salt = params.saltOverride ?? (await fetchLiveIntentsSalt(params.fetchFn));
  const deadlineMs = Date.now() + 5 * 60_000;
  const nonce = buildVersionedNonce(salt, deadlineMs);

  const payloadObj = {
    signer_id: params.address.toLowerCase(),
    verifying_contract: 'intents.near',
    deadline: new Date(deadlineMs).toISOString(),
    nonce,
    intents: [],
  };
  const payloadStr = JSON.stringify(payloadObj);
  const sigHex = await params.signMessage(payloadStr);
  const nearSig = encodeErc191SignatureToNear(sigHex);

  const res = await params.fetchFn(`${ONECLICK_BASE_URL}/v0/auth/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      signedData: {
        standard: 'erc191',
        payload: payloadStr,
        signature: nearSig,
      },
    }),
  });

  const body = (await res.json()) as {
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
    message?: string;
  };
  if (!res.ok || !body.accessToken) {
    throw new Error(`NEAR Private Shard auth failed (HTTP ${res.status}): ${body?.message ?? JSON.stringify(body)}`);
  }

  return {
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    expiresIn: body.expiresIn,
    salt,
    signerAddress: params.address.toLowerCase(),
    issuer: decodeJwtIssuer(body.accessToken),
    signedPayloadPreview: payloadStr,
    latencyMs: Math.round(performance.now() - t0),
  };
}

export interface PrivateBalanceItem {
  tokenId: string;
  available: string;
  source?: string;
}

export async function fetchPrivateBalances(
  accessToken: string,
  fetchFn: FetchLike
): Promise<{ balances: PrivateBalanceItem[]; latencyMs: number }> {
  const t0 = performance.now();
  const res = await fetchFn(`${ONECLICK_BASE_URL}/v0/account/balances`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Private balances fetch failed: HTTP ${res.status}`);
  }
  const body = (await res.json()) as { balances?: PrivateBalanceItem[] };
  return {
    balances: body.balances ?? [],
    latencyMs: Math.round(performance.now() - t0),
  };
}
