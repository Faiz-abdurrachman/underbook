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
import { solveHashcashPow } from '../lib/pow';
import type { ActiveSigner } from '../lib/wallet';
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
const EASE_EXPO: [number, number, number, number] = [0.19, 1, 0.22, 1];

export function DarkDeskTab({
  signer,
  tunnel,
  apiHealth,
  guardAddress,
  onLaunchSandbox,
  onConnectWallet,
  diagnosticModeAccepted,
}: DarkDeskTabProps) {
  // Live Private Shard Auth + Balances (via Browser mixFetch)
  const [authLoading, setAuthLoading] = useState(false);
  const [authResult, setAuthResult] = useState<PrivateAuthResult | null>(null);
  const [balances, setBalances] = useState<PrivateBalanceItem[] | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Read-only 1Click Catalog Telemetry (29 Ondo BSC equities badge)
  const [catalog, setCatalog] = useState<CatalogSummary | null>(null);

  // Dark GTC Order Form (BNB / USDT permissionless default)
  const [orderMode, setOrderMode] = useState<'RESTING_GTC_CONFIDENTIAL_ORDER' | 'INSTANT_FOREIGN_SWAP'>(
    'RESTING_GTC_CONFIDENTIAL_ORDER'
  );
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantityBnb, setQuantityBnb] = useState('0.2');
  const [limitPriceUsdt, setLimitPriceUsdt] = useState('450');
  const [slaWindowSec, setSlaWindowSec] = useState(30);

  // Progressive disclosure toggles (keeps blotter calm & institutional)
  const [showCorrelationFactors, setShowCorrelationFactors] = useState(false);
  const [showRawProofHashes, setShowRawProofHashes] = useState(false);

  // Live Quote + TDX Witness + Live POST /v0/orders state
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

  // Blinded SLA Notary State (UnderbookGuard.sol on BSC Testnet 97)
  const [anchorLoading, setAnchorLoading] = useState(false);
  const [slaRecord, setSlaRecord] = useState<SlaRecordView | null>(null);
  const [anchorError, setAnchorError] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [breachLoading, setBreachLoading] = useState(false);
  const [disputeBundle, setDisputeBundle] = useState<DisputeEvidenceBundle | null>(null);

  const effectiveGuardAddr: Address =
    guardAddress || '0x0000000000000000000000000000000000000097';

  // Live 1-second clock for SLA countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Fetch read-only token catalog count AFTER auth finishes (or when idle) so cold browser IPR never queues behind auth
  useEffect(() => {
    if (tunnel.status !== 'ready' || catalog || authLoading) return;
    if (signer?.mode === 'sandbox' && !authResult && !authError) return;
    void fetchTokenCatalogSummary((url, init) => nymMixFetch(url, { ...init, timeoutMs: 45_000 }))
      .then(setCatalog)
      .catch(() => {
        // Silent retry available via Tab 2 audit
      });
  }, [tunnel.status, catalog, authLoading, signer?.mode, authResult, authError]);

  // Deterministic ToS §7.1 correlation evaluation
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

  // Live notional calculation for blotter display
  const notionalUsdt = useMemo(() => {
    const qty = Number(quantityBnb);
    const price = Number(limitPriceUsdt);
    if (!Number.isFinite(qty) || !Number.isFinite(price) || qty <= 0 || price <= 0) return '0.00';
    return (qty * price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }, [quantityBnb, limitPriceUsdt]);

  // Authenticate into NEAR Private Shard via Browser mixFetch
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

  // Auto-authenticate when entering 1-Click Judge Sandbox once Nym tunnel is ready
  useEffect(() => {
    if (signer?.mode === 'sandbox' && tunnel.status === 'ready' && !authResult && !authLoading && !authError) {
      void handlePrivateAuth();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signer?.address, tunnel.status]);

  // Fetch Live Ed25519 Verified Confidential Quote + Live Intel TDX Witness Root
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

  // Stage Real Live Confidential Limit Order via POST /v0/orders (when Partner Key active)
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

  // Derive Deterministic Wallet Salt & Anchor Blinded Commitment on BSC Testnet (Chain ID 97)
  async function handleAnchorBlindedSla() {
    if (!signer || !quoteResult || !tdxCommit) return;
    setAnchorLoading(true);
    setAnchorError(null);
    setDisputeBundle(null);

    try {
      const orderRef = stagedOrder?.order.id || `quote-locked-${Date.now()}`;
      const qtyRaw = parseUnits(quantityBnb || '0.2', PRIMARY_PAIR.baseDecimals).toString();

      // Deterministic wallet-derived salt (survives browser cache wipe during 9-day stall)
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
          // Read back on-chain verifyPreimage via Nym mixFetch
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

  // Trigger On-Chain SLA Breach (Replaying Verified Dec 8 gov.near.org/t/42926 Payout Gap) & Build Dispute Pack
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

  // 3-Segment Spectrum Calculation for NEAR ToS §7.1
  const filledSegments =
    correlation.grade === 'LOW_RISK' ? 3 : correlation.grade === 'MEDIUM_RISK' ? 2 : 1;
  const segmentColor =
    correlation.grade === 'LOW_RISK'
      ? 'var(--emerald-day)'
      : correlation.grade === 'MEDIUM_RISK'
        ? 'var(--brass-metal)'
        : 'var(--vermilion-day)';
  const shortExposureLabel =
    correlation.grade === 'LOW_RISK'
      ? 'Low Exposure'
      : correlation.grade === 'MEDIUM_RISK'
        ? 'Moderate Risk'
        : 'High Correlation';

  return (
    <div className="space-y-6">
      {/* Compact 42px Ambient Private Shard Session Rail (Replaces v1's giant permanent Auth card) */}
      <div
        className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
        style={{
          backgroundColor: 'var(--ledger-paper)',
          borderColor: 'var(--ledger-rule)',
        }}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--ink-primary)' }}>
            <KeyRound
              className="w-3.5 h-3.5"
              style={{ color: authResult ? 'var(--emerald-day)' : 'var(--brass-day)' }}
            />
            NEAR Private Shard
          </span>

          {authResult ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tabular text-[11.5px]">
              <span className="font-semibold" style={{ color: 'var(--emerald-day)' }}>
                HTTP 201 · {authResult.issuer || 'private-bus'}
              </span>
              <span style={{ color: 'var(--ledger-rule-strong)' }}>|</span>
              <span style={{ color: 'var(--ink-secondary)' }}>Salt {authResult.salt}</span>
              <span style={{ color: 'var(--ledger-rule-strong)' }}>|</span>
              <span style={{ color: 'var(--ink-secondary)' }}>
                {balances ? `${balances.length} balances` : 'Syncing…'}
              </span>
              <span style={{ color: 'var(--ledger-rule-strong)' }}>|</span>
              <span style={{ color: 'var(--ink-tertiary)' }}>{authResult.latencyMs} ms via Nym</span>
            </div>
          ) : (
            <span style={{ color: 'var(--ink-secondary)' }}>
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

        <div className="flex items-center gap-2">
          {signer ? (
            <button
              type="button"
              onClick={handlePrivateAuth}
              disabled={authLoading || tunnel.status !== 'ready'}
              className="btn-hairline !py-1 !px-2.5 !text-[11.5px] inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3 h-3 ${authLoading ? 'animate-spin' : ''}`} />
              {authResult ? 'Re-auth' : authLoading ? 'Signing…' : 'Authenticate Live'}
            </button>
          ) : (
            <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
              {tunnel.status === 'ready' ? 'Tunnel Ready' : 'Initializing…'}
            </span>
          )}
        </div>
      </div>

      {authError && (
        <div
          className="px-4 py-2.5 rounded-xl border text-xs"
          style={{
            backgroundColor: 'var(--vermilion-day-soft)',
            borderColor: 'rgba(196, 40, 49, 0.24)',
            color: 'var(--vermilion-day)',
          }}
        >
          {authError}
        </div>
      )}

      {/* ASYMMETRIC SWISS CLEARINGHOUSE WORKBENCH: Left 42% Daylight Paper Blotter | Right 58% Matte-Obsidian Split-Proof Plate */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 xl:gap-9 items-start">
        {/* LEFT COLUMN (5/12): Calm Institutional Daylight Order Blotter */}
        <section className="lg:col-span-5 space-y-4">
          <div className="paper-sheet p-6 sm:p-7 space-y-5">
            {/* Editorial Display Title */}
            <div>
              <h1 className="font-editorial text-[30px] sm:text-[32px] font-normal" style={{ color: 'var(--ink-primary)' }}>
                Hide your BNB limit order.
                <br />
                Anchor your payout receipt.
              </h1>
              <p className="text-[12.5px] mt-2 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                {PRIMARY_PAIR.label} dark GTC execution on NEAR Private Shards with IP-masked Nym routing and blinded
                BSC Testnet SLA proof.
              </p>
            </div>

            {/* Segmented Control 1: Buy / Sell */}
            <div
              className="grid grid-cols-2 p-1 rounded-xl border"
              style={{ backgroundColor: 'var(--ledger-subtle)', borderColor: 'var(--ledger-rule)' }}
              role="radiogroup"
              aria-label="Order side"
            >
              {(['BUY', 'SELL'] as const).map((s) => {
                const active = side === s;
                return (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setSide(s)}
                    className="relative py-2 text-[13px] font-medium rounded-lg cursor-pointer transition-colors"
                    style={{ color: active ? 'var(--ink-primary)' : 'var(--ink-tertiary)' }}
                  >
                    {active && (
                      <motion.span
                        layoutId="order-side-pill"
                        transition={{ duration: 0.24, ease: EASE_EXPO }}
                        className="absolute inset-0 rounded-lg shadow-xs"
                        style={{ backgroundColor: 'var(--ledger-paper)', border: '1px solid var(--ledger-rule)' }}
                      />
                    )}
                    <span className="relative z-10">{s === 'BUY' ? 'Buy BNB' : 'Sell BNB'}</span>
                  </button>
                );
              })}
            </div>

            {/* Segmented Control 2: Resting GTC vs 1-Hop Foreign Swap */}
            <div
              className="grid grid-cols-2 p-1 rounded-xl border"
              style={{ backgroundColor: 'var(--ledger-subtle)', borderColor: 'var(--ledger-rule)' }}
              role="radiogroup"
              aria-label="Execution venue"
            >
              {(
                [
                  { id: 'RESTING_GTC_CONFIDENTIAL_ORDER', label: 'Resting GTC · Private', dot: 'var(--emerald-day)' },
                  { id: 'INSTANT_FOREIGN_SWAP', label: '1-Hop Foreign Swap', dot: 'var(--vermilion-day)' },
                ] as const
              ).map((m) => {
                const active = orderMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setOrderMode(m.id)}
                    className="relative py-2 px-2 text-xs font-medium rounded-lg cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                    style={{ color: active ? 'var(--ink-primary)' : 'var(--ink-tertiary)' }}
                  >
                    {active && (
                      <motion.span
                        layoutId="order-mode-pill"
                        transition={{ duration: 0.24, ease: EASE_EXPO }}
                        className="absolute inset-0 rounded-lg shadow-xs"
                        style={{ backgroundColor: 'var(--ledger-paper)', border: '1px solid var(--ledger-rule)' }}
                      />
                    )}
                    <span
                      className="relative z-10 w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: active ? m.dot : 'var(--ink-muted)' }}
                    />
                    <span className="relative z-10">{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Clean Hairline Input Fields */}
            <div className="space-y-3">
              {/* Order Size with Live Tabular Notional */}
              <div className="ledger-field px-4 py-3">
                <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                  <label htmlFor="qty-bnb" className="font-medium">
                    Order Size
                  </label>
                  <span className="font-mono-tabular">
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
                    className="w-full bg-transparent border-0 p-0 text-[20px] font-medium font-mono-tabular focus:outline-none"
                    style={{ color: 'var(--ink-primary)' }}
                    placeholder="0.20"
                  />
                  <span className="font-mono-tabular text-xs font-medium shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                    BNB
                  </span>
                </div>
              </div>

              {/* Limit Price + SLA Window Paired Row */}
              <div className="grid grid-cols-12 gap-3">
                <div className="col-span-7 ledger-field px-4 py-3">
                  <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                    <label htmlFor="limit-price" className="font-medium">
                      Limit Price
                    </label>
                    <span className="text-[11px]">Target / BNB</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-1.5 mt-1">
                    <input
                      id="limit-price"
                      type="text"
                      inputMode="decimal"
                      value={limitPriceUsdt}
                      onChange={(e) => setLimitPriceUsdt(e.target.value)}
                      className="w-full bg-transparent border-0 p-0 text-[18px] font-medium font-mono-tabular focus:outline-none"
                      style={{ color: 'var(--ink-primary)' }}
                      placeholder="450"
                    />
                    <span className="font-mono-tabular text-xs font-medium shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                      USDT
                    </span>
                  </div>
                </div>

                <div className="col-span-5 ledger-field px-3.5 py-3">
                  <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                    <label htmlFor="sla-window" className="font-medium">
                      SLA Window
                    </label>
                  </div>
                  <div className="flex items-baseline justify-between gap-1 mt-1">
                    <input
                      id="sla-window"
                      type="number"
                      min={30}
                      max={2592000}
                      value={slaWindowSec}
                      onChange={(e) => setSlaWindowSec(Math.max(30, Number(e.target.value) || 30))}
                      className="w-full bg-transparent border-0 p-0 text-[18px] font-medium font-mono-tabular focus:outline-none"
                      style={{ color: 'var(--ink-primary)' }}
                    />
                    <span className="font-mono-tabular text-xs font-medium shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                      sec
                    </span>
                  </div>
                </div>
              </div>

              {/* Compact 3-Segment NEAR ToS §7.1 Correlation Spectrum Cell */}
              <div
                className="rounded-xl border overflow-hidden transition-colors"
                style={{
                  borderColor:
                    correlation.grade === 'HIGH_RISK' ? 'rgba(196, 40, 49, 0.34)' : 'var(--ledger-rule)',
                  backgroundColor:
                    correlation.grade === 'HIGH_RISK' ? 'var(--vermilion-day-soft)' : 'var(--ledger-hover)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowCorrelationFactors((v) => !v)}
                  className="w-full px-4 py-3 text-left cursor-pointer"
                  aria-expanded={showCorrelationFactors}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11.5px] font-medium flex items-center gap-1.5" style={{ color: 'var(--ink-tertiary)' }}>
                        {correlation.grade === 'LOW_RISK' ? (
                          <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--emerald-day)' }} />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" style={{ color: segmentColor }} />
                        )}
                        NEAR ToS §7.1 Correlation
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-[18px] font-semibold font-mono-tabular" style={{ color: 'var(--ink-primary)' }}>
                          <RollingNumber value={correlation.score} />/100
                        </span>
                        <span className="text-xs font-medium" style={{ color: segmentColor }}>
                          {shortExposureLabel}
                        </span>
                      </div>
                    </div>

                    {/* 3-Segment Visual Spectrum Meter + Disclosure Chevron */}
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="flex items-center gap-1" aria-hidden="true">
                        {[1, 2, 3].map((seg) => (
                          <span
                            key={seg}
                            className="w-6 h-1.5 rounded-full transition-colors duration-200"
                            style={{
                              backgroundColor: seg <= filledSegments ? segmentColor : 'var(--ledger-rule-strong)',
                            }}
                          />
                        ))}
                      </div>
                      <span
                        className="inline-flex items-center gap-1 text-[11px]"
                        style={{ color: 'var(--ink-tertiary)' }}
                      >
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
                      transition={{ duration: 0.24, ease: EASE_EXPO }}
                      className="overflow-hidden"
                    >
                      <ul
                        className="px-4 pb-3.5 pt-2.5 border-t space-y-1.5 text-[11.5px]"
                        style={{ borderColor: 'var(--ledger-rule)', color: 'var(--ink-secondary)' }}
                      >
                        {correlation.factors.map((f) => (
                          <li key={f.label} className="flex items-start gap-2">
                            <span
                              className="font-mono-tabular text-[10px] font-semibold uppercase mt-0.5 shrink-0"
                              style={{
                                color:
                                  f.status === 'pass'
                                    ? 'var(--emerald-day)'
                                    : f.status === 'fail'
                                      ? 'var(--vermilion-day)'
                                      : 'var(--brass-day)',
                              }}
                            >
                              [{f.status}]
                            </span>
                            <span>
                              <strong style={{ color: 'var(--ink-primary)' }}>{f.label}:</strong> {f.detail}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Singular Authoritative Carbon CTA + Quiet Secondary Action */}
            <div className="space-y-2 pt-1">
              {!signer ? (
                <>
                  <button
                    type="button"
                    onClick={onLaunchSandbox}
                    className="btn-carbon w-full py-3 flex items-center justify-center gap-2 text-[13.5px]"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Launch 1-Click Judge Sandbox (No MetaMask)
                  </button>
                  <button
                    type="button"
                    onClick={onConnectWallet}
                    className="btn-hairline w-full py-2 text-xs"
                  >
                    Connect Browser Wallet (EIP-1193)
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleFetchQuoteAndWitness}
                    disabled={quoteLoading}
                    className="btn-carbon w-full py-3 flex items-center justify-center gap-2 text-[13.5px]"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {quoteLoading
                      ? 'Fetching Ed25519 Quote + Intel TDX Root…'
                      : 'Fetch Verified Quote & TDX Witness'}
                  </button>
                  <button
                    type="button"
                    onClick={handleStageConfidentialOrder}
                    disabled={orderLoading || !apiHealth?.partnerApiKeyConfigured}
                    className="btn-hairline w-full py-2 text-xs"
                    title={
                      apiHealth?.partnerApiKeyConfigured
                        ? 'Creates a real live confidential GTC order via POST /v0/orders ($0 spent; AWAITING_DEPOSIT)'
                        : 'Requires NEAR_PARTNER_API_KEY configured on server'
                    }
                  >
                    {orderLoading ? 'Staging POST /v0/orders…' : 'Stage Live GTC Order (POST /v0/orders)'}
                  </button>
                </>
              )}
            </div>

            {quoteError && (
              <div
                className="px-3.5 py-2.5 rounded-lg border text-xs"
                style={{
                  backgroundColor: 'var(--vermilion-day-soft)',
                  borderColor: 'rgba(196, 40, 49, 0.24)',
                  color: 'var(--vermilion-day)',
                }}
              >
                {quoteError}
              </div>
            )}

            {/* Live Ed25519 Quote & TDX Witness Proof Receipt */}
            <AnimatePresence>
              {quoteResult && tdxCommit && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.26, ease: EASE_EXPO }}
                  className="pt-4 border-t space-y-3 text-xs"
                  style={{ borderColor: 'var(--ledger-rule)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="font-semibold inline-flex items-center gap-1.5"
                      style={{ color: 'var(--emerald-day)' }}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Ed25519 Quote Verified: {String(quoteResult.signatureVerified)}
                    </span>
                    <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                      {quoteResult.confidentialityUsed} · {quoteResult.latencyMs} ms
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 font-mono-tabular text-[11.5px]">
                    <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--ledger-hover)' }}>
                      <div className="text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        Amount In
                      </div>
                      <div className="font-semibold mt-0.5 truncate" style={{ color: 'var(--ink-primary)' }}>
                        {quoteResult.amountInFormatted}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--ledger-hover)' }}>
                      <div className="text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        Est. Out
                      </div>
                      <div className="font-semibold mt-0.5 truncate" style={{ color: 'var(--ink-primary)' }}>
                        {quoteResult.amountOutFormatted}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--ledger-hover)' }}>
                      <div className="text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        TDX Tree
                      </div>
                      <div className="font-semibold mt-0.5" style={{ color: 'var(--ink-primary)' }}>
                        {tdxCommit.treeSize.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowRawProofHashes((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono-tabular cursor-pointer hover:underline"
                    style={{ color: 'var(--ink-tertiary)' }}
                  >
                    {showRawProofHashes ? 'Hide raw cryptographic roots' : 'Inspect Ed25519 signature & TDX root'}
                    <ChevronDown
                      className={`w-3 h-3 transition-transform duration-200 ${showRawProofHashes ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {showRawProofHashes && (
                    <div
                      className="p-2.5 rounded-lg font-mono-tabular text-[10.5px] space-y-1 break-all"
                      style={{ backgroundColor: 'var(--ledger-hover)', color: 'var(--ink-secondary)' }}
                    >
                      <div>Server Nym IPR: {quoteResult.serverExitIp || 'warm'}</div>
                      <div>Quote Sig: {quoteResult.signature}</div>
                      <div>TDX Root: {tdxCommit.rootHashBytes32}</div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Live POST /v0/orders Result (if staged) */}
            {orderError && (
              <div
                className="px-3.5 py-2.5 rounded-lg border text-xs"
                style={{
                  backgroundColor: 'var(--vermilion-day-soft)',
                  borderColor: 'rgba(196, 40, 49, 0.24)',
                  color: 'var(--vermilion-day)',
                }}
              >
                POST /v0/orders: {orderError}
              </div>
            )}

            {stagedOrder && (
              <div
                className="pt-3.5 border-t font-mono-tabular text-xs space-y-1.5"
                style={{ borderColor: 'var(--ledger-rule)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: 'var(--emerald-day)' }}>
                    Live Order: {stagedOrder.order.id.slice(0, 18)}…
                  </span>
                  {!stagedOrder.cancelled ? (
                    <button
                      type="button"
                      onClick={handleCancelStagedOrder}
                      disabled={orderLoading}
                      className="btn-hairline !py-1 !px-2 !text-[11px]"
                    >
                      Cancel Live Order (HMAC)
                    </button>
                  ) : (
                    <span style={{ color: 'var(--brass-day)' }}>CANCEL REQUESTED</span>
                  )}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                  fill={stagedOrder.order.fillStatus} · payout={stagedOrder.order.payoutStatus} · final=
                  {String(stagedOrder.order.isPayoutStatusFinal)}
                </div>
                {stagedOrder.order.depositAddress && (
                  <div className="truncate text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                    Deposit: {stagedOrder.order.depositAddress}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Quiet Read-Only Ondo BSC Catalog Telemetry + Mandatory Verbatim US/CA Compliance Notice */}
          <div className="px-1 space-y-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--ink-tertiary)' }}>
            <div>
              <span className="font-medium" style={{ color: 'var(--ink-secondary)' }}>
                1Click Catalog:
              </span>{' '}
              {catalog
                ? `${catalog.totalTokens} live assets (${catalog.bscCount} BSC · ${catalog.ondoBscCount} Ondo BSC equities: ${catalog.ondoSampleSymbols.join(', ')} · ${catalog.arbitrumCount} Arbitrum · ${catalog.robinhoodCount} Robinhood USDG ready for v2)`
                : 'Indexing /v0/tokens?ondoTokens via Nym mixFetch…'}
            </div>
            <div className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
              {ONDO_COMPLIANCE_NOTICE}
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (7/12): Sculptural Floating Matte-Obsidian Split-Proof Vault Slip + Daylight Notary Dock */}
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
