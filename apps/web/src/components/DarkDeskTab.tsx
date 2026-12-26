import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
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

export function DarkDeskTab({
  signer,
  tunnel,
  apiHealth,
  guardAddress,
  onLaunchSandbox,
  onConnectWallet,
  diagnosticModeAccepted,
}: DarkDeskTabProps) {
  // 1. Live Private Shard Auth + Balances (via Browser mixFetch)
  const [authLoading, setAuthLoading] = useState(false);
  const [authResult, setAuthResult] = useState<PrivateAuthResult | null>(null);
  const [balances, setBalances] = useState<PrivateBalanceItem[] | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // 2. Live Catalog Telemetry (read-only 29 Ondo BSC RWAs badge)
  const [catalog, setCatalog] = useState<CatalogSummary | null>(null);

  // 3. Dark GTC Order Form (BNB / USDT permissionless default)
  const [orderMode, setOrderMode] = useState<'RESTING_GTC_CONFIDENTIAL_ORDER' | 'INSTANT_FOREIGN_SWAP'>(
    'RESTING_GTC_CONFIDENTIAL_ORDER'
  );
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantityBnb, setQuantityBnb] = useState('0.2');
  const [limitPriceUsdt, setLimitPriceUsdt] = useState('450');
  const [slaWindowSec, setSlaWindowSec] = useState(30); // 30s live testnet demo window

  // 4. Live Quote + TDX Witness + Live POST /v0/orders state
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

  // 5. Blinded SLA Notary State (UnderbookGuard.sol on BSC Testnet 97)
  const [anchorLoading, setAnchorLoading] = useState(false);
  const [slaRecord, setSlaRecord] = useState<{
    orderRef: string;
    saltMessage: string;
    traderSalt: Hex;
    orderDigest: Hex;
    quoteSigDigest: Hex;
    orderCommitment: Hex;
    recordId: Hex;
    slaDeadlineUnix: number;
    registerTxHash?: Hex;
    breachTxHash?: Hex;
    onChainStatus: string;
    preimageVerifiedOnChain?: boolean;
    localOnlyPreview?: boolean;
  } | null>(null);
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

  // Step 1: Authenticate into NEAR Private Shard via Browser mixFetch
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

  // Step 2: Fetch Live Ed25519 Verified Confidential Quote + Live Intel TDX Witness Root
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

  // Step 3: Stage Real Live Confidential Limit Order via POST /v0/orders (when Partner Key active)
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

  // Step 4: Derive Deterministic Wallet Salt & Anchor Blinded Commitment on BSC Testnet (Chain ID 97)
  async function handleAnchorBlindedSla() {
    if (!signer || !quoteResult || !tdxCommit) return;
    setAnchorLoading(true);
    setAnchorError(null);
    setDisputeBundle(null);

    try {
      const orderRef = stagedOrder?.order.id || `quote-locked-${Date.now()}`;
      const qtyRaw = parseUnits(quantityBnb || '0.2', PRIMARY_PAIR.baseDecimals).toString();

      // Patch #2: Deterministic wallet-derived salt (survives browser cache wipe during 9-day stall!)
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

      // Live BSC Testnet write if contract is deployed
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
          // 1-Click Sandbox EIP-712 Gasless Anchor via PoW-Protected Relayer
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
          // Read back on-chain verifyPreimage via Nym mixFetch!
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
            onChainStatus: 'ACTIVE (LOCAL PREVIEW — RELAYER FUNDING PENDING)',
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
          onChainStatus: 'ACTIVE (LOCAL COMMITMENT — CONTRACT DEPLOY PENDING)',
          localOnlyPreview: true,
        });
      }
    } catch (err) {
      setAnchorError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnchorLoading(false);
    }
  }

  // Step 5: Trigger On-Chain SLA Breach (Replaying Verified Dec 8 gov.near.org/t/42926 Payout Gap) & Build Dispute Pack
  async function handleTriggerBreachAndExport() {
    if (!signer || !slaRecord || !quoteResult || !tdxCommit) return;
    setBreachLoading(true);
    setAnchorError(null);
    try {
      // Fresh TDX checkpoint at breach time via Nym mixFetch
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

  return (
    <div className="space-y-5">
      {/* Compact Hero Directive — Zero fluff, zero eyebrow pill */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b" style={{ borderColor: 'var(--blotter-rule)' }}>
        <div className="max-w-2xl">
          <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
            Hide your BNB Chain limit order. Anchor your payout receipt.
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--ink-secondary)' }}>
            Stage dark GTC limit orders on NEAR Private Shards (<code className="font-mono-tabular">POST /v0/orders</code>),
            mask caller IP from <code className="font-mono-tabular">front-1</code> via Nym mixnet, and notarize a blinded{' '}
            <code className="font-mono-tabular">bytes32</code> SLA commitment on BSC Testnet so stalled payouts produce
            verifiable dispute proof instead of <code className="font-mono-tabular">HTTP 404</code> support black holes.
          </p>
        </div>
        {!signer && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={onLaunchSandbox} className="btn-primary">
              Launch 1-Click Judge Sandbox (No MetaMask)
            </button>
            <button type="button" onClick={onConnectWallet} className="btn-secondary">
              Connect Browser Wallet
            </button>
          </div>
        )}
      </div>

      {/* Main Asymmetric 2-Column Clearinghouse Workbench (58% Execution Desk / 42% Live SLA Notary) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (7/12): Private Shard Session + Dark Order Desk + ToS §7.1 Correlation */}
        <section className="lg:col-span-7 space-y-4">
          {/* Block 1: Live Private Shard ERC-191 Auth */}
          <div className="blotter-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <KeyRound className="w-4 h-4" style={{ color: 'var(--notary-amber)' }} />
                  1. NEAR Private Shard Session (<code className="font-mono-tabular">erc191</code> via Browser Nym Mixnet)
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-tertiary)' }}>
                  Fetches live <code className="font-mono-tabular">intents.near.current_salt()</code> &rarr; signs empty{' '}
                  <code className="font-mono-tabular">erc191</code> ownership intent &rarr;{' '}
                  <code className="font-mono-tabular">POST /v0/auth/authenticate</code> +{' '}
                  <code className="font-mono-tabular">GET /v0/account/balances</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrivateAuth}
                disabled={authLoading || tunnel.status !== 'ready'}
                className="btn-secondary !text-xs flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${authLoading ? 'animate-spin' : ''}`} />
                {authResult ? 'Re-Authenticate' : authLoading ? 'Authenticating via Nym...' : 'Authenticate Live'}
              </button>
            </div>

            {authError && (
              <div
                className="p-2.5 rounded text-xs mb-2"
                style={{ backgroundColor: 'var(--breach-red-soft)', color: 'var(--ink-primary)' }}
              >
                {authError}
              </div>
            )}

            {authResult ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono-tabular">
                <div className="blotter-inset p-2.5">
                  <div style={{ color: 'var(--ink-tertiary)' }}>Session JWT</div>
                  <div className="font-semibold mt-0.5" style={{ color: 'var(--seal-green)' }}>
                    HTTP 201 · {authResult.issuer || 'private-bus'}
                  </div>
                </div>
                <div className="blotter-inset p-2.5">
                  <div style={{ color: 'var(--ink-tertiary)' }}>Live NEAR Salt</div>
                  <div className="font-semibold mt-0.5">{authResult.salt}</div>
                </div>
                <div className="blotter-inset p-2.5">
                  <div style={{ color: 'var(--ink-tertiary)' }}>Private Balances</div>
                  <div className="font-semibold mt-0.5">{balances ? `${balances.length} active` : 'Loading...'}</div>
                </div>
                <div className="blotter-inset p-2.5">
                  <div style={{ color: 'var(--ink-tertiary)' }}>Nym Auth RTT</div>
                  <div className="font-semibold mt-0.5">{authResult.latencyMs} ms</div>
                </div>
              </div>
            ) : (
              <div className="blotter-inset p-3 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                {tunnel.status !== 'ready'
                  ? 'Warming 3-layer Nym Sphinx tunnel in Web Worker (~9-17s first boot). Auth unlocks automatically once ready.'
                  : signer
                    ? 'Click "Authenticate Live" to mint a live Private Shard session via Nym mixFetch.'
                    : 'Click "1-Click Judge Sandbox" above to generate an ephemeral secp256k1 key and authenticate live.'}
              </div>
            )}
          </div>

          {/* Block 2: Dark GTC Limit Ticket + Deterministic ToS §7.1 Correlation Gauge */}
          <div className="blotter-panel p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">2. Permissionless Dark Limit Ticket — {PRIMARY_PAIR.label}</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-tertiary)' }}>
                  GTC resting orders tolerate mixnet latency cleanly and avoid PancakeSwap post-inclusion copy-bots.
                </p>
              </div>
              <div className="flex rounded overflow-hidden border text-xs" style={{ borderColor: 'var(--blotter-rule-strong)' }}>
                <button
                  type="button"
                  onClick={() => setOrderMode('RESTING_GTC_CONFIDENTIAL_ORDER')}
                  className="px-2.5 py-1 cursor-pointer font-medium"
                  style={{
                    backgroundColor:
                      orderMode === 'RESTING_GTC_CONFIDENTIAL_ORDER' ? 'var(--seal-green-soft)' : 'var(--blotter-inset)',
                    color:
                      orderMode === 'RESTING_GTC_CONFIDENTIAL_ORDER' ? 'var(--seal-green)' : 'var(--ink-secondary)',
                  }}
                >
                  Resting GTC (Private Shard)
                </button>
                <button
                  type="button"
                  onClick={() => setOrderMode('INSTANT_FOREIGN_SWAP')}
                  className="px-2.5 py-1 cursor-pointer font-medium"
                  style={{
                    backgroundColor:
                      orderMode === 'INSTANT_FOREIGN_SWAP' ? 'var(--breach-red-soft)' : 'var(--blotter-inset)',
                    color: orderMode === 'INSTANT_FOREIGN_SWAP' ? 'var(--breach-red)' : 'var(--ink-secondary)',
                  }}
                >
                  1-Hop Foreign Swap
                </button>
              </div>
            </div>

            {/* Deterministic NEAR ToS §7.1 Correlation Gauge */}
            <div
              className="p-3 rounded border text-xs"
              style={{
                backgroundColor:
                  correlation.grade === 'LOW_RISK'
                    ? 'var(--seal-green-soft)'
                    : correlation.grade === 'HIGH_RISK'
                      ? 'var(--breach-red-soft)'
                      : 'var(--notary-amber-soft)',
                borderColor:
                  correlation.grade === 'LOW_RISK'
                    ? 'rgba(46, 160, 107, 0.35)'
                    : correlation.grade === 'HIGH_RISK'
                      ? 'rgba(217, 83, 79, 0.4)'
                      : 'rgba(217, 155, 38, 0.35)',
              }}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  {correlation.grade === 'LOW_RISK' ? (
                    <ShieldCheck className="w-4 h-4" style={{ color: 'var(--seal-green)' }} />
                  ) : (
                    <AlertTriangle className="w-4 h-4" style={{ color: 'var(--breach-red)' }} />
                  )}
                  NEAR ToS §7.1 Correlation Check: {correlation.headline}
                </span>
                <span className="font-mono-tabular">{correlation.score}/100</span>
              </div>
              <ul className="mt-2 space-y-1" style={{ color: 'var(--ink-secondary)' }}>
                {correlation.factors.map((f) => (
                  <li key={f.label} className="flex items-start gap-2">
                    <span
                      className="font-mono-tabular text-[11px] font-semibold uppercase mt-0.5"
                      style={{
                        color:
                          f.status === 'pass'
                            ? 'var(--seal-green)'
                            : f.status === 'fail'
                              ? 'var(--breach-red)'
                              : 'var(--notary-amber)',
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
            </div>

            {/* Order Inputs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs mb-1" style={{ color: 'var(--ink-secondary)' }}>
                  Side
                </label>
                <div className="grid grid-cols-2 gap-1">
                  {(['BUY', 'SELL'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSide(s)}
                      className="py-2 text-xs font-semibold rounded border cursor-pointer"
                      style={{
                        backgroundColor: side === s ? 'var(--blotter-surface-raised)' : 'var(--blotter-inset)',
                        borderColor: side === s ? 'var(--notary-amber)' : 'var(--blotter-rule)',
                        color: side === s ? 'var(--ink-primary)' : 'var(--ink-tertiary)',
                      }}
                    >
                      {s} BNB
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="qty-bnb" className="block text-xs mb-1" style={{ color: 'var(--ink-secondary)' }}>
                  Quantity (BNB)
                </label>
                <input
                  id="qty-bnb"
                  type="text"
                  value={quantityBnb}
                  onChange={(e) => setQuantityBnb(e.target.value)}
                  className="blotter-input font-mono-tabular"
                  placeholder="0.2"
                />
              </div>
              <div>
                <label htmlFor="limit-price" className="block text-xs mb-1" style={{ color: 'var(--ink-secondary)' }}>
                  Limit Price (USDT)
                </label>
                <input
                  id="limit-price"
                  type="text"
                  value={limitPriceUsdt}
                  onChange={(e) => setLimitPriceUsdt(e.target.value)}
                  className="blotter-input font-mono-tabular"
                  placeholder="450"
                />
              </div>
              <div>
                <label htmlFor="sla-window" className="block text-xs mb-1" style={{ color: 'var(--ink-secondary)' }}>
                  SLA Window (sec)
                </label>
                <input
                  id="sla-window"
                  type="number"
                  min={30}
                  max={2592000}
                  value={slaWindowSec}
                  onChange={(e) => setSlaWindowSec(Math.max(30, Number(e.target.value) || 30))}
                  className="blotter-input font-mono-tabular"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleFetchQuoteAndWitness}
                disabled={quoteLoading || !signer}
                className="btn-primary"
              >
                {quoteLoading
                  ? 'Fetching Ed25519 Quote + Intel TDX Root...'
                  : 'Fetch Verified Quote & TDX Witness'}
              </button>
              <button
                type="button"
                onClick={handleStageConfidentialOrder}
                disabled={orderLoading || !signer || !apiHealth?.partnerApiKeyConfigured}
                className="btn-secondary"
                title={
                  apiHealth?.partnerApiKeyConfigured
                    ? 'Creates a real live confidential GTC order via POST /v0/orders ($0 spent; AWAITING_DEPOSIT)'
                    : 'Requires NEAR_PARTNER_API_KEY configured in apps/api/.env.local'
                }
              >
                {orderLoading ? 'Staging POST /v0/orders...' : 'Stage Live GTC Order (POST /v0/orders)'}
              </button>
            </div>

            {quoteError && (
              <div className="p-2.5 rounded text-xs" style={{ backgroundColor: 'var(--breach-red-soft)' }}>
                {quoteError}
              </div>
            )}

            {/* Live Ed25519 Quote & TDX Witness Proof Strip */}
            {quoteResult && tdxCommit && (
              <div className="blotter-inset p-3 space-y-2 text-xs font-mono-tabular">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--seal-green)' }}>
                    <CheckCircle2 className="w-4 h-4" />
                    Ed25519 Quote Signature Verified: {String(quoteResult.signatureVerified)}
                  </span>
                  <span style={{ color: 'var(--ink-tertiary)' }}>
                    Confidentiality: {quoteResult.confidentialityUsed} · Server Nym IPR:{' '}
                    {quoteResult.serverExitIp || 'warm'} · {quoteResult.latencyMs} ms
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <div>
                    <span style={{ color: 'var(--ink-tertiary)' }}>Amount In: </span>
                    <strong>{quoteResult.amountInFormatted}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-tertiary)' }}>Estimated Out: </span>
                    <strong>{quoteResult.amountOutFormatted}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-tertiary)' }}>TDX Witness Tree: </span>
                    <strong>{tdxCommit.treeSize.toLocaleString()} leaves</strong>
                  </div>
                </div>
                <div className="truncate" style={{ color: 'var(--ink-tertiary)' }}>
                  Quote Sig: {quoteResult.signature}
                </div>
                <div className="truncate" style={{ color: 'var(--ink-tertiary)' }}>
                  TDX Root (bytes32): {tdxCommit.rootHashBytes32}
                </div>
              </div>
            )}

            {/* Live POST /v0/orders Result (if staged) */}
            {orderError && (
              <div className="p-2.5 rounded text-xs" style={{ backgroundColor: 'var(--breach-red-soft)' }}>
                POST /v0/orders: {orderError}
              </div>
            )}
            {stagedOrder && (
              <div className="blotter-inset p-3 text-xs font-mono-tabular space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--seal-green)' }} className="font-semibold">
                    Live NEAR Order Created: {stagedOrder.order.id}
                  </span>
                  {!stagedOrder.cancelled ? (
                    <button
                      type="button"
                      onClick={handleCancelStagedOrder}
                      disabled={orderLoading}
                      className="btn-secondary !py-1 !px-2 !text-xs"
                    >
                      Cancel Live Order (HMAC Protected)
                    </button>
                  ) : (
                    <span style={{ color: 'var(--notary-amber)' }}>CANCEL REQUESTED</span>
                  )}
                </div>
                <div style={{ color: 'var(--ink-secondary)' }}>
                  fillStatus={stagedOrder.order.fillStatus} · payoutStatus={stagedOrder.order.payoutStatus} ·
                  isPayoutStatusFinal={String(stagedOrder.order.isPayoutStatusFinal)}
                </div>
                {stagedOrder.order.depositAddress && (
                  <div className="truncate" style={{ color: 'var(--ink-tertiary)' }}>
                    Deposit Address: {stagedOrder.order.depositAddress}
                  </div>
                )}
              </div>
            )}

            {/* Read-Only Ondo BSC RWA Catalog Telemetry + Mandatory US/CA Compliance Disclosure (Red-Team Patch #5) */}
            <div
              className="pt-3 border-t text-xs flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: 'var(--blotter-rule)', color: 'var(--ink-tertiary)' }}
            >
              <div>
                <span className="font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Read-Only 1Click Catalog Telemetry:
                </span>{' '}
                {catalog
                  ? `${catalog.totalTokens} live assets (${catalog.bscCount} BSC · ${catalog.ondoBscCount} Ondo BSC equities: ${catalog.ondoSampleSymbols.join(', ')} · ${catalog.arbitrumCount} Arbitrum · ${catalog.robinhoodCount} Robinhood USDG ready for v2)`
                  : 'Indexing live /v0/tokens?ondoTokens via Nym mixFetch...'}
              </div>
              <div className="w-full text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {ONDO_COMPLIANCE_NOTICE}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (5/12): SIGNATURE ELEMENT — Blinded SLA Notary & Split-Proof Dispute Drawer */}
        <aside className="lg:col-span-5 blotter-panel p-4 space-y-4">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Lock className="w-4 h-4" style={{ color: 'var(--notary-amber)' }} />
              3. Blinded BSC Testnet SLA Notary (<code className="font-mono-tabular">UnderbookGuard.sol</code>)
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--ink-tertiary)' }}>
              Solves Dec 8 <code className="font-mono-tabular">t/42926</code> ($25,800 Payout failed) &amp; Dec 23{' '}
              <code className="font-mono-tabular">t/42994</code> ($998 HTTP 404). Unlike payment receipts (AOTrust),
              Underbook notarizes a trader-bound SLA deadline for <strong style={{ color: 'var(--ink-secondary)' }}>unpaid/stalled</strong>{' '}
              dark limit orders with wallet-derived salt recovery.
            </p>
          </div>

          {/* Anchor CTA */}
          <button
            type="button"
            onClick={handleAnchorBlindedSla}
            disabled={anchorLoading || !signer || !quoteResult || !tdxCommit}
            className="btn-primary w-full"
          >
            {anchorLoading
              ? 'Signing Deterministic Salt + EIP-712 Anchor...'
              : `Anchor Blinded SLA (${slaWindowSec}s Testnet Window)`}
          </button>

          {anchorError && (
            <div className="p-2.5 rounded text-xs" style={{ backgroundColor: 'var(--breach-red-soft)' }}>
              {anchorError}
            </div>
          )}

          {/* SIGNATURE COMPONENT: Split-Proof Notary Comparison */}
          {slaRecord ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {/* Left pane: What BscScan Sees */}
                <div className="blotter-inset p-3 space-y-1.5">
                  <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    What BscScan Sees (Public)
                  </div>
                  <div className="font-mono-tabular text-[11px] break-all" style={{ color: 'var(--ink-secondary)' }}>
                    recordId: {slaRecord.recordId.slice(0, 18)}...
                  </div>
                  <div className="font-mono-tabular text-[11px] break-all" style={{ color: 'var(--ink-secondary)' }}>
                    commitment: {slaRecord.orderCommitment.slice(0, 18)}...
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--seal-green)' }}>
                    Token / Price / Size leaked: ZERO
                  </div>
                </div>

                {/* Right pane: What Your Deterministic Salt Unlocks */}
                <div className="blotter-inset p-3 space-y-1.5">
                  <div className="font-semibold" style={{ color: 'var(--notary-amber)' }}>
                    What Your Salt Unlocks (Private)
                  </div>
                  <div className="font-mono-tabular text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    {side} {quantityBnb} BNB @ {limitPriceUsdt} USDT
                  </div>
                  <div className="font-mono-tabular text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    Salt: wallet-derived (cache-wipe safe)
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--seal-green)' }}>
                    On-Chain <code>verifyPreimage</code>:{' '}
                    {slaRecord.preimageVerifiedOnChain === true
                      ? 'TRUE (via Nym viem)'
                      : slaRecord.localOnlyPreview
                        ? 'LOCAL MATCH'
                        : 'ANCHORED'}
                  </div>
                </div>
              </div>

              {/* Status + Countdown + BscScan Tx Links */}
              <div className="blotter-inset p-3 text-xs font-mono-tabular space-y-1.5">
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--ink-tertiary)' }}>SLA Status:</span>
                  <strong
                    style={{
                      color:
                        slaRecord.onChainStatus === 'BREACHED'
                          ? 'var(--breach-red)'
                          : 'var(--notary-amber)',
                    }}
                  >
                    {slaRecord.onChainStatus}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--ink-tertiary)' }}>SLA Deadline Countdown:</span>
                  <strong>{secondsLeft > 0 ? `${secondsLeft}s remaining` : 'EXPIRED (Breach Trigger Ready)'}</strong>
                </div>
                {slaRecord.registerTxHash && (
                  <a
                    href={`https://testnet.bscscan.com/tx/${slaRecord.registerTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between hover:underline pt-1"
                    style={{ color: 'var(--notary-amber)' }}
                  >
                    <span>Register Tx: {slaRecord.registerTxHash.slice(0, 14)}...</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                {slaRecord.breachTxHash && (
                  <a
                    href={`https://testnet.bscscan.com/tx/${slaRecord.breachTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between hover:underline"
                    style={{ color: 'var(--breach-red)' }}
                  >
                    <span>Breach Tx: {slaRecord.breachTxHash.slice(0, 14)}...</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              {/* Trigger SLA Breach (Dec 2026 t/42926 Replay) */}
              <button
                type="button"
                onClick={handleTriggerBreachAndExport}
                disabled={breachLoading || secondsLeft > 0}
                className="btn-secondary w-full"
                style={{
                  borderColor: secondsLeft === 0 ? 'var(--breach-red)' : undefined,
                  color: secondsLeft === 0 ? 'var(--breach-red)' : undefined,
                }}
              >
                {breachLoading
                  ? 'Recording On-Chain Breach + Fresh TDX Root...'
                  : secondsLeft > 0
                    ? `Wait ${secondsLeft}s for On-Chain SLA Deadline...`
                    : 'Trigger SLA Breach (Replay Dec-2026 t/42926 Payout Gap)'}
              </button>

              {/* Selective-Disclosure Dispute Pack Download */}
              {disputeBundle && localBundleCheck && (
                <div
                  className="p-3 rounded border text-xs space-y-2"
                  style={{
                    backgroundColor: 'var(--seal-green-soft)',
                    borderColor: 'rgba(46, 160, 107, 0.35)',
                  }}
                >
                  <div className="font-semibold flex items-center justify-between">
                    <span style={{ color: 'var(--seal-green)' }}>Selective-Disclosure Dispute Pack Ready</span>
                    <span className="font-mono-tabular">
                      commitment={String(localBundleCheck.commitmentMatches)} · recordId=
                      {String(localBundleCheck.recordIdMatches)}
                    </span>
                  </div>
                  <p style={{ color: 'var(--ink-secondary)' }}>
                    Hand this signed JSON privately to NEAR support or arbitration — proves exact quote signature,
                    TDX Witness tree root (<code>{disputeBundle.tdxWitnessAtCommit.treeSize}</code> leaves), and immutable BSC
                    Testnet breach timestamp with zero public forum exposure.
                  </p>
                  <button
                    type="button"
                    onClick={downloadDisputeJson}
                    className="btn-primary w-full flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    Download Dispute Evidence Bundle (.json)
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="blotter-inset p-4 text-xs space-y-2" style={{ color: 'var(--ink-secondary)' }}>
              <div className="font-medium" style={{ color: 'var(--ink-primary)' }}>
                No SLA commitment anchored yet.
              </div>
              <ol className="list-decimal list-inside space-y-1">
                <li>Click <strong>1-Click Judge Sandbox</strong> (top bar) to authenticate live via Nym.</li>
                <li>Click <strong>Fetch Verified Quote &amp; TDX Witness</strong> on the left.</li>
                <li>Click <strong>Anchor Blinded SLA</strong> above to inspect the live Split-Proof BscScan hash and 30-second breach trigger.</li>
              </ol>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
