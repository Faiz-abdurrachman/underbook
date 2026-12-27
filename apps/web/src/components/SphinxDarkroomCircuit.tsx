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

function OpenWire({
  active,
  pulsing,
  compact = false,
}: {
  active: boolean;
  pulsing: boolean;
  compact?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={`hidden xl:flex items-center relative ${compact ? 'w-5 shrink-0' : 'flex-1 min-w-[20px] max-w-[48px]'}`}
    >
      <div
        className="w-full h-[1.5px] rounded-full transition-colors duration-300"
        style={{
          backgroundColor: active ? 'rgba(37, 99, 235, 0.36)' : 'rgba(148, 163, 184, 0.4)',
        }}
      />
      <ArrowRight
        className="w-3.5 h-3.5 -ml-2 shrink-0 transition-colors duration-300"
        style={{ color: active ? '#2563EB' : '#94A3B8' }}
      />
      {pulsing && (
        <motion.span
          className="absolute left-0 w-2 h-2 rounded-full bg-[#2563EB]"
          initial={{ x: 0, opacity: 0 }}
          animate={{ x: [0, 20], opacity: [0, 1, 0] }}
          transition={{ duration: 0.85, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
    </div>
  );
}

function MobileArrow({ active }: { active: boolean }) {
  return (
    <div aria-hidden="true" className="flex xl:hidden justify-center py-1">
      <ArrowDown className="w-3.5 h-3.5" style={{ color: active ? '#2563EB' : '#94A3B8' }} />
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

  const nodeCardClass = (id: InspectNodeId) =>
    selectedNode === id
      ? 'border-[#2563EB] bg-white shadow-[0_8px_22px_-12px_rgba(37,99,235,0.34)] ring-1 ring-[#2563EB]/20'
      : 'border-slate-200/90 bg-white hover:border-slate-300 shadow-[0_2px_8px_-4px_rgba(15,23,42,0.06)]';

  return (
    <LiquidCard className="p-5 sm:p-7">
      <div className="space-y-5">
        {/* Clean Daylight Engineering Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[16px] sm:text-[17px] font-semibold tracking-[-0.02em] text-[#0F172A]">
                Network routing topology
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200/80 font-mono-num text-[11px] font-medium text-[#334155]">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: statusColor }}
                />
                {isReady ? `Exit ${activeExit}` : isBooting ? 'Warming tunnel…' : 'Tunnel blocked'}
              </span>
            </div>
            <p className="font-mono-num text-[11.5px] text-[#64748B]">
              @nymproject/mix-fetch@3.1.2 · 2,413 B Sphinx packets · Click any node to inspect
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

        {/* SPACIOUS SUNLIT ARCHITECTURAL DIAGRAM STAGE (2 Wide Breathing Lanes) */}
        <div className="rounded-[22px] border border-slate-200/80 bg-[#F7FAFF] p-4 sm:p-6 lg:p-7 space-y-6">
          {/* LANE 1 (UPPER): CLEARNET QUARANTINE LANE — WIDE & OPEN */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <span className="font-semibold text-[#475569]">Clearnet quarantine lane</span>
              <span className="inline-flex items-center gap-1.5 font-mono-num text-[11px] text-[#0B746A] font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                0 B leaked · {blockedCount} blocked
              </span>
            </div>

            <div className="flex flex-col md:flex-row md:items-center gap-3">
              {/* Node: Page JS */}
              <button
                type="button"
                onClick={() => setSelectedNode('page')}
                className={`rounded-[14px] border px-3.5 py-2.5 text-left transition-all cursor-pointer shrink-0 ${nodeCardClass('page')}`}
              >
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#64748B] shrink-0" />
                  <div>
                    <div className="text-[12.5px] font-semibold text-[#0F172A] leading-tight">Page JS</div>
                    <div className="text-[11px] text-[#64748B] font-mono-num">window.fetch()</div>
                  </div>
                </div>
              </button>

              {/* Open Dashed Wire -> Guard */}
              <div aria-hidden="true" className="hidden md:flex items-center flex-1 min-w-[28px]">
                <div
                  className={`w-full border-t-[1.5px] border-dashed transition-colors ${
                    bypassPulseId > 0 ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                <ArrowRight
                  className={`w-3.5 h-3.5 -ml-1.5 shrink-0 ${
                    bypassPulseId > 0 ? 'text-rose-500' : 'text-slate-400'
                  }`}
                />
              </div>

              {/* Node: Fail-Closed Guard */}
              <motion.button
                key={`guard-${bypassPulseId}`}
                type="button"
                initial={bypassPulseId > 0 ? { scale: 0.96 } : false}
                animate={{ scale: 1 }}
                transition={JELLY_SPRING}
                onClick={() => setSelectedNode('guard')}
                className={`rounded-[14px] border px-4 py-2.5 text-left transition-all cursor-pointer shrink-0 ${
                  selectedNode === 'guard' || bypassPulseId > 0
                    ? 'border-rose-400 bg-rose-50/90 text-[#991B1B] shadow-[0_6px_18px_-10px_rgba(225,29,72,0.3)]'
                    : 'border-rose-200/90 bg-white text-[#B91C1C] hover:bg-rose-50/50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ShieldBan className="w-4 h-4 text-[#DC2626] shrink-0" />
                  <div>
                    <div className="text-[12.5px] font-semibold leading-tight">Fail-Closed Guard</div>
                    <div className="text-[11px] opacity-85 font-mono-num">CSP + JS Wall</div>
                  </div>
                </div>
              </motion.button>

              {/* Open Air-Gap Wire */}
              <div aria-hidden="true" className="hidden md:flex items-center flex-1 min-w-[36px] gap-2">
                <div className="flex-1 border-t border-dotted border-slate-300" />
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200/80 text-[10.5px] font-mono-num text-[#64748B] whitespace-nowrap">
                  0 B sent
                </span>
                <div className="flex-1 border-t border-dotted border-slate-300" />
              </div>

              {/* Unreachable Target */}
              <div className="rounded-[14px] border border-dashed border-slate-300/90 bg-white/60 px-3.5 py-2.5 text-left shrink-0 opacity-75">
                <div className="text-[12px] font-semibold text-[#475569] leading-tight">
                  1click.chaindefuser.com
                </div>
                <div className="text-[10.5px] text-[#64748B] font-mono-num">Direct unreachable</div>
              </div>
            </div>
          </div>

          {/* CLEAN SPACIOUS LANE DIVIDER */}
          <div className="border-t border-slate-200/80" />

          {/* LANE 2 (LOWER): ACTIVE 3-HOP SPHINX MIXNET — OPEN HORIZONTAL TOPOLOGY */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <span className="font-semibold text-[#0F172A]">Active 3-hop Sphinx mixnet</span>
              <span className="font-mono-num text-[11px] text-[#64748B]">
                {isActiveBurst ? 'Routing live packets…' : isReady ? '3-hop Sphinx active' : 'Initializing…'}
              </span>
            </div>

            <div className="flex flex-col xl:flex-row xl:items-center gap-2 xl:gap-0">
              {/* Hop 1: Web Worker */}
              <button
                type="button"
                onClick={() => setSelectedNode('worker')}
                className={`rounded-[15px] border px-4 py-3 text-left transition-all cursor-pointer shrink-0 ${nodeCardClass('worker')}`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                    <Cpu className="w-4 h-4 text-[#2563EB]" />
                  </div>
                  <div>
                    <div className="text-[12.5px] font-semibold text-[#0F172A] leading-tight">Web Worker</div>
                    <div className="text-[11px] text-[#64748B] font-mono-num mt-0.5">smolmix-wasm</div>
                  </div>
                </div>
              </button>

              <MobileArrow active={isReady} />
              <OpenWire active={isReady} pulsing={isActiveBurst} />

              {/* Hop 2: Entry Gateway */}
              <button
                type="button"
                onClick={() => setSelectedNode('entry')}
                className={`rounded-[15px] border px-3.5 py-3 text-left transition-all cursor-pointer shrink-0 ${nodeCardClass('entry')}`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                    <Radio className="w-4 h-4 text-[#0284C7]" />
                  </div>
                  <div>
                    <div className="text-[12.5px] font-semibold text-[#0F172A] leading-tight">Entry GW</div>
                    <div className="text-[11px] text-[#64748B] font-mono-num mt-0.5">WSS TLS 1.3</div>
                  </div>
                </div>
              </button>

              <MobileArrow active={isReady} />
              <OpenWire active={isReady} pulsing={isActiveBurst} />

              {/* Hop 3: Spacious 3-Hop Sphinx Mixing Zone */}
              <div className="rounded-[18px] border border-dashed border-[#5EEAD4] bg-[#F0FDFA]/65 px-3.5 py-3 shrink-0">
                <div className="flex items-center justify-between gap-3 mb-2 px-0.5">
                  <span className="text-[11px] font-semibold text-[#0F766E]">3-Hop Sphinx Onion</span>
                  <span className="text-[10.5px] text-[#0D9488] font-mono-num">Poisson delay</span>
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2">
                  {(
                    [
                      { id: 'mix1' as const, label: 'Mix 1', peel: '3→2' },
                      { id: 'mix2' as const, label: 'Mix 2', peel: '2→1' },
                      { id: 'mix3' as const, label: 'Mix 3', peel: '1→0' },
                    ] as const
                  ).map((hop, idx) => {
                    const selected = selectedNode === hop.id;
                    return (
                      <div key={hop.id} className="flex items-center gap-1.5 sm:gap-2 flex-1">
                        <button
                          type="button"
                          onClick={() => setSelectedNode(hop.id)}
                          className={`flex-1 min-w-[66px] rounded-[12px] border px-2.5 py-2 text-center transition-all cursor-pointer font-mono-num ${
                            selected
                              ? 'border-[#2563EB] bg-white text-[#0F172A] shadow-sm ring-1 ring-[#2563EB]/20'
                              : 'border-teal-200/80 bg-white/90 text-[#334155] hover:border-teal-300'
                          }`}
                        >
                          <div className="text-[11.5px] font-semibold leading-tight">{hop.label}</div>
                          <div className="text-[10px] text-[#0B746A] mt-0.5">{hop.peel}</div>
                        </button>
                        {idx < 2 && <ArrowRight className="w-3 h-3 text-[#14B8A6] shrink-0" />}
                      </div>
                    );
                  })}
                </div>
              </div>

              <MobileArrow active={isReady} />
              <OpenWire active={isReady} pulsing={isActiveBurst} />

              {/* Hop 4: Exit IPR */}
              <button
                type="button"
                onClick={() => setSelectedNode('exit')}
                className={`rounded-[15px] border px-3.5 py-3 text-left transition-all cursor-pointer shrink-0 ${nodeCardClass('exit')}`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center shrink-0">
                    <Server className="w-4 h-4 text-[#0D9488]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-[#0F172A] leading-tight">Exit IPR</div>
                    <div
                      className="text-[11px] font-semibold text-[#0B746A] font-mono-num mt-0.5 max-w-[114px] truncate"
                      title={activeExit}
                    >
                      {activeExit}
                    </div>
                  </div>
                </div>
              </button>

              <MobileArrow active={isReady} />
              <OpenWire active={isReady} pulsing={isActiveBurst} compact />

              {/* Hop 5: Compact 4-Endpoint Fan Stack */}
              <button
                type="button"
                onClick={() => setSelectedNode('endpoints')}
                className={`rounded-[15px] border p-2.5 text-left transition-all cursor-pointer xl:min-w-[168px] shrink-0 ${nodeCardClass('endpoints')}`}
              >
                <div className="space-y-1.5 font-mono-num text-[11px]">
                  {flows.map((f) => {
                    const dot =
                      f.status === 'ok' ? '#0D9488' : f.status === 'err' ? '#DC2626' : '#94A3B8';
                    return (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-3 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200/75"
                      >
                        <span className="inline-flex items-center gap-1.5 text-[#334155] font-medium truncate">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: dot }}
                          />
                          <span className="truncate">{f.shortLabel}</span>
                        </span>
                        <span
                          className="shrink-0 font-semibold"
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
        </div>

        {/* BOTTOM INSPECTOR: SELECTED HOP TECHNICAL SPEC SHEET */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedNode}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.12, ease: 'easeOut' }}
            className="rounded-[18px] border border-slate-200/85 bg-white p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14.5px] font-semibold text-[#0F172A]">{activeDetail.title}</h3>
              <span
                className={`px-2.5 py-0.5 rounded-full border font-mono-num text-[11px] font-medium ${activeDetail.tagClass}`}
              >
                {activeDetail.tag}
              </span>
            </div>

            <p className="text-[13px] leading-relaxed text-[#475569]">{activeDetail.summary}</p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 font-mono-num">
              {activeDetail.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-[12px] border border-slate-200/80 bg-[#F8FAFD] px-3.5 py-2.5"
                >
                  <div className="text-[11px] text-[#64748B]">{m.label}</div>
                  <div className="text-[12.5px] font-semibold text-[#0F172A] mt-0.5 truncate" title={m.value}>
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
