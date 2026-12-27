import { useCallback, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Download,
  ExternalLink,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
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

export interface SplitProofPlateProps {
  side: 'BUY' | 'SELL';
  quantityBnb: string;
  limitPriceUsdt: string;
  slaWindowSec: number;
  secondsLeft?: number;
  slaRecord?: SlaRecordView | null;
  tdxTreeSize?: number | null;
  layoutId?: string;
  initialSplitPct?: number;
  badgeText?: string;
  hintText?: string;
  holidayMode?: boolean;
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
  { id: 'split', label: 'Split' },
  { id: 'private', label: 'Preimage' },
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
  const size = 90;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const clampedTotal = Math.max(1, totalSec);
  const ratio =
    state === 'preview'
      ? 1
      : state === 'breached'
        ? 0
        : Math.min(1, Math.max(0, secondsLeft / clampedTotal));
  const dashOffset = circumference * (1 - ratio);

  const arcColor =
    state === 'breached' || state === 'expired'
      ? '#FB7185'
      : state === 'active'
        ? '#38BDF8'
        : 'rgba(147, 197, 253, 0.58)';

  const ticks = useMemo(() => {
    return Array.from({ length: 60 }, (_, i) => {
      const angle = (i * 6 - 90) * (Math.PI / 180);
      const isMajor = i % 5 === 0;
      const rInner = isMajor ? 36.5 : 38.5;
      const rOuter = 41.5;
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
        <circle cx={cx} cy={cy} r={43} fill="rgba(8, 13, 28, 0.72)" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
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
            <span className="font-mono-num text-[11px] font-semibold tracking-tight text-[#FB7185]">BREACH</span>
            <span className="font-mono-num text-[7.5px] uppercase tracking-[0.12em] mt-0.5 text-[#94A3B8]">
              NOTARIZED
            </span>
          </>
        ) : state === 'expired' ? (
          <>
            <span className="font-mono-num text-[14px] font-semibold text-[#FB7185]">0s</span>
            <span className="font-mono-num text-[7.5px] uppercase tracking-[0.12em] mt-0.5 text-[#FB7185]">EXPIRED</span>
          </>
        ) : (
          <>
            <div className="text-[15px] font-semibold leading-none text-white">
              <RollingNumber value={state === 'preview' ? `${totalSec}s` : `${secondsLeft}s`} />
            </div>
            <span className="font-mono-num text-[7.5px] uppercase tracking-[0.14em] mt-1 text-[#94A3B8]">
              {state === 'preview' ? 'SLA' : 'LEFT'}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Reusable Sculptural Focal Artifact:
 * Interactive Dark Obsidian Liquid Glass X-Ray plate comparing Public BscScan bytes32
 * exposure (left) against Wallet-Salt Private Preimage (right).
 */
export function SplitProofPlate({
  side,
  quantityBnb,
  limitPriceUsdt,
  slaWindowSec,
  secondsLeft = 0,
  slaRecord = null,
  tdxTreeSize = null,
  layoutId = 'xrayPresetBubble',
  initialSplitPct = 50,
  badgeText = 'BSC Testnet 97',
  hintText = 'Drag blade to compare public hash vs. private slip',
  holidayMode = false,
}: SplitProofPlateProps) {
  const [splitPct, setSplitPct] = useState(initialSplitPct);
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
    <div className="space-y-2.5">
      {/* Top Preset Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-[#0F172A]">Split-Proof Receipt</span>
          <span className="jelly-badge-accent px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-medium">
            {badgeText}
          </span>
        </div>

        <LiquidTabBar
          tabs={PRESET_TABS}
          activeId={activePreset}
          onChange={handlePresetChange}
          layoutId={layoutId}
        />
      </div>

      {/* Sculptural Dark Obsidian Liquid Glass Plate */}
      <div className="relative py-2 select-none">
        <div
          ref={cardRef}
          className="obsidian-liquid-glass relative w-full overflow-hidden"
          style={{ minHeight: 304 }}
        >
          {/* Subtle Engraved Filigree (Nordic 8-Point Winter Star in Holiday Mode) */}
          <svg
            aria-hidden="true"
            className={`pointer-events-none absolute top-0 right-0 w-44 h-44 z-0 ${
              holidayMode ? 'opacity-[0.13]' : 'opacity-[0.08]'
            }`}
            viewBox="0 0 200 200"
            fill="none"
          >
            {holidayMode ? (
              <>
                <circle cx="100" cy="100" r="64" stroke="#7DD3FC" strokeWidth="0.7" strokeDasharray="3 4" />
                <circle cx="100" cy="100" r="36" stroke="#E0F2FE" strokeWidth="0.6" />
                {[0, 45, 90, 135].map((deg) => (
                  <g key={deg} transform={`rotate(${deg} 100 100)`}>
                    <line x1="100" y1="22" x2="100" y2="178" stroke="#7DD3FC" strokeWidth="0.85" />
                    <path d="M92 38 L100 28 L108 38" stroke="#E0F2FE" strokeWidth="0.8" fill="none" />
                    <path d="M92 162 L100 172 L108 162" stroke="#E0F2FE" strokeWidth="0.8" fill="none" />
                  </g>
                ))}
                <path
                  d="M100 58 L108 92 L142 100 L108 108 L100 142 L92 108 L58 100 L92 92 Z"
                  fill="rgba(125,211,252,0.18)"
                  stroke="#E0F2FE"
                  strokeWidth="0.85"
                />
              </>
            ) : (
              <>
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
              </>
            )}
          </svg>

          {/* BASE LAYER (RIGHT OF CRYSTAL BLADE): PRIVATE WALLET SALT PREIMAGE */}
          <div className="relative z-10 flex flex-col justify-between p-4 sm:p-6 min-h-[304px] sm:min-h-[322px]">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
              <span className="font-mono-num text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.12em] text-[#7DD3FC] truncate">
                {slaRecord ? `Preimage · ${slaRecord.onChainStatus}` : 'Your Wallet View'}
              </span>
              <span className="font-mono-num text-[9.5px] sm:text-[10px] text-[#94A3B8] shrink-0">
                {tdxTreeSize ? `TDX #${tdxTreeSize.toLocaleString()}` : 'Deterministic Salt'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-6 items-center my-auto py-4">
              {/* Left Detail Column (revealed when dragging blade < 45%) */}
              <div className="space-y-2 pr-1 sm:pr-2">
                <div className="font-mono-num text-[9.5px] sm:text-[10px] uppercase tracking-[0.12em] text-[#7DD3FC]">
                  Cache-Safe Recovery
                </div>
                <div className="font-mono-num text-[10px] sm:text-[11px] leading-relaxed text-[#CBD5E1]">
                  <div>Wallet signature re-derives salt anytime</div>
                  <div className="mt-1 truncate text-[#94A3B8]">
                    digest: {(slaRecord?.orderDigest ?? activeCommitment).slice(0, 14)}…
                  </div>
                  <div className="truncate text-[#94A3B8]">
                    salt: {slaRecord ? `${slaRecord.traderSalt.slice(0, 14)}…` : 'EIP-712 derived'}
                  </div>
                </div>
              </div>

              {/* Right Primary Decrypted Ticket */}
              <div className="pl-2 sm:pl-3 space-y-3">
                <div className="font-mono-num text-[16px] sm:text-[22px] font-semibold tracking-tight leading-snug text-white">
                  <div>{side}</div>
                  <div>
                    <RollingNumber value={formattedQty} /> BNB
                  </div>
                  <div className="text-[14px] sm:text-[19px] text-[#E0F2FE]">
                    @ <RollingNumber value={formattedPrice} /> USDT
                  </div>
                </div>

                {/* Engraved Stamp + 60-Tick Radial SLA Dial */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div
                    className="px-2 sm:px-2.5 py-1.5 rounded-lg border font-mono-num text-[9px] sm:text-[10px] leading-tight shrink-0"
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
                            : 'READY'}
                    </div>
                  </div>

                  <div className="origin-right scale-[0.84] sm:scale-100">
                    <MechanicalChronometer
                      secondsLeft={secondsLeft}
                      totalSec={slaWindowSec}
                      state={chronoState}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2.5 border-t border-white/10 font-mono-num text-[9px] sm:text-[10px] text-[#94A3B8]">
              <span className="truncate">PRIVATE PREIMAGE · CLIENT-ONLY</span>
              <span className="shrink-0">{slaRecord?.orderRef ? slaRecord.orderRef.slice(0, 14) : 'BNB / USDT · GTC'}</span>
            </div>
          </div>

          {/* CLIPPED OVERLAY LAYER (LEFT OF CRYSTAL BLADE): 100% OPAQUE PUBLIC BSCSCAN VIEW */}
          <div
            className="absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-6 min-h-[304px] sm:min-h-[322px] pointer-events-none"
            style={{
              background: 'linear-gradient(155deg, #182340 0%, #0f172a 58%, #0b1120 100%)',
              clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
              transition: isDragging ? 'none' : 'clip-path 300ms cubic-bezier(0.19, 1, 0.22, 1)',
            }}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
              <span className="font-mono-num text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.12em] text-[#93C5FD] truncate">
                What BscScan Sees
              </span>
              <span className="font-mono-num text-[9.5px] sm:text-[10px] text-[#94A3B8] shrink-0">
                Public Chain
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-6 items-center my-auto py-4">
              <div className="pr-2 sm:pr-3 space-y-2.5">
                <div className="font-mono-num text-[15px] sm:text-[20px] leading-[1.35] tracking-tight text-[#CBD5E1]">
                  <div>Blinded Hash:</div>
                  <div className="text-white font-semibold">{activeCommitment.slice(0, 10)}…</div>
                  <div className="text-[#93C5FD]">0 bytes leaked</div>
                </div>

                <div className="font-mono-num text-[8.5px] sm:text-[9.5px] leading-relaxed break-all text-[#94A3B8]/70">
                  {activeCommitment}
                </div>
              </div>

              <div className="pl-2 sm:pl-3 space-y-1.5 font-mono-num text-[10px] sm:text-[11px] text-[#CBD5E1]">
                <div className="text-[9.5px] sm:text-[10px] uppercase tracking-[0.12em] text-[#93C5FD]">
                  On-Chain Fields
                </div>
                <div>
                  <span className="text-[#94A3B8]">recordId: </span>
                  <span className="text-white">{activeRecordId.slice(0, 12)}…</span>
                </div>
                <div>
                  <span className="text-[#94A3B8]">pair / side: </span>
                  <span className="text-[#34D399]">REDACTED</span>
                </div>
                <div>
                  <span className="text-[#94A3B8]">size / price: </span>
                  <span className="text-[#34D399]">REDACTED</span>
                </div>
                <div>
                  <span className="text-[#94A3B8]">slaWindow: </span>
                  <span className="text-white">{slaWindowSec}s locked</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2.5 border-t border-white/10 font-mono-num text-[9px] sm:text-[10px] text-[#94A3B8]">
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
            className="absolute inset-0 z-30 cursor-ew-resize touch-pan-y"
          />
        </div>

        {/* Protruding Luminous Crystal X-Ray Blade */}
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

      <div className="flex items-center justify-between text-[11px] px-1 text-[#64748B]">
        <span>{hintText}</span>
        <span className="font-mono-num shrink-0">{splitPct}% veil</span>
      </div>
    </div>
  );
}

/**
 * Trade Desk Split-Proof Panel:
 * Combines the Obsidian SplitProofPlate with a zero-essay, phase-driven Notary Action Bar.
 */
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
  const isBreached = slaRecord?.onChainStatus === 'BREACHED';
  const canAnchor = hasSigner && hasQuoteAndWitness && !anchorLoading;

  return (
    <div className="space-y-4">
      <SplitProofPlate
        side={side}
        quantityBnb={quantityBnb}
        limitPriceUsdt={limitPriceUsdt}
        slaWindowSec={slaWindowSec}
        secondsLeft={secondsLeft}
        slaRecord={slaRecord}
        tdxTreeSize={tdxTreeSize}
        layoutId="deskXrayPresetBubble"
      />

      {/* PHASE-DRIVEN NOTARY ACTION BAR (Zero Essays — 1 Next Action At Every Stage) */}
      <LiquidCard className="p-4 sm:p-5">
        <div className="space-y-3">
          {/* Phase 0 / 1: Not yet anchored */}
          {!slaRecord && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0F172A]">On-Chain SLA Notary</span>
                <span
                  className={`${hasQuoteAndWitness ? 'jelly-badge-mint' : 'jelly-btn-glass text-[#64748B]'} px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-medium`}
                >
                  {hasQuoteAndWitness ? 'Ready to anchor' : 'Step 2 · Fetch quote first'}
                </span>
              </div>

              <JellyButton
                variant={canAnchor ? 'dark' : 'glass'}
                onClick={onAnchor}
                disabled={!canAnchor}
                className="w-full !py-3 !text-[13.5px]"
              >
                <Lock className="w-3.5 h-3.5" />
                {anchorLoading
                  ? 'Anchoring Blinded Hash on BSC Testnet…'
                  : `Anchor Blinded SLA (${slaWindowSec}s)`}
              </JellyButton>
            </>
          )}

          {/* Phase 2: Anchored ACTIVE (Ticking or Expired) */}
          {slaRecord && !isBreached && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
                <div className="flex items-center gap-2">
                  <span className="jelly-badge-mint px-2.5 py-0.5 rounded-full font-semibold text-[11px]">
                    {slaRecord.onChainStatus}
                  </span>
                  <span className="font-semibold text-[#0F172A]">
                    {secondsLeft > 0 ? `${secondsLeft}s left` : 'Expired'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {slaRecord.registerTxHash && (
                    <a
                      href={`https://testnet.bscscan.com/tx/${slaRecord.registerTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] text-[#1D4ED8] hover:underline"
                    >
                      Register Tx
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <JellyButton
                    variant="glass"
                    onClick={onAnchor}
                    disabled={anchorLoading || !hasQuoteAndWitness}
                    className="!px-2.5 !py-1 !text-[11px]"
                    title="Re-anchor a fresh commitment"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Re-anchor
                  </JellyButton>
                </div>
              </div>

              <JellyButton
                variant={secondsLeft === 0 ? 'dark' : 'glass'}
                onClick={onTriggerBreach}
                disabled={breachLoading || secondsLeft > 0}
                className="w-full !py-3 !text-[13px]"
                style={
                  secondsLeft === 0
                    ? {
                        background: 'linear-gradient(145deg, #EF4444 0%, #DC2626 55%, #B91C1C 100%)',
                        borderColor: 'rgba(255,255,255,0.45)',
                      }
                    : undefined
                }
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {breachLoading
                  ? 'Recording Breach + Fresh TDX Root…'
                  : secondsLeft > 0
                    ? `Wait ${secondsLeft}s for SLA Deadline`
                    : 'Trigger Breach (Dec-2026 Replay)'}
              </JellyButton>
            </>
          )}

          {/* Phase 3: BREACHED + Verified Dispute Proof */}
          {slaRecord && isBreached && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={JELLY_POP}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
                <span className="jelly-badge-mint px-2.5 py-1 rounded-full font-semibold inline-flex items-center gap-1.5 text-[11.5px]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Dispute Proof Verified
                  {localBundleCheck ? ` · commit=${String(localBundleCheck.commitmentMatches)}` : ''}
                </span>

                <div className="flex items-center gap-2.5 text-[11.5px]">
                  {slaRecord.registerTxHash && (
                    <a
                      href={`https://testnet.bscscan.com/tx/${slaRecord.registerTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                    >
                      Register
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {slaRecord.breachTxHash && (
                    <a
                      href={`https://testnet.bscscan.com/tx/${slaRecord.breachTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#DC2626] hover:underline"
                    >
                      Breach Tx
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {disputeBundle && (
                  <JellyButton variant="primary" onClick={onDownloadDispute} className="flex-1 !py-3 !text-[13px]">
                    <Download className="w-3.5 h-3.5" />
                    Download Dispute Proof (.json)
                  </JellyButton>
                )}
                <JellyButton
                  variant="glass"
                  onClick={onAnchor}
                  disabled={anchorLoading || !hasQuoteAndWitness}
                  className="!px-3.5 !py-3 !text-xs"
                  title="Anchor a new blinded SLA commitment"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">New SLA</span>
                </JellyButton>
              </div>
            </motion.div>
          )}

          {anchorError && <div className="jelly-badge-rose rounded-[16px] px-3.5 py-2 text-xs">{anchorError}</div>}
        </div>
      </LiquidCard>
    </div>
  );
}
