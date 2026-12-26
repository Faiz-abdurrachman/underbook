/**
 * Modular chain & verified 1Click asset catalog.
 *
 * v1 (BNB Privacy Hackathon): BNB Chain (BSC Mainnet 1Click liquidity + BSC Testnet 97 UnderbookGuard).
 * v2 (#15 Arbitrum Open House Sao Paulo, $100K USDG): Arbitrum One + Robinhood Chain USDG (same core, config swap).
 */

export interface CuratedPairConfig {
  id: string;
  label: string;
  chainKey: 'bsc' | 'arb-hood';
  baseSymbol: string;
  quoteSymbol: string;
  baseAssetId: string;
  quoteAssetId: string;
  baseDecimals: number;
  quoteDecimals: number;
  defaultQuoteAmountHuman: string;
  defaultBaseQuantityHuman: string;
  defaultLimitPriceHuman: string;
  permissionless: boolean;
  activeInV1: boolean;
}

export const CURATED_PAIRS: readonly CuratedPairConfig[] = [
  {
    id: 'bnb-usdt',
    label: 'BNB / USDT (BSC)',
    chainKey: 'bsc',
    baseSymbol: 'BNB',
    quoteSymbol: 'USDT',
    // Verified live from GET https://1click.chaindefuser.com/v0/tokens on 26 Dec 2026
    baseAssetId: 'nep141:bnb.omdep.near',
    quoteAssetId: 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near',
    baseDecimals: 18,
    quoteDecimals: 18,
    defaultQuoteAmountHuman: '100',
    defaultBaseQuantityHuman: '0.2',
    defaultLimitPriceHuman: '450',
    permissionless: true,
    activeInV1: true,
  },
  {
    id: 'arb-usdc-usdg',
    label: 'Arbitrum USDC / Robinhood USDG (v2 Preview)',
    chainKey: 'arb-hood',
    baseSymbol: 'USDC',
    quoteSymbol: 'USDG',
    baseAssetId: 'nep141:arb-0xaf88d065e77c8cc2239327c5edb3a432268e5831.omft.near',
    quoteAssetId: 'nep141:hood-usdg.omdep.near',
    baseDecimals: 6,
    quoteDecimals: 6,
    defaultQuoteAmountHuman: '100',
    defaultBaseQuantityHuman: '100',
    defaultLimitPriceHuman: '1.00',
    permissionless: true,
    activeInV1: false,
  },
] as const;

export const ONDO_COMPLIANCE_NOTICE =
  'Ondo tokenised equities on BSC are issued by Ondo Global Markets and are unavailable to US and Canadian residents. Displayed as read-only catalog telemetry only.';

export const ONECLICK_BASE_URL = 'https://1click.chaindefuser.com';
export const NEAR_RPC_URL = 'https://rpc.mainnet.near.org';
export const TDX_CHECKPOINT_URL = 'https://log.agentsonintents.com/checkpoint';
export const TDX_TEE_INFO_URL = 'https://api.agentsonintents.com/tee/info';
