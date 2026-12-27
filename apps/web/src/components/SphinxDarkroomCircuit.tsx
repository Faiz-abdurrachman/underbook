import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  Cpu,
  Globe,
  Radio,
  Server,
  ShieldBan,
  ShieldCheck,
} from 'lucide-react';
import type { TunnelTelemetry } from '@underbook/privacy-transport';
import { JELLY_SPRING } from '../lib/jelly';
import { JellyButton, LiquidCard } from './LiquidPrimitives';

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
  | 'guard'
  | 'worker'
  | 'entry'
  | 'mix1'
  | 'mix2'
  | 'mix3'
  | 'exit'
  | 'endpoints';

function HopConnector({ active, pulsing }: { active: boolean; pulsing: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="hidden lg:flex items-center justify-center w-6 shrink-0 relative"
    >
      <div
        className="w-full h-[1.5px] rounded-full transition-colors duration-300"
        style={{
          backgroundColor: active ? 'rgba(37, 99, 235, 0.35)' : 'rgba(148, 163, 184, 0.35)',
        }}
      />
      <ArrowRight
        className="w-3 h-3 -ml-1.5 shrink-0 transition-colors duration-300"
        style={{ color: active ? '#2563EB' : '#94A3B8' }}
      />
      {pulsing && (
        <motion.span
          className="absolute left-0 w-2 h-2 rounded-full bg-[#2563EB]"
          initial={{ x: 0, opacity: 0 }}
          animate={{ x: [0, 18], opacity: [0, 1, 0] }}
          transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
    </div>
  );
}

function MobileConnector({ active }: { active: boolean }) {
  return (
    <div aria-hidden="true" className="flex sm:hidden justify-center py-0.5">
      <ArrowDown
        className="w-3.5 h-3.5"
        style={{ color: active ? '#2563EB' : '#94A3B8' }}
      />
    </div>
  );
}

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
  const isFailed = tunnel.status === 'failed';
  const isBooting = !isReady && !isFailed;
  const isActiveBurst = ipRunning || benchRunning;
  const activeExit = exitIp || tunnel.exitIp || (isReady ? 'EU IPR Ready' : 'Negotiating…');
  const completedFlows = flows.filter((f) => f.status === 'ok').length;

  const statusColor = isReady ? '#0D9488' : isFailed ? '#DC2626' : '#D97706';

  const nodeDetails: Record<
    InspectNodeId,
    {
      tag: string;
      tagClass: string;
      title: string;
      summary: string;
      metrics: Array<{ label: string; value: string }>;
    }
  > = {
    page: {
      tag: 'Clearnet isolated',
      tagClass: 'bg-slate-100 text-[#475569] border-slate-200',
      title: 'Browser page context (window.fetch)',
      summary:
        'Application UI never talks directly to NEAR, BSC RPC, or Intel TDX. Any accidental clearnet fetch is intercepted before a TCP or TLS handshake leaves the browser.',
      metrics: [
        { label: 'Client IP exposure', value: directIpRedacted || 'Masked (0 leaks)' },
        { label: 'Direct app calls', value: '0 permitted' },
        { label: 'Wallet telemetry', value: 'Zero Wagmi / WC' },
      ],
    },
    guard: {
      tag: '2-layer fail-closed',
      tagClass: 'bg-rose-50 text-[#B91C1C] border-rose-200',
      title: 'Fail-closed leak guard + strict HTTP CSP',
      summary:
        'Runtime JS fetch guard throws synchronously and Vercel HTTP Content-Security-Policy connect-src omits all 6 routed privacy hosts at the browser engine layer.',
      metrics: [
        { label: 'Guard mode', value: 'FAIL_CLOSED' },
        { label: 'CSP-omitted hosts', value: '6 privacy hosts' },
        { label: 'Blocked probes', value: `${blockedCount} blocked (0 B)` },
      ],
    },
    worker: {
      tag: 'Sphinx wrapper',
      tagClass: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
      title: 'Web Worker · smolmix-wasm',
      summary:
        'Encapsulates every outbound HTTP request into fixed-size 2,413-byte Sphinx packets wrapped in 3 nested cryptographic layers before handing frames to the Entry Gateway.',
      metrics: [
        { label: 'Execution', value: 'Isolated Web Worker' },
        { label: 'Packet padding', value: '2,413 B constant' },
        {
          label: 'Tunnel setup',
          value: tunnel.setupMs ? `${tunnel.setupMs} ms` : isReady ? 'Warmed' : 'Booting…',
        },
      ],
    },
    entry: {
      tag: 'WSS TLS 1.3',
      tagClass: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
      title: 'Nym Entry Gateway',
      summary:
        'Accepts 3-layer encrypted Sphinx packets over TLS WebSocket. Sees client IP for socket delivery but cannot read destination host, payload, or downstream hops.',
      metrics: [
        { label: 'Transport', value: 'WSS TLS 1.3' },
        { label: 'Visible payload', value: '0 B (3x encrypted)' },
        { label: 'Peer knowledge', value: 'Client → Mix 1 only' },
      ],
    },
    mix1: {
      tag: 'Layer 3 → 2',
      tagClass: 'bg-teal-50 text-[#0B746A] border-teal-200',
      title: 'Mix Node 1 · Outer onion peel & jitter',
      summary:
        'Peels the outermost Sphinx encryption layer, applies an independent Poisson timing delay to break packet-timing correlation, and forwards indistinguishable packets to Mix 2.',
      metrics: [
        { label: 'Shells remaining', value: '3 → 2 layers' },
        { label: 'Timing defense', value: 'Poisson mix delay' },
        { label: 'Peer knowledge', value: 'Entry GW → Mix 2 only' },
      ],
    },
    mix2: {
      tag: 'Layer 2 → 1',
      tagClass: 'bg-teal-50 text-[#0B746A] border-teal-200',
      title: 'Mix Node 2 · Middle onion unlinking',
      summary:
        'Peels the second cryptographic layer and re-shuffles packet order across concurrent mixnet cover traffic. Holds zero knowledge of either sender IP or final destination.',
      metrics: [
        { label: 'Shells remaining', value: '2 → 1 layer' },
        { label: 'Linkability', value: 'Unlinkable shuffle' },
        { label: 'Peer knowledge', value: 'Mix 1 → Mix 3 only' },
      ],
    },
    mix3: {
      tag: 'Layer 1 → 0',
      tagClass: 'bg-teal-50 text-[#0B746A] border-teal-200',
      title: 'Mix Node 3 · Final hop to Exit IPR',
      summary:
        'Peels the third and final Sphinx layer and delivers the encapsulated request stream to the European Nym IP Packet Router (IPR) exit gateway.',
      metrics: [
        { label: 'Shells remaining', value: '1 → 0 (IPR handoff)' },
        { label: 'Origin IP', value: 'Cryptographically erased' },
        { label: 'Peer knowledge', value: 'Mix 2 → IPR Exit only' },
      ],
    },
    exit: {
      tag: 'Egress masking',
      tagClass: 'bg-teal-50 text-[#0B746A] border-teal-200',
      title: `Nym IPR Exit Gateway (${activeExit})`,
      summary:
        'Opens fresh HTTPS connections to BSC Testnet, NEAR RPC, Intel TDX, and 1Click API from the European IPR exit — closing NEAR tee.md line 51 (front-1 IP/timing leak).',
      metrics: [
        { label: 'Live exit IP', value: activeExit },
        { label: 'NEAR front-1 sees', value: activeExit },
        { label: 'Cloudflare WAF', value: '0 blocks across EU exits' },
      ],
    },
    endpoints: {
      tag: `${completedFlows}/4 verified`,
      tagClass: 'bg-teal-50 text-[#0B746A] border-teal-200',
      title: 'Verified upstream destinations',
      summary:
        'Every upstream service sees only the Nym IPR exit IP while returning cryptographically verifiable state (BSC block header, NEAR salt, Intel TDX witness root, 1Click catalog).',
      metrics: flows.slice(0, 3).map((f) => ({
        label: f.shortLabel,
        value: f.mixMs != null ? `${f.mixMs} ms · ${f.output || 'OK'}` : 'Ready to probe',
      })),
    },
  };

  const activeDetail = nodeDetails[selectedNode];

  const cardRing = (id: InspectNodeId) =>
    selectedNode === id
      ? 'border-[#2563EB] bg-white shadow-[0_6px_20px_-10px_rgba(37,99,235,0.32)] ring-1 ring-[#2563EB]/20'
      : 'border-slate-200/90 bg-white/80 hover:border-slate-300 hover:bg-white';

  return (
    <LiquidCard className="p-4 sm:p-6">
      <div className="space-y-4">
        {/* Clean Daylight Engineering Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200/75">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15.5px] sm:text-[16.5px] font-semibold tracking-[-0.02em] text-[#0F172A]">
                Network routing topology
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100/90 border border-slate-200/80 font-mono-num text-[11px] font-medium text-[#334155]">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: statusColor }}
                />
                {isReady ? `Exit ${activeExit}` : isBooting ? 'Warming tunnel…' : 'Tunnel blocked'}
              </span>
            </div>
            <p className="font-mono-num text-[11px] text-[#64748B]">
              @nymproject/mix-fetch@3.1.2 · 2,413 B Sphinx packets · Click any hop to inspect
            </p>
          </div>

          {onTriggerBypass && (
            <JellyButton
              variant="glass"
              onClick={() => {
                setSelectedNode('guard');
                onTriggerBypass();
              }}
              className="!px-3.5 !py-1.5 !text-xs"
            >
              <ShieldBan className="w-3.5 h-3.5 text-[#DC2626]" />
              Test Clearnet Block
            </JellyButton>
          )}
        </div>

        {/* TRACK 1: ACTIVE 3-HOP NYM MIXNET PIPELINE (100% Responsive — Zero Horizontal Scrollbar!) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#64748B]">
            <span className="font-medium text-[#334155]">Active mixnet path</span>
            <span className="font-mono-num text-[11px]">
              {isActiveBurst ? 'Routing live packets…' : isReady ? '3-hop Sphinx active' : 'Initializing…'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.02fr)_auto_minmax(0,0.9fr)_auto_minmax(0,1.55fr)_auto_minmax(0,1.05fr)_auto_minmax(0,1.25fr)] gap-2 lg:gap-0 items-stretch">
            {/* Hop 1: Browser Web Worker */}
            <button
              type="button"
              onClick={() => setSelectedNode('worker')}
              className={`text-left rounded-[16px] border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 ${cardRing('worker')}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0F172A]">
                  <Cpu className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                  Web Worker
                </span>
                <span className="font-mono-num text-[10px] text-[#64748B]">01</span>
              </div>
              <div className="space-y-0.5 font-mono-num">
                <div className="text-[11px] font-medium text-[#334155] truncate">smolmix-wasm</div>
                <div className="text-[10.5px] text-[#64748B]">Wraps 3 layers</div>
              </div>
            </button>

            <MobileConnector active={isReady} />
            <HopConnector active={isReady} pulsing={isActiveBurst} />

            {/* Hop 2: Entry Gateway */}
            <button
              type="button"
              onClick={() => setSelectedNode('entry')}
              className={`text-left rounded-[16px] border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 ${cardRing('entry')}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0F172A]">
                  <Radio className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                  Entry GW
                </span>
                <span className="font-mono-num text-[10px] text-[#64748B]">02</span>
              </div>
              <div className="space-y-0.5 font-mono-num">
                <div className="text-[11px] font-medium text-[#334155]">WSS TLS 1.3</div>
                <div className="text-[10.5px] text-[#64748B]">Target blind</div>
              </div>
            </button>

            <MobileConnector active={isReady} />
            <HopConnector active={isReady} pulsing={isActiveBurst} />

            {/* Hop 3: 3-Hop Sphinx Mix Layer Group */}
            <div className="sm:col-span-2 lg:col-span-1 rounded-[16px] border border-slate-200/90 bg-slate-50/75 p-2.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[11.5px] font-semibold text-[#0F172A]">3-Hop Sphinx Mix</span>
                <span className="font-mono-num text-[10px] text-[#0B746A]">Poisson delay</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'mix1' as const, label: 'Mix 1', peel: '3→2' },
                    { id: 'mix2' as const, label: 'Mix 2', peel: '2→1' },
                    { id: 'mix3' as const, label: 'Mix 3', peel: '1→0' },
                  ] as const
                ).map((hop) => {
                  const selected = selectedNode === hop.id;
                  return (
                    <button
                      key={hop.id}
                      type="button"
                      onClick={() => setSelectedNode(hop.id)}
                      className={`rounded-[12px] border px-2 py-2 text-center transition-all cursor-pointer font-mono-num ${
                        selected
                          ? 'border-[#2563EB] bg-white text-[#0F172A] shadow-sm ring-1 ring-[#2563EB]/20'
                          : 'border-slate-200/90 bg-white/85 text-[#334155] hover:border-slate-300'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">{hop.label}</div>
                      <div className="text-[10px] text-[#0B746A] mt-0.5">{hop.peel}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <MobileConnector active={isReady} />
            <HopConnector active={isReady} pulsing={isActiveBurst} />

            {/* Hop 4: European Exit IPR */}
            <button
              type="button"
              onClick={() => setSelectedNode('exit')}
              className={`text-left rounded-[16px] border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 ${cardRing('exit')}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0F172A]">
                  <Server className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                  Exit IPR
                </span>
                <span className="font-mono-num text-[10px] text-[#64748B]">04</span>
              </div>
              <div className="space-y-0.5 font-mono-num min-w-0">
                <div className="text-[11.5px] font-semibold text-[#0B746A] truncate" title={activeExit}>
                  {activeExit}
                </div>
                <div className="text-[10.5px] text-[#64748B]">Masks client IP</div>
              </div>
            </button>

            <MobileConnector active={isReady} />
            <HopConnector active={isReady} pulsing={isActiveBurst} />

            {/* Hop 5: 4 Verified Upstreams */}
            <button
              type="button"
              onClick={() => setSelectedNode('endpoints')}
              className={`text-left rounded-[16px] border p-2.5 transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${cardRing('endpoints')}`}
            >
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[11.5px] font-semibold text-[#0F172A]">Upstreams</span>
                <span className="font-mono-num text-[10px] text-[#64748B]">{completedFlows}/4</span>
              </div>
              <div className="space-y-1 font-mono-num text-[10.5px]">
                {flows.map((f) => {
                  const dot =
                    f.status === 'ok' ? '#0D9488' : f.status === 'err' ? '#DC2626' : '#94A3B8';
                  return (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-md bg-slate-50/90 border border-slate-200/70"
                    >
                      <span className="inline-flex items-center gap-1.5 text-[#334155] truncate">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: dot }}
                        />
                        <span className="truncate">{f.shortLabel}</span>
                      </span>
                      <span
                        className="shrink-0 font-medium"
                        style={{
                          color:
                            f.status === 'ok'
                              ? '#0B746A'
                              : f.status === 'err'
                                ? '#DC2626'
                                : '#64748B',
                        }}
                      >
                        {f.mixMs != null ? `${f.mixMs}ms` : 'ready'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </button>
          </div>
        </div>

        {/* TRACK 2: CLEARNET QUARANTINE POLICY STRIP (Clean Architectural Firewall Row) */}
        <motion.div
          key={`quarantine-${bypassPulseId}`}
          initial={bypassPulseId > 0 ? { scale: 0.992 } : false}
          animate={{ scale: 1 }}
          transition={JELLY_SPRING}
          className={`rounded-[16px] border px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 transition-colors ${
            bypassPulseId > 0
              ? 'border-rose-300 bg-rose-50/55'
              : 'border-slate-200/85 bg-slate-50/75'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
            <button
              type="button"
              onClick={() => setSelectedNode('page')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono-num text-[11px] cursor-pointer transition-colors ${
                selectedNode === 'page'
                  ? 'border-[#2563EB] bg-white text-[#0F172A]'
                  : 'border-slate-200/90 bg-white/90 text-[#334155] hover:border-slate-300'
              }`}
            >
              <Globe className="w-3 h-3 text-[#64748B]" />
              <span>window.fetch()</span>
            </button>

            <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />

            <button
              type="button"
              onClick={() => setSelectedNode('guard')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono-num text-[11px] font-semibold cursor-pointer transition-colors ${
                selectedNode === 'guard'
                  ? 'border-[#DC2626] bg-rose-50 text-[#991B1B]'
                  : 'border-rose-200/90 bg-white text-[#B91C1C] hover:bg-rose-50/70'
              }`}
            >
              <ShieldBan className="w-3 h-3 shrink-0" />
              <span>Blocked · Fail-Closed CSP + JS Guard</span>
            </button>

            <span className="hidden sm:inline font-mono-num text-[11px] text-[#64748B] truncate">
              → 1click.chaindefuser.com (unreachable)
            </span>
          </div>

          <div className="flex items-center gap-2 font-mono-num text-[11px] shrink-0">
            <span className="inline-flex items-center gap-1 text-[#0B746A] font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              0 B sent
            </span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="text-[#475569]">{blockedCount} blocked</span>
          </div>
        </motion.div>

        {/* BOTTOM INSPECTOR: SELECTED HOP TECHNICAL SPEC SHEET */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedNode}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="rounded-[18px] border border-slate-200/85 bg-white/85 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[#0F172A]">{activeDetail.title}</h3>
              <span
                className={`px-2.5 py-0.5 rounded-full border font-mono-num text-[10.5px] font-medium ${activeDetail.tagClass}`}
              >
                {activeDetail.tag}
              </span>
            </div>

            <p className="text-[12.5px] leading-relaxed text-[#475569]">{activeDetail.summary}</p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 font-mono-num">
              {activeDetail.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-[12px] border border-slate-200/80 bg-slate-50/75 px-3 py-2"
                >
                  <div className="text-[10.5px] font-sans text-[#64748B]">{m.label}</div>
                  <div className="text-[12px] font-semibold text-[#0F172A] mt-0.5 truncate" title={m.value}>
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </LiquidCard>
  );
}
