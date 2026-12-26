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
    <div className="obsidian-artifact relative overflow-hidden p-5 sm:p-6">
      {/* Subtle Brass Corner Rivets matching Tab 1 Artifact */}
      {(['top-3 left-3', 'top-3 right-3', 'bottom-3 left-3', 'bottom-3 right-3'] as const).map((pos) => (
        <span
          key={pos}
          aria-hidden="true"
          className={`pointer-events-none absolute w-2 h-2 rounded-full ${pos}`}
          style={{
            background: 'radial-gradient(circle at 35% 35%, #d6a547 0%, #8b631b 65%, #3d2a09 100%)',
            boxShadow: 'inset 0 0.5px 1px rgba(255,255,255,0.45), 0 1px 2px rgba(0,0,0,0.75)',
          }}
        />
      ))}

      {/* Top Instrument Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b font-mono-tabular text-[11px]"
        style={{ borderColor: 'rgba(255,255,255,0.09)' }}
      >
        <div className="flex items-center gap-2.5">
          <span className="uppercase tracking-[0.14em]" style={{ color: '#C6A15B' }}>
            3-HOP SPHINX DARKROOM // MIX-FETCH v3.1.2
          </span>
        </div>
        <div className="flex items-center gap-3" style={{ color: '#949EAE' }}>
          <span>
            IPR EXIT:{' '}
            <strong style={{ color: isReady ? '#3ECF95' : '#E0AD48' }}>{activeExit}</strong>
          </span>
          <span className="hidden sm:inline opacity-40">|</span>
          <span className="hidden sm:inline">
            LEAK GUARD:{' '}
            <strong style={{ color: '#3ECF95' }}>FAIL_CLOSED ({blockedCount} blocked)</strong>
          </span>
        </div>
      </div>

      {/* Responsive Precision Architectural Schematic SVG */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 960 228"
          className="w-full min-w-[680px] h-auto block"
          role="img"
          aria-label="Live Nym 3-hop Sphinx mixnet topology and Fail-Closed clearnet bulkhead diagram"
        >
          <defs>
            <linearGradient id="sphinxWire" gradientUnits="userSpaceOnUse" x1="156" y1="158" x2="758" y2="158">
              <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.85" />
              <stop offset="48%" stopColor="#3ECF95" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#E0AD48" stopOpacity="0.9" />
            </linearGradient>
            <filter id="softSignalGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle horizontal drafting divider between Quarantine Rail (top) and Sphinx Tunnel (bottom) */}
          <line x1="20" y1="88" x2="940" y2="88" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 5" />

          {/* ==================== UPPER RAIL: FORBIDDEN DIRECT CLEARNET ==================== */}
          <text
            x="24"
            y="22"
            fill="#838E9F"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
            letterSpacing="1.2"
          >
            CLEARNET QUARANTINE LANE · 6 APP HOSTS OMITTED FROM CSP
          </text>

          {/* Browser Page JS Source Node */}
          <rect
            x="24"
            y="34"
            width="136"
            height="38"
            rx="8"
            fill="#141820"
            stroke="rgba(255,255,255,0.14)"
          />
          <text x="92" y="50" textAnchor="middle" fill="#D4DCE7" fontSize="11" fontFamily="DM Sans, sans-serif" fontWeight="600">
            Browser Page JS
          </text>
          <text x="92" y="64" textAnchor="middle" fill="#7D8796" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
            window.fetch()
          </text>

          {/* Clearnet wire approaching Bulkhead */}
          <line
            x1="160"
            y1="53"
            x2="452"
            y2="53"
            stroke={bypassPulseId > 0 ? 'rgba(242, 92, 98, 0.55)' : 'rgba(255, 255, 255, 0.14)'}
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />

          {/* Blocked dead wire beyond Bulkhead */}
          <line x1="590" y1="53" x2="770" y2="53" stroke="rgba(255,255,255,0.06)" strokeWidth="1.2" strokeDasharray="2 6" />
          <text x="680" y="47" textAnchor="middle" fill="#636D7D" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
            0 BYTES SENT
          </text>

          {/* Target Clearnet Host (Unreachable) */}
          <rect
            x="772"
            y="34"
            width="164"
            height="38"
            rx="8"
            fill="#101319"
            stroke="rgba(255,255,255,0.08)"
            strokeDasharray="3 3"
          />
          <text x="854" y="50" textAnchor="middle" fill="#6C7585" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">
            1click.chaindefuser
          </text>
          <text x="854" y="64" textAnchor="middle" fill="#525B69" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
            DIRECT UNREACHABLE
          </text>

          {/* FAIL_CLOSED DOUBLE-WALLED BULKHEAD */}
          <rect
            x="456"
            y="28"
            width="130"
            height="48"
            rx="7"
            fill={bypassPulseId > 0 ? 'rgba(242, 92, 98, 0.14)' : 'rgba(198, 139, 27, 0.08)'}
            stroke={bypassPulseId > 0 ? '#F25C62' : '#C68B1B'}
            strokeWidth="1.5"
          />
          <line
            x1="463"
            y1="32"
            x2="463"
            y2="72"
            stroke={bypassPulseId > 0 ? '#F25C62' : '#C68B1B'}
            strokeWidth="2.5"
          />
          <text
            x="525"
            y="48"
            textAnchor="middle"
            fill={bypassPulseId > 0 ? '#F25C62' : '#E0AD48'}
            fontSize="10.5"
            fontFamily="IBM Plex Mono, monospace"
            fontWeight="600"
          >
            FAIL_CLOSED
          </text>
          <text x="525" y="63" textAnchor="middle" fill="#A0A9B8" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
            {bypassPulseId > 0 ? `DEFLECTED (#${blockedCount})` : 'CSP + JS GUARD'}
          </text>

          {/* Animated Vermilion Bypass Collision Packet + Deflection Ring */}
          {bypassPulseId > 0 && (
            <g key={`bypass-${bypassPulseId}`}>
              <motion.circle
                cy={53}
                r={5}
                fill="#F25C62"
                filter="url(#softSignalGlow)"
                initial={{ cx: 168, opacity: 1 }}
                animate={{ cx: [168, 452, 424], opacity: [1, 1, 0] }}
                transition={{ duration: 0.72, times: [0, 0.72, 1], ease: EASE_EXPO }}
              />
              <motion.circle
                cx={458}
                cy={53}
                fill="none"
                stroke="#F25C62"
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
            fill="#838E9F"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
            letterSpacing="1.2"
          >
            ACTIVE 3-LAYER SPHINX ENCRYPTED TUNNEL · CLOSES NEAR TEE.MD L51 FRONT-1 IP LEAK
          </text>

          {/* Main Tunnel Spine Wire */}
          <line
            x1="156"
            y1="158"
            x2="758"
            y2="158"
            stroke={isReady ? 'url(#sphinxWire)' : 'rgba(255,255,255,0.14)'}
            strokeWidth="2"
          />

          {/* Fan-out lines from EU IPR Exit to 4 Live Target Terminals */}
          {[122, 146, 170, 194].map((ty, idx) => {
            const chip = flows[idx];
            const isOk = chip?.status === 'ok';
            return (
              <path
                key={ty}
                d={`M 758 158 C 778 158, 774 ${ty}, 794 ${ty}`}
                fill="none"
                stroke={isOk ? 'rgba(62, 207, 149, 0.65)' : 'rgba(255,255,255,0.14)'}
                strokeWidth={isOk ? '1.6' : '1.1'}
              />
            );
          })}

          {/* Node 1: Browser Web Worker WASM */}
          <rect
            x="24"
            y="134"
            width="132"
            height="48"
            rx="9"
            fill="#141820"
            stroke={isReady ? 'rgba(96, 165, 250, 0.45)' : 'rgba(255,255,255,0.14)'}
          />
          <text x="90" y="154" textAnchor="middle" fill="#F5F7FA" fontSize="11" fontFamily="DM Sans, sans-serif" fontWeight="600">
            Web Worker
          </text>
          <text x="90" y="170" textAnchor="middle" fill="#8C97A8" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
            smolmix-wasm
          </text>

          {/* Node 2: Entry Gateway */}
          <rect
            x="192"
            y="138"
            width="92"
            height="40"
            rx="8"
            fill="#141820"
            stroke="rgba(255,255,255,0.15)"
          />
          <text x="238" y="155" textAnchor="middle" fill="#E1E7F0" fontSize="10.5" fontFamily="DM Sans, sans-serif" fontWeight="600">
            Entry GW
          </text>
          <text x="238" y="169" textAnchor="middle" fill="#7D8796" fontSize="9" fontFamily="IBM Plex Mono, monospace">
            WSS TLS
          </text>

          {/* 3-Hop Sphinx Mix Enclosure */}
          <rect
            x="314"
            y="124"
            width="284"
            height="68"
            rx="12"
            fill="rgba(62, 207, 149, 0.04)"
            stroke={isReady ? 'rgba(62, 207, 149, 0.28)' : 'rgba(255,255,255,0.12)'}
            strokeDasharray="4 4"
          />
          <text x="456" y="137" textAnchor="middle" fill="#6F7A8B" fontSize="8.8" fontFamily="IBM Plex Mono, monospace" letterSpacing="1.1">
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
                rx="7"
                fill="#0D1015"
                stroke={isReady ? 'rgba(62, 207, 149, 0.45)' : 'rgba(255,255,255,0.14)'}
              />
              <circle
                cx={hop.x + 12}
                cy={157}
                r="2.6"
                fill={isReady ? '#3ECF95' : '#C68B1B'}
              />
              <text x={hop.x + 41} y="160" textAnchor="middle" fill="#F2F5F9" fontSize="10.5" fontFamily="IBM Plex Mono, monospace" fontWeight="500">
                {hop.label}
              </text>
              <text x={hop.x + 36} y="174" textAnchor="middle" fill="#768091" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">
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
            rx="9"
            fill="#141820"
            stroke={isReady ? 'rgba(224, 173, 72, 0.55)' : 'rgba(255,255,255,0.14)'}
          />
          <text x="692" y="153" textAnchor="middle" fill="#E0AD48" fontSize="10.5" fontFamily="DM Sans, sans-serif" fontWeight="600">
            Nym IPR Exit
          </text>
          <text x="692" y="169" textAnchor="middle" fill="#D4DCE7" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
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
                  rx="5"
                  fill={isOk ? 'rgba(62, 207, 149, 0.12)' : isErr ? 'rgba(242, 92, 98, 0.12)' : '#141820'}
                  stroke={isOk ? 'rgba(62, 207, 149, 0.45)' : isErr ? 'rgba(242, 92, 98, 0.45)' : 'rgba(255,255,255,0.12)'}
                />
                <text x="802" y={yPos + 13} fill="#DDE3EC" fontSize="9.2" fontFamily="IBM Plex Mono, monospace">
                  {chip.shortLabel}
                </text>
                <text
                  x="928"
                  y={yPos + 13}
                  textAnchor="end"
                  fill={isOk ? '#3ECF95' : isErr ? '#F25C62' : '#737D8E'}
                  fontSize="9.2"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  {chip.mixMs != null ? `${chip.mixMs}ms` : 'idle'}
                </text>
              </g>
            );
          })}

          {/* Animated Live Sphinx Light Packets when IP Echo or 4 Live Flows are actively traversing */}
          {isActiveTraffic && (
            <>
              {[0, 0.45, 0.9].map((delay) => (
                <motion.circle
                  key={`pkt-${delay}`}
                  cy={158}
                  r={4.2}
                  fill="#3ECF95"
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
  );
}
