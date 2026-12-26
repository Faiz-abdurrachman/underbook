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

const COVERAGE_TABS = [
  { id: 'all', label: 'All (12)' },
  { id: 'mixnet', label: 'Mixnet (8)' },
  { id: 'clearnet', label: 'Clearnet (4)' },
] as const;

const FLOW_COVERAGE_TABLE = [
  { flow: 'BSC Testnet RPC reads (viem)', host: 'bsc-testnet-rpc.publicnode.com (443)', runtime: 'Browser', route: 'mixnet', reason: 'Unlinks residential IP from queried BSC addresses' },
  { flow: 'NEAR dynamic salt (current_salt)', host: 'rpc.mainnet.near.org', runtime: 'Browser', route: 'mixnet', reason: 'Hides pre-login IP timing from NEAR RPC' },
  { flow: 'Private Shard erc191 auth', host: '1click.chaindefuser.com/v0/auth/authenticate', runtime: 'Browser', route: 'mixnet', reason: 'Closes NEAR tee.md L51 front-1 IP/timing leak' },
  { flow: 'Private balances query', host: '1click.chaindefuser.com/v0/account/balances', runtime: 'Browser', route: 'mixnet', reason: 'Unlinks Private Shard balance reads from IP' },
  { flow: 'Token & Ondo RWA catalog', host: '1click.chaindefuser.com/v0/tokens?ondoTokens', runtime: 'Browser', route: 'mixnet', reason: 'Prevents asset-interest fingerprinting' },
  { flow: 'Intel TDX Witness Log', host: 'log.agentsonintents.com/checkpoint', runtime: 'Browser', route: 'mixnet', reason: 'Prevents commit-to-witness timing correlation' },
  { flow: 'Partner-keyed Quotes & Orders (Egress)', host: '1click.chaindefuser.com/v0/{quote,orders}', runtime: 'Node 24/26 API', route: 'mixnet', reason: 'Keeps Partner X-API-Key off-client while hiding egress IP' },
  { flow: 'Nym IP Echo Verification', host: 'api.ipify.org', runtime: 'Browser + Node', route: 'mixnet', reason: 'Proves active IPR exit differs from clearnet IP' },
  { flow: 'Nym Tunnel Bootstrap & Gateway WS', host: 'validator.nymtech.net / wss://<gateway>', runtime: 'Browser + Node', route: 'clearnet', reason: 'Mandatory: tunnel topology discovery & entry WSS' },
  { flow: 'Static Vite SPA Bundle', host: "'self' (Vercel Edge CDN)", runtime: 'Browser', route: 'clearnet', reason: 'Mandatory: loads app + smolmix-wasm before tunnel boots' },
  { flow: 'Opt-In Direct IP Baseline', host: 'api.ipify.org (audit button only)', runtime: 'Browser', route: 'clearnet', reason: 'Audit baseline only; 6 app hosts stay excluded from CSP' },
  { flow: 'MetaMask / Rabby Extension Tx', host: 'User extension provider RPC', runtime: 'Extension', route: 'clearnet', reason: 'Outside page JS/CSP context (per Nym browser-routing docs)' },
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

  const [benchRunning, setBenchRunning] = useState(false);
  const [flows, setFlows] = useState<FlowBenchmarkRow[]>([
    { id: 'bsc', shortLabel: 'BSC97 RPC', label: 'BSC Testnet RPC (viem eth_blockNumber)', host: 'bsc-testnet-rpc.publicnode.com', mixMs: null, output: 'Not run', status: 'idle' },
    { id: 'near', shortLabel: 'NEAR RPC', label: 'NEAR Mainnet RPC (intents.near.current_salt)', host: 'rpc.mainnet.near.org', mixMs: null, output: 'Not run', status: 'idle' },
    { id: 'tdx', shortLabel: 'Intel TDX', label: 'Intel TDX Witness Log (/checkpoint)', host: 'log.agentsonintents.com', mixMs: null, output: 'Not run', status: 'idle' },
    { id: 'oneclick', shortLabel: '1Click API', label: 'NEAR 1Click Catalog (/v0/tokens?ondoTokens)', host: '1click.chaindefuser.com', mixMs: null, output: 'Not run', status: 'idle' },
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
          label: 'BSC Testnet RPC (viem eth_blockNumber)',
          host: 'bsc-testnet-rpc.publicnode.com',
          mixMs: Math.round(performance.now() - t0),
          output: `block #${block.toString()} (chainId 97)`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'bsc',
          shortLabel: 'BSC97 RPC',
          label: 'BSC Testnet RPC (viem eth_blockNumber)',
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
          label: 'NEAR Mainnet RPC (intents.near.current_salt)',
          host: 'rpc.mainnet.near.org',
          mixMs: Math.round(performance.now() - t0),
          output: `salt="${salt}"`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'near',
          shortLabel: 'NEAR RPC',
          label: 'NEAR Mainnet RPC (intents.near.current_salt)',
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
          label: 'Intel TDX Witness Log (/checkpoint)',
          host: 'log.agentsonintents.com',
          mixMs: Math.round(performance.now() - t0),
          output: `${tdx.treeSize.toLocaleString()} leaves`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'tdx',
          shortLabel: 'Intel TDX',
          label: 'Intel TDX Witness Log (/checkpoint)',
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
          label: 'NEAR 1Click Catalog (/v0/tokens?ondoTokens)',
          host: '1click.chaindefuser.com',
          mixMs: Math.round(performance.now() - t0),
          output: `${cat.totalTokens} tokens (${cat.bscCount} BSC / ${cat.ondoBscCount} Ondo)`,
          status: 'ok',
        });
      } catch (e) {
        updated.push({
          id: 'oneclick',
          shortLabel: '1Click API',
          label: 'NEAR 1Click Catalog (/v0/tokens?ondoTokens)',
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
- **Controlled Bypass Test:** ${bypassResult ? (bypassResult.passed ? 'PASS (BLOCKED)' : 'FAIL') : 'Not yet triggered'}
- **UnderbookGuard (BSC Testnet 97):** ${guardAddress || 'Pending'}
- **Server API (${API_BASE_URL}):** RSS=${apiHealth?.rssMb ?? 'N/A'} MB, serverExitIp=${apiHealth?.nymTunnel?.exitIp ?? 'N/A'}

## Measured Browser Flows via @nymproject/mix-fetch@3.1.2

| Flow | Target Host | Mixnet RTT | Status | Verified Response |
|---|---|---:|---|---|
${flows.map((f) => `| ${f.label} | \`${f.host}\` | ${f.mixMs != null ? `${f.mixMs} ms` : 'Not run'} | ${f.status} | ${f.output} |`).join('\n')}

## Outbound Flow Coverage Table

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
    <div className="space-y-6">
      {/* Header Row + Glossy Primary Report Export */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.18] text-[#0F172A]">
            Network privacy audit
          </h1>
          <p className="text-[13.5px] mt-1.5 leading-relaxed text-[#475569]">
            Live browser verification of <code className="font-mono-num">@nymproject/mix-fetch@3.1.2</code>,
            Fail-Closed Leak Guard enforcement, and strict HTTP CSP host exclusion closing NEAR{' '}
            <code className="font-mono-num">tee.md</code> line 51 (<code className="font-mono-num">front-1</code> IP leak).
          </p>
        </div>
        <JellyButton variant="primary" onClick={exportRoutingReportMarkdown} className="!py-2.5 !px-4">
          <Download className="w-3.5 h-3.5" />
          Download NYM_ROUTING_REPORT.md
        </JellyButton>
      </div>

      {/* HERO SIGNATURE VISUALIZER: Floating Dark Obsidian Liquid Glass 3-Hop Sphinx Darkroom */}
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

      {/* Paired Two-Column Liquid Glass Diagnostics Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Direct Clearnet vs Nym Exit IP Echo */}
        <LiquidCard className="p-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F172A]">Direct Clearnet vs. Nym Exit IP Echo</h2>
                <p className="text-xs mt-0.5 text-[#64748B]">
                  Compares browser clearnet baseline against 3-hop Nym IPR exit. Real IP redacted on export.
                </p>
              </div>
              <JellyButton
                variant="glass"
                onClick={runIpEchoAudit}
                disabled={ipRunning || tunnel.status !== 'ready'}
                className="!px-3.5 !py-1.5 !text-xs"
              >
                <Play className="w-3 h-3" />
                {ipRunning ? 'Probing…' : 'Run IP Echo'}
              </JellyButton>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono-num">
              <LiquidSubcard className="p-3.5">
                <div className="text-[11px] text-[#64748B]">Direct Clearnet (Redacted)</div>
                <div className="text-[16px] font-semibold mt-1 text-[#0F172A]">
                  {ipDiff ? redactIpAddress(ipDiff.directIp) : '—'}
                </div>
                <div className="text-[11px] mt-0.5 text-[#64748B]">
                  {ipDiff?.directMs != null ? `${ipDiff.directMs} ms baseline` : 'Click Run IP Echo'}
                </div>
              </LiquidSubcard>

              <LiquidSubcard className="p-3.5">
                <div className="text-[11px] text-[#64748B]">Nym Mixnet IPR Exit</div>
                <div className="text-[16px] font-semibold mt-1 text-[#0B746A]">
                  {ipDiff?.mixnetIp || tunnel.exitIp || 'Warming…'}
                </div>
                <div className="text-[11px] mt-0.5 text-[#64748B]">
                  {ipDiff?.mixMs != null ? `${ipDiff.mixMs} ms via Sphinx` : '3-layer encrypted'}
                </div>
              </LiquidSubcard>
            </div>

            {ipDiff && (
              <div
                className={`${ipDiff.changed ? 'jelly-badge-mint' : 'jelly-badge-rose'} rounded-[16px] px-3.5 py-2.5 text-xs flex items-center gap-2 font-mono-num`}
              >
                {ipDiff.changed ? (
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {ipDiff.error
                    ? ipDiff.error
                    : ipDiff.changed
                      ? 'PASS · Browser egress IP masked behind Nym IPR exit.'
                      : 'WARN · Egress IPs did not differ.'}
                </span>
              </div>
            )}
          </div>
        </LiquidCard>

        {/* Card 2: Controlled Fail-Closed Leak Guard Red-Team Test */}
        <LiquidCard className="p-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F172A]">Fail-Closed Leak Guard Bypass Test</h2>
                <p className="text-xs mt-0.5 text-[#64748B]">
                  Fires unrouted <code className="font-mono-num">window.fetch(1click)</code> against the CSP + JS bulkhead.
                </p>
              </div>
              <JellyButton variant="glass" onClick={handleBypassTest} className="!px-3.5 !py-1.5 !text-xs">
                <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626]" />
                Trigger Bypass Attempt
              </JellyButton>
            </div>

            <div className="grid grid-cols-3 gap-2.5 font-mono-num">
              <LiquidSubcard className="p-3">
                <div className="text-[10.5px] text-[#64748B]">Guard Mode</div>
                <div className="text-[14px] font-semibold mt-1 text-[#0B746A]">
                  {leakState.failClosed ? 'FAIL_CLOSED' : 'OFF'}
                </div>
              </LiquidSubcard>
              <LiquidSubcard className="p-3">
                <div className="text-[10.5px] text-[#64748B]">Protected Hosts</div>
                <div className="text-[14px] font-semibold mt-1 text-[#0F172A]">6 Omitted</div>
              </LiquidSubcard>
              <LiquidSubcard className="p-3">
                <div className="text-[10.5px] text-[#64748B]">Blocked Count</div>
                <div className="text-[14px] font-semibold mt-1 text-[#0F172A]">
                  <RollingNumber value={blockedCount} />
                </div>
              </LiquidSubcard>
            </div>

            {bypassResult ? (
              <div
                className={`${bypassResult.passed ? 'jelly-badge-mint' : 'jelly-badge-rose'} rounded-[16px] px-3.5 py-2.5 text-[11.5px] font-mono-num break-all`}
              >
                {bypassResult.passed ? 'PASS (BLOCKED) · ' : 'FAIL · '}
                {bypassResult.blockedError}
              </div>
            ) : (
              <div className="text-xs text-[#64748B]">
                Trigger a live bypass attempt to fire a clearnet packet against the Fail-Closed bulkhead above.
              </div>
            )}
          </div>
        </LiquidCard>
      </div>

      {/* Live 4-Flow Mixnet Latency Proof (Aave-Style Liquid Glass Table) */}
      <LiquidCard className="overflow-hidden">
        <div className="px-6 py-4 border-b border-white/75 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0F172A]">Live 4-Flow Mixnet Latency Proof</h2>
            <p className="text-xs mt-0.5 text-[#64748B]">
              Executes 4 real BNB + NEAR calls directly through the browser Web Worker Sphinx tunnel.
            </p>
          </div>
          <JellyButton
            variant="dark"
            onClick={runFourFlowBenchmark}
            disabled={benchRunning || tunnel.status !== 'ready'}
            className="!px-4 !py-2 !text-xs"
          >
            <Play className="w-3 h-3" />
            {benchRunning ? 'Running 4 Live Mixnet Flows…' : 'Run All 4 Live Flows'}
          </JellyButton>
        </div>

        <div className="overflow-x-auto px-6 py-2">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-white/75 text-[#64748B]">
                <th className="py-3 pr-4 font-medium">Real Application Flow</th>
                <th className="py-3 pr-4 font-medium">Target Host</th>
                <th className="py-3 pr-4 font-medium w-44">Latency Trace</th>
                <th className="py-3 font-medium">Live Cryptographic Output</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-white/60">
              {flows.map((f) => {
                const pct = f.mixMs != null ? Math.max(8, Math.min(100, Math.round((f.mixMs / maxFlowMs) * 100))) : 0;
                return (
                  <tr key={f.id} className="hover:bg-white/55 transition-colors">
                    <td className="py-3 pr-4 font-sans font-medium text-[#0F172A]">{f.label}</td>
                    <td className="py-3 pr-4 text-[11.5px] text-[#475569]">{f.host}</td>
                    <td className="py-3 pr-4">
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
                      className="py-3"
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
      </LiquidCard>

      {/* Complete 12/12 Outbound Network Flow Coverage Ledger (Aave-Style Liquid Glass Table) */}
      <LiquidCard className="overflow-hidden">
        <div className="px-6 py-4 border-b border-white/75 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0F172A]">
              Outbound Network Flow Coverage Ledger (12/12 Accounted)
            </h2>
            <p className="text-xs mt-0.5 text-[#64748B]">
              Every browser and server request is classified explicitly — zero hidden Wagmi or WalletConnect telemetry.
            </p>
          </div>

          <LiquidTabBar
            tabs={COVERAGE_TABS}
            activeId={coverageFilter}
            onChange={setCoverageFilter}
            layoutId="coverageFilterBubble"
          />
        </div>

        <div className="overflow-x-auto px-6 py-2">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-white/75 text-[#64748B]">
                <th className="py-3 pr-4 font-medium">Flow</th>
                <th className="py-3 pr-4 font-medium">Host / Endpoint</th>
                <th className="py-3 pr-4 font-medium">Runtime</th>
                <th className="py-3 pr-4 font-medium">Transport</th>
                <th className="py-3 font-medium">Privacy Property / Clearnet Justification</th>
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
      </LiquidCard>
    </div>
  );
}
