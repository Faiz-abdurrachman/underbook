import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Cpu,
  Globe,
  Layers,
  Radio,
  Server,
  ShieldBan,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { TunnelTelemetry } from '@underbook/privacy-transport';
import { JELLY_POP, JELLY_SPRING } from '../lib/jelly';

export interface CircuitFlowChip {
  id: string;
  shortLabel: string;
  label?: string;
  host?: string;
  mixMs: number | null;
  output?: string;
  status: 'idle' | 'ok' | 'err';
}

interface SphinxDarkroomCircuitProps {
  tunnel: TunnelTelemetry;
  exitIp: string | null;
  directIpRedacted?: string | null;
  ipRunning: boolean;
  benchRunning: boolean;
  bypassPulseId: number;
  blockedCount: number;
  flows: CircuitFlowChip[];
  onTriggerBypass?: () => void;
}

type InspectNodeId =
  | 'page'
  | 'bulkhead'
  | 'worker'
  | 'entry'
  | 'mix1'
  | 'mix2'
  | 'mix3'
  | 'exit'
  | 'endpoints';

const EASE_EXPO: [number, number, number, number] = [0.19, 1, 0.22, 1];

export function SphinxDarkroomCircuit({
  tunnel,
  exitIp,
  directIpRedacted,
  ipRunning,
  benchRunning,
  bypassPulseId,
  blockedCount,
  flows,
  onTriggerBypass,
}: SphinxDarkroomCircuitProps) {
  const [selectedNode, setSelectedNode] = useState<InspectNodeId>('mix2');

  const isReady = tunnel.status === 'ready';
  const isBooting = tunnel.status === 'initializing';
  const isActiveBurst = ipRunning || benchRunning;
  const activeExit = exitIp || tunnel.exitIp || (isReady ? 'EU IPR Ready' : 'Negotiating…');

  const completedFlows = flows.filter((f) => f.status === 'ok').length;

  // Dynamic cryptographic inspection dossier per clickable node
  const nodeDetails: Record<
    InspectNodeId,
    {
      badge: string;
      badgeTone: 'cyan' | 'emerald' | 'rose' | 'indigo';
      title: string;
      summary: string;
      metrics: Array<{ label: string; value: string }>;
    }
  > = {
    page: {
      badge: 'UNTRUSTED CLEARNET ZONE',
      badgeTone: 'indigo',
      title: 'Browser Page Context (window.fetch)',
      summary:
        'Application UI runs isolated from raw network calls. Any accidental direct fetch() to NEAR, BSC RPC, or TDX is intercepted before a single TCP/TLS packet leaves the browser.',
      metrics: [
        { label: 'Client IP Exposure', value: directIpRedacted || 'Masked (0 leaks)' },
        { label: 'Direct App Calls', value: '0 permitted' },
        { label: 'Wallets / Telemetry', value: 'Zero Wagmi / WC' },
      ],
    },
    bulkhead: {
      badge: '2-LAYER ENFORCEMENT',
      badgeTone: 'rose',
      title: 'Fail-Closed Leak Guard + Strict HTTP CSP',
      summary:
        'Dual-wall quarantine: runtime JS fetch guard throws synchronously AND Vercel HTTP Content-Security-Policy connect-src omits all 6 routed privacy hosts at the browser engine layer.',
      metrics: [
        { label: 'Guard Mode', value: 'FAIL_CLOSED' },
        { label: 'CSP-Omitted Hosts', value: '6 privacy hosts' },
        { label: 'Deflected Probes', value: `${blockedCount} blocked (0 B)` },
      ],
    },
    worker: {
      badge: 'SPHERICAL ONION WRAPPER',
      badgeTone: 'cyan',
      title: 'Web Worker · smolmix-wasm (3-Layer Sphinx)',
      summary:
        'Encrypts every outbound HTTP request into fixed-size 2,413-byte Sphinx packets wrapped in 3 nested cryptographic layers before handing frames to the Entry Gateway.',
      metrics: [
        { label: 'Runtime', value: 'Isolated Web Worker' },
        { label: 'Packet Padding', value: '2,413 B constant' },
        { label: 'Setup Latency', value: tunnel.setupMs ? `${tunnel.setupMs} ms` : isReady ? 'Warmed' : 'Booting…' },
      ],
    },
    entry: {
      badge: 'WSS TLS INGRESS',
      badgeTone: 'indigo',
      title: 'Nym Entry Gateway (WebSocket Ingress)',
      summary:
        'Receives 3-layer encrypted Sphinx packets over TLS WebSocket. Sees client IP but CANNOT read destination host, payload, or subsequent mix hops.',
      metrics: [
        { label: 'Transport', value: 'WSS TLS 1.3' },
        { label: 'Visible Payload', value: '0 B (3x encrypted)' },
        { label: 'Target Visibility', value: 'Blind (Mix 1 only)' },
      ],
    },
    mix1: {
      badge: 'SPHINX LAYER 1 PEEL',
      badgeTone: 'emerald',
      title: 'Mix Node 1 · Outer Onion Decryption & Jitter',
      summary:
        'Peels the outermost Sphinx encryption layer, applies an independent Poisson timing delay to defeat traffic-timing correlation, and forwards indistinguishable packets to Mix 2.',
      metrics: [
        { label: 'Shells Remaining', value: '3 → 2 layers' },
        { label: 'Timing Defense', value: 'Poisson mix delay' },
        { label: 'Peer Knowledge', value: 'Entry GW → Mix 2 only' },
      ],
    },
    mix2: {
      badge: 'SPHINX LAYER 2 PEEL',
      badgeTone: 'emerald',
      title: 'Mix Node 2 · Middle Onion Unlinking',
      summary:
        'Peels the second cryptographic layer and re-shuffles packet ordering across concurrent network cover traffic. Zero knowledge of either sender IP or final upstream destination.',
      metrics: [
        { label: 'Shells Remaining', value: '2 → 1 layer' },
        { label: 'Linkability', value: 'Unlinkable shuffle' },
        { label: 'Peer Knowledge', value: 'Mix 1 → Mix 3 only' },
      ],
    },
    mix3: {
      badge: 'SPHINX LAYER 3 PEEL',
      badgeTone: 'emerald',
      title: 'Mix Node 3 · Final Hop Before Exit IPR',
      summary:
        'Peels the third and final Sphinx onion layer, delivering the clean encapsulated request stream to the European Nym IP Packet Router (IPR) exit gateway.',
      metrics: [
        { label: 'Shells Remaining', value: '1 → 0 (IPR handoff)' },
        { label: 'Origin IP', value: 'Cryptographically erased' },
        { label: 'Peer Knowledge', value: 'Mix 2 → IPR Exit only' },
      ],
    },
    exit: {
      badge: 'EGRESS MASKING',
      badgeTone: 'cyan',
      title: `Nym IPR Exit Gateway (${activeExit})`,
      summary:
        'Opens fresh HTTPS connections to BSC Testnet, NEAR RPC, Intel TDX, and 1Click API using the European IPR IP — directly closing NEAR tee.md line 51 (front-1 IP/timing leak).',
      metrics: [
        { label: 'Live Exit IP', value: activeExit },
        { label: 'NEAR front-1 Sees', value: activeExit },
        { label: 'Cloudflare Blocks', value: '0 across 4 EU exits' },
      ],
    },
    endpoints: {
      badge: `${completedFlows}/4 LIVE VERIFIED`,
      badgeTone: 'emerald',
      title: 'Upstream Destinations (BSC97 · NEAR · TDX · 1Click)',
      summary:
        'Every destination sees only the Nym IPR exit IP while returning cryptographically verifiable responses (BSC block header, NEAR salt, Intel TDX tree root, 266-asset catalog).',
      metrics: flows.slice(0, 3).map((f) => ({
        label: f.shortLabel,
        value: f.mixMs != null ? `${f.mixMs} ms · ${f.output || 'OK'}` : 'Ready to probe',
      })),
    },
  };

  const activeDetail = nodeDetails[selectedNode];
  const badgeClasses = {
    cyan: 'bg-sky-400/15 text-sky-300 border-sky-400/35',
    emerald: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/35',
    rose: 'bg-rose-400/15 text-rose-300 border-rose-400/35',
    indigo: 'bg-indigo-400/15 text-indigo-300 border-indigo-400/35',
  }[activeDetail.badgeTone];

  // Helper for node stroke highlight when selected
  const nodeStroke = (id: InspectNodeId, defaultStroke: string) =>
    selectedNode === id ? '#38BDF8' : defaultStroke;

  const nodeStrokeWidth = (id: InspectNodeId) => (selectedNode === id ? 2 : 1.15);

  return (
    <div className="obsidian-liquid-glass relative overflow-hidden p-5 sm:p-6">
      {/* Subtle Internal Caustic Backlight Pools Inside Obsidian Glass */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/4 w-96 h-56 rounded-full blur-[70px] opacity-25"
        style={{ background: 'radial-gradient(circle, rgba(56, 189, 248, 0.55), transparent 72%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-1/4 w-96 h-56 rounded-full blur-[75px] opacity-25"
        style={{ background: 'radial-gradient(circle, rgba(45, 212, 191, 0.52), transparent 72%)' }}
      />
      {/* Subtle Optical Micro-Grid Texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: 'radial-gradient(rgba(186, 230, 253, 0.85) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      <div className="relative z-10 space-y-4">
        {/* Top Live Telemetry Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3.5 border-b border-white/10 font-mono-num text-[11px]">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              {isReady && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-50" />
              )}
              <span
                className="relative inline-flex rounded-full h-2.5 w-2.5"
                style={{
                  backgroundColor: isReady ? '#34D399' : isBooting ? '#38BDF8' : '#FB7185',
                  boxShadow: isReady ? '0 0 10px rgba(52, 211, 153, 0.85)' : '0 0 8px rgba(56, 189, 248, 0.7)',
                }}
              />
            </span>
            <span className="uppercase tracking-[0.12em] text-[#E0F2FE] font-semibold">
              3-Hop Sphinx Darkroom
            </span>
            <span className="hidden sm:inline px-2 py-0.5 rounded-full bg-white/8 border border-white/12 text-[10px] text-[#94A3B8]">
              @nymproject/mix-fetch@3.1.2
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-[#94A3B8]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
              <span>IPR Exit</span>
              <strong style={{ color: isReady ? '#34D399' : '#7DD3FC' }}>{activeExit}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-emerald-300">
              <ShieldCheck className="w-3 h-3" />
              <strong>FAIL_CLOSED · {blockedCount} blocked</strong>
            </span>
            {onTriggerBypass && (
              <motion.button
                type="button"
                onClick={() => {
                  setSelectedNode('bulkhead');
                  onTriggerBypass();
                }}
                whileHover={{ scale: 1.04 }}
                whileTap={{ scaleX: 1.08, scaleY: 0.88 }}
                transition={JELLY_SPRING}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 text-[10.5px] font-medium cursor-pointer transition-colors"
              >
                <Zap className="w-3 h-3 text-rose-400" />
                Fire Test Probe
              </motion.button>
            )}
          </div>
        </div>

        {/* INTERACTIVE SILKY-SMOOTH 60FPS SVG SCHEMATIC */}
        <div className="w-full overflow-x-auto">
          <svg
            viewBox="0 0 980 264"
            className="w-full min-w-[720px] h-auto block select-none"
            role="img"
            aria-label="Interactive live Nym 3-hop Sphinx onion-peeling topology and Fail-Closed clearnet bulkhead"
          >
            <defs>
              {/* Glass Bevel Gradients for Physical Hardware Nodes */}
              <linearGradient id="glassNodeBg" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#1E2942" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#0E1526" stopOpacity="0.96" />
              </linearGradient>
              <linearGradient id="mixNodeBg" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#132A38" stopOpacity="0.94" />
                <stop offset="100%" stopColor="#0A1422" stopOpacity="0.98" />
              </linearGradient>
              <linearGradient id="exitNodeBg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#12304C" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#0C1B33" stopOpacity="0.98" />
              </linearGradient>
              <linearGradient id="bulkheadBg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={bypassPulseId > 0 ? '#4C1424' : '#132B47'} stopOpacity="0.95" />
                <stop offset="100%" stopColor={bypassPulseId > 0 ? '#270B16' : '#0B172A'} stopOpacity="0.98" />
              </linearGradient>

              {/* Fiber-Optic Luminous Spine Gradient (userSpaceOnUse so horizontal lines render crisply!) */}
              <linearGradient id="fiberSpine" gradientUnits="userSpaceOnUse" x1="162" y1="184" x2="778" y2="184">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="35%" stopColor="#38BDF8" />
                <stop offset="72%" stopColor="#2DD4BF" />
                <stop offset="100%" stopColor="#34D399" />
              </linearGradient>

              <linearGradient id="quarantineWire" gradientUnits="userSpaceOnUse" x1="162" y1="58" x2="454" y2="58">
                <stop offset="0%" stopColor="#64748B" stopOpacity="0.5" />
                <stop offset="100%" stopColor={bypassPulseId > 0 ? '#FB7185' : '#38BDF8'} stopOpacity="0.85" />
              </linearGradient>

              {/* Soft Optical Bloom Filter */}
              <filter id="packetBloom" x="-80%" y="-80%" width="260%" height="260%">
                <feGaussianBlur stdDeviation="3.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              <filter id="nodeHalo" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#020617" floodOpacity="0.55" />
              </filter>

              {/* Motion Paths for Silky 60fps Continuous Onion-Peeling Packets */}
              <path id="segWorkerToEntry" d="M 162 184 L 202 184" />
              <path id="segEntryToMix1" d="M 298 184 L 340 184" />
              <path id="segMix1ToMix2" d="M 424 184 L 456 184" />
              <path id="segMix2ToMix3" d="M 540 184 L 572 184" />
              <path id="segMix3ToExit" d="M 656 184 L 696 184" />

              {/* Curved Fan-out Paths from IPR Exit to 4 Live Endpoints */}
              <path id="fanPath0" d="M 792 184 C 812 184, 808 139, 828 139" />
              <path id="fanPath1" d="M 792 184 C 812 184, 808 169, 828 169" />
              <path id="fanPath2" d="M 792 184 C 812 184, 808 199, 828 199" />
              <path id="fanPath3" d="M 792 184 C 812 184, 808 229, 828 229" />
            </defs>

            {/* ==================== UPPER LANE: CLEARNET QUARANTINE ==================== */}
            <text
              x="22"
              y="20"
              fill="#94A3B8"
              fontSize="9.5"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="1.1"
            >
              CLEARNET QUARANTINE LANE · DIRECT BROWSER FETCH BLOCKED BY CSP + JS GUARD
            </text>

            {/* Clearnet Wire Left of Bulkhead */}
            <line
              x1="162"
              y1="58"
              x2="454"
              y2="58"
              stroke="url(#quarantineWire)"
              strokeWidth="1.8"
              strokeDasharray="5 5"
            />
            {/* Ambient subtle probe pulse approaching bulkhead */}
            <circle r="2.6" fill={bypassPulseId > 0 ? '#FB7185' : '#64748B'} opacity="0.65">
              <animateMotion dur="3.2s" repeatCount="indefinite" path="M 164 58 L 448 58" />
              <animate attributeName="opacity" values="0;0.75;0.75;0" keyTimes="0;0.12;0.88;1" dur="3.2s" repeatCount="indefinite" />
            </circle>

            {/* Dead Air Gap Right of Bulkhead */}
            <line x1="600" y1="58" x2="790" y2="58" stroke="rgba(148,163,184,0.14)" strokeWidth="1.3" strokeDasharray="2 7" />
            <rect x="650" y="45" width="90" height="24" rx="12" fill="rgba(15,23,42,0.75)" stroke="rgba(148,163,184,0.18)" />
            <text x="695" y="60.5" textAnchor="middle" fill="#64748B" fontSize="9" fontFamily="JetBrains Mono, monospace" fontWeight="500">
              0 BYTES SENT
            </text>

            {/* Node: Browser Page JS (Clickable) */}
            <g
              onClick={() => setSelectedNode('page')}
              className="cursor-pointer"
              filter="url(#nodeHalo)"
            >
              <rect
                x="22"
                y="34"
                width="140"
                height="48"
                rx="13"
                fill="url(#glassNodeBg)"
                stroke={nodeStroke('page', 'rgba(255,255,255,0.18)')}
                strokeWidth={nodeStrokeWidth('page')}
              />
              {/* Top specular lip */}
              <line x1="34" y1="35.2" x2="150" y2="35.2" stroke="rgba(255,255,255,0.28)" strokeWidth="1" strokeLinecap="round" />
              <g transform="translate(34, 48)">
                <Globe size={16} color="#93C5FD" strokeWidth={1.8} />
              </g>
              <text x="58" y="54" fill="#F8FAFC" fontSize="11" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                Page JS
              </text>
              <text x="58" y="69" fill="#94A3B8" fontSize="9.2" fontFamily="JetBrains Mono, monospace">
                window.fetch()
              </text>
            </g>

            {/* Node: Crystalline Double-Walled FAIL_CLOSED Bulkhead (Clickable) */}
            <g
              onClick={() => setSelectedNode('bulkhead')}
              className="cursor-pointer"
              filter="url(#nodeHalo)"
            >
              <rect
                x="456"
                y="30"
                width="144"
                height="56"
                rx="14"
                fill="url(#bulkheadBg)"
                stroke={nodeStroke('bulkhead', bypassPulseId > 0 ? '#FB7185' : '#38BDF8')}
                strokeWidth={selectedNode === 'bulkhead' ? 2.2 : 1.6}
              />
              {/* Double Armored Left Shield Wall */}
              <line
                x1="464"
                y1="37"
                x2="464"
                y2="79"
                stroke={bypassPulseId > 0 ? '#FB7185' : '#38BDF8'}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <line
                x1="470"
                y1="41"
                x2="470"
                y2="75"
                stroke={bypassPulseId > 0 ? 'rgba(251,113,133,0.45)' : 'rgba(56,189,248,0.4)'}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <g transform="translate(480, 49)">
                <ShieldBan size={16} color={bypassPulseId > 0 ? '#FDA4AF' : '#7DD3FC'} strokeWidth={1.9} />
              </g>
              <text
                x="503"
                y="53"
                fill={bypassPulseId > 0 ? '#FFE4E6' : '#E0F2FE'}
                fontSize="10.8"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                FAIL_CLOSED
              </text>
              <text x="503" y="69" fill="#CBD5E1" fontSize="9.2" fontFamily="JetBrains Mono, monospace">
                {bypassPulseId > 0 ? `DEFLECTED (#${blockedCount})` : 'CSP + JS WALL'}
              </text>
            </g>

            {/* Unreachable Clearnet Target */}
            <g opacity="0.62">
              <rect
                x="792"
                y="34"
                width="166"
                height="48"
                rx="13"
                fill="rgba(15,23,42,0.55)"
                stroke="rgba(148,163,184,0.22)"
                strokeDasharray="4 4"
              />
              <text x="875" y="54" textAnchor="middle" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
                1click.chaindefuser
              </text>
              <text x="875" y="69" textAnchor="middle" fill="#64748B" fontSize="8.8" fontFamily="JetBrains Mono, monospace">
                DIRECT UNREACHABLE
              </text>
            </g>

            {/* Kinetic Crimson Probe Slam + Dual Shockwave + Spark Deflection */}
            {bypassPulseId > 0 && (
              <g key={`bypass-${bypassPulseId}`}>
                <motion.circle
                  cy={58}
                  r={5.5}
                  fill="#FB7185"
                  filter="url(#packetBloom)"
                  initial={{ cx: 166, opacity: 1 }}
                  animate={{ cx: [166, 452, 412], opacity: [1, 1, 0] }}
                  transition={{ duration: 0.78, times: [0, 0.68, 1], ease: EASE_EXPO }}
                />
                {/* Shockwave Ring 1 */}
                <motion.circle
                  cx={458}
                  cy={58}
                  fill="none"
                  stroke="#FB7185"
                  strokeWidth="2.2"
                  initial={{ r: 4, opacity: 0 }}
                  animate={{ r: [4, 26], opacity: [0, 0.95, 0] }}
                  transition={{ duration: 0.62, delay: 0.44, ease: EASE_EXPO }}
                />
                {/* Shockwave Ring 2 */}
                <motion.circle
                  cx={458}
                  cy={58}
                  fill="none"
                  stroke="#FDA4AF"
                  strokeWidth="1.2"
                  initial={{ r: 6, opacity: 0 }}
                  animate={{ r: [6, 38], opacity: [0, 0.65, 0] }}
                  transition={{ duration: 0.78, delay: 0.48, ease: EASE_EXPO }}
                />
                {/* Deflected Spark Fragments */}
                {[
                  { dx: -24, dy: -16 },
                  { dx: -28, dy: 14 },
                  { dx: -16, dy: -24 },
                ].map((sp, i) => (
                  <motion.circle
                    key={i}
                    r={2.1}
                    fill="#FDA4AF"
                    initial={{ cx: 454, cy: 58, opacity: 0 }}
                    animate={{
                      cx: [454, 454 + sp.dx],
                      cy: [58, 58 + sp.dy],
                      opacity: [0, 1, 0],
                    }}
                    transition={{ duration: 0.45, delay: 0.46, ease: EASE_EXPO }}
                  />
                ))}
              </g>
            )}

            {/* Subtle Lane Divider */}
            <line x1="22" y1="104" x2="958" y2="104" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 6" />

            {/* ==================== LOWER LANE: LIVE 3-HOP SPHINX ONION PIPELINE ==================== */}
            <text
              x="22"
              y="124"
              fill="#94A3B8"
              fontSize="9.5"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="1.1"
            >
              ACTIVE 3-LAYER SPHINX MIXNET · CLICK ANY NODE TO INSPECT CRYPTOGRAPHIC LAYERS
            </text>

            {/* Fiber-Optic Conduit Glow Underlay + Crisp Spine */}
            <line
              x1="162"
              y1="184"
              x2="778"
              y2="184"
              stroke={isReady ? 'url(#fiberSpine)' : 'rgba(148,163,184,0.22)'}
              strokeWidth={isReady ? '6' : '2'}
              opacity={isReady ? '0.2' : '0.35'}
              strokeLinecap="round"
            />
            <line
              x1="162"
              y1="184"
              x2="778"
              y2="184"
              stroke={isReady ? 'url(#fiberSpine)' : 'rgba(148,163,184,0.3)'}
              strokeWidth="2.2"
              strokeLinecap="round"
            />

            {/* Curved Fan-out Fiber Lines to 4 Live Endpoints */}
            {['#fanPath0', '#fanPath1', '#fanPath2', '#fanPath3'].map((href, idx) => {
              const chip = flows[idx];
              const isOk = chip?.status === 'ok';
              return (
                <g key={href}>
                  <use
                    href={href}
                    fill="none"
                    stroke={isOk ? '#34D399' : isReady ? 'rgba(56, 189, 248, 0.35)' : 'rgba(148, 163, 184, 0.2)'}
                    strokeWidth={isOk ? '2.2' : '1.4'}
                  />
                  {/* Continuous Smooth Micro-Packets Fanning to Live Endpoints */}
                  {isReady && (
                    <circle r={isActiveBurst ? 3.2 : 2.3} fill={isOk ? '#34D399' : '#7DD3FC'} filter="url(#packetBloom)">
                      <animateMotion
                        dur={isActiveBurst ? '0.85s' : '2.2s'}
                        begin={`${idx * 0.45}s`}
                        repeatCount="indefinite"
                      >
                        <mpath href={href} />
                      </animateMotion>
                      <animate
                        attributeName="opacity"
                        values="0;1;1;0"
                        keyTimes="0;0.15;0.85;1"
                        dur={isActiveBurst ? '0.85s' : '2.2s'}
                        begin={`${idx * 0.45}s`}
                        repeatCount="indefinite"
                      />
                    </circle>
                  )}
                </g>
              );
            })}

            {/* 3-Hop Sphinx Mixing Chamber Enclosure */}
            <rect
              x="324"
              y="138"
              width="348"
              height="92"
              rx="20"
              fill="rgba(45, 212, 191, 0.055)"
              stroke={isReady ? 'rgba(45, 212, 191, 0.38)' : 'rgba(148, 163, 184, 0.22)'}
              strokeWidth="1.2"
              strokeDasharray="5 5"
            />
            <text
              x="498"
              y="153"
              textAnchor="middle"
              fill="#5EEAD4"
              fontSize="8.8"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="1.2"
              opacity="0.88"
            >
              3-LAYER SPHINX ONION PEELING · POISSON DELAY
            </text>

            {/* SILKY 60FPS GPU SPHINX ONION-PEELING PACKETS ALONG EACH HOP */}
            {(isReady || isBooting) && (
              <g filter="url(#packetBloom)">
                {/* Hop 0 (Web Worker -> Entry GW): FULL 3-LAYER ONION (3 concentric rings!) */}
                <g>
                  <circle r="7.5" fill="none" stroke="#60A5FA" strokeWidth="1.3" opacity="0.8" />
                  <circle r="5" fill="none" stroke="#38BDF8" strokeWidth="1.3" opacity="0.9" />
                  <circle r="2.6" fill="#34D399" />
                  <animateMotion dur={isActiveBurst ? '0.7s' : '1.8s'} repeatCount="indefinite">
                    <mpath href="#segWorkerToEntry" />
                  </animateMotion>
                </g>

                {/* Hop 1 (Entry GW -> Mix 1): STILL 3-LAYER ONION */}
                {isReady && (
                  <g>
                    <circle r="7.5" fill="none" stroke="#60A5FA" strokeWidth="1.3" opacity="0.85" />
                    <circle r="5" fill="none" stroke="#38BDF8" strokeWidth="1.3" opacity="0.9" />
                    <circle r="2.6" fill="#34D399" />
                    <animateMotion dur={isActiveBurst ? '0.7s' : '1.8s'} begin="0.35s" repeatCount="indefinite">
                      <mpath href="#segEntryToMix1" />
                    </animateMotion>
                  </g>
                )}

                {/* Hop 2 (Mix 1 -> Mix 2): LAYER 1 PEELED -> 2 CONCENTRIC RINGS */}
                {isReady && (
                  <g>
                    <circle r="5.4" fill="none" stroke="#38BDF8" strokeWidth="1.4" opacity="0.95" />
                    <circle r="2.7" fill="#34D399" />
                    <animateMotion dur={isActiveBurst ? '0.7s' : '1.8s'} begin="0.7s" repeatCount="indefinite">
                      <mpath href="#segMix1ToMix2" />
                    </animateMotion>
                  </g>
                )}

                {/* Hop 3 (Mix 2 -> Mix 3): LAYER 2 PEELED -> 1 CONCENTRIC RING */}
                {isReady && (
                  <g>
                    <circle r="4.4" fill="none" stroke="#2DD4BF" strokeWidth="1.4" opacity="0.95" />
                    <circle r="2.5" fill="#A7F3D0" />
                    <animateMotion dur={isActiveBurst ? '0.7s' : '1.8s'} begin="1.05s" repeatCount="indefinite">
                      <mpath href="#segMix2ToMix3" />
                    </animateMotion>
                  </g>
                )}

                {/* Hop 4 (Mix 3 -> IPR Exit): FINAL LAYER PEELED -> CLEAN EMERALD CORE */}
                {isReady && (
                  <g>
                    <circle r="3.4" fill="#34D399" />
                    <animateMotion dur={isActiveBurst ? '0.7s' : '1.8s'} begin="1.4s" repeatCount="indefinite">
                      <mpath href="#segMix3ToExit" />
                    </animateMotion>
                  </g>
                )}
              </g>
            )}

            {/* Node 1: Web Worker (smolmix-wasm) */}
            <g onClick={() => setSelectedNode('worker')} className="cursor-pointer" filter="url(#nodeHalo)">
              <rect
                x="22"
                y="156"
                width="140"
                height="56"
                rx="14"
                fill="url(#glassNodeBg)"
                stroke={nodeStroke('worker', isReady ? 'rgba(96, 165, 250, 0.6)' : 'rgba(255,255,255,0.2)')}
                strokeWidth={nodeStrokeWidth('worker')}
              />
              <line x1="34" y1="157.2" x2="150" y2="157.2" stroke="rgba(255,255,255,0.28)" strokeWidth="1" strokeLinecap="round" />
              <g transform="translate(34, 175)">
                <Cpu size={17} color="#60A5FA" strokeWidth={1.8} />
              </g>
              <text x="58" y="179" fill="#F8FAFC" fontSize="11.2" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                Web Worker
              </text>
              <text x="58" y="195" fill="#93C5FD" fontSize="9.2" fontFamily="JetBrains Mono, monospace">
                smolmix-wasm
              </text>
            </g>

            {/* Node 2: Entry Gateway */}
            <g onClick={() => setSelectedNode('entry')} className="cursor-pointer" filter="url(#nodeHalo)">
              <rect
                x="202"
                y="159"
                width="96"
                height="50"
                rx="13"
                fill="url(#glassNodeBg)"
                stroke={nodeStroke('entry', 'rgba(255,255,255,0.2)')}
                strokeWidth={nodeStrokeWidth('entry')}
              />
              <line x1="214" y1="160.2" x2="286" y2="160.2" stroke="rgba(255,255,255,0.25)" strokeWidth="1" strokeLinecap="round" />
              <g transform="translate(212, 176)">
                <Radio size={15} color="#7DD3FC" strokeWidth={1.8} />
              </g>
              <text x="232" y="180" fill="#F1F5F9" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                Entry GW
              </text>
              <text x="232" y="195" fill="#94A3B8" fontSize="8.8" fontFamily="JetBrains Mono, monospace">
                WSS TLS
              </text>
            </g>

            {/* Nodes 3, 4, 5: Mix 1, Mix 2, Mix 3 (Interactive Onion Peel Hops) */}
            {(
              [
                { id: 'mix1' as const, label: 'Mix 1', peel: '3→2 Lyr', x: 340, color: '#60A5FA' },
                { id: 'mix2' as const, label: 'Mix 2', peel: '2→1 Lyr', x: 456, color: '#38BDF8' },
                { id: 'mix3' as const, label: 'Mix 3', peel: '1→0 Lyr', x: 572, color: '#34D399' },
              ] as const
            ).map((hop) => (
              <g
                key={hop.id}
                onClick={() => setSelectedNode(hop.id)}
                className="cursor-pointer"
                filter="url(#nodeHalo)"
              >
                <rect
                  x={hop.x}
                  y="162"
                  width="84"
                  height="46"
                  rx="12"
                  fill="url(#mixNodeBg)"
                  stroke={nodeStroke(hop.id, isReady ? 'rgba(52, 211, 153, 0.55)' : 'rgba(255,255,255,0.18)')}
                  strokeWidth={nodeStrokeWidth(hop.id)}
                />
                <line
                  x1={hop.x + 10}
                  y1="163.2"
                  x2={hop.x + 74}
                  y2="163.2"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="1"
                  strokeLinecap="round"
                />
                <g transform={`translate(${hop.x + 10}, 177)`}>
                  <Layers size={14} color={hop.color} strokeWidth={1.85} />
                </g>
                <text
                  x={hop.x + 30}
                  y="181"
                  fill="#F8FAFC"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {hop.label}
                </text>
                <text
                  x={hop.x + 30}
                  y="196"
                  fill="#94A3B8"
                  fontSize="8.6"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {hop.peel}
                </text>
              </g>
            ))}

            {/* Node 6: European Nym IPR Exit Gateway */}
            <g onClick={() => setSelectedNode('exit')} className="cursor-pointer" filter="url(#nodeHalo)">
              <rect
                x="696"
                y="156"
                width="104"
                height="56"
                rx="14"
                fill="url(#exitNodeBg)"
                stroke={nodeStroke('exit', isReady ? 'rgba(56, 189, 248, 0.7)' : 'rgba(255,255,255,0.2)')}
                strokeWidth={nodeStrokeWidth('exit')}
              />
              <line x1="708" y1="157.2" x2="788" y2="157.2" stroke="rgba(186,230,253,0.45)" strokeWidth="1" strokeLinecap="round" />
              <g transform="translate(706, 168)">
                <Server size={13} color="#7DD3FC" strokeWidth={1.85} />
              </g>
              <text x="724" y="178" fill="#7DD3FC" fontSize="10" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                IPR Exit
              </text>
              <text x="748" y="196" textAnchor="middle" fill="#F8FAFC" fontSize="8.9" fontFamily="JetBrains Mono, monospace" fontWeight="600">
                {activeExit}
              </text>
            </g>

            {/* 4 Live Destination Terminal Chips (Clickable Group) */}
            <g onClick={() => setSelectedNode('endpoints')} className="cursor-pointer">
              {[127, 157, 187, 217].map((yPos, idx) => {
                const chip = flows[idx] ?? { id: String(idx), shortLabel: 'Endpoint', mixMs: null, status: 'idle' };
                const isOk = chip.status === 'ok';
                const isErr = chip.status === 'err';
                return (
                  <g key={chip.id}>
                    <rect
                      x="828"
                      y={yPos}
                      width="130"
                      height="24"
                      rx="8"
                      fill={
                        isOk
                          ? 'rgba(16, 185, 129, 0.16)'
                          : isErr
                            ? 'rgba(244, 63, 94, 0.16)'
                            : 'rgba(255,255,255,0.06)'
                      }
                      stroke={
                        selectedNode === 'endpoints'
                          ? '#38BDF8'
                          : isOk
                            ? 'rgba(52, 211, 153, 0.6)'
                            : isErr
                              ? 'rgba(251, 113, 133, 0.55)'
                              : 'rgba(255,255,255,0.16)'
                      }
                      strokeWidth={selectedNode === 'endpoints' ? 1.5 : 1.1}
                    />
                    <circle
                      cx="839"
                      cy={yPos + 12}
                      r="2.6"
                      fill={isOk ? '#34D399' : isErr ? '#FB7185' : isReady ? '#38BDF8' : '#64748B'}
                    />
                    <text x="847" y={yPos + 15.2} fill="#F1F5F9" fontSize="9.2" fontFamily="JetBrains Mono, monospace" fontWeight="500">
                      {chip.shortLabel}
                    </text>
                    <text
                      x="950"
                      y={yPos + 15.2}
                      textAnchor="end"
                      fill={isOk ? '#34D399' : isErr ? '#FDA4AF' : '#94A3B8'}
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      {chip.mixMs != null ? `${chip.mixMs}ms` : 'ready'}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {/* LIVE INTERACTIVE NODE TELEMETRY INSPECTOR (Springs smoothly on click!) */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedNode}
            initial={{ opacity: 0, y: 6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.99 }}
            transition={JELLY_POP}
            className="rounded-[18px] bg-white/[0.06] border border-white/12 px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded-full border font-mono-num text-[9.5px] font-semibold tracking-wide ${badgeClasses}`}
                >
                  {activeDetail.badge}
                </span>
                <span className="text-[13px] font-semibold text-white">{activeDetail.title}</span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-[#CBD5E1]">{activeDetail.summary}</p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 shrink-0 font-mono-num">
              {activeDetail.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl bg-slate-950/55 border border-white/10 px-3 py-2 min-w-[104px]"
                >
                  <div className="text-[9.5px] text-[#94A3B8] truncate">{m.label}</div>
                  <div className="text-[11px] font-semibold text-[#F8FAFC] mt-0.5 truncate">{m.value}</div>
                </div>
              ))}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
