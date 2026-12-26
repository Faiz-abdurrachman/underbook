import { motion } from 'motion/react';
import type { TunnelTelemetry } from '@underbook/privacy-transport';

export interface CircuitFlowChip {
  id: string;
  shortLabel: string;
  mixMs: number | null;
  status: 'idle' | 'ok' | 'err';
}

interface SphinxDarkroomCircuitProps {
  tunnel: TunnelTelemetry;
  exitIp: string | null;
  ipRunning: boolean;
  benchRunning: boolean;
  bypassPulseId: number;
  blockedCount: number;
  flows: CircuitFlowChip[];
}

const EASE_EXPO: [number, number, number, number] = [0.19, 1, 0.22, 1];

export function SphinxDarkroomCircuit({
  tunnel,
  exitIp,
  ipRunning,
  benchRunning,
  bypassPulseId,
  blockedCount,
  flows,
}: SphinxDarkroomCircuitProps) {
  const isReady = tunnel.status === 'ready';
  const isActiveTraffic = ipRunning || benchRunning;
  const activeExit = exitIp || tunnel.exitIp || (isReady ? 'EU IPR Ready' : 'Booting…');

  return (
    <div className="obsidian-liquid-glass relative overflow-hidden p-5 sm:p-6">
      <div className="relative z-10">
        {/* Top Instrument Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b border-white/10 font-mono-num text-[11px]">
          <div className="flex items-center gap-2">
            <span className="uppercase tracking-[0.12em] text-[#7DD3FC] font-medium">
              3-Hop Sphinx Darkroom · mix-fetch v3.1.2
            </span>
          </div>
          <div className="flex items-center gap-3 text-[#94A3B8]">
            <span>
              IPR Exit:{' '}
              <strong style={{ color: isReady ? '#34D399' : '#7DD3FC' }}>{activeExit}</strong>
            </span>
            <span className="hidden sm:inline opacity-35">|</span>
            <span className="hidden sm:inline">
              Leak Guard:{' '}
              <strong className="text-[#34D399]">FAIL_CLOSED ({blockedCount} blocked)</strong>
            </span>
          </div>
        </div>

        {/* Responsive Precision Architectural Schematic SVG */}
        <div className="w-full overflow-x-auto">
          <svg
            viewBox="0 0 960 228"
            className="w-full min-w-[680px] h-auto block overflow-visible"
            role="img"
            aria-label="Live Nym 3-hop Sphinx mixnet topology and Fail-Closed clearnet bulkhead diagram"
          >
            <defs>
              <linearGradient id="sphinxWire" gradientUnits="userSpaceOnUse" x1="156" y1="158" x2="758" y2="158">
                <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.9" />
                <stop offset="50%" stopColor="#2DD4BF" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.95" />
              </linearGradient>
              <filter id="softSignalGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Subtle divider between Quarantine Rail and Active Sphinx Tunnel */}
            <line x1="20" y1="88" x2="940" y2="88" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 5" />

            {/* ==================== UPPER RAIL: FORBIDDEN DIRECT CLEARNET ==================== */}
            <text
              x="24"
              y="22"
              fill="#94A3B8"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="1"
            >
              CLEARNET QUARANTINE LANE · 6 APP HOSTS OMITTED FROM CSP
            </text>

            {/* Browser Page JS Source Node */}
            <rect
              x="24"
              y="34"
              width="136"
              height="38"
              rx="10"
              fill="rgba(255,255,255,0.06)"
              stroke="rgba(255,255,255,0.16)"
            />
            <text x="92" y="50" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
              Browser Page JS
            </text>
            <text x="92" y="64" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              window.fetch()
            </text>

            {/* Clearnet wire approaching Bulkhead */}
            <line
              x1="160"
              y1="53"
              x2="452"
              y2="53"
              stroke={bypassPulseId > 0 ? 'rgba(251, 113, 133, 0.7)' : 'rgba(255, 255, 255, 0.16)'}
              strokeWidth="1.6"
              strokeDasharray="4 4"
            />

            {/* Blocked dead wire beyond Bulkhead */}
            <line x1="590" y1="53" x2="770" y2="53" stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" strokeDasharray="2 6" />
            <text x="680" y="47" textAnchor="middle" fill="#64748B" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              0 BYTES SENT
            </text>

            {/* Target Clearnet Host (Unreachable) */}
            <rect
              x="772"
              y="34"
              width="164"
              height="38"
              rx="10"
              fill="rgba(255,255,255,0.03)"
              stroke="rgba(255,255,255,0.1)"
              strokeDasharray="3 3"
            />
            <text x="854" y="50" textAnchor="middle" fill="#64748B" fontSize="10.2" fontFamily="JetBrains Mono, monospace">
              1click.chaindefuser
            </text>
            <text x="854" y="64" textAnchor="middle" fill="#475569" fontSize="9.2" fontFamily="JetBrains Mono, monospace">
              DIRECT UNREACHABLE
            </text>

            {/* FAIL_CLOSED DOUBLE-WALLED BULKHEAD */}
            <rect
              x="456"
              y="28"
              width="130"
              height="48"
              rx="10"
              fill={bypassPulseId > 0 ? 'rgba(251, 113, 133, 0.16)' : 'rgba(56, 189, 248, 0.1)'}
              stroke={bypassPulseId > 0 ? '#FB7185' : '#38BDF8'}
              strokeWidth="1.5"
            />
            <line
              x1="464"
              y1="33"
              x2="464"
              y2="71"
              stroke={bypassPulseId > 0 ? '#FB7185' : '#38BDF8'}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <text
              x="525"
              y="48"
              textAnchor="middle"
              fill={bypassPulseId > 0 ? '#FDA4AF' : '#7DD3FC'}
              fontSize="10.5"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="600"
            >
              FAIL_CLOSED
            </text>
            <text x="525" y="63" textAnchor="middle" fill="#CBD5E1" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              {bypassPulseId > 0 ? `DEFLECTED (#${blockedCount})` : 'CSP + JS GUARD'}
            </text>

            {/* Animated Vermilion Bypass Collision Packet + Deflection Ring */}
            {bypassPulseId > 0 && (
              <g key={`bypass-${bypassPulseId}`}>
                <motion.circle
                  cy={53}
                  r={5}
                  fill="#FB7185"
                  filter="url(#softSignalGlow)"
                  initial={{ cx: 168, opacity: 1 }}
                  animate={{ cx: [168, 452, 424], opacity: [1, 1, 0] }}
                  transition={{ duration: 0.72, times: [0, 0.72, 1], ease: EASE_EXPO }}
                />
                <motion.circle
                  cx={458}
                  cy={53}
                  fill="none"
                  stroke="#FB7185"
                  strokeWidth="2"
                  initial={{ r: 4, opacity: 0 }}
                  animate={{ r: [4, 24], opacity: [0, 0.9, 0] }}
                  transition={{ duration: 0.55, delay: 0.48, ease: EASE_EXPO }}
                />
              </g>
            )}

            {/* ==================== LOWER RAIL: 3-HOP NYM SPHINX MIXNET ==================== */}
            <text
              x="24"
              y="112"
              fill="#94A3B8"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="1"
            >
              ACTIVE 3-LAYER SPHINX ENCRYPTED TUNNEL · CLOSES NEAR TEE.MD L51 FRONT-1 IP LEAK
            </text>

            {/* Luminous Horizontal Tunnel Spine Wire (userSpaceOnUse gradient) */}
            <line
              x1="156"
              y1="158"
              x2="758"
              y2="158"
              stroke={isReady ? 'url(#sphinxWire)' : 'rgba(255,255,255,0.16)'}
              strokeWidth="2.2"
            />

            {/* Fan-out curves from EU IPR Exit to 4 Live Target Terminals */}
            {[122, 146, 170, 194].map((ty, idx) => {
              const chip = flows[idx];
              const isOk = chip?.status === 'ok';
              return (
                <path
                  key={ty}
                  d={`M 758 158 C 778 158, 774 ${ty}, 794 ${ty}`}
                  fill="none"
                  stroke={isOk ? 'rgba(52, 211, 153, 0.78)' : 'rgba(148, 163, 184, 0.25)'}
                  strokeWidth={isOk ? '1.8' : '1.2'}
                />
              );
            })}

            {/* Node 1: Browser Web Worker WASM */}
            <rect
              x="24"
              y="134"
              width="132"
              height="48"
              rx="12"
              fill="rgba(255,255,255,0.06)"
              stroke={isReady ? 'rgba(96, 165, 250, 0.55)' : 'rgba(255,255,255,0.16)'}
            />
            <text x="90" y="154" textAnchor="middle" fill="#F8FAFC" fontSize="11" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
              Web Worker
            </text>
            <text x="90" y="170" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              smolmix-wasm
            </text>

            {/* Node 2: Entry Gateway */}
            <rect
              x="192"
              y="138"
              width="92"
              height="40"
              rx="10"
              fill="rgba(255,255,255,0.06)"
              stroke="rgba(255,255,255,0.18)"
            />
            <text x="238" y="155" textAnchor="middle" fill="#F1F5F9" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
              Entry GW
            </text>
            <text x="238" y="169" textAnchor="middle" fill="#94A3B8" fontSize="9" fontFamily="JetBrains Mono, monospace">
              WSS TLS
            </text>

            {/* 3-Hop Sphinx Mix Enclosure */}
            <rect
              x="314"
              y="124"
              width="284"
              height="68"
              rx="15"
              fill="rgba(45, 212, 191, 0.06)"
              stroke={isReady ? 'rgba(45, 212, 191, 0.38)' : 'rgba(255,255,255,0.14)'}
              strokeDasharray="4 4"
            />
            <text x="456" y="137" textAnchor="middle" fill="#94A3B8" fontSize="8.8" fontFamily="JetBrains Mono, monospace" letterSpacing="1">
              3-HOP SPHINX PACKET MIXING
            </text>

            {[
              { label: 'Mix 1', sub: 'Layer 1', x: 328 },
              { label: 'Mix 2', sub: 'Layer 2', x: 420 },
              { label: 'Mix 3', sub: 'Layer 3', x: 512 },
            ].map((hop) => (
              <g key={hop.label}>
                <rect
                  x={hop.x}
                  y="144"
                  width="72"
                  height="38"
                  rx="10"
                  fill="rgba(10, 15, 30, 0.84)"
                  stroke={isReady ? 'rgba(52, 211, 153, 0.55)' : 'rgba(255,255,255,0.16)'}
                />
                <circle cx={hop.x + 12} cy={157} r="2.8" fill={isReady ? '#34D399' : '#38BDF8'} />
                <text x={hop.x + 41} y="160" textAnchor="middle" fill="#F8FAFC" fontSize="10.5" fontFamily="JetBrains Mono, monospace" fontWeight="600">
                  {hop.label}
                </text>
                <text x={hop.x + 36} y="174" textAnchor="middle" fill="#94A3B8" fontSize="8.5" fontFamily="JetBrains Mono, monospace">
                  {hop.sub}
                </text>
              </g>
            ))}

            {/* Node 6: EU IPR Exit Gateway */}
            <rect
              x="626"
              y="134"
              width="132"
              height="48"
              rx="12"
              fill="rgba(56, 189, 248, 0.09)"
              stroke={isReady ? 'rgba(56, 189, 248, 0.6)' : 'rgba(255,255,255,0.16)'}
            />
            <text x="692" y="153" textAnchor="middle" fill="#7DD3FC" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
              Nym IPR Exit
            </text>
            <text x="692" y="169" textAnchor="middle" fill="#F8FAFC" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              {activeExit}
            </text>

            {/* 4 Live Destination Terminal Chips */}
            {[112, 136, 160, 184].map((yPos, idx) => {
              const chip = flows[idx] ?? { id: String(idx), shortLabel: 'Endpoint', mixMs: null, status: 'idle' };
              const isOk = chip.status === 'ok';
              const isErr = chip.status === 'err';
              return (
                <g key={chip.id}>
                  <rect
                    x="794"
                    y={yPos}
                    width="142"
                    height="20"
                    rx="7"
                    fill={isOk ? 'rgba(52, 211, 153, 0.14)' : isErr ? 'rgba(251, 113, 133, 0.14)' : 'rgba(255,255,255,0.06)'}
                    stroke={isOk ? 'rgba(52, 211, 153, 0.55)' : isErr ? 'rgba(251, 113, 133, 0.55)' : 'rgba(255,255,255,0.14)'}
                  />
                  <text x="802" y={yPos + 13} fill="#E2E8F0" fontSize="9.2" fontFamily="JetBrains Mono, monospace">
                    {chip.shortLabel}
                  </text>
                  <text
                    x="928"
                    y={yPos + 13}
                    textAnchor="end"
                    fill={isOk ? '#34D399' : isErr ? '#FDA4AF' : '#94A3B8'}
                    fontSize="9.2"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="600"
                  >
                    {chip.mixMs != null ? `${chip.mixMs}ms` : 'idle'}
                  </text>
                </g>
              );
            })}

            {/* Animated Live Sphinx Packets when IP Echo or 4 Live Flows run */}
            {isActiveTraffic && (
              <>
                {[0, 0.45, 0.9].map((delay) => (
                  <motion.circle
                    key={`pkt-${delay}`}
                    cy={158}
                    r={4.2}
                    fill="#34D399"
                    filter="url(#softSignalGlow)"
                    initial={{ cx: 156, opacity: 0 }}
                    animate={{ cx: [156, 756], opacity: [0, 1, 1, 0] }}
                    transition={{
                      duration: 1.35,
                      delay,
                      repeat: Infinity,
                      ease: 'linear',
                    }}
                  />
                ))}
              </>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}
