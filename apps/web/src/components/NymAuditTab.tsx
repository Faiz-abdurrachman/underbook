import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Download, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import { bscTestnet } from 'viem/chains';
import {
  clearnetIpBaselineFetch,
  createMixnetPublicClient,
  getLeakGuardState,
  nymMixFetch,
  redactIpAddress,
  runControlledBypassTest,
  type TunnelTelemetry,
} from '@underbook/privacy-transport';
import {
  fetchLiveIntentsSalt,
  fetchLiveTdxWitnessCheckpoint,
  fetchTokenCatalogSummary,
} from '@underbook/intents-core';
import { API_BASE_URL, type ApiHealthState } from '../App';
import { JELLY_GENTLE } from '../lib/jelly';
import { JellyButton, LiquidCard, LiquidSubcard, LiquidTabBar } from './LiquidPrimitives';
import { RollingNumber } from './RollingNumber';
import { SphinxDarkroomCircuit } from './SphinxDarkroomCircuit';

interface NymAuditTabProps {
  tunnel: TunnelTelemetry;
  apiHealth: ApiHealthState | null;
  guardAddress: `0x${string}` | '';
  diagnosticModeAccepted: boolean;
}

interface FlowBenchmarkRow {
  id: string;
  shortLabel: string;
  label: string;
  host: string;
  mixMs: number | null;
  output: string;
  status: 'idle' | 'ok' | 'err';
}

const PROOF_TABS = [
  { id: 'flows', label: 'Live 4-Flow Test' },
  { id: 'coverage', label: '13/13 Coverage' },
] as const;

const COVERAGE_TABS = [
  { id: 'all', label: 'All (13)' },
  { id: 'mixnet', label: 'Mixnet (8)' },
  { id: 'clearnet', label: 'Clearnet (5)' },
] as const;

const FLOW_COVERAGE_TABLE = [
  { flow: 'BSC Testnet RPC reads (viem)', host: 'bsc-testnet-rpc.publicnode.com', runtime: 'Browser', route: 'mixnet', reason: 'Unlinks IP from queried BSC addresses' },
  { flow: 'NEAR dynamic salt (current_salt)', host: 'rpc.mainnet.near.org', runtime: 'Browser', route: 'mixnet', reason: 'Hides pre-login IP timing from NEAR RPC' },
  { flow: 'Private Shard erc191 auth', host: '1click.chaindefuser.com/v0/auth', runtime: 'Browser', route: 'mixnet', reason: 'Closes NEAR tee.md L51 front-1 IP leak' },
  { flow: 'Private balances query', host: '1click.chaindefuser.com/v0/account', runtime: 'Browser', route: 'mixnet', reason: 'Unlinks Private Shard reads from IP' },
  { flow: 'Token & Ondo RWA catalog', host: '1click.chaindefuser.com/v0/tokens', runtime: 'Browser', route: 'mixnet', reason: 'Prevents asset-interest fingerprinting' },
  { flow: 'Intel TDX Witness Log', host: 'log.agentsonintents.com/checkpoint', runtime: 'Browser', route: 'mixnet', reason: 'Prevents commit-to-witness correlation' },
  { flow: 'Partner Quotes & Orders (Egress)', host: '1click.chaindefuser.com/v0/{quote,orders}', runtime: 'Node API', route: 'mixnet', reason: 'Keeps X-API-Key server-side via Nym IPR' },
  { flow: 'Nym IP Echo Verification', host: 'api.ipify.org', runtime: 'Browser + Node', route: 'mixnet', reason: 'Proves IPR exit differs from clearnet IP' },
  { flow: 'Nym Tunnel Bootstrap & Gateway WS', host: 'validator.nymtech.net / wss://*', runtime: 'Browser + Node', route: 'clearnet', reason: 'Required: tunnel topology & entry WSS' },
  { flow: 'Static Vite SPA Bundle', host: "'self' (Vercel Edge CDN)", runtime: 'Browser', route: 'clearnet', reason: 'Required: loads app + smolmix-wasm' },
  { flow: 'Opt-In Direct IP Baseline', host: 'api.ipify.org (audit button only)', runtime: 'Browser', route: 'clearnet', reason: 'Audit baseline; 6 hosts remain CSP-blocked' },
  { flow: 'Browser Wallet Extension Tx', host: 'User extension provider RPC', runtime: 'Extension', route: 'clearnet', reason: 'Outside page JS/CSP context (Nym docs)' },
  { flow: 'Same-Origin API Handoff (/api/*)', host: "'self' (/api/intents/*, /api/sandbox/*)", runtime: 'Browser -> API', route: 'clearnet', reason: 'Keeps Partner X-API-Key & testnet relayer server-side; outbound NEAR calls exit via Node Nym IPR' },
] as const;

export function NymAuditTab({
  tunnel,
  apiHealth,
  guardAddress,
  diagnosticModeAccepted,
}: NymAuditTabProps) {
  const [ipRunning, setIpRunning] = useState(false);
  const [ipDiff, setIpDiff] = useState<{
    directIp: string | null;
    mixnetIp: string | null;
    directMs: number | null;
    mixMs: number | null;
    changed: boolean;
    error?: string;
  } | null>(null);

  const [bypassResult, setBypassResult] = useState<{
    passed: boolean;
    blockedError: string | null;
    blockedCount: number;
  } | null>(null);
  const [bypassPulseId, setBypassPulseId] = useState(0);

  const [proofTab, setProofTab] = useState<'flows' | 'coverage'>('flows');
  const [benchRunning, setBenchRunning] = useState(false);
  const [flows, setFlows] = useState<FlowBenchmarkRow[]>([
    { id: 'bsc', shortLabel: 'BSC97 RPC', label: 'BSC Testnet RPC', host: 'bsc-testnet-rpc.publicnode.com', mixMs: null, output: 'Idle', status: 'idle' },
    { id: 'near', shortLabel: 'NEAR RPC', label: 'NEAR RPC Salt', host: 'rpc.mainnet.near.org', mixMs: null, output: 'Idle', status: 'idle' },
    { id: 'tdx', shortLabel: 'Intel TDX', label: 'Intel TDX Witness', host: 'log.agentsonintents.com', mixMs: null, output: 'Idle', status: 'idle' },
    { id: 'oneclick', shortLabel: '1Click API', label: '1Click Catalog', host: '1click.chaindefuser.com', mixMs: null, output: 'Idle', status: 'idle' },
  ]);

  const [coverageFilter, setCoverageFilter] = useState<'all' | 'mixnet' | 'clearnet'>('all');

  async function runIpEchoAudit() {
    setIpRunning(true);
    try {
      const tMix0 = performance.now();
      const mixResp = await nymMixFetch('https://api.ipify.org?format=json', { timeoutMs: 25_000 });
      const mixJson = (await mixResp.json()) as { ip?: string };
      const mixMs = Math.round(performance.now() - tMix0);

      const tDir0 = performance.now();
      const dirResp = await clearnetIpBaselineFetch('https://api.ipify.org?format=json');
      const dirJson = (await dirResp.json()) as { ip?: string };
      const directMs = Math.round(performance.now() - tDir0);

      setIpDiff({
        directIp: dirJson.ip || null,
        mixnetIp: mixJson.ip || null,
        directMs,
        mixMs,
        changed: Boolean(dirJson.ip && mixJson.ip && dirJson.ip !== mixJson.ip),
      });
    } catch (err) {
      setIpDiff({
        directIp: null,
        mixnetIp: tunnel.exitIp,
        directMs: null,
        mixMs: null,
        changed: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIpRunning(false);
    }
  }

  async function handleBypassTest() {
    setBypassPulseId((n) => n + 1);
    const res = await runControlledBypassTest('https://1click.chaindefuser.com/v0/tokens');
    setBypassResult(res);
  }

  async function runFourFlowBenchmark() {
    setBenchRunning(true);
    const updated: FlowBenchmarkRow[] = [];
    const mixFn = (url: RequestInfo | URL, init?: RequestInit) =>
      nymMixFetch(url, { ...init, timeoutMs: 25_000 });

    {
      const t0 = performance.now();
      try {
        const client = createMixnetPublicClient(bscTestnet);
        const block = await client.getBlockNumber();
        updated.push({
          id: 'bsc',
          shortLabel: 'BSC97 RPC',
          label: 'BSC Testnet RPC',
          host: 'bsc-testnet-rpc.publicnode.com',
          mixMs: Math.round(performance.now() - t0),
          output: `block #${block.toString()}`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'bsc',
          shortLabel: 'BSC97 RPC',
          label: 'BSC Testnet RPC',
          host: 'bsc-testnet-rpc.publicnode.com',
          mixMs: Math.round(performance.now() - t0),
          output: e instanceof Error ? e.message : String(e),
          status: 'err',
        });
      }
      setFlows([...updated, ...flows.slice(updated.length)]);
    }

    {
      const t0 = performance.now();
      try {
        const salt = await fetchLiveIntentsSalt(mixFn);
        updated.push({
          id: 'near',
          shortLabel: 'NEAR RPC',
          label: 'NEAR RPC Salt',
          host: 'rpc.mainnet.near.org',
          mixMs: Math.round(performance.now() - t0),
          output: `salt="${salt}"`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'near',
          shortLabel: 'NEAR RPC',
          label: 'NEAR RPC Salt',
          host: 'rpc.mainnet.near.org',
          mixMs: Math.round(performance.now() - t0),
          output: e instanceof Error ? e.message : String(e),
          status: 'err',
        });
      }
      setFlows([...updated, ...flows.slice(updated.length)]);
    }

    {
      const t0 = performance.now();
      try {
        const tdx = await fetchLiveTdxWitnessCheckpoint(mixFn);
        updated.push({
          id: 'tdx',
          shortLabel: 'Intel TDX',
          label: 'Intel TDX Witness',
          host: 'log.agentsonintents.com',
          mixMs: Math.round(performance.now() - t0),
          output: `${tdx.treeSize.toLocaleString()} leaves`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'tdx',
          shortLabel: 'Intel TDX',
          label: 'Intel TDX Witness',
          host: 'log.agentsonintents.com',
          mixMs: Math.round(performance.now() - t0),
          output: e instanceof Error ? e.message : String(e),
          status: 'err',
        });
      }
      setFlows([...updated, ...flows.slice(updated.length)]);
    }

    {
      const t0 = performance.now();
      try {
        const cat = await fetchTokenCatalogSummary(mixFn);
        updated.push({
          id: 'oneclick',
          shortLabel: '1Click API',
          label: '1Click Catalog',
          host: '1click.chaindefuser.com',
          mixMs: Math.round(performance.now() - t0),
          output: `${cat.totalTokens} tokens (${cat.ondoBscCount} Ondo)`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'oneclick',
          shortLabel: '1Click API',
          label: '1Click Catalog',
          host: '1click.chaindefuser.com',
          mixMs: Math.round(performance.now() - t0),
          output: e instanceof Error ? e.message : String(e),
          status: 'err',
        });
      }
      setFlows(updated);
    }

    setBenchRunning(false);
  }

  function exportRoutingReportMarkdown() {
    const leak = getLeakGuardState();
    const md = `# Underbook — Live Browser Nym Routing Verification Report

- **Generated:** ${new Date().toISOString()}
- **Mode:** ${diagnosticModeAccepted ? 'SANDBOX_DIAGNOSTIC_ONLY' : 'BROWSER_DIRECT_MIXNET + NODE_MIXNET_PARTNER_EGRESS'}
- **Browser Tunnel Setup:** ${tunnel.setupMs ?? 'N/A'} ms | **Nym IPR Exit:** ${ipDiff?.mixnetIp || tunnel.exitIp || 'N/A'}
- **Direct Clearnet IP (Redacted):** ${redactIpAddress(ipDiff?.directIp)} | **IP Changed:** ${String(Boolean(ipDiff?.changed))}
- **Fail-Closed Leak Guard:** installed=${leak.installed}, failClosed=${leak.failClosed}, blockedCount=${leak.blockedCount}
- **HTTP CSP Policy (\`vercel.json\`):** \`connect-src 'self' wss: https://validator.nymtech.net https://nym-api.nymtech.net https://api.ipify.org\` (omits all 6 privacy hosts at browser engine level)
- **Controlled Bypass Test:** ${bypassResult ? (bypassResult.passed ? 'PASS (BLOCKED)' : 'FAIL') : 'Not yet triggered'}
- **UnderbookGuard (BSC Testnet 97):** ${guardAddress || 'Pending'}
- **Server API (${API_BASE_URL}):** RSS=${apiHealth?.rssMb ?? 'N/A'} MB, serverExitIp=${apiHealth?.nymTunnel?.exitIp ?? 'N/A'}

## Measured Browser Flows via @nymproject/mix-fetch@3.1.2

*(Browser cannot measure Clearnet RTT to the 6 protected hosts because HTTP CSP + Fail-Closed Leak Guard hard-block them; Node 26 CLI 3-run Clearnet baseline from \`docs/NYM_ROUTING_REPORT.md\` is included alongside live browser Mixnet RTTs.)*

| Flow | Target Host | CLI Clearnet Baseline (3-Run Median) | Live Browser Mixnet RTT | Status | Verified Response |
|---|---|---:|---:|---|---|
${flows
  .map((f) => {
    const baseline =
      f.id === 'bsc'
        ? '238 ms'
        : f.id === 'near'
          ? '3,165 ms'
          : f.id === 'tdx'
            ? '362 ms'
            : '1,022 ms';
    return `| ${f.label} | \`${f.host}\` | ${baseline} | ${f.mixMs != null ? `${f.mixMs} ms` : 'Not run'} | ${f.status} | ${f.output} |`;
  })
  .join('\n')}

## Complete Outbound Flow Coverage Table (13/13 Accounted)

| Flow | Host | Runtime | Transport | Justification |
|---|---|---|---|---|
${FLOW_COVERAGE_TABLE.map((r) => `| ${r.flow} | \`${r.host}\` | ${r.runtime} | **${r.route}** | ${r.reason} |`).join('\n')}
`;
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'NYM_ROUTING_REPORT.md';
    a.click();
    URL.revokeObjectURL(url);
  }

  const leakState = getLeakGuardState();
  const blockedCount = bypassResult?.blockedCount ?? leakState.blockedCount;

  const maxFlowMs = useMemo(() => {
    const measured = flows.map((f) => f.mixMs ?? 0);
    return Math.max(1000, ...measured);
  }, [flows]);

  const filteredCoverage = useMemo(() => {
    if (coverageFilter === 'all') return FLOW_COVERAGE_TABLE;
    return FLOW_COVERAGE_TABLE.filter((r) => r.route === coverageFilter);
  }, [coverageFilter]);

  return (
    <div className="space-y-5">
      {/* Crisp Header Row — Zero Duplicate Badges */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.025em] text-[#0F172A]">
          Privacy audit
        </h1>

        <JellyButton variant="primary" onClick={exportRoutingReportMarkdown} className="!py-2 !px-4 !text-xs">
          <Download className="w-3.5 h-3.5" />
          Download Report (.md)
        </JellyButton>
      </div>

      {/* HERO SIGNATURE VISUALIZER: Wide 2-Lane Daylight Network Topology */}
      <SphinxDarkroomCircuit
        tunnel={tunnel}
        exitIp={ipDiff?.mixnetIp ?? null}
        directIpRedacted={ipDiff?.directIp ? redactIpAddress(ipDiff.directIp) : null}
        ipRunning={ipRunning}
        benchRunning={benchRunning}
        bypassPulseId={bypassPulseId}
        blockedCount={blockedCount}
        onTriggerBypass={handleBypassTest}
        flows={flows.map((f) => ({
          id: f.id,
          shortLabel: f.shortLabel,
          label: f.label,
          host: f.host,
          mixMs: f.mixMs,
          output: f.output,
          status: f.status,
        }))}
      />

      {/* Paired Concise Diagnostics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Card 1: IP Mask Check */}
        <LiquidCard className="p-5">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-[#0F172A]">IP Mask Check</h2>
              <JellyButton
                variant="glass"
                onClick={runIpEchoAudit}
                disabled={ipRunning || tunnel.status !== 'ready'}
                className="!px-3.5 !py-1.5 !text-xs"
              >
                <Play className="w-3 h-3" />
                {ipRunning ? 'Probing…' : 'Run Check'}
              </JellyButton>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono-num">
              <LiquidSubcard className="p-3">
                <div className="text-[11px] text-[#64748B]">Direct IP</div>
                <div className="text-[15px] font-semibold mt-1 text-[#0F172A] truncate">
                  {ipDiff ? redactIpAddress(ipDiff.directIp) : '—'}
                </div>
                {ipDiff?.directMs != null && (
                  <div className="text-[10.5px] mt-0.5 text-[#64748B]">{ipDiff.directMs} ms</div>
                )}
              </LiquidSubcard>

              <LiquidSubcard className="p-3">
                <div className="text-[11px] text-[#64748B]">Nym Exit</div>
                <div className="text-[15px] font-semibold mt-1 text-[#0B746A] truncate">
                  {ipDiff?.mixnetIp || tunnel.exitIp || 'Warming…'}
                </div>
                {ipDiff?.mixMs != null && (
                  <div className="text-[10.5px] mt-0.5 text-[#64748B]">{ipDiff.mixMs} ms</div>
                )}
              </LiquidSubcard>
            </div>

            {ipDiff && (
              <div
                className={`${ipDiff.changed ? 'jelly-badge-mint' : 'jelly-badge-rose'} rounded-[14px] px-3 py-2 text-xs flex items-center gap-2 font-mono-num`}
              >
                {ipDiff.changed ? (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {ipDiff.error
                    ? ipDiff.error
                    : ipDiff.changed
                      ? 'PASS · Browser IP masked behind Nym IPR.'
                      : 'WARN · Egress IPs did not differ.'}
                </span>
              </div>
            )}
          </div>
        </LiquidCard>

        {/* Card 2: Leak Guard */}
        <LiquidCard className="p-5">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-[#0F172A]">Leak Guard</h2>
              <JellyButton variant="glass" onClick={handleBypassTest} className="!px-3.5 !py-1.5 !text-xs">
                <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626]" />
                Test Bypass
              </JellyButton>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-2.5 font-mono-num">
              <LiquidSubcard className="p-2.5 sm:p-3 min-w-0">
                <div className="text-[10.5px] text-[#64748B]">Mode</div>
                <div className="text-[11.5px] sm:text-[13.5px] font-semibold mt-1 text-[#0B746A] truncate">
                  {leakState.failClosed ? 'FAIL_CLOSED' : 'OFF'}
                </div>
              </LiquidSubcard>
              <LiquidSubcard className="p-2.5 sm:p-3 min-w-0">
                <div className="text-[10.5px] text-[#64748B]">CSP</div>
                <div className="text-[11.5px] sm:text-[13.5px] font-semibold mt-1 text-[#0F172A] truncate">
                  6 Hosts
                </div>
              </LiquidSubcard>
              <LiquidSubcard className="p-2.5 sm:p-3 min-w-0">
                <div className="text-[10.5px] text-[#64748B]">Blocked</div>
                <div className="text-[11.5px] sm:text-[13.5px] font-semibold mt-1 text-[#0F172A]">
                  <RollingNumber value={blockedCount} />
                </div>
              </LiquidSubcard>
            </div>

            {bypassResult && (
              <div
                className={`${bypassResult.passed ? 'jelly-badge-mint' : 'jelly-badge-rose'} rounded-[14px] px-3 py-2 text-[11px] font-mono-num break-words`}
              >
                {bypassResult.passed ? 'PASS (BLOCKED) · ' : 'FAIL · '}
                {bypassResult.blockedError}
              </div>
            )}
          </div>
        </LiquidCard>
      </div>

      {/* UNIFIED TABBED PROOF LEDGER (Live 4-Flow Test | 12/12 Coverage) */}
      <LiquidCard className="overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/75 flex flex-wrap items-center justify-between gap-3">
          <LiquidTabBar
            tabs={PROOF_TABS}
            activeId={proofTab}
            onChange={setProofTab}
            layoutId="auditProofSectionBubble"
          />

          {proofTab === 'flows' ? (
            <JellyButton
              variant="dark"
              onClick={runFourFlowBenchmark}
              disabled={benchRunning || tunnel.status !== 'ready'}
              className="!px-4 !py-2 !text-xs"
            >
              <Play className="w-3 h-3" />
              {benchRunning ? 'Running 4 Flows…' : 'Run 4 Live Flows'}
            </JellyButton>
          ) : (
            <LiquidTabBar
              tabs={COVERAGE_TABS}
              activeId={coverageFilter}
              onChange={setCoverageFilter}
              layoutId="coverageFilterBubble"
            />
          )}
        </div>

        {proofTab === 'flows' ? (
          <>
            {/* Mobile & Narrow Stacked Flow Cards (<md) — Zero Horizontal Clipping */}
            <div className="md:hidden divide-y divide-white/75 p-4 space-y-3">
              {flows.map((f) => {
                const pct =
                  f.mixMs != null ? Math.max(8, Math.min(100, Math.round((f.mixMs / maxFlowMs) * 100))) : 0;
                return (
                  <div key={f.id} className="pt-3 first:pt-0 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#0F172A]">{f.label}</div>
                        <div className="font-mono-num text-[11px] text-[#64748B] truncate">{f.host}</div>
                      </div>
                      <span className="font-mono-num text-xs font-semibold text-[#0F172A] shrink-0">
                        {f.mixMs != null ? `${f.mixMs} ms` : '—'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full overflow-hidden bg-slate-200/75">
                      {f.mixMs != null && (
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={JELLY_GENTLE}
                          className="h-full rounded-full"
                          style={{
                            background:
                              f.status === 'ok'
                                ? 'linear-gradient(90deg, #2563EB, #0D9488)'
                                : f.status === 'err'
                                  ? '#DC2626'
                                  : '#94A3B8',
                          }}
                        />
                      )}
                    </div>
                    <div
                      className="font-mono-num text-[11.5px] inline-flex items-center gap-1.5 break-all"
                      style={{
                        color:
                          f.status === 'ok'
                            ? '#0B746A'
                            : f.status === 'err'
                              ? '#DC2626'
                              : '#64748B',
                      }}
                    >
                      {f.status === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                      <span>{f.output}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Hairline Table (md+) */}
            <div className="hidden md:block px-5 py-2">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/75 text-[#64748B]">
                    <th className="py-2.5 pr-4 font-medium">Flow</th>
                    <th className="py-2.5 pr-4 font-medium">Host</th>
                    <th className="py-2.5 pr-4 font-medium w-44">Mixnet RTT</th>
                    <th className="py-2.5 font-medium">Live Output</th>
                  </tr>
                </thead>
                <tbody className="font-mono-num divide-y divide-white/60">
                  {flows.map((f) => {
                    const pct =
                      f.mixMs != null ? Math.max(8, Math.min(100, Math.round((f.mixMs / maxFlowMs) * 100))) : 0;
                    return (
                      <tr key={f.id} className="hover:bg-white/55 transition-colors">
                        <td className="py-2.5 pr-4 font-sans font-medium text-[#0F172A]">{f.label}</td>
                        <td className="py-2.5 pr-4 text-[11px] text-[#475569]">{f.host}</td>
                        <td className="py-2.5 pr-4">
                          <div className="flex items-center gap-2.5">
                            <div className="h-2 flex-1 rounded-full overflow-hidden bg-slate-200/70">
                              {f.mixMs != null && (
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${pct}%` }}
                                  transition={JELLY_GENTLE}
                                  className="h-full rounded-full"
                                  style={{
                                    background:
                                      f.status === 'ok'
                                        ? 'linear-gradient(90deg, #2563EB, #0D9488)'
                                        : f.status === 'err'
                                          ? '#DC2626'
                                          : '#94A3B8',
                                  }}
                                />
                              )}
                            </div>
                            <span className="w-16 text-right font-semibold text-[#0F172A]">
                              {f.mixMs != null ? `${f.mixMs} ms` : '—'}
                            </span>
                          </div>
                        </td>
                        <td
                          className="py-2.5"
                          style={{
                            color:
                              f.status === 'ok'
                                ? '#0B746A'
                                : f.status === 'err'
                                  ? '#DC2626'
                                  : '#64748B',
                          }}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {f.status === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                            {f.output}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <>
            {/* Mobile & Narrow Stacked Coverage Cards (<md) — Zero Horizontal Clipping */}
            <div className="md:hidden divide-y divide-white/75 p-4 space-y-3">
              {filteredCoverage.map((row) => (
                <div key={row.flow} className="pt-3 first:pt-0 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#0F172A]">{row.flow}</span>
                    <span
                      className={`shrink-0 px-2.5 py-0.5 rounded-full font-mono-num text-[10.5px] font-semibold ${
                        row.route === 'mixnet' ? 'jelly-badge-mint' : 'jelly-btn-glass text-[#475569]'
                      }`}
                    >
                      {row.route}
                    </span>
                  </div>
                  <div className="font-mono-num text-[11px] text-[#475569] break-all">
                    {row.host} · {row.runtime}
                  </div>
                  <p className="text-[12px] text-[#64748B] leading-relaxed">{row.reason}</p>
                </div>
              ))}
            </div>

            {/* Desktop Hairline Coverage Table (md+) */}
            <div className="hidden md:block px-5 py-2">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/75 text-[#64748B]">
                    <th className="py-2.5 pr-4 font-medium">Flow</th>
                    <th className="py-2.5 pr-4 font-medium">Host</th>
                    <th className="py-2.5 pr-4 font-medium">Runtime</th>
                    <th className="py-2.5 pr-4 font-medium">Transport</th>
                    <th className="py-2.5 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/60">
                  {filteredCoverage.map((row) => (
                    <tr key={row.flow} className="hover:bg-white/55 transition-colors">
                      <td className="py-2.5 pr-4 font-medium text-[#0F172A]">{row.flow}</td>
                      <td className="py-2.5 pr-4 font-mono-num text-[11px] text-[#475569]">{row.host}</td>
                      <td className="py-2.5 pr-4 text-[#475569]">{row.runtime}</td>
                      <td className="py-2.5 pr-4 font-mono-num">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            row.route === 'mixnet' ? 'jelly-badge-mint' : 'jelly-btn-glass text-[#475569]'
                          }`}
                        >
                          {row.route}
                        </span>
                      </td>
                      <td className="py-2.5 text-[#475569]">{row.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </LiquidCard>
    </div>
  );
}
