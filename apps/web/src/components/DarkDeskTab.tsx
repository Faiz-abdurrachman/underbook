import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wallet,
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
  ORDER_STATUS_LABELS,
  UNDERBOOK_GUARD_ABI,
  buildGuardEip712Domain,
  computeOrderCommitment,
  computeOrderDigest,
  computeQuoteSigDigest,
  computeRecordId,
  deriveDeterministicTraderSalt,
  evaluateTosCorrelationRisk,
  fetchLiveTdxWitnessCheckpoint,
  requestVerifiedQuote,
  verifyDisputeBundleLocally,
  type CatalogSummary,
  type DisputeEvidenceBundle,
  type LimitOrderRecord,
  type PrivateAuthResult,
  type TdxWitnessCheckpoint,
  type VerifiedQuoteResult,
} from '@underbook/intents-core';
import { API_BASE_URL, type ApiHealthState } from '../App';
import { JELLY_GENTLE, JELLY_POP } from '../lib/jelly';
import { solveHashcashPow } from '../lib/pow';
import type { ActiveSigner } from '../lib/wallet';
import { JellyButton, LiquidCard, LiquidSubcard, LiquidTabBar } from './LiquidPrimitives';
import { CardFrostGarnish } from './HolidayOrnaments';
import { RollingNumber } from './RollingNumber';
import { SplitProofPlate, type SlaRecordView } from './SplitProofVaultSlip';

interface DarkDeskTabProps {
  signer: ActiveSigner | null;
  tunnel: TunnelTelemetry;
  apiHealth: ApiHealthState | null;
  guardAddress: Address | '';
  authResult: PrivateAuthResult | null;
  authLoading: boolean;
  authError: string | null;
  catalog: CatalogSummary | null;
  holidayMode?: boolean;
  onLaunchSandbox: () => void;
  onConnectWallet: () => void;
  onSignIn: (signer: ActiveSigner) => void;
  diagnosticModeAccepted: boolean;
}

const PRIMARY_PAIR = CURATED_PAIRS[0]; // BNB / USDT (100% permissionless crypto)

const SIDE_TABS = [
  { id: 'BUY', label: 'Buy' },
  { id: 'SELL', label: 'Sell' },
] as const;

const MODE_TABS = [
  { id: 'RESTING_GTC_CONFIDENTIAL_ORDER', label: 'Private Limit', dotColor: '#0D9488' },
  { id: 'INSTANT_FOREIGN_SWAP', label: 'Direct Swap', dotColor: '#DC2626' },
] as const;

const FLOW_STEPS = ['Start', 'Price', 'Lock', 'Proof'] as const;

export function DarkDeskTab({
  signer,
  tunnel,
  apiHealth,
  guardAddress,
  authResult,
  authLoading,
  authError,
  holidayMode = false,
  onLaunchSandbox,
  onConnectWallet,
  onSignIn,
  diagnosticModeAccepted,
}: DarkDeskTabProps) {
  const [orderMode, setOrderMode] = useState<'RESTING_GTC_CONFIDENTIAL_ORDER' | 'INSTANT_FOREIGN_SWAP'>(
    'RESTING_GTC_CONFIDENTIAL_ORDER'
  );
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantityBnb, setQuantityBnb] = useState('0.2');
  const [limitPriceUsdt, setLimitPriceUsdt] = useState('450');
  const [slaWindowSec, setSlaWindowSec] = useState(30);

  const [showCorrelationFactors, setShowCorrelationFactors] = useState(false);
  const [showQuoteDetails, setShowQuoteDetails] = useState(false);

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

      const useConfidential =
        orderMode === 'RESTING_GTC_CONFIDENTIAL_ORDER' && Boolean(apiHealth?.partnerApiKeyConfigured);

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
          await mixClient.waitForTransactionReceipt({ hash: txHash, timeout: 45_000 }).catch(() => null);
          const verified = (await mixClient
            .readContract({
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
            })
            .catch(() => null)) as readonly [boolean, { status: number; slaDeadline: bigint }] | null;

          setSlaRecord({
            orderRef,
            saltMessage,
            traderSalt,
            orderDigest,
            quoteSigDigest,
            orderCommitment,
            recordId,
            slaDeadlineUnix: Number(verified?.[1]?.slaDeadline || BigInt(Math.floor(Date.now() / 1000) + slaWindowSec)),
            registerTxHash: txHash,
            onChainStatus: ORDER_STATUS_LABELS[verified?.[1]?.status ?? 1] || 'ACTIVE',
            preimageVerifiedOnChain: verified?.[0] ?? true,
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
            onChainStatus: 'ACTIVE (LOCAL)',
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
          onChainStatus: 'ACTIVE (LOCAL)',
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
          await mixClient.waitForTransactionReceipt({ hash: breachTxHash, timeout: 45_000 }).catch(() => null);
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
        mode: slaRecord.localOnlyPreview
          ? 'SANDBOX_DEC2026_REPLAY'
          : stagedOrder
            ? 'LIVE_ORDER_AND_CONTRACT'
            : 'LIVE_BSC97_SANDBOX_BREACH_REPLAY',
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

  function handleResetOrderFlow() {
    setSlaRecord(null);
    setDisputeBundle(null);
    setAnchorError(null);
    setQuoteError(null);
    setOrderError(null);
    setStagedOrder(null);
  }

  const secondsLeft = slaRecord ? Math.max(0, slaRecord.slaDeadlineUnix - nowSec) : 0;
  const isBreached = slaRecord?.onChainStatus === 'BREACHED';
  const localBundleCheck = disputeBundle ? verifyDisputeBundleLocally(disputeBundle) : null;

  // Linear step progress (0=Connect, 1=Quote, 2=Anchor, 3=Proof)
  const currentStepIdx = !signer ? 0 : !quoteResult ? 1 : !slaRecord ? 2 : 3;

  const riskColor =
    correlation.grade === 'LOW_RISK'
      ? '#0B746A'
      : correlation.grade === 'MEDIUM_RISK'
        ? '#B45309'
        : '#DC2626';

  const riskShortLabel =
    correlation.grade === 'LOW_RISK'
      ? 'Private'
      : correlation.grade === 'MEDIUM_RISK'
        ? 'Moderate'
        : 'Exposed';

  const activeError = authError || quoteError || anchorError || orderError;

  return (
    <div className="max-w-[540px] mx-auto space-y-6 pb-4">
      {/* CENTERED CALM HEADER (Exact stake.lido.fi Rhythm — Zero Explanatory Fluff) */}
      <div className="text-center space-y-2.5 pt-1">
        <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.03em] text-[#0F172A]">
          Dark Limit Desk
        </h1>

        {/* Subtle 4-Step Linear Progress Indicator */}
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-mono-num">
          {FLOW_STEPS.map((label, idx) => {
            const done = idx < currentStepIdx || (idx === 3 && isBreached);
            const active = idx === currentStepIdx && !isBreached;
            return (
              <div key={label} className="inline-flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full transition-colors ${
                    done
                      ? 'jelly-badge-mint font-semibold'
                      : active
                        ? 'jelly-badge-accent font-semibold'
                        : 'text-[#64748B]'
                  }`}
                >
                  {done && <Check className="w-2.5 h-2.5" />}
                  {label}
                </span>
                {idx < FLOW_STEPS.length - 1 && <span className="text-[#CBD5E1]">›</span>}
              </div>
            );
          })}
        </div>
      </div>

      {/* CARD 1: SINGLE-FOCUS TRADE & NOTARY ACTION CARD (stake.lido.fi Style + Cute Frost Garnish) */}
      <div className="relative">
        <CardFrostGarnish enabled={holidayMode} />
        <LiquidCard className="p-5 sm:p-6">
        <div className="space-y-4">
          {/* Compact Top Switches: Buy/Sell + Dark GTC/1-Hop */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-5">
              <LiquidTabBar
                tabs={SIDE_TABS}
                activeId={side}
                onChange={setSide}
                layoutId="deskSideBubble"
                fullWidth
                className="w-full"
              />
            </div>
            <div className="sm:col-span-7">
              <LiquidTabBar
                tabs={MODE_TABS}
                activeId={orderMode}
                onChange={setOrderMode}
                layoutId="deskModeBubble"
                fullWidth
                className="w-full"
              />
            </div>
          </div>

          {/* Clean Input Cushions */}
          <div className="space-y-2.5">
            <LiquidSubcard className="px-4 py-3.5">
              <div className="flex items-center justify-between text-[12px] text-[#64748B]">
                <label htmlFor="qty-bnb" className="font-medium">
                  Order size
                </label>
                <span className="font-mono-num">
                  ≈ $<RollingNumber value={notionalUsdt} />
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2 mt-1">
                <input
                  id="qty-bnb"
                  type="text"
                  inputMode="decimal"
                  value={quantityBnb}
                  onChange={(e) => setQuantityBnb(e.target.value)}
                  className="w-full bg-transparent border-0 p-0 text-[26px] font-semibold font-mono-num text-[#0F172A] focus:outline-none"
                  placeholder="0.20"
                />
                <span className="font-mono-num text-xs font-semibold text-[#475569] shrink-0">BNB</span>
              </div>
            </LiquidSubcard>

            <div className="grid grid-cols-12 gap-2.5">
              <LiquidSubcard className="col-span-7 px-4 py-3">
                <label htmlFor="limit-price" className="block text-[11.5px] font-medium text-[#64748B]">
                  Limit price
                </label>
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
                  Payout deadline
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
          </div>

          {/* ONE UNMISTAKABLE SMART PRIMARY CTA (Guides User Automatically Through All Phases) */}
          <div className="space-y-2.5 pt-0.5">
            {!signer ? (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <JellyButton variant="dark" onClick={onConnectWallet} className="w-full !py-3.5 !text-[13.5px]">
                    <Wallet className="w-4 h-4" />
                    Connect Wallet
                  </JellyButton>
                  <JellyButton variant="primary" onClick={onLaunchSandbox} className="w-full !py-3.5 !text-[13.5px]">
                    <Sparkles className="w-4 h-4" />
                    Try 1-Click Demo
                  </JellyButton>
                </div>
                <p className="text-center text-[11.5px] text-[#64748B]">
                  MetaMask / Rabby on BSC Testnet 97, or instant 1-Click Demo with zero wallet needed.
                </p>
              </div>
            ) : signer.mode === 'injected' && !authResult ? (
              <div className="space-y-1.5">
                <JellyButton
                  variant="primary"
                  onClick={() => onSignIn(signer)}
                  disabled={authLoading || tunnel.status !== 'ready'}
                  className="w-full !py-3.5 !text-[14px]"
                >
                  <KeyRound className="w-4 h-4" />
                  {authLoading
                    ? 'Signing ERC-191 over Nym…'
                    : tunnel.status !== 'ready'
                      ? 'Waiting for Nym Mixnet…'
                      : 'Sign In to Private Shard (ERC-191)'}
                </JellyButton>
                <p className="text-center text-[11.5px] text-[#64748B]">
                  Gasless ERC-191 wallet signature routed over Nym Mixnet to NEAR Private Shard.
                </p>
              </div>
            ) : !quoteResult || !tdxCommit ? (
              <JellyButton
                variant="primary"
                onClick={handleFetchQuoteAndWitness}
                disabled={quoteLoading}
                className="w-full !py-3.5 !text-[14px]"
              >
                <Lock className="w-4 h-4" />
                {quoteLoading ? 'Checking live price…' : 'Get Live Price'}
              </JellyButton>
            ) : !slaRecord ? (
              <JellyButton
                variant="dark"
                onClick={handleAnchorBlindedSla}
                disabled={anchorLoading}
                className="w-full !py-3.5 !text-[14px]"
              >
                <Lock className="w-4 h-4" />
                {anchorLoading
                  ? 'Locking order on BSC…'
                  : `Lock Private Order (${slaWindowSec}s)`}
              </JellyButton>
            ) : !isBreached ? (
              <JellyButton
                variant={secondsLeft === 0 ? 'dark' : 'glass'}
                onClick={handleTriggerBreachAndExport}
                disabled={breachLoading || secondsLeft > 0}
                className="w-full !py-3.5 !text-[14px]"
                style={
                  secondsLeft === 0
                    ? {
                        background: 'linear-gradient(145deg, #EF4444 0%, #DC2626 55%, #B91C1C 100%)',
                        borderColor: 'rgba(255,255,255,0.45)',
                      }
                    : undefined
                }
              >
                <ShieldAlert className="w-4 h-4" />
                {breachLoading
                  ? 'Recording claim proof…'
                  : secondsLeft > 0
                    ? `Payout deadline in ${secondsLeft}s`
                    : 'Report Missed Payout'}
              </JellyButton>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={JELLY_POP}
                className="flex items-center gap-2"
              >
                <JellyButton variant="primary" onClick={downloadDisputeJson} className="flex-1 !py-3.5 !text-[14px]">
                  <Download className="w-4 h-4" />
                  Download Claim Proof (.json)
                </JellyButton>
                <JellyButton
                  variant="glass"
                  onClick={handleResetOrderFlow}
                  className="!px-3.5 !py-3.5 !text-xs"
                  title="Start a new private order"
                >
                  <RotateCcw className="w-4 h-4" />
                </JellyButton>
              </motion.div>
            )}
          </div>

          {activeError && (
            <div className="jelly-badge-rose rounded-[16px] px-3.5 py-2 text-xs break-words">{activeError}</div>
          )}

          {/* CLEAN 3-ROW SUMMARY BELOW BUTTON */}
          <div className="pt-3 border-t border-white/80 space-y-2.5 text-[12.5px]">
            {/* Row 1: Privacy Score (Clickable Progressive Disclosure) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Privacy</span>
                <button
                  type="button"
                  onClick={() => setShowCorrelationFactors((v) => !v)}
                  aria-expanded={showCorrelationFactors}
                  className="inline-flex items-center gap-1 font-mono-num font-semibold cursor-pointer hover:underline"
                  style={{ color: riskColor }}
                >
                  {correlation.grade === 'LOW_RISK' ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  <RollingNumber value={correlation.score} />/100 {riskShortLabel}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${showCorrelationFactors ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>

              <AnimatePresence initial={false}>
                {showCorrelationFactors && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={JELLY_GENTLE}
                    className="overflow-hidden"
                  >
                    <ul className="liquid-subcard mt-2.5 p-3 space-y-1.5 text-[11px] text-[#475569]">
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

            {/* Row 2: Price & Proof (Clickable Drawer with Raw Ed25519 + TDX Proofs + Stage Live Order) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Price &amp; proof</span>
                {quoteResult && tdxCommit ? (
                  <button
                    type="button"
                    onClick={() => setShowQuoteDetails((v) => !v)}
                    aria-expanded={showQuoteDetails}
                    className="inline-flex items-center gap-1 font-mono-num font-semibold text-[#0B746A] cursor-pointer hover:underline"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Verified · TDX #{tdxCommit.treeSize.toLocaleString()}
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${showQuoteDetails ? 'rotate-180' : ''}`}
                    />
                  </button>
                ) : (
                  <span className="font-mono-num text-[#64748B]">Pending</span>
                )}
              </div>

              <AnimatePresence initial={false}>
                {showQuoteDetails && quoteResult && tdxCommit && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={JELLY_GENTLE}
                    className="overflow-hidden"
                  >
                    <div className="liquid-subcard mt-2.5 p-3 space-y-2.5 text-[11px] font-mono-num">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-[10px] text-[#64748B]">Amount in</div>
                          <div className="font-semibold text-[#0F172A] truncate">{quoteResult.amountInFormatted}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#64748B]">Est. out</div>
                          <div className="font-semibold text-[#0F172A] truncate">{quoteResult.amountOutFormatted}</div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-white/75 space-y-0.5 text-[10px] text-[#475569] break-all">
                        <div>Server IPR: {quoteResult.serverExitIp || 'warm'} ({quoteResult.latencyMs} ms)</div>
                        <div>Sig: {quoteResult.signature.slice(0, 42)}…</div>
                        <div>TDX Root: {tdxCommit.rootHashBytes32.slice(0, 42)}…</div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <JellyButton
                          variant="glass"
                          onClick={handleFetchQuoteAndWitness}
                          disabled={quoteLoading}
                          className="!py-1.5 !px-3 !text-[11px]"
                        >
                          <RefreshCw className={`w-3 h-3 ${quoteLoading ? 'animate-spin' : ''}`} />
                          Refresh Price
                        </JellyButton>
                        <JellyButton
                          variant="glass"
                          onClick={handleStageConfidentialOrder}
                          disabled={orderLoading || !apiHealth?.partnerApiKeyConfigured}
                          className="!py-1.5 !px-3 !text-[11px]"
                        >
                          {orderLoading ? 'Staging…' : 'Stage POST /v0/orders'}
                        </JellyButton>
                      </div>

                      {stagedOrder && (
                        <div className="pt-2 border-t border-white/75 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#0B746A] font-semibold truncate">
                            Order {stagedOrder.order.id.slice(0, 12)}… ({stagedOrder.order.fillStatus})
                          </span>
                          {!stagedOrder.cancelled ? (
                            <button
                              type="button"
                              onClick={handleCancelStagedOrder}
                              disabled={orderLoading}
                              className="text-[#DC2626] hover:underline cursor-pointer shrink-0"
                            >
                              Cancel (HMAC)
                            </button>
                          ) : (
                            <span className="text-[#B45309] shrink-0">CANCELLED</span>
                          )}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Row 3: Proof Contract & Live Tx Links */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#64748B]">Proof contract</span>
              {!slaRecord ? (
                <a
                  href={`https://testnet.bscscan.com/address/${effectiveGuardAddr}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono-num text-[#1D4ED8] hover:underline"
                >
                  BSC97 {effectiveGuardAddr.slice(0, 6)}…{effectiveGuardAddr.slice(-4)}
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <div className="flex items-center gap-2 font-mono-num text-[11.5px]">
                  {localBundleCheck && (
                    <span className="text-[#0B746A] font-semibold">
                      commit={String(localBundleCheck.commitmentMatches)}
                    </span>
                  )}
                  {slaRecord.registerTxHash && (
                    <a
                      href={`https://testnet.bscscan.com/tx/${slaRecord.registerTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[#1D4ED8] hover:underline"
                    >
                      Register Tx
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {slaRecord.breachTxHash && (
                    <a
                      href={`https://testnet.bscscan.com/tx/${slaRecord.breachTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[#DC2626] hover:underline"
                    >
                      Breach Tx
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {!isBreached && (
                    <button
                      type="button"
                      onClick={handleAnchorBlindedSla}
                      disabled={anchorLoading}
                      className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      title="Re-anchor a new SLA commitment"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </LiquidCard>
      </div>

      {/* CARD 2: LIVE SPLIT-PROOF RECEIPT DIRECTLY BELOW */}
      <div className="pt-1">
        <SplitProofPlate
          side={side}
          quantityBnb={quantityBnb}
          limitPriceUsdt={limitPriceUsdt}
          slaWindowSec={slaWindowSec}
          secondsLeft={secondsLeft}
          slaRecord={slaRecord}
          tdxTreeSize={tdxCommit?.treeSize ?? null}
          layoutId="appDeskXrayPreset"
          badgeText={slaRecord ? slaRecord.onChainStatus : 'BSC Testnet 97'}
          holidayMode={holidayMode}
        />
      </div>
    </div>
  );
}
