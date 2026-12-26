import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { keccak256, parseUnits, stringToHex, type Address, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';
import {
  createMixnetPublicClient,
  nymMixFetch,
  type TunnelTelemetry,
} from '@underbook/privacy-transport';
import {
  CURATED_PAIRS,
  GUARD_EIP712_TYPES,
  ONDO_COMPLIANCE_NOTICE,
  ORDER_STATUS_LABELS,
  UNDERBOOK_GUARD_ABI,
  authenticatePrivateShard,
  buildGuardEip712Domain,
  computeOrderCommitment,
  computeOrderDigest,
  computeQuoteSigDigest,
  computeRecordId,
  deriveDeterministicTraderSalt,
  evaluateTosCorrelationRisk,
  fetchLiveTdxWitnessCheckpoint,
  fetchPrivateBalances,
  fetchTokenCatalogSummary,
  requestVerifiedQuote,
  verifyDisputeBundleLocally,
  type CatalogSummary,
  type DisputeEvidenceBundle,
  type LimitOrderRecord,
  type PrivateAuthResult,
  type PrivateBalanceItem,
  type TdxWitnessCheckpoint,
  type VerifiedQuoteResult,
} from '@underbook/intents-core';
import { API_BASE_URL, type ApiHealthState } from '../App';
import { JELLY_GENTLE, JELLY_POP } from '../lib/jelly';
import { solveHashcashPow } from '../lib/pow';
import type { ActiveSigner } from '../lib/wallet';
import { JellyButton, LiquidCard, LiquidSubcard, LiquidTabBar } from './LiquidPrimitives';
import { RollingNumber } from './RollingNumber';
import { SplitProofVaultSlip, type SlaRecordView } from './SplitProofVaultSlip';

interface DarkDeskTabProps {
  signer: ActiveSigner | null;
  tunnel: TunnelTelemetry;
  apiHealth: ApiHealthState | null;
  guardAddress: Address | '';
  onLaunchSandbox: () => void;
  onConnectWallet: () => void;
  diagnosticModeAccepted: boolean;
}

const PRIMARY_PAIR = CURATED_PAIRS[0]; // BNB / USDT (100% permissionless crypto)

const SIDE_TABS = [
  { id: 'BUY', label: 'Buy BNB' },
  { id: 'SELL', label: 'Sell BNB' },
] as const;

const MODE_TABS = [
  { id: 'RESTING_GTC_CONFIDENTIAL_ORDER', label: 'Resting GTC · Private', dotColor: '#0D9488' },
  { id: 'INSTANT_FOREIGN_SWAP', label: '1-Hop Foreign Swap', dotColor: '#DC2626' },
] as const;

export function DarkDeskTab({
  signer,
  tunnel,
  apiHealth,
  guardAddress,
  onLaunchSandbox,
  onConnectWallet,
  diagnosticModeAccepted,
}: DarkDeskTabProps) {
  const [authLoading, setAuthLoading] = useState(false);
  const [authResult, setAuthResult] = useState<PrivateAuthResult | null>(null);
  const [balances, setBalances] = useState<PrivateBalanceItem[] | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [catalog, setCatalog] = useState<CatalogSummary | null>(null);

  const [orderMode, setOrderMode] = useState<'RESTING_GTC_CONFIDENTIAL_ORDER' | 'INSTANT_FOREIGN_SWAP'>(
    'RESTING_GTC_CONFIDENTIAL_ORDER'
  );
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantityBnb, setQuantityBnb] = useState('0.2');
  const [limitPriceUsdt, setLimitPriceUsdt] = useState('450');
  const [slaWindowSec, setSlaWindowSec] = useState(30);

  const [showCorrelationFactors, setShowCorrelationFactors] = useState(false);
  const [showRawProofHashes, setShowRawProofHashes] = useState(false);

  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteResult, setQuoteResult] = useState<
    (VerifiedQuoteResult & { serverExitIp?: string | null; partnerKeyUsed?: boolean }) | null
  >(null);
  const [tdxCommit, setTdxCommit] = useState<TdxWitnessCheckpoint | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [orderLoading, setOrderLoading] = useState(false);
  const [stagedOrder, setStagedOrder] = useState<{
    order: LimitOrderRecord;
    ownershipToken: string;
    cancelled?: boolean;
  } | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);

  const [anchorLoading, setAnchorLoading] = useState(false);
  const [slaRecord, setSlaRecord] = useState<SlaRecordView | null>(null);
  const [anchorError, setAnchorError] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [breachLoading, setBreachLoading] = useState(false);
  const [disputeBundle, setDisputeBundle] = useState<DisputeEvidenceBundle | null>(null);

  const effectiveGuardAddr: Address =
    guardAddress || '0x0000000000000000000000000000000000000097';

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (tunnel.status !== 'ready' || catalog || authLoading) return;
    if (signer?.mode === 'sandbox' && !authResult && !authError) return;
    void fetchTokenCatalogSummary((url, init) => nymMixFetch(url, { ...init, timeoutMs: 45_000 }))
      .then(setCatalog)
      .catch(() => {
        // Silent retry available via Tab 2 audit
      });
  }, [tunnel.status, catalog, authLoading, signer?.mode, authResult, authError]);

  const correlation = useMemo(
    () =>
      evaluateTosCorrelationRisk({
        orderMode,
        depositType: orderMode === 'RESTING_GTC_CONFIDENTIAL_ORDER' ? 'CONFIDENTIAL_INTENTS' : 'ORIGIN_CHAIN',
        recipientType:
          orderMode === 'RESTING_GTC_CONFIDENTIAL_ORDER' ? 'CONFIDENTIAL_INTENTS' : 'DESTINATION_CHAIN',
        routedViaNymMixnet: tunnel.status === 'ready',
        onChainSlaBlinded: true,
      }),
    [orderMode, tunnel.status]
  );

  const notionalUsdt = useMemo(() => {
    const qty = Number(quantityBnb);
    const price = Number(limitPriceUsdt);
    if (!Number.isFinite(qty) || !Number.isFinite(price) || qty <= 0 || price <= 0) return '0.00';
    return (qty * price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }, [quantityBnb, limitPriceUsdt]);

  async function handlePrivateAuth() {
    if (!signer) {
      onLaunchSandbox();
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      const mixFn = (url: RequestInfo | URL, init?: RequestInit) =>
        nymMixFetch(url, { ...init, timeoutMs: 45_000 });
      const res = await authenticatePrivateShard({
        address: signer.address,
        signMessage: signer.signMessage,
        fetchFn: mixFn,
      });
      setAuthResult(res);
      const bal = await fetchPrivateBalances(res.accessToken, mixFn);
      setBalances(bal.balances);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthLoading(false);
    }
  }

  useEffect(() => {
    if (signer?.mode === 'sandbox' && tunnel.status === 'ready' && !authResult && !authLoading && !authError) {
      void handlePrivateAuth();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signer?.address, tunnel.status]);

  async function handleFetchQuoteAndWitness() {
    if (!signer) {
      onLaunchSandbox();
      return;
    }
    setQuoteLoading(true);
    setQuoteError(null);
    try {
      const quoteAmtUsdt = Math.max(10, Number(quantityBnb || '0.2') * Number(limitPriceUsdt || '450'));
      const amountSmallest =
        side === 'BUY'
          ? parseUnits(quoteAmtUsdt.toFixed(4), PRIMARY_PAIR.quoteDecimals).toString()
          : parseUnits(quantityBnb || '0.2', PRIMARY_PAIR.baseDecimals).toString();

      const useConfidential = orderMode === 'RESTING_GTC_CONFIDENTIAL_ORDER' && Boolean(apiHealth?.partnerApiKeyConfigured);

      const quoteReqBody = {
        originAsset: side === 'BUY' ? PRIMARY_PAIR.quoteAssetId : PRIMARY_PAIR.baseAssetId,
        destinationAsset: side === 'BUY' ? PRIMARY_PAIR.baseAssetId : PRIMARY_PAIR.quoteAssetId,
        amount: amountSmallest,
        refundTo: signer.address.toLowerCase(),
        recipient: signer.address.toLowerCase(),
        depositType: useConfidential ? 'CONFIDENTIAL_INTENTS' : 'ORIGIN_CHAIN',
        recipientType: useConfidential ? 'CONFIDENTIAL_INTENTS' : 'DESTINATION_CHAIN',
        refundType: useConfidential ? 'CONFIDENTIAL_INTENTS' : 'ORIGIN_CHAIN',
        confidentiality: useConfidential ? 'advanced' : 'public',
        slippageTolerance: 100,
      };

      const fetchTdx = diagnosticModeAccepted
        ? async (): Promise<TdxWitnessCheckpoint> => {
            const r = await fetch(`${API_BASE_URL}/api/relay/diagnostic`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Underbook-Sandbox-Diagnostic': 'acknowledged-server-sees-client-ip',
              },
              body: JSON.stringify({ target: 'tdx_checkpoint' }),
            });
            const j = (await r.json()) as { body: string; latencyMs: number };
            const lines = j.body.trim().split('\n');
            const origin = lines[0] || 'api.agentsonintents.com/log';
            const treeSize = Number.parseInt(lines[1] || '0', 10);
            const rootHashBase64 = lines[2] || '';
            return {
              origin,
              treeSize,
              rootHashBase64,
              rootHashBytes32: keccak256(stringToHex(`${origin}\n${treeSize}\n${rootHashBase64}`)),
              rawText: j.body,
              fetchedAt: new Date().toISOString(),
              latencyMs: j.latencyMs,
            };
          }
        : () => fetchLiveTdxWitnessCheckpoint((url, init) => nymMixFetch(url, { ...init, timeoutMs: 25_000 }));

      const fetchQuote = apiHealth?.partnerApiKeyConfigured
        ? fetch(`${API_BASE_URL}/api/intents/quote`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(quoteReqBody),
          }).then(async (r) => {
            const j = await r.json();
            if (!r.ok) throw new Error(j?.error || `Quote API HTTP ${r.status}`);
            return j as VerifiedQuoteResult & { serverExitIp?: string | null; partnerKeyUsed?: boolean };
          })
        : requestVerifiedQuote({
            input: {
              ...quoteReqBody,
              depositType: 'ORIGIN_CHAIN',
              recipientType: 'DESTINATION_CHAIN',
              refundType: 'ORIGIN_CHAIN',
              confidentiality: 'public',
            },
            fetchFn: (url, init) => nymMixFetch(url, { ...init, timeoutMs: 45_000 }),
          }).then((res) => ({ ...res, serverExitIp: tunnel.exitIp, partnerKeyUsed: false }));

      const [qResp, witness] = await Promise.all([fetchQuote, fetchTdx()]);

      setQuoteResult(qResp);
      setTdxCommit(witness);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuoteLoading(false);
    }
  }

  async function handleStageConfidentialOrder() {
    if (!signer) return;
    setOrderLoading(true);
    setOrderError(null);
    try {
      const qtyRaw = parseUnits(quantityBnb || '0.2', PRIMARY_PAIR.baseDecimals).toString();
      const depositType = orderMode === 'RESTING_GTC_CONFIDENTIAL_ORDER' ? 'CONFIDENTIAL_INTENTS' : 'ORIGIN_CHAIN';
      const res = await fetch(`${API_BASE_URL}/api/intents/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseAsset: PRIMARY_PAIR.baseAssetId,
          quoteAsset: PRIMARY_PAIR.quoteAssetId,
          quantity: qtyRaw,
          side,
          price: limitPriceUsdt || '450',
          depositType,
          refundTo: signer.address.toLowerCase(),
          refundType: depositType,
          recipient: signer.address.toLowerCase(),
          recipientType: depositType === 'CONFIDENTIAL_INTENTS' ? 'CONFIDENTIAL_INTENTS' : 'DESTINATION_CHAIN',
          confidentiality: 'advanced',
        }),
      });
      const json = (await res.json()) as {
        order?: LimitOrderRecord;
        ownershipToken?: string;
        error?: string;
      };
      if (!res.ok || !json.order || !json.ownershipToken) {
        throw new Error(json.error || `Order create HTTP ${res.status}`);
      }
      setStagedOrder({ order: json.order, ownershipToken: json.ownershipToken });
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : String(err));
    } finally {
      setOrderLoading(false);
    }
  }

  async function handleCancelStagedOrder() {
    if (!signer || !stagedOrder) return;
    setOrderLoading(true);
    setOrderError(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/intents/orders/${encodeURIComponent(stagedOrder.order.id)}/cancel`,
        {
          method: 'POST',
          headers: {
            'X-Underbook-Trader': signer.address.toLowerCase(),
            'X-Underbook-Owner-Token': stagedOrder.ownershipToken,
          },
        }
      );
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error || `Cancel HTTP ${res.status}`);
      setStagedOrder({ ...stagedOrder, cancelled: true });
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : String(err));
    } finally {
      setOrderLoading(false);
    }
  }

  async function handleAnchorBlindedSla() {
    if (!signer || !quoteResult || !tdxCommit) return;
    setAnchorLoading(true);
    setAnchorError(null);
    setDisputeBundle(null);

    try {
      const orderRef = stagedOrder?.order.id || `quote-locked-${Date.now()}`;
      const qtyRaw = parseUnits(quantityBnb || '0.2', PRIMARY_PAIR.baseDecimals).toString();

      const { message: saltMessage, traderSalt } = await deriveDeterministicTraderSalt({
        chainId: bscTestnet.id,
        orderRef,
        signMessage: signer.signMessage,
      });

      const orderDigest = computeOrderDigest({
        orderRef,
        baseAsset: PRIMARY_PAIR.baseAssetId,
        quoteAsset: PRIMARY_PAIR.quoteAssetId,
        side,
        quantityRaw: qtyRaw,
        limitPriceHuman: limitPriceUsdt,
      });
      const quoteSigDigest = computeQuoteSigDigest(quoteResult.signature || JSON.stringify(quoteResult.raw));
      const orderCommitment = computeOrderCommitment({
        chainId: bscTestnet.id,
        guardContract: effectiveGuardAddr,
        trader: signer.address,
        traderSalt,
        orderDigest,
        quoteSigDigest,
        tdxCreationRoot: tdxCommit.rootHashBytes32,
      });
      const recordId = computeRecordId(signer.address, orderCommitment);
      const deadlineUnix = Math.floor(Date.now() / 1000) + slaWindowSec;

      if (guardAddress) {
        const mixClient = createMixnetPublicClient(bscTestnet);

        if (signer.mode === 'injected' && signer.sendDirectWrite) {
          const txHash = await signer.sendDirectWrite({
            address: guardAddress,
            abi: UNDERBOOK_GUARD_ABI,
            functionName: 'registerOrderSLA',
            args: [orderCommitment, tdxCommit.rootHashBytes32, slaWindowSec],
          });
          setSlaRecord({
            orderRef,
            saltMessage,
            traderSalt,
            orderDigest,
            quoteSigDigest,
            orderCommitment,
            recordId,
            slaDeadlineUnix: deadlineUnix,
            registerTxHash: txHash,
            onChainStatus: 'ACTIVE',
          });
        } else if (apiHealth?.sandboxRelayerReady) {
          const nonce = (await mixClient.readContract({
            address: guardAddress,
            abi: UNDERBOOK_GUARD_ABI,
            functionName: 'nonces',
            args: [signer.address],
          })) as bigint;
          const sigDeadline = BigInt(Math.floor(Date.now() / 1000) + 600);
          const signature = await signer.signTypedData({
            domain: buildGuardEip712Domain(bscTestnet.id, guardAddress),
            types: { RegisterOrderSLA: GUARD_EIP712_TYPES.RegisterOrderSLA },
            primaryType: 'RegisterOrderSLA',
            message: {
              trader: signer.address,
              orderCommitment,
              tdxCreationRoot: tdxCommit.rootHashBytes32,
              slaWindowSec,
              nonce,
              deadline: sigDeadline,
            },
          });
          const powNonce = await solveHashcashPow(
            signer.address,
            orderCommitment,
            apiHealth.powLeadingZeroHex || 3
          );
          const resp = await fetch(`${API_BASE_URL}/api/sandbox/anchor`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              trader: signer.address,
              orderCommitment,
              tdxCreationRoot: tdxCommit.rootHashBytes32,
              slaWindowSec,
              sigDeadline: sigDeadline.toString(),
              signature,
              powNonce,
            }),
          });
          const json = (await resp.json()) as { txHash?: Hex; error?: string };
          if (!resp.ok || !json.txHash) {
            throw new Error(json.error || `Sandbox anchor HTTP ${resp.status}`);
          }
          const verified = (await mixClient.readContract({
            address: guardAddress,
            abi: UNDERBOOK_GUARD_ABI,
            functionName: 'verifyPreimage',
            args: [
              signer.address,
              orderCommitment,
              traderSalt,
              orderDigest,
              quoteSigDigest,
              tdxCommit.rootHashBytes32,
            ],
          })) as readonly [boolean, { status: number; slaDeadline: bigint }];

          setSlaRecord({
            orderRef,
            saltMessage,
            traderSalt,
            orderDigest,
            quoteSigDigest,
            orderCommitment,
            recordId,
            slaDeadlineUnix: Number(verified[1]?.slaDeadline || BigInt(deadlineUnix)),
            registerTxHash: json.txHash,
            onChainStatus: ORDER_STATUS_LABELS[verified[1]?.status ?? 1] || 'ACTIVE',
            preimageVerifiedOnChain: verified[0],
          });
        } else {
          setSlaRecord({
            orderRef,
            saltMessage,
            traderSalt,
            orderDigest,
            quoteSigDigest,
            orderCommitment,
            recordId,
            slaDeadlineUnix: deadlineUnix,
            onChainStatus: 'ACTIVE (LOCAL PREVIEW)',
            localOnlyPreview: true,
          });
        }
      } else {
        setSlaRecord({
          orderRef,
          saltMessage,
          traderSalt,
          orderDigest,
          quoteSigDigest,
          orderCommitment,
          recordId,
          slaDeadlineUnix: deadlineUnix,
          onChainStatus: 'ACTIVE (LOCAL COMMITMENT)',
          localOnlyPreview: true,
        });
      }
    } catch (err) {
      setAnchorError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnchorLoading(false);
    }
  }

  async function handleTriggerBreachAndExport() {
    if (!signer || !slaRecord || !quoteResult || !tdxCommit) return;
    setBreachLoading(true);
    setAnchorError(null);
    try {
      const tdxAtBreach = await fetchLiveTdxWitnessCheckpoint((url, init) =>
        nymMixFetch(url, { ...init, timeoutMs: 25_000 })
      ).catch(() => tdxCommit);

      const breachEvidenceDigest = keccak256(
        stringToHex(
          `UNDERBOOK_BREACH_V1:${slaRecord.orderCommitment}:fillStatus=FILLED:payoutStatus=FAILED:tdx=${tdxAtBreach.rootHashBytes32}`
        )
      );

      let breachTxHash: Hex | undefined;
      if (guardAddress && !slaRecord.localOnlyPreview) {
        const mixClient = createMixnetPublicClient(bscTestnet);
        if (signer.mode === 'injected' && signer.sendDirectWrite) {
          breachTxHash = await signer.sendDirectWrite({
            address: guardAddress,
            abi: UNDERBOOK_GUARD_ABI,
            functionName: 'triggerSlaBreach',
            args: [slaRecord.orderCommitment, breachEvidenceDigest],
          });
        } else if (apiHealth?.sandboxRelayerReady) {
          const nonce = (await mixClient.readContract({
            address: guardAddress,
            abi: UNDERBOOK_GUARD_ABI,
            functionName: 'nonces',
            args: [signer.address],
          })) as bigint;
          const sigDeadline = BigInt(Math.floor(Date.now() / 1000) + 600);
          const signature = await signer.signTypedData({
            domain: buildGuardEip712Domain(bscTestnet.id, guardAddress),
            types: { TriggerSlaBreach: GUARD_EIP712_TYPES.TriggerSlaBreach },
            primaryType: 'TriggerSlaBreach',
            message: {
              trader: signer.address,
              orderCommitment: slaRecord.orderCommitment,
              breachEvidenceDigest,
              nonce,
              deadline: sigDeadline,
            },
          });
          const powNonce = await solveHashcashPow(
            signer.address,
            slaRecord.orderCommitment,
            apiHealth.powLeadingZeroHex || 3
          );
          const resp = await fetch(`${API_BASE_URL}/api/sandbox/breach`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              trader: signer.address,
              orderCommitment: slaRecord.orderCommitment,
              breachEvidenceDigest,
              sigDeadline: sigDeadline.toString(),
              signature,
              powNonce,
            }),
          });
          const json = (await resp.json()) as { txHash?: Hex; error?: string };
          if (!resp.ok || !json.txHash) {
            throw new Error(json.error || `Sandbox breach HTTP ${resp.status}`);
          }
          breachTxHash = json.txHash;
        }
      }

      const qtyRaw = parseUnits(quantityBnb || '0.2', PRIMARY_PAIR.baseDecimals).toString();
      const bundle: DisputeEvidenceBundle = {
        schema: 'underbook.sla-dispute.v1',
        generatedAt: new Date().toISOString(),
        mode: slaRecord.localOnlyPreview ? 'SANDBOX_DEC2026_REPLAY' : 'LIVE_ORDER_AND_CONTRACT',
        referenceIncident: {
          source: 'https://gov.near.org/t/42926',
          summary:
            'Dec 8, 2026 verified $25,800 USDC confidential limit order: fillStatus=FILLED, payoutStatus=FAILED (isPayoutStatusFinal=false) after 25h stall.',
        },
        chain: {
          chainId: bscTestnet.id,
          guardContract: effectiveGuardAddr,
          registerTxHash: slaRecord.registerTxHash,
          breachTxHash,
        },
        trader: signer.address,
        recordId: slaRecord.recordId,
        orderCommitment: slaRecord.orderCommitment,
        slaWindowSec,
        slaDeadlineUnix: slaRecord.slaDeadlineUnix,
        preimage: {
          saltDerivationMessage: slaRecord.saltMessage,
          traderSalt: slaRecord.traderSalt,
          order: {
            orderRef: slaRecord.orderRef,
            baseAsset: PRIMARY_PAIR.baseAssetId,
            quoteAsset: PRIMARY_PAIR.quoteAssetId,
            side,
            quantityRaw: qtyRaw,
            limitPriceHuman: limitPriceUsdt,
          },
          orderDigest: slaRecord.orderDigest,
          quoteSigDigest: slaRecord.quoteSigDigest,
          ed25519QuoteSignature: quoteResult.signature,
          ed25519QuoteVerified: quoteResult.signatureVerified,
        },
        tdxWitnessAtCommit: {
          origin: tdxCommit.origin,
          treeSize: tdxCommit.treeSize,
          rootHashBase64: tdxCommit.rootHashBase64,
          rootHashBytes32: tdxCommit.rootHashBytes32,
        },
        breachEvidence: {
          fillStatus: 'FILLED',
          payoutStatus: 'FAILED',
          isPayoutStatusFinal: false,
          breachEvidenceDigest,
          tdxWitnessAtBreach: {
            treeSize: tdxAtBreach.treeSize,
            rootHashBase64: tdxAtBreach.rootHashBase64,
            rootHashBytes32: tdxAtBreach.rootHashBytes32,
          },
        },
      };

      setSlaRecord({
        ...slaRecord,
        breachTxHash,
        onChainStatus: 'BREACHED',
      });
      setDisputeBundle(bundle);
    } catch (err) {
      setAnchorError(err instanceof Error ? err.message : String(err));
    } finally {
      setBreachLoading(false);
    }
  }

  function downloadDisputeJson() {
    if (!disputeBundle) return;
    const blob = new Blob([JSON.stringify(disputeBundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `underbook-dispute-${disputeBundle.recordId.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const secondsLeft = slaRecord ? Math.max(0, slaRecord.slaDeadlineUnix - nowSec) : 0;
  const localBundleCheck = disputeBundle ? verifyDisputeBundleLocally(disputeBundle) : null;

  const filledSegments =
    correlation.grade === 'LOW_RISK' ? 3 : correlation.grade === 'MEDIUM_RISK' ? 2 : 1;
  const segmentColor =
    correlation.grade === 'LOW_RISK'
      ? '#0D9488'
      : correlation.grade === 'MEDIUM_RISK'
        ? '#D97706'
        : '#DC2626';
  const shortExposureLabel =
    correlation.grade === 'LOW_RISK'
      ? 'Low exposure'
      : correlation.grade === 'MEDIUM_RISK'
        ? 'Moderate risk'
        : 'High correlation';

  return (
    <div className="space-y-6">
      {/* Single-Row Liquid Glass Pulse Strip (NEAR Private Shard Session) */}
      <LiquidCard className="!rounded-[22px] px-4 py-3">
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A] whitespace-nowrap">
              <KeyRound
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: authResult ? '#0D9488' : '#2563EB' }}
              />
              Private Shard:
            </span>

            {authResult ? (
              <div className="flex flex-wrap items-center gap-2 font-mono-num text-[11.5px]">
                <span className="jelly-badge-mint px-2.5 py-0.5 rounded-full font-semibold whitespace-nowrap">
                  HTTP 201 · {authResult.issuer || 'private-bus'}
                </span>
                <span className="jelly-badge-accent px-2.5 py-0.5 rounded-full whitespace-nowrap">
                  Salt {authResult.salt}
                </span>
                <span className="text-[#475569] whitespace-nowrap">
                  {balances ? `${balances.length} balances` : 'Syncing…'}
                </span>
                <span className="text-[#64748B] whitespace-nowrap">{authResult.latencyMs} ms via Nym</span>
              </div>
            ) : (
              <span className="text-[#475569]">
                {tunnel.status !== 'ready'
                  ? 'Warming 3-hop Nym Sphinx tunnel in Web Worker (~9–17s first boot)…'
                  : authLoading
                    ? 'Signing erc191 ownership intent & authenticating via Nym mixnet…'
                    : signer
                      ? 'Ready to mint a live Private Shard session via browser mixFetch.'
                      : 'Launch 1-Click Judge Sandbox or connect wallet to authenticate live via Nym.'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {signer ? (
              <JellyButton
                variant="glass"
                onClick={handlePrivateAuth}
                disabled={authLoading || tunnel.status !== 'ready'}
                className="!px-3 !py-1 !text-[11.5px]"
              >
                <RefreshCw className={`w-3 h-3 ${authLoading ? 'animate-spin' : ''}`} />
                {authResult ? 'Re-auth' : authLoading ? 'Signing…' : 'Authenticate Live'}
              </JellyButton>
            ) : (
              <span
                className={`${tunnel.status === 'ready' ? 'jelly-badge-mint' : 'jelly-badge-amber'} px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-medium whitespace-nowrap`}
              >
                {tunnel.status === 'ready' ? 'Nym Tunnel Ready' : 'Booting Tunnel…'}
              </span>
            )}
          </div>
        </div>
      </LiquidCard>

      {authError && <div className="jelly-badge-rose rounded-[18px] px-4 py-2.5 text-xs">{authError}</div>}

      {/* TWO-COLUMN CALM LIQUID GLASS WORKBENCH (5/12 Order Blotter | 7/12 Split-Proof Artifact) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (5/12): Frosted Liquid Glass Dark Order Blotter */}
        <section className="lg:col-span-5 space-y-4">
          <LiquidCard className="p-6 sm:p-7">
            <div className="space-y-5">
              {/* Sentence-case Calm Headline */}
              <div>
                <div className="inline-flex items-center gap-1.5 jelly-badge-accent px-2.5 py-0.5 rounded-full text-[11px] font-medium mb-3">
                  <Lock className="w-3 h-3" />
                  Confidential GTC Desk · {PRIMARY_PAIR.label}
                </div>
                <h1 className="text-[26px] sm:text-[29px] font-semibold tracking-[-0.025em] leading-[1.18] text-[#0F172A]">
                  Hide your BNB limit order. Anchor your payout receipt.
                </h1>
                <p className="text-[13.5px] mt-2 leading-relaxed text-[#475569]">
                  Stage resting dark orders on NEAR Private Shards through Nym mixnet and notarize a blinded BSC
                  Testnet SLA deadline.
                </p>
              </div>

              {/* Liquid Concave Segmented Switches */}
              <div className="space-y-2.5">
                <LiquidTabBar
                  tabs={SIDE_TABS}
                  activeId={side}
                  onChange={setSide}
                  layoutId="orderSideBubble"
                  fullWidth
                  className="w-full"
                />
                <LiquidTabBar
                  tabs={MODE_TABS}
                  activeId={orderMode}
                  onChange={setOrderMode}
                  layoutId="orderModeBubble"
                  fullWidth
                  className="w-full"
                />
              </div>

              {/* Nested Squishy Liquid Glass Input Cushions */}
              <div className="space-y-3">
                <LiquidSubcard className="px-4 py-3.5">
                  <div className="flex items-center justify-between text-[12px] text-[#64748B]">
                    <label htmlFor="qty-bnb" className="font-medium">
                      Order size
                    </label>
                    <span className="font-mono-num">
                      ≈ $<RollingNumber value={notionalUsdt} /> USDT
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 mt-1">
                    <input
                      id="qty-bnb"
                      type="text"
                      inputMode="decimal"
                      value={quantityBnb}
                      onChange={(e) => setQuantityBnb(e.target.value)}
                      className="w-full bg-transparent border-0 p-0 text-[22px] font-semibold font-mono-num text-[#0F172A] focus:outline-none"
                      placeholder="0.20"
                    />
                    <span className="font-mono-num text-xs font-semibold text-[#475569] shrink-0">BNB</span>
                  </div>
                </LiquidSubcard>

                <div className="grid grid-cols-12 gap-3">
                  <LiquidSubcard className="col-span-7 px-4 py-3">
                    <div className="flex items-center justify-between text-[11.5px] text-[#64748B]">
                      <label htmlFor="limit-price" className="font-medium">
                        Limit price
                      </label>
                      <span>Per BNB</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-1.5 mt-1">
                      <input
                        id="limit-price"
                        type="text"
                        inputMode="decimal"
                        value={limitPriceUsdt}
                        onChange={(e) => setLimitPriceUsdt(e.target.value)}
                        className="w-full bg-transparent border-0 p-0 text-[18px] font-semibold font-mono-num text-[#0F172A] focus:outline-none"
                        placeholder="450"
                      />
                      <span className="font-mono-num text-xs font-semibold text-[#475569] shrink-0">USDT</span>
                    </div>
                  </LiquidSubcard>

                  <LiquidSubcard className="col-span-5 px-3.5 py-3">
                    <label htmlFor="sla-window" className="block text-[11.5px] font-medium text-[#64748B]">
                      SLA window
                    </label>
                    <div className="flex items-baseline justify-between gap-1 mt-1">
                      <input
                        id="sla-window"
                        type="number"
                        min={30}
                        max={2592000}
                        value={slaWindowSec}
                        onChange={(e) => setSlaWindowSec(Math.max(30, Number(e.target.value) || 30))}
                        className="w-full bg-transparent border-0 p-0 text-[18px] font-semibold font-mono-num text-[#0F172A] focus:outline-none"
                      />
                      <span className="font-mono-num text-xs font-semibold text-[#475569] shrink-0">sec</span>
                    </div>
                  </LiquidSubcard>
                </div>

                {/* Compact Interactive NEAR ToS §7.1 Correlation Cushion */}
                <div
                  className={`liquid-subcard overflow-hidden ${
                    correlation.grade === 'HIGH_RISK' ? '!border-red-300/80' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setShowCorrelationFactors((v) => !v)}
                    className="w-full px-4 py-3.5 text-left cursor-pointer"
                    aria-expanded={showCorrelationFactors}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[11.5px] font-medium flex items-center gap-1.5 text-[#64748B]">
                          {correlation.grade === 'LOW_RISK' ? (
                            <ShieldCheck className="w-3.5 h-3.5 text-[#0D9488]" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" style={{ color: segmentColor }} />
                          )}
                          NEAR ToS §7.1 Correlation
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="text-[19px] font-semibold font-mono-num text-[#0F172A]">
                            <RollingNumber value={correlation.score} />/100
                          </span>
                          <span className="text-xs font-semibold" style={{ color: segmentColor }}>
                            {shortExposureLabel}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1.5">
                        <div className="flex items-center gap-1" aria-hidden="true">
                          {[1, 2, 3].map((seg) => (
                            <span
                              key={seg}
                              className="w-6 h-1.5 rounded-full transition-colors duration-200"
                              style={{
                                backgroundColor: seg <= filledSegments ? segmentColor : 'rgba(148, 163, 184, 0.32)',
                              }}
                            />
                          ))}
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
                          {showCorrelationFactors ? 'Hide factors' : '4 factors'}
                          <ChevronDown
                            className={`w-3 h-3 transition-transform duration-200 ${showCorrelationFactors ? 'rotate-180' : ''}`}
                          />
                        </span>
                      </div>
                    </div>
                  </button>

                  <AnimatePresence initial={false}>
                    {showCorrelationFactors && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={JELLY_GENTLE}
                        className="overflow-hidden"
                      >
                        <ul className="px-4 pb-3.5 pt-2.5 border-t border-white/75 space-y-1.5 text-[11.5px] text-[#475569]">
                          {correlation.factors.map((f) => (
                            <li key={f.label} className="flex items-start gap-2">
                              <span
                                className="font-mono-num text-[10px] font-semibold uppercase mt-0.5 shrink-0"
                                style={{
                                  color:
                                    f.status === 'pass'
                                      ? '#0D9488'
                                      : f.status === 'fail'
                                        ? '#DC2626'
                                        : '#B45309',
                                }}
                              >
                                [{f.status}]
                              </span>
                              <span>
                                <strong className="text-[#0F172A]">{f.label}:</strong> {f.detail}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* Squishy Agar-Agar Glossy Primary & Secondary CTAs */}
              <div className="space-y-2.5 pt-1">
                {!signer ? (
                  <>
                    <JellyButton variant="primary" onClick={onLaunchSandbox} className="w-full !py-3 !text-[13.5px]">
                      <Lock className="w-3.5 h-3.5" />
                      Launch 1-Click Judge Sandbox (No MetaMask)
                    </JellyButton>
                    <JellyButton variant="glass" onClick={onConnectWallet} className="w-full !py-2.5 !text-xs">
                      Connect Browser Wallet (EIP-1193)
                    </JellyButton>
                  </>
                ) : (
                  <>
                    <JellyButton
                      variant="primary"
                      onClick={handleFetchQuoteAndWitness}
                      disabled={quoteLoading}
                      className="w-full !py-3 !text-[13.5px]"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      {quoteLoading
                        ? 'Fetching Ed25519 Quote + Intel TDX Root…'
                        : 'Fetch Verified Quote & TDX Witness'}
                    </JellyButton>
                    <JellyButton
                      variant="glass"
                      onClick={handleStageConfidentialOrder}
                      disabled={orderLoading || !apiHealth?.partnerApiKeyConfigured}
                      className="w-full !py-2.5 !text-xs"
                      title={
                        apiHealth?.partnerApiKeyConfigured
                          ? 'Creates a real live confidential GTC order via POST /v0/orders ($0 spent; AWAITING_DEPOSIT)'
                          : 'Requires NEAR_PARTNER_API_KEY configured on server'
                      }
                    >
                      {orderLoading ? 'Staging POST /v0/orders…' : 'Stage Live GTC Order (POST /v0/orders)'}
                    </JellyButton>
                  </>
                )}
              </div>

              {quoteError && <div className="jelly-badge-rose rounded-[16px] px-3.5 py-2.5 text-xs">{quoteError}</div>}

              {/* Live Ed25519 Quote & TDX Witness Cushion Drawer */}
              <AnimatePresence>
                {quoteResult && tdxCommit && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={JELLY_POP}
                    className="pt-4 border-t border-white/75 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="jelly-badge-mint px-2.5 py-1 rounded-full font-semibold inline-flex items-center gap-1.5 text-[11.5px]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Ed25519 Quote Verified: {String(quoteResult.signatureVerified)}
                      </span>
                      <span className="font-mono-num text-[11px] text-[#64748B]">
                        {quoteResult.confidentialityUsed} · {quoteResult.latencyMs} ms
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 font-mono-num text-[11.5px]">
                      <LiquidSubcard className="p-2.5 !rounded-[16px]">
                        <div className="text-[10.5px] text-[#64748B]">Amount in</div>
                        <div className="font-semibold mt-0.5 truncate text-[#0F172A]">
                          {quoteResult.amountInFormatted}
                        </div>
                      </LiquidSubcard>
                      <LiquidSubcard className="p-2.5 !rounded-[16px]">
                        <div className="text-[10.5px] text-[#64748B]">Est. out</div>
                        <div className="font-semibold mt-0.5 truncate text-[#0F172A]">
                          {quoteResult.amountOutFormatted}
                        </div>
                      </LiquidSubcard>
                      <LiquidSubcard className="p-2.5 !rounded-[16px]">
                        <div className="text-[10.5px] text-[#64748B]">TDX tree</div>
                        <div className="font-semibold mt-0.5 text-[#0F172A]">
                          {tdxCommit.treeSize.toLocaleString()}
                        </div>
                      </LiquidSubcard>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowRawProofHashes((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono-num text-[#1D4ED8] cursor-pointer hover:underline"
                    >
                      {showRawProofHashes ? 'Hide raw cryptographic roots' : 'Inspect Ed25519 signature & TDX root'}
                      <ChevronDown
                        className={`w-3 h-3 transition-transform duration-200 ${showRawProofHashes ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {showRawProofHashes && (
                      <LiquidSubcard className="p-3 !rounded-[16px] font-mono-num text-[10.5px] space-y-1 break-all text-[#334155]">
                        <div>Server Nym IPR: {quoteResult.serverExitIp || 'warm'}</div>
                        <div>Quote Sig: {quoteResult.signature}</div>
                        <div>TDX Root: {tdxCommit.rootHashBytes32}</div>
                      </LiquidSubcard>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {orderError && (
                <div className="jelly-badge-rose rounded-[16px] px-3.5 py-2.5 text-xs">
                  POST /v0/orders: {orderError}
                </div>
              )}

              {stagedOrder && (
                <LiquidSubcard className="p-3.5 font-mono-num text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#0B746A]">
                      Live Order: {stagedOrder.order.id.slice(0, 18)}…
                    </span>
                    {!stagedOrder.cancelled ? (
                      <JellyButton
                        variant="glass"
                        onClick={handleCancelStagedOrder}
                        disabled={orderLoading}
                        className="!py-1 !px-2.5 !text-[11px]"
                      >
                        Cancel Live Order (HMAC)
                      </JellyButton>
                    ) : (
                      <span className="jelly-badge-amber px-2 py-0.5 rounded-full text-[10.5px]">CANCEL REQUESTED</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#475569]">
                    fill={stagedOrder.order.fillStatus} · payout={stagedOrder.order.payoutStatus} · final=
                    {String(stagedOrder.order.isPayoutStatusFinal)}
                  </div>
                  {stagedOrder.order.depositAddress && (
                    <div className="truncate text-[11px] text-[#64748B]">
                      Deposit: {stagedOrder.order.depositAddress}
                    </div>
                  )}
                </LiquidSubcard>
              )}
            </div>
          </LiquidCard>

          {/* Quiet Read-Only 1Click Catalog & Verbatim Ondo Compliance Footnote */}
          <div className="px-2 space-y-1.5 text-[11.5px] leading-relaxed text-[#64748B]">
            <div>
              <span className="font-semibold text-[#334155]">1Click Catalog:</span>{' '}
              {catalog
                ? `${catalog.totalTokens} live assets (${catalog.bscCount} BSC · ${catalog.ondoBscCount} Ondo BSC equities: ${catalog.ondoSampleSymbols.join(', ')} · ${catalog.arbitrumCount} Arbitrum · ${catalog.robinhoodCount} Robinhood USDG ready for v2)`
                : 'Indexing /v0/tokens?ondoTokens via Nym mixFetch…'}
            </div>
            <div className="text-[11px] text-[#64748B]/90">{ONDO_COMPLIANCE_NOTICE}</div>
          </div>
        </section>

        {/* RIGHT COLUMN (7/12): Floating Obsidian Liquid Glass Split-Proof Plate + Liquid Notary Dock */}
        <aside className="lg:col-span-7">
          <SplitProofVaultSlip
            side={side}
            quantityBnb={quantityBnb}
            limitPriceUsdt={limitPriceUsdt}
            slaWindowSec={slaWindowSec}
            secondsLeft={secondsLeft}
            slaRecord={slaRecord}
            hasQuoteAndWitness={Boolean(quoteResult && tdxCommit)}
            hasSigner={Boolean(signer)}
            anchorLoading={anchorLoading}
            breachLoading={breachLoading}
            anchorError={anchorError}
            disputeBundle={disputeBundle}
            localBundleCheck={localBundleCheck}
            tdxTreeSize={tdxCommit?.treeSize ?? null}
            onAnchor={handleAnchorBlindedSla}
            onTriggerBreach={handleTriggerBreachAndExport}
            onDownloadDispute={downloadDisputeJson}
          />
        </aside>
      </div>
    </div>
  );
}
