/**
 * Deterministic NEAR Terms of Service §7.1 Correlation & Network Privacy Scorer.
 *
 * Enforces honest privacy disclosures:
 *  - 1-hop foreign-to-foreign swaps (`ORIGIN_CHAIN -> DESTINATION_CHAIN`) leak identical
 *    deposit/payout sums and timing windows (HIGH correlation risk per NEAR ToS §7.1).
 *  - Resting GTC dark limit orders inside `CONFIDENTIAL_INTENTS` routed over Nym Mixnet
 *    decouple entry time, execution price, and egress IP (LOW correlation risk).
 */

export type CorrelationGrade = 'HIGH_RISK' | 'MEDIUM_RISK' | 'LOW_RISK';

export interface CorrelationAssessment {
  grade: CorrelationGrade;
  score: number; // 0 (fully exposed) -> 100 (maximum correlation resistance)
  headline: string;
  factors: Array<{
    label: string;
    status: 'pass' | 'warn' | 'fail';
    detail: string;
  }>;
}

export function evaluateTosCorrelationRisk(params: {
  orderMode: 'INSTANT_FOREIGN_SWAP' | 'RESTING_GTC_CONFIDENTIAL_ORDER';
  depositType: 'ORIGIN_CHAIN' | 'CONFIDENTIAL_INTENTS';
  recipientType: 'DESTINATION_CHAIN' | 'CONFIDENTIAL_INTENTS';
  routedViaNymMixnet: boolean;
  onChainSlaBlinded: boolean;
}): CorrelationAssessment {
  const factors: CorrelationAssessment['factors'] = [];
  let score = 100;

  if (
    params.orderMode === 'INSTANT_FOREIGN_SWAP' ||
    (params.depositType === 'ORIGIN_CHAIN' && params.recipientType === 'DESTINATION_CHAIN')
  ) {
    score -= 55;
    factors.push({
      label: 'NEAR ToS §7.1 Deposit-to-Payout Timing & Amount Linkability',
      status: 'fail',
      detail:
        '1-hop foreign-to-foreign swaps settle within minutes for matching public amounts; external observers can correlate source and destination addresses.',
    });
  } else if (params.depositType === 'ORIGIN_CHAIN' && params.recipientType === 'CONFIDENTIAL_INTENTS') {
    score -= 20;
    factors.push({
      label: 'Resting GTC Order Inside Private Shard (Async Funding)',
      status: 'warn',
      detail:
        'Resting limit fill breaks immediate timing correlation; holding output in CONFIDENTIAL_INTENTS prevents immediate withdrawal-amount matching.',
    });
  } else {
    factors.push({
      label: 'Embedded CONFIDENTIAL_INTENTS Resting GTC Limit Order',
      status: 'pass',
      detail:
        'Funds rest inside the Private Shard across variable fill horizons — breaking public deposit/payout amount and timestamp correlation.',
    });
  }

  if (params.routedViaNymMixnet) {
    factors.push({
      label: 'Network Metadata Layer (NEAR tee.md L51 front-1 Leak)',
      status: 'pass',
      detail: 'Routed through 3-layer Nym Sphinx mixnet (@nymproject/mix-fetch) — hides caller IP and timing from front-1 and BSC RPCs.',
    });
  } else {
    score -= 25;
    factors.push({
      label: 'Network Metadata Layer (Clearnet Exposed)',
      status: 'fail',
      detail: 'Direct clearnet exposes residential IP, hostname, and request cadence to NEAR front-1 (tee.md L51) and BSC RPC.',
    });
  }

  if (params.onChainSlaBlinded) {
    factors.push({
      label: 'On-Chain BSC Accountability (UnderbookGuard.sol)',
      status: 'pass',
      detail: 'Only a trader-bound salted bytes32 hash + SLA deadline is written to BSC Testnet — zero token, price, or order size leaked on BscScan.',
    });
  } else {
    score -= 10;
    factors.push({
      label: 'Payout Stall Accountability',
      status: 'warn',
      detail: 'Without an anchored SLA commitment, stalled Private Shard payouts leave zero verifiable timestamp proof.',
    });
  }

  const clamped = Math.max(0, Math.min(100, score));
  const grade: CorrelationGrade =
    clamped >= 80 ? 'LOW_RISK' : clamped >= 50 ? 'MEDIUM_RISK' : 'HIGH_RISK';
  const headline =
    grade === 'LOW_RISK'
      ? 'Low Correlation Exposure — Resting Private Shard + Nym Mixnet + Blinded SLA'
      : grade === 'MEDIUM_RISK'
        ? 'Moderate Correlation Exposure — Partial Async Shielding'
        : 'High Correlation Risk (NEAR ToS §7.1) — Avoid 1-Hop Clearnet Swaps';

  return { grade, score: clamped, headline, factors };
}
