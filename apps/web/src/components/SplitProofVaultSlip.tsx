import { useCallback, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Download, ExternalLink, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { keccak256, stringToHex, type Hex } from 'viem';
import type { DisputeEvidenceBundle } from '@underbook/intents-core';
import { JELLY_POP } from '../lib/jelly';
import { JellyButton, LiquidCard, LiquidTabBar } from './LiquidPrimitives';
import { RollingNumber } from './RollingNumber';

export interface SlaRecordView {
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
}

interface SplitProofVaultSlipProps {
  side: 'BUY' | 'SELL';
  quantityBnb: string;
  limitPriceUsdt: string;
  slaWindowSec: number;
  secondsLeft: number;
  slaRecord: SlaRecordView | null;
  hasQuoteAndWitness: boolean;
  hasSigner: boolean;
  anchorLoading: boolean;
  breachLoading: boolean;
  anchorError: string | null;
  disputeBundle: DisputeEvidenceBundle | null;
  localBundleCheck: { commitmentMatches: boolean; recordIdMatches: boolean } | null;
  tdxTreeSize?: number | null;
  onAnchor: () => void;
  onTriggerBreach: () => void;
  onDownloadDispute: () => void;
}

const PRESET_TABS = [
  { id: 'public', label: 'BscScan' },
  { id: 'split', label: 'Split Veil' },
  { id: 'private', label: 'Wallet Salt' },
] as const;

/** Mechanical 60-tick radial chronometer SVG for the 30s on-chain SLA window */
function MechanicalChronometer({
  secondsLeft,
  totalSec,
  state,
}: {
  secondsLeft: number;
  totalSec: number;
  state: 'preview' | 'active' | 'expired' | 'breached';
}) {
  const size = 94;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const clampedTotal = Math.max(1, totalSec);
  const ratio = state === 'preview' ? 1 : state === 'breached' ? 0 : Math.min(1, Math.max(0, secondsLeft / clampedTotal));
  const dashOffset = circumference * (1 - ratio);

  const arcColor =
    state === 'breached' || state === 'expired'
      ? '#FB7185'
      : state === 'active'
        ? '#38BDF8'
        : 'rgba(147, 197, 253, 0.55)';

  const ticks = useMemo(() => {
    return Array.from({ length: 60 }, (_, i) => {
      const angle = (i * 6 - 90) * (Math.PI / 180);
      const isMajor = i % 5 === 0;
      const rInner = isMajor ? 38.5 : 40.5;
      const rOuter = 43.5;
      return {
        x1: cx + rInner * Math.cos(angle),
        y1: cy + rInner * Math.sin(angle),
        x2: cx + rOuter * Math.cos(angle),
        y2: cy + rOuter * Math.sin(angle),
        isMajor,
      };
    });
  }, [cx, cy]);

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={cx} cy={cy} r={45} fill="rgba(8, 13, 28, 0.72)" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
        {ticks.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={t.isMajor ? 'rgba(224, 242, 254, 0.42)' : 'rgba(224, 242, 254, 0.14)'}
            strokeWidth={t.isMajor ? 1.15 : 0.75}
            strokeLinecap="round"
          />
        ))}
        <circle cx={cx} cy={cy} r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="2.4" />
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={arcColor}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${cx} ${cy})`}
          style={{ transition: 'stroke-dashoffset 550ms cubic-bezier(0.19, 1, 0.22, 1), stroke 220ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        {state === 'breached' ? (
          <>
            <span className="font-mono-num text-[12px] font-semibold tracking-tight text-[#FB7185]">BREACH</span>
            <span className="font-mono-num text-[8px] uppercase tracking-[0.12em] mt-0.5 text-[#94A3B8]">
              NOTARIZED
            </span>
          </>
        ) : state === 'expired' ? (
          <>
            <span className="font-mono-num text-[15px] font-semibold text-[#FB7185]">0s</span>
            <span className="font-mono-num text-[8px] uppercase tracking-[0.12em] mt-0.5 text-[#FB7185]">EXPIRED</span>
          </>
        ) : (
          <>
            <div className="text-[16px] font-semibold leading-none text-white">
              <RollingNumber value={state === 'preview' ? `${totalSec}s` : `${secondsLeft}s`} />
            </div>
            <span className="font-mono-num text-[8px] uppercase tracking-[0.14em] mt-1 text-[#94A3B8]">
              {state === 'preview' ? 'WINDOW' : 'EXPIRY'}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function SplitProofVaultSlip({
  side,
  quantityBnb,
  limitPriceUsdt,
  slaWindowSec,
  secondsLeft,
  slaRecord,
  hasQuoteAndWitness,
  hasSigner,
  anchorLoading,
  breachLoading,
  anchorError,
  disputeBundle,
  localBundleCheck,
  tdxTreeSize,
  onAnchor,
  onTriggerBreach,
  onDownloadDispute,
}: SplitProofVaultSlipProps) {
  const [splitPct, setSplitPct] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const previewHashes = useMemo(() => {
    const commit = keccak256(
      stringToHex(`UNDERBOOK_PREVIEW_V1:${side}:${quantityBnb || '0.2'}:${limitPriceUsdt || '450'}:${slaWindowSec}`)
    );
    const rec = keccak256(stringToHex(`UNDERBOOK_RECORD_PREVIEW:${commit}`));
    return { commit, rec };
  }, [side, quantityBnb, limitPriceUsdt, slaWindowSec]);

  const activeCommitment = slaRecord?.orderCommitment ?? previewHashes.commit;
  const activeRecordId = slaRecord?.recordId ?? previewHashes.rec;
  const formattedQty = useMemo(() => {
    const n = Number(quantityBnb);
    return Number.isFinite(n) && n > 0 ? n.toFixed(2) : quantityBnb || '0.20';
  }, [quantityBnb]);
  const formattedPrice = useMemo(() => {
    const n = Number(limitPriceUsdt);
    return Number.isFinite(n) && n > 0 ? n.toFixed(0) : limitPriceUsdt || '450';
  }, [limitPriceUsdt]);

  const chronoState: 'preview' | 'active' | 'expired' | 'breached' = !slaRecord
    ? 'preview'
    : slaRecord.onChainStatus === 'BREACHED'
      ? 'breached'
      : secondsLeft === 0
        ? 'expired'
        : 'active';

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.round(Math.min(92, Math.max(8, raw))));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPct((v) => Math.max(8, v - 6));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPct((v) => Math.min(92, v + 6));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSplitPct(12);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSplitPct(88);
    }
  };

  const activePreset: 'public' | 'split' | 'private' =
    splitPct <= 20 ? 'private' : splitPct >= 80 ? 'public' : 'split';

  const handlePresetChange = (id: 'public' | 'split' | 'private') => {
    setSplitPct(id === 'public' ? 88 : id === 'private' ? 12 : 50);
  };

  return (
    <div className="space-y-4">
      {/* Top Preset Bar: Concave Liquid Well Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-[#0F172A]">UnderbookGuard</span>
          <span className="jelly-badge-accent px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-medium">
            BSC Testnet 97
          </span>
        </div>

        <LiquidTabBar
          tabs={PRESET_TABS}
          activeId={activePreset}
          onChange={handlePresetChange}
          layoutId="xrayPresetBubble"
        />
      </div>

      {/* SCULPTURAL FOCAL ARTIFACT: Floating Dark Obsidian Liquid Glass Split-Proof Notary Plate */}
      <div className="relative py-3 select-none">
        <div
          ref={cardRef}
          className="obsidian-liquid-glass relative w-full overflow-hidden"
          style={{ minHeight: 320 }}
        >
          {/* Embossed Luminous Guilloché Filigree */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -top-10 -right-10 w-52 h-52 opacity-[0.1] z-0"
            viewBox="0 0 200 200"
            fill="none"
          >
            {[26, 38, 50, 62, 74, 86].map((r) => (
              <circle key={r} cx="100" cy="100" r={r} stroke="#38BDF8" strokeWidth="0.7" strokeDasharray="3 3" />
            ))}
            {[0, 30, 60, 90, 120, 150].map((deg) => (
              <ellipse
                key={deg}
                cx="100"
                cy="100"
                rx="88"
                ry="30"
                stroke="#E0F2FE"
                strokeWidth="0.45"
                transform={`rotate(${deg} 100 100)`}
              />
            ))}
          </svg>

          {/* BASE LAYER (RIGHT OF CRYSTAL BLADE): PRIVATE WALLET SALT PREIMAGE */}
          <div className="relative z-10 flex flex-col justify-between p-4 sm:p-7 min-h-[316px] sm:min-h-[336px]">
            <div className="flex items-center justify-between gap-2 pb-2.5 sm:pb-3 border-b border-white/10">
              <span className="font-mono-num text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.12em] text-[#7DD3FC] truncate">
                {slaRecord ? `Preimage · ${slaRecord.onChainStatus}` : 'Wallet Preimage · Preview'}
              </span>
              <span className="font-mono-num text-[9.5px] sm:text-[10px] text-[#94A3B8] shrink-0">
                {tdxTreeSize ? `TDX-${tdxTreeSize}` : 'Cache-Safe Salt'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-6 items-center my-auto py-4 sm:py-5">
              {/* Left Detail Column (revealed when dragging blade < 45%) */}
              <div className="space-y-2 pr-1 sm:pr-2">
                <div className="font-mono-num text-[9.5px] sm:text-[10px] uppercase tracking-[0.12em] text-[#7DD3FC]">
                  Deterministic Recovery
                </div>
                <div className="font-mono-num text-[10px] sm:text-[11px] leading-relaxed text-[#CBD5E1]">
                  <div>Wallet-signed salt survives cache wipe</div>
                  <div className="mt-1 truncate text-[#94A3B8]">
                    digest: {(slaRecord?.orderDigest ?? activeCommitment).slice(0, 14)}…
                  </div>
                  <div className="truncate text-[#94A3B8]">
                    salt: {slaRecord ? `${slaRecord.traderSalt.slice(0, 14)}…` : 'derived on EIP-712'}
                  </div>
                </div>
              </div>

              {/* Right Primary Decrypted Ticket */}
              <div className="pl-2 sm:pl-3 space-y-3 sm:space-y-4">
                <div className="font-mono-num text-[16px] sm:text-[23px] font-semibold tracking-tight leading-snug text-white">
                  <div>{side}</div>
                  <div>
                    <RollingNumber value={formattedQty} /> BNB
                  </div>
                  <div className="text-[14px] sm:text-[20px] text-[#E0F2FE]">
                    @ <RollingNumber value={formattedPrice} /> USDT
                  </div>
                </div>

                {/* Engraved Stamp + 60-Tick Radial SLA Dial */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-1">
                  <div
                    className="px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-lg border font-mono-num text-[9px] sm:text-[10px] leading-tight shrink-0"
                    style={{
                      transform: 'rotate(-3deg)',
                      borderColor:
                        slaRecord?.onChainStatus === 'BREACHED'
                          ? 'rgba(251, 113, 133, 0.65)'
                          : slaRecord
                            ? 'rgba(52, 211, 153, 0.65)'
                            : 'rgba(125, 211, 252, 0.45)',
                      backgroundColor:
                        slaRecord?.onChainStatus === 'BREACHED'
                          ? 'rgba(251, 113, 133, 0.14)'
                          : slaRecord
                            ? 'rgba(52, 211, 153, 0.12)'
                            : 'rgba(56, 189, 248, 0.1)',
                      color:
                        slaRecord?.onChainStatus === 'BREACHED'
                          ? '#FDA4AF'
                          : slaRecord
                            ? '#34D399'
                            : '#7DD3FC',
                    }}
                  >
                    <div className="opacity-85">verifyPreimage:</div>
                    <div className="font-semibold flex items-center gap-1 mt-0.5 text-[10px] sm:text-[11px]">
                      <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                      {slaRecord?.preimageVerifiedOnChain
                        ? 'TRUE'
                        : slaRecord?.localOnlyPreview
                          ? 'LOCAL'
                          : slaRecord
                            ? 'ANCHORED'
                            : 'UNSEALED'}
                    </div>
                  </div>

                  <div className="origin-right scale-[0.82] sm:scale-100">
                    <MechanicalChronometer
                      secondsLeft={secondsLeft}
                      totalSec={slaWindowSec}
                      state={chronoState}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2.5 sm:pt-3 border-t border-white/10 font-mono-num text-[9px] sm:text-[10px] text-[#94A3B8]">
              <span className="truncate">PRIVATE PREIMAGE · CLIENT-ONLY</span>
              <span className="shrink-0">{slaRecord?.orderRef ? slaRecord.orderRef.slice(0, 14) : 'BNB-USDT · GTC'}</span>
            </div>
          </div>

          {/* CLIPPED OVERLAY LAYER (LEFT OF CRYSTAL BLADE): PUBLIC BSCSCAN EXPOSURE */}
          <div
            className="absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-7 min-h-[316px] sm:min-h-[336px] pointer-events-none"
            style={{
              background:
                'linear-gradient(155deg, rgba(28, 39, 68, 0.96) 0%, rgba(15, 22, 42, 0.98) 58%, rgba(12, 18, 36, 0.98) 100%)',
              clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
              transition: isDragging ? 'none' : 'clip-path 300ms cubic-bezier(0.19, 1, 0.22, 1)',
            }}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 sm:pb-3 border-b border-white/10">
              <span className="font-mono-num text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.12em] text-[#93C5FD] truncate">
                Split-Proof Slip · BSC97
              </span>
              <span className="font-mono-num text-[9.5px] sm:text-[10px] text-[#94A3B8] shrink-0">
                Public Ledger
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-6 items-center my-auto py-4 sm:py-5">
              <div className="pr-2 sm:pr-3 space-y-2.5 sm:space-y-3">
                <div className="font-mono-num text-[15px] sm:text-[21px] leading-[1.35] tracking-tight text-[#CBD5E1]">
                  <div>Public BscScan:</div>
                  <div className="text-white font-semibold">{activeCommitment.slice(0, 10)}…</div>
                  <div className="text-[#93C5FD]">0 bytes leaked</div>
                </div>

                <div className="font-mono-num text-[8.5px] sm:text-[9.5px] leading-relaxed break-all text-[#94A3B8]/70">
                  {activeCommitment}
                </div>
              </div>

              <div className="pl-2 sm:pl-3 space-y-2 font-mono-num text-[10px] sm:text-[11px] text-[#CBD5E1]">
                <div className="text-[9.5px] sm:text-[10px] uppercase tracking-[0.12em] text-[#93C5FD]">
                  On-Chain Struct Exposure
                </div>
                <div>
                  <span className="text-[#94A3B8]">recordId: </span>
                  <span className="text-white">{activeRecordId.slice(0, 12)}…</span>
                </div>
                <div>
                  <span className="text-[#94A3B8]">token / side: </span>
                  <span className="text-[#34D399]">REDACTED (0 B)</span>
                </div>
                <div>
                  <span className="text-[#94A3B8]">price / size: </span>
                  <span className="text-[#34D399]">REDACTED (0 B)</span>
                </div>
                <div>
                  <span className="text-[#94A3B8]">slaWindow: </span>
                  <span className="text-white">{slaWindowSec}s immutable</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2.5 sm:pt-3 border-t border-white/10 font-mono-num text-[9px] sm:text-[10px] text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Lock className="w-3 h-3 shrink-0 text-[#38BDF8]" />
                BLINDED KECCAK256
              </span>
              <span className="shrink-0">{slaRecord ? 'COMMITTED' : 'PREVIEW'}</span>
            </div>
          </div>

          {/* Interactive Full-Surface Pointer Drag Capture Area */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Drag crystal X-Ray blade between Public BscScan hash and Private Wallet Preimage"
            aria-valuemin={8}
            aria-valuemax={92}
            aria-valuenow={splitPct}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleSliderKeyDown}
            className="absolute inset-0 z-30 cursor-ew-resize touch-none"
          />
        </div>

        {/* PROTRUDING LUMINOUS CRYSTAL X-RAY BLADE */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 z-40 flex items-center justify-center"
          style={{
            left: `${splitPct}%`,
            transform: 'translateX(-50%)',
            transition: isDragging ? 'none' : 'left 300ms cubic-bezier(0.19, 1, 0.22, 1)',
          }}
        >
          <div
            className="w-[2px] h-full rounded-full"
            style={{
              background:
                'linear-gradient(180deg, rgba(147,197,253,0.18) 0%, #7DD3FC 14%, #38BDF8 50%, #2563EB 86%, rgba(37,99,235,0.18) 100%)',
              boxShadow: '0 0 14px rgba(56, 189, 248, 0.55)',
            }}
          />
          <div className="crystal-blade-handle absolute w-3.5 h-11 rounded-full flex flex-col items-center justify-center gap-[2.5px]">
            <span className="w-1.5 h-[1px] bg-white/75 rounded-full" />
            <span className="w-1.5 h-[1px] bg-white/75 rounded-full" />
            <span className="w-1.5 h-[1px] bg-white/75 rounded-full" />
            <span className="w-1.5 h-[1px] bg-white/75 rounded-full" />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11.5px] px-1 text-[#64748B]">
        <span>Drag the crystal blade to compare BscScan exposure against wallet preimage</span>
        <span className="font-mono-num">{splitPct}% veil</span>
      </div>

      {/* LIQUID GLASS NOTARY EXECUTION & DISPUTE DOCK */}
      <LiquidCard className="p-5 sm:p-6">
        <div className="space-y-4">
          <div>
            <h3 className="text-[14px] font-semibold text-[#0F172A]">Blinded Payout-SLA Notary</h3>
            <p className="text-xs mt-1 leading-relaxed text-[#475569]">
              Commits only a salted <code className="font-mono-num">bytes32</code> hash on BSC Testnet so stalled
              payouts (Dec 8 <code className="font-mono-num">t/42926</code>, Dec 23{' '}
              <code className="font-mono-num">t/42994</code>) yield cryptographic arbitration proof without exposing
              order size or price.
            </p>
          </div>

          <JellyButton
            variant="dark"
            onClick={onAnchor}
            disabled={anchorLoading || !hasSigner || !hasQuoteAndWitness}
            className="w-full !py-3"
          >
            <Lock className="w-3.5 h-3.5" />
            {anchorLoading
              ? 'Signing Deterministic Salt + EIP-712 Anchor…'
              : slaRecord
                ? `Re-Anchor Blinded SLA (${slaWindowSec}s Window)`
                : `Anchor Blinded SLA (${slaWindowSec}s Testnet Window)`}
          </JellyButton>

          {!hasQuoteAndWitness && !slaRecord && (
            <p className="text-[11.5px] text-[#64748B]">
              Fetch a live Ed25519 quote &amp; Intel TDX witness root on the left to unlock live BSC Testnet anchoring.
            </p>
          )}

          {anchorError && <div className="jelly-badge-rose rounded-[16px] px-3.5 py-2.5 text-xs">{anchorError}</div>}

          {slaRecord && (
            <div className="pt-3 border-t border-white/75 space-y-3">
              <div className="liquid-subcard p-3.5 space-y-2 text-xs font-mono-num">
                <div className="flex items-center justify-between">
                  <span className="text-[#64748B]">On-Chain Status</span>
                  <span
                    className={
                      slaRecord.onChainStatus === 'BREACHED'
                        ? 'jelly-badge-rose px-2.5 py-0.5 rounded-full font-semibold text-[11px]'
                        : 'jelly-badge-mint px-2.5 py-0.5 rounded-full font-semibold text-[11px]'
                    }
                  >
                    {slaRecord.onChainStatus}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-white/70">
                  <span className="text-[#64748B]">SLA Deadline</span>
                  <span className="font-semibold text-[#0F172A]">
                    {slaRecord.onChainStatus === 'BREACHED'
                      ? 'Breach Recorded'
                      : secondsLeft > 0
                        ? `${secondsLeft}s remaining`
                        : 'Expired · Ready for Breach'}
                  </span>
                </div>

                {slaRecord.registerTxHash && (
                  <a
                    href={`https://testnet.bscscan.com/tx/${slaRecord.registerTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between pt-2 border-t border-white/70 text-[#1D4ED8] hover:underline"
                  >
                    <span>Register Tx · {slaRecord.registerTxHash.slice(0, 14)}…</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

                {slaRecord.breachTxHash && (
                  <a
                    href={`https://testnet.bscscan.com/tx/${slaRecord.breachTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between pt-2 border-t border-white/70 text-[#DC2626] hover:underline"
                  >
                    <span>Breach Tx · {slaRecord.breachTxHash.slice(0, 14)}…</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <JellyButton
                variant="glass"
                onClick={onTriggerBreach}
                disabled={breachLoading || secondsLeft > 0}
                className="w-full !py-2.5"
                style={{
                  color: secondsLeft === 0 ? '#DC2626' : undefined,
                  borderColor: secondsLeft === 0 ? 'rgba(220, 38, 38, 0.35)' : undefined,
                }}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {breachLoading
                  ? 'Recording On-Chain Breach + Fresh TDX Root…'
                  : secondsLeft > 0
                    ? `Wait ${secondsLeft}s for On-Chain SLA Deadline`
                    : 'Trigger SLA Breach (Replay Dec-2026 t/42926)'}
              </JellyButton>

              {disputeBundle && localBundleCheck && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.94, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={JELLY_POP}
                  className="jelly-badge-mint rounded-[20px] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold inline-flex items-center gap-1.5 text-[#0B746A]">
                      <ShieldCheck className="w-4 h-4" />
                      Dispute Evidence Verified
                    </span>
                    <span className="font-mono-num text-[11px] text-[#0B746A]">
                      commit={String(localBundleCheck.commitmentMatches)} · id=
                      {String(localBundleCheck.recordIdMatches)}
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-[#334155]">
                    Share privately with NEAR arbitration — proves quote signature, TDX witness root (
                    <code className="font-mono-num">{disputeBundle.tdxWitnessAtCommit.treeSize}</code> leaves), and BSC
                    Testnet breach timestamp with zero public forum exposure.
                  </p>
                  <JellyButton variant="primary" onClick={onDownloadDispute} className="w-full !py-2.5">
                    <Download className="w-3.5 h-3.5" />
                    Download Dispute Evidence Bundle (.json)
                  </JellyButton>
                </motion.div>
              )}
            </div>
          )}
        </div>
      </LiquidCard>
    </div>
  );
}
