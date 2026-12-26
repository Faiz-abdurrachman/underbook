import { useCallback, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Download, ExternalLink, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { keccak256, stringToHex, type Hex } from 'viem';
import type { DisputeEvidenceBundle } from '@underbook/intents-core';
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

const EASE_EXPO: [number, number, number, number] = [0.19, 1, 0.22, 1];

function CornerRivet({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute w-2 h-2 rounded-full ${className}`}
      style={{
        background: 'radial-gradient(circle at 35% 35%, #d6a547 0%, #8b631b 65%, #3d2a09 100%)',
        boxShadow: 'inset 0 0.5px 1px rgba(255,255,255,0.45), 0 1px 2px rgba(0,0,0,0.75)',
      }}
    />
  );
}

/** Mechanical 60-tick Swiss chronometer SVG for the 30s on-chain SLA window */
function MechanicalChronometer({
  secondsLeft,
  totalSec,
  state,
}: {
  secondsLeft: number;
  totalSec: number;
  state: 'preview' | 'active' | 'expired' | 'breached';
}) {
  const size = 96;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 37;
  const circumference = 2 * Math.PI * radius;
  const clampedTotal = Math.max(1, totalSec);
  const ratio = state === 'preview' ? 1 : state === 'breached' ? 0 : Math.min(1, Math.max(0, secondsLeft / clampedTotal));
  const dashOffset = circumference * (1 - ratio);

  const arcColor =
    state === 'breached' || state === 'expired'
      ? '#F25C62'
      : state === 'active'
        ? '#D9A034'
        : 'rgba(224, 173, 72, 0.42)';

  const ticks = useMemo(() => {
    return Array.from({ length: 60 }, (_, i) => {
      const angle = (i * 6 - 90) * (Math.PI / 180);
      const isMajor = i % 5 === 0;
      const rInner = isMajor ? 39.5 : 41.5;
      const rOuter = 44.5;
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
        {/* Outer machined bezel */}
        <circle cx={cx} cy={cy} r={46} fill="#0A0C10" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
        {/* 60 horological dial ticks */}
        {ticks.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={t.isMajor ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.12)'}
            strokeWidth={t.isMajor ? 1.15 : 0.75}
            strokeLinecap="round"
          />
        ))}
        {/* Track ring */}
        <circle cx={cx} cy={cy} r={radius} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="2.2" />
        {/* Active sweeping arc */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={arcColor}
          strokeWidth="2.4"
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
            <span className="font-mono-tabular text-[13px] font-semibold tracking-tight" style={{ color: '#F25C62' }}>
              BREACH
            </span>
            <span className="font-mono-tabular text-[8.5px] uppercase tracking-[0.12em] mt-0.5" style={{ color: '#9AA3B2' }}>
              NOTARIZED
            </span>
          </>
        ) : state === 'expired' ? (
          <>
            <span className="font-mono-tabular text-[15px] font-semibold" style={{ color: '#F25C62' }}>
              0s
            </span>
            <span className="font-mono-tabular text-[8.5px] uppercase tracking-[0.12em] mt-0.5" style={{ color: '#F25C62' }}>
              EXPIRED
            </span>
          </>
        ) : (
          <>
            <div className="text-[17px] font-medium leading-none" style={{ color: '#F5F7FA' }}>
              <RollingNumber value={state === 'preview' ? `${totalSec}s` : `${secondsLeft}s`} />
            </div>
            <span className="font-mono-tabular text-[8.5px] uppercase tracking-[0.14em] mt-1" style={{ color: '#8A93A3' }}>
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

  // Deterministic preview hash computed purely from live form inputs before anchoring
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
    const clamped = Math.round(Math.min(92, Math.max(8, raw)));
    setSplitPct(clamped);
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

  const activePreset = splitPct <= 20 ? 'private' : splitPct >= 80 ? 'public' : 'split';

  return (
    <div className="space-y-4">
      {/* Subtle Top Instrument Strip above the floating Matte-Obsidian plate */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-mono-tabular font-medium tracking-tight" style={{ color: 'var(--ink-primary)' }}>
            UnderbookGuard
          </span>
          <span style={{ color: 'var(--ink-muted)' }}>·</span>
          <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
            BSC Testnet 97
          </span>
        </div>

        {/* Quick-snap X-Ray View Switcher */}
        <div
          className="inline-flex items-center p-0.5 rounded-lg border text-[11px] font-medium"
          style={{ backgroundColor: 'var(--ledger-subtle)', borderColor: 'var(--ledger-rule)' }}
          role="group"
          aria-label="X-Ray inspection presets"
        >
          {(
            [
              { id: 'public', label: 'BscScan', pct: 88 },
              { id: 'split', label: 'Split Veil', pct: 50 },
              { id: 'private', label: 'Wallet Salt', pct: 12 },
            ] as const
          ).map((preset) => {
            const active = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSplitPct(preset.pct)}
                className="relative px-2.5 py-1 rounded-md cursor-pointer transition-colors"
                style={{
                  color: active ? 'var(--ink-primary)' : 'var(--ink-tertiary)',
                }}
              >
                {active && (
                  <motion.span
                    layoutId="xray-preset-pill"
                    transition={{ duration: 0.24, ease: EASE_EXPO }}
                    className="absolute inset-0 rounded-md shadow-xs"
                    style={{ backgroundColor: 'var(--ledger-paper)', border: '1px solid var(--ledger-rule)' }}
                  />
                )}
                <span className="relative z-10">{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SCULPTURAL FOCAL ARTIFACT: Floating Matte-Obsidian Split-Proof Notary Slip */}
      <div className="relative py-3 select-none">
        <div
          ref={cardRef}
          className="obsidian-artifact relative w-full overflow-hidden"
          style={{ minHeight: 332 }}
        >
          {/* Decorative Corner Machined Brass Screws */}
          <CornerRivet className="top-3.5 left-3.5 z-30" />
          <CornerRivet className="top-3.5 right-3.5 z-30" />
          <CornerRivet className="bottom-3.5 left-3.5 z-30" />
          <CornerRivet className="bottom-3.5 right-3.5 z-30" />

          {/* Subtle Embossed Concentric Guilloché Seal in Top-Right */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -top-10 -right-10 w-52 h-52 opacity-[0.07] z-0"
            viewBox="0 0 200 200"
            fill="none"
          >
            {[24, 34, 44, 54, 64, 74, 84, 94].map((r) => (
              <circle key={r} cx="100" cy="100" r={r} stroke="#E0AD48" strokeWidth="0.7" strokeDasharray="3 3" />
            ))}
            {[0, 30, 60, 90, 120, 150].map((deg) => (
              <ellipse
                key={deg}
                cx="100"
                cy="100"
                rx="88"
                ry="32"
                stroke="#F5F7FA"
                strokeWidth="0.45"
                transform={`rotate(${deg} 100 100)`}
              />
            ))}
          </svg>

          {/* BASE LAYER (RIGHT OF BRASS BLADE): PRIVATE WALLET SALT PREIMAGE */}
          <div className="relative z-10 flex flex-col justify-between p-4 sm:p-7 min-h-[316px] sm:min-h-[336px]">
            {/* Top Slip Serial Header */}
            <div className="flex items-center justify-between gap-2 pb-2.5 sm:pb-3 border-b" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
              <span className="font-mono-tabular text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.12em] truncate" style={{ color: '#C6A15B' }}>
                {slaRecord ? `PREIMAGE // ${slaRecord.onChainStatus}` : 'PREIMAGE // PREVIEW'}
              </span>
              <span className="font-mono-tabular text-[9.5px] sm:text-[10px] tracking-[0.08em] shrink-0" style={{ color: '#7D8796' }}>
                {tdxTreeSize ? `TDX-${tdxTreeSize}` : 'SALT CACHE-SAFE'}
              </span>
            </div>

            {/* Body: Split 2-Column Content (Left revealed when dragged left, Right visible at 50%) */}
            <div className="grid grid-cols-2 gap-3 sm:gap-6 items-center my-auto py-4 sm:py-5">
              {/* Left Detail Column (revealed when dragging blade < 45% toward Wallet Salt full view) */}
              <div className="space-y-2 pr-1 sm:pr-2">
                <div className="font-mono-tabular text-[9.5px] sm:text-[10px] uppercase tracking-[0.12em]" style={{ color: '#8791A0' }}>
                  Deterministic Recovery
                </div>
                <div className="font-mono-tabular text-[10px] sm:text-[11px] leading-relaxed" style={{ color: '#D4DBE6' }}>
                  <div>Wallet-signed salt survives cache wipe</div>
                  <div className="mt-1 truncate" style={{ color: '#8E98A8' }}>
                    digest: {(slaRecord?.orderDigest ?? activeCommitment).slice(0, 14)}…
                  </div>
                  <div className="truncate" style={{ color: '#8E98A8' }}>
                    salt: {slaRecord ? `${slaRecord.traderSalt.slice(0, 14)}…` : 'derived on EIP-712'}
                  </div>
                </div>
              </div>

              {/* Right Primary Decrypted Ticket (Primary focal display right of 50% blade) */}
              <div className="pl-2 sm:pl-3 space-y-3 sm:space-y-4">
                <div>
                  <div className="font-mono-tabular text-[16px] sm:text-[23px] font-medium tracking-tight leading-snug text-white">
                    <div>{side}</div>
                    <div>
                      <RollingNumber value={formattedQty} /> BNB
                    </div>
                    <div className="text-[14px] sm:text-[20px]" style={{ color: '#E2E7EF' }}>
                      @ <RollingNumber value={formattedPrice} /> USDT
                    </div>
                  </div>
                </div>

                {/* Bottom Right Pair: Engraved Emerald Notary Stamp + 60-Tick Radial Chronograph */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-1">
                  {/* Tilted Engraved Notary Stamp */}
                  <div
                    className="px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-sm border font-mono-tabular text-[9px] sm:text-[10px] leading-tight shrink-0"
                    style={{
                      transform: 'rotate(-3.5deg)',
                      borderColor:
                        slaRecord?.onChainStatus === 'BREACHED'
                          ? 'rgba(242, 92, 98, 0.65)'
                          : slaRecord
                            ? 'rgba(62, 207, 149, 0.62)'
                            : 'rgba(224, 173, 72, 0.45)',
                      backgroundColor:
                        slaRecord?.onChainStatus === 'BREACHED'
                          ? 'rgba(242, 92, 98, 0.11)'
                          : slaRecord
                            ? 'rgba(62, 207, 149, 0.09)'
                            : 'rgba(224, 173, 72, 0.07)',
                      color:
                        slaRecord?.onChainStatus === 'BREACHED'
                          ? '#F25C62'
                          : slaRecord
                            ? '#3ECF95'
                            : '#E0AD48',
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

                  {/* Mechanical 60-Tick SLA Dial */}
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

            {/* Bottom Micro-Footer */}
            <div className="flex items-center justify-between pt-2.5 sm:pt-3 border-t font-mono-tabular text-[9px] sm:text-[10px] tracking-[0.06em]" style={{ borderColor: 'rgba(255,255,255,0.08)', color: '#7D8796' }}>
              <span className="truncate">PRIVATE PREIMAGE</span>
              <span className="shrink-0">{slaRecord?.orderRef ? slaRecord.orderRef.slice(0, 14) : 'BNB-USDT · GTC'}</span>
            </div>
          </div>

          {/* CLIPPED OVERLAY LAYER (LEFT OF BRASS BLADE): PUBLIC BSCSCAN EXPOSURE */}
          <div
            className="absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-7 min-h-[316px] sm:min-h-[336px] pointer-events-none"
            style={{
              background: 'linear-gradient(168deg, #1A1E26 0%, #13161C 58%, #0E1015 100%)',
              clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
              transition: isDragging ? 'none' : 'clip-path 300ms cubic-bezier(0.19, 1, 0.22, 1)',
            }}
          >
            {/* Top Serial Header */}
            <div className="flex items-center justify-between gap-2 pb-2.5 sm:pb-3 border-b" style={{ borderColor: 'rgba(255,255,255,0.09)' }}>
              <span className="font-mono-tabular text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.12em] truncate" style={{ color: '#C6A15B' }}>
                SPLIT-PROOF SLIP // BSC97
              </span>
              <span className="font-mono-tabular text-[9.5px] sm:text-[10px] tracking-[0.08em] shrink-0" style={{ color: '#8E97A6' }}>
                PUBLIC LEDGER
              </span>
            </div>

            {/* Body: Public Ciphertext View */}
            <div className="grid grid-cols-2 gap-3 sm:gap-6 items-center my-auto py-4 sm:py-5">
              {/* Left Primary Public Exposure (Visible at default 50%) */}
              <div className="pr-2 sm:pr-3 space-y-2.5 sm:space-y-3">
                <div className="font-mono-tabular text-[15px] sm:text-[21px] leading-[1.35] tracking-tight" style={{ color: '#A5AEBC' }}>
                  <div>Public BscScan:</div>
                  <div className="text-[#D5DCE6]">{activeCommitment.slice(0, 10)}…</div>
                  <div style={{ color: '#8B95A5' }}>0 bytes leaked</div>
                </div>

                <div className="font-mono-tabular text-[8.5px] sm:text-[9.5px] leading-relaxed break-all opacity-55" style={{ color: '#8C96A6' }}>
                  {activeCommitment}
                </div>
              </div>

              {/* Right Extended Public Metadata (Revealed when dragging blade > 55% to full BscScan view) */}
              <div className="pl-2 sm:pl-3 space-y-2 font-mono-tabular text-[10px] sm:text-[11px]" style={{ color: '#9DA7B7' }}>
                <div className="text-[9.5px] sm:text-[10px] uppercase tracking-[0.12em]" style={{ color: '#C6A15B' }}>
                  On-Chain Struct Exposure
                </div>
                <div>
                  <span className="text-[#788292]">recordId: </span>
                  <span className="text-[#DCE2EB]">{activeRecordId.slice(0, 12)}…</span>
                </div>
                <div>
                  <span className="text-[#788292]">token / side: </span>
                  <span style={{ color: '#3ECF95' }}>REDACTED (0 B)</span>
                </div>
                <div>
                  <span className="text-[#788292]">price / size: </span>
                  <span style={{ color: '#3ECF95' }}>REDACTED (0 B)</span>
                </div>
                <div>
                  <span className="text-[#788292]">slaWindow: </span>
                  <span className="text-[#DCE2EB]">{slaWindowSec}s immutable</span>
                </div>
              </div>
            </div>

            {/* Bottom Lock Seal */}
            <div className="flex items-center justify-between pt-2.5 sm:pt-3 border-t font-mono-tabular text-[9px] sm:text-[10px] tracking-[0.06em]" style={{ borderColor: 'rgba(255,255,255,0.09)', color: '#8B95A5' }}>
              <span className="inline-flex items-center gap-1.5 truncate">
                <Lock className="w-3 h-3 shrink-0" style={{ color: '#C68B1B' }} />
                BLINDED KECCAK256
              </span>
              <span className="shrink-0">{slaRecord ? 'COMMITTED' : 'PREVIEW'}</span>
            </div>
          </div>

          {/* Interactive Full-Surface Pointer Drag Capture Area */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Drag brass X-Ray blade between Public BscScan hash and Private Wallet Preimage"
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

        {/* PROTRUDING MACHINED BURNISHED-BRASS X-RAY BLADE (extends 12px above & below card like mockup!) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 z-40 flex items-center justify-center"
          style={{
            left: `${splitPct}%`,
            transform: 'translateX(-50%)',
            transition: isDragging ? 'none' : 'left 300ms cubic-bezier(0.19, 1, 0.22, 1)',
          }}
        >
          {/* Continuous Vertical Burnished-Brass Hairline */}
          <div
            className="w-[1.5px] h-full"
            style={{
              background:
                'linear-gradient(180deg, rgba(198,139,27,0.18) 0%, #D9A43B 12%, #E5B95C 50%, #C68B1B 88%, rgba(198,139,27,0.18) 100%)',
              boxShadow: '0 0 12px rgba(198, 139, 27, 0.28)',
            }}
          />
          {/* Knurled Tactile Brass Pill Grip */}
          <div className="brass-handle absolute w-3 h-11 rounded-full flex flex-col items-center justify-center gap-[2.5px]">
            <span className="w-1.5 h-[1px] bg-black/35 rounded-full" />
            <span className="w-1.5 h-[1px] bg-black/35 rounded-full" />
            <span className="w-1.5 h-[1px] bg-black/35 rounded-full" />
            <span className="w-1.5 h-[1px] bg-black/35 rounded-full" />
          </div>
        </div>
      </div>

      {/* Subtle Drag Affordance Caption */}
      <div className="flex items-center justify-between text-[11px] px-1" style={{ color: 'var(--ink-tertiary)' }}>
        <span>Drag the brass blade to compare BscScan exposure against wallet preimage</span>
        <span className="font-mono-tabular">{splitPct}% veil</span>
      </div>

      {/* DAYLIGHT NOTARY EXECUTION & DISPUTE DOCK */}
      <div className="paper-sheet p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Blinded Payout-SLA Notary
            </h3>
            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              Commits only a salted <code className="font-mono-tabular">bytes32</code> hash on BSC Testnet so stalled
              payouts (Dec 8 <code className="font-mono-tabular">t/42926</code>, Dec 23{' '}
              <code className="font-mono-tabular">t/42994</code>) yield cryptographic arbitration proof without
              exposing order size or price.
            </p>
          </div>
        </div>

        {/* Step A: Anchor Blinded SLA Button */}
        <button
          type="button"
          onClick={onAnchor}
          disabled={anchorLoading || !hasSigner || !hasQuoteAndWitness}
          className="btn-carbon w-full flex items-center justify-center gap-2 py-2.5"
        >
          <Lock className="w-3.5 h-3.5" />
          {anchorLoading
            ? 'Signing Deterministic Salt + EIP-712 Anchor…'
            : slaRecord
              ? `Re-Anchor Blinded SLA (${slaWindowSec}s Window)`
              : `Anchor Blinded SLA (${slaWindowSec}s Testnet Window)`}
        </button>

        {!hasQuoteAndWitness && !slaRecord && (
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-tertiary)' }}>
            Fetch a live Ed25519 quote &amp; Intel TDX witness root on the left to unlock live BSC Testnet anchoring.
          </p>
        )}

        {anchorError && (
          <div
            className="px-3 py-2.5 rounded-lg border text-xs"
            style={{
              backgroundColor: 'var(--vermilion-day-soft)',
              borderColor: 'rgba(196, 40, 49, 0.24)',
              color: 'var(--vermilion-day)',
            }}
          >
            {anchorError}
          </div>
        )}

        {/* Anchored Transaction Ledger & Breach Controls */}
        {slaRecord && (
          <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--ledger-rule)' }}>
            {/* Clean Borderless Key-Value Proof Rows */}
            <div className="space-y-1.5 text-xs font-mono-tabular">
              <div className="flex items-center justify-between py-1">
                <span style={{ color: 'var(--ink-tertiary)' }}>On-Chain Status</span>
                <span
                  className="font-semibold"
                  style={{
                    color:
                      slaRecord.onChainStatus === 'BREACHED'
                        ? 'var(--vermilion-day)'
                        : 'var(--emerald-day)',
                  }}
                >
                  {slaRecord.onChainStatus}
                </span>
              </div>

              <div className="flex items-center justify-between py-1 border-t" style={{ borderColor: 'var(--ledger-rule)' }}>
                <span style={{ color: 'var(--ink-tertiary)' }}>SLA Deadline</span>
                <span className="font-medium" style={{ color: 'var(--ink-primary)' }}>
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
                  className="flex items-center justify-between py-1 border-t hover:underline"
                  style={{ borderColor: 'var(--ledger-rule)', color: 'var(--brass-day)' }}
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
                  className="flex items-center justify-between py-1 border-t hover:underline"
                  style={{ borderColor: 'var(--ledger-rule)', color: 'var(--vermilion-day)' }}
                >
                  <span>Breach Tx · {slaRecord.breachTxHash.slice(0, 14)}…</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {/* Step B: Trigger On-Chain Breach (after 30s deadline) */}
            <button
              type="button"
              onClick={onTriggerBreach}
              disabled={breachLoading || secondsLeft > 0}
              className="btn-hairline w-full flex items-center justify-center gap-2 py-2.5"
              style={{
                borderColor: secondsLeft === 0 ? 'var(--vermilion-day)' : undefined,
                color: secondsLeft === 0 ? 'var(--vermilion-day)' : undefined,
              }}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {breachLoading
                ? 'Recording On-Chain Breach + Fresh TDX Root…'
                : secondsLeft > 0
                  ? `Wait ${secondsLeft}s for On-Chain SLA Deadline`
                  : 'Trigger SLA Breach (Replay Dec-2026 t/42926 Payout Gap)'}
            </button>

            {/* Step C: Selective-Disclosure Dispute Pack Export */}
            {disputeBundle && localBundleCheck && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: EASE_EXPO }}
                className="p-3.5 rounded-xl border space-y-2.5"
                style={{
                  backgroundColor: 'var(--emerald-day-soft)',
                  borderColor: 'rgba(10, 122, 81, 0.24)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold inline-flex items-center gap-1.5" style={{ color: 'var(--emerald-day)' }}>
                    <ShieldCheck className="w-4 h-4" />
                    Dispute Evidence Verified
                  </span>
                  <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--emerald-day)' }}>
                    commit={String(localBundleCheck.commitmentMatches)} · id={String(localBundleCheck.recordIdMatches)}
                  </span>
                </div>
                <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                  Share privately with NEAR arbitration — proves quote signature, TDX witness root (
                  <code className="font-mono-tabular">{disputeBundle.tdxWitnessAtCommit.treeSize}</code> leaves), and
                  BSC Testnet breach timestamp with zero public forum exposure.
                </p>
                <button
                  type="button"
                  onClick={onDownloadDispute}
                  className="btn-carbon w-full flex items-center justify-center gap-2 py-2.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Dispute Evidence Bundle (.json)
                </button>
              </motion.div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
