import { encodeAbiParameters, keccak256, parseAbiParameters, stringToHex, type Address, type Hex } from 'viem';
import { TDX_CHECKPOINT_URL } from './chains.js';
import type { FetchLike } from './near-auth.js';

export const COMMITMENT_DOMAIN = keccak256(stringToHex('UNDERBOOK_SLA_V1'));

export interface TdxWitnessCheckpoint {
  origin: string;
  treeSize: number;
  rootHashBase64: string;
  rootHashBytes32: Hex;
  rawText: string;
  fetchedAt: string;
  latencyMs: number;
}

export interface OrderPreimageFields {
  orderRef: string;
  baseAsset: string;
  quoteAsset: string;
  side: 'BUY' | 'SELL';
  quantityRaw: string;
  limitPriceHuman: string;
}

export interface DisputeEvidenceBundle {
  schema: 'underbook.sla-dispute.v1';
  generatedAt: string;
  mode: 'LIVE_ORDER_AND_CONTRACT' | 'LIVE_BSC97_SANDBOX_BREACH_REPLAY' | 'SANDBOX_DEC2026_REPLAY';
  referenceIncident?: {
    source: string;
    summary: string;
  };
  chain: {
    chainId: number;
    guardContract: Address;
    registerTxHash?: Hex;
    breachTxHash?: Hex;
  };
  trader: Address;
  recordId: Hex;
  orderCommitment: Hex;
  slaWindowSec: number;
  slaDeadlineUnix: number;
  preimage: {
    saltDerivationMessage: string;
    traderSalt: Hex;
    order: OrderPreimageFields;
    orderDigest: Hex;
    quoteSigDigest: Hex;
    ed25519QuoteSignature?: string;
    ed25519QuoteVerified?: boolean;
  };
  tdxWitnessAtCommit: {
    origin: string;
    treeSize: number;
    rootHashBase64: string;
    rootHashBytes32: Hex;
  };
  breachEvidence: {
    fillStatus: string;
    payoutStatus: string;
    isPayoutStatusFinal: boolean;
    breachEvidenceDigest: Hex;
    tdxWitnessAtBreach?: {
      treeSize: number;
      rootHashBase64: string;
      rootHashBytes32: Hex;
    };
  };
}

/**
 * Deterministic wallet-derived salt message so clearing browser localStorage during
 * a 9-day stuck payout (like gov.near.org/t/42994) NEVER destroys preimage recovery.
 */
export function buildDeterministicSaltMessage(chainId: number, orderRef: string): string {
  return `Underbook-SLA-Salt-v1:${chainId}:${orderRef}`;
}

export async function deriveDeterministicTraderSalt(params: {
  chainId: number;
  orderRef: string;
  signMessage: (message: string) => Promise<Hex>;
}): Promise<{ message: string; traderSalt: Hex }> {
  const message = buildDeterministicSaltMessage(params.chainId, params.orderRef);
  const sig = await params.signMessage(message);
  return { message, traderSalt: keccak256(sig) };
}

export function computeOrderDigest(order: OrderPreimageFields): Hex {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters('string, string, string, string, string, string'),
      [
        order.orderRef,
        order.baseAsset,
        order.quoteAsset,
        order.side,
        order.quantityRaw,
        order.limitPriceHuman,
      ]
    )
  );
}

export function computeQuoteSigDigest(signatureOrPayload: string): Hex {
  return keccak256(stringToHex(signatureOrPayload));
}

/**
 * Exact off-chain mirror of `UnderbookGuard.computeOrderCommitment(...)`.
 */
export function computeOrderCommitment(params: {
  chainId: number;
  guardContract: Address;
  trader: Address;
  traderSalt: Hex;
  orderDigest: Hex;
  quoteSigDigest: Hex;
  tdxCreationRoot: Hex;
}): Hex {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters('bytes32, uint256, address, address, bytes32, bytes32, bytes32, bytes32'),
      [
        COMMITMENT_DOMAIN,
        BigInt(params.chainId),
        params.guardContract,
        params.trader,
        params.traderSalt,
        params.orderDigest,
        params.quoteSigDigest,
        params.tdxCreationRoot,
      ]
    )
  );
}

/**
 * Exact off-chain mirror of `UnderbookGuard.computeRecordId(trader, orderCommitment)`.
 */
export function computeRecordId(trader: Address, orderCommitment: Hex): Hex {
  return keccak256(
    encodeAbiParameters(parseAbiParameters('address, bytes32'), [trader, orderCommitment])
  );
}

export async function fetchLiveTdxWitnessCheckpoint(fetchFn: FetchLike): Promise<TdxWitnessCheckpoint> {
  const t0 = performance.now();
  const res = await fetchFn(TDX_CHECKPOINT_URL, {
    headers: { Accept: 'text/plain' },
  });
  if (!res.ok) throw new Error(`TDX witness checkpoint failed: HTTP ${res.status}`);
  const rawText = await res.text();
  const lines = rawText.trim().split('\n');
  const origin = lines[0]?.trim() || 'api.agentsonintents.com/log';
  const treeSize = Number.parseInt(lines[1]?.trim() || '0', 10);
  const rootHashBase64 = lines[2]?.trim() || '';
  if (!rootHashBase64) throw new Error('Empty root hash in TDX witness checkpoint');

  // Anchor the exact signed checkpoint text hash into bytes32 so any byte tamper invalidates it
  const rootHashBytes32 = keccak256(stringToHex(`${origin}\n${treeSize}\n${rootHashBase64}`));

  return {
    origin,
    treeSize,
    rootHashBase64,
    rootHashBytes32,
    rawText,
    fetchedAt: new Date().toISOString(),
    latencyMs: Math.round(performance.now() - t0),
  };
}

export function verifyDisputeBundleLocally(bundle: DisputeEvidenceBundle): {
  commitmentMatches: boolean;
  recordIdMatches: boolean;
  orderDigestMatches: boolean;
} {
  const recomputedOrderDigest = computeOrderDigest(bundle.preimage.order);
  const recomputedCommitment = computeOrderCommitment({
    chainId: bundle.chain.chainId,
    guardContract: bundle.chain.guardContract,
    trader: bundle.trader,
    traderSalt: bundle.preimage.traderSalt,
    orderDigest: recomputedOrderDigest,
    quoteSigDigest: bundle.preimage.quoteSigDigest,
    tdxCreationRoot: bundle.tdxWitnessAtCommit.rootHashBytes32,
  });
  const recomputedRecordId = computeRecordId(bundle.trader, recomputedCommitment);
  return {
    orderDigestMatches: recomputedOrderDigest.toLowerCase() === bundle.preimage.orderDigest.toLowerCase(),
    commitmentMatches: recomputedCommitment.toLowerCase() === bundle.orderCommitment.toLowerCase(),
    recordIdMatches: recomputedRecordId.toLowerCase() === bundle.recordId.toLowerCase(),
  };
}
