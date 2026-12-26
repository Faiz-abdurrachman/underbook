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

const EASE_EXPO: [number, number, number, number] = [0.19, 1, 0.22, 1];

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

    // BSC Testnet viem over mixFetch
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

    // NEAR RPC salt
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

    // Intel TDX Witness Log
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

    // NEAR 1Click Token Catalog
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
      {/* Editorial Header + Carbon Report Export */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-editorial text-[32px] sm:text-[36px] font-normal" style={{ color: 'var(--ink-primary)' }}>
            Network privacy audit
          </h1>
          <p className="text-[13px] mt-1.5 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            Live browser verification of <code className="font-mono-tabular">@nymproject/mix-fetch@3.1.2</code>,
            Fail-Closed Leak Guard enforcement, and strict HTTP CSP host exclusion closing NEAR{' '}
            <code className="font-mono-tabular">tee.md</code> line 51 (<code className="font-mono-tabular">front-1</code> IP leak).
          </p>
        </div>
        <button
          type="button"
          onClick={exportRoutingReportMarkdown}
          className="btn-carbon flex items-center gap-2 py-2.5"
        >
          <Download className="w-3.5 h-3.5" />
          Download NYM_ROUTING_REPORT.md
        </button>
      </div>

      {/* HERO SIGNATURE VISUALIZER: Floating Matte-Obsidian 3-Hop Sphinx Darkroom Circuit */}
      <SphinxDarkroomCircuit
        tunnel={tunnel}
        exitIp={ipDiff?.mixnetIp ?? null}
        ipRunning={ipRunning}
        benchRunning={benchRunning}
        bypassPulseId={bypassPulseId}
        blockedCount={blockedCount}
        flows={flows.map((f) => ({
          id: f.id,
          shortLabel: f.shortLabel,
          mixMs: f.mixMs,
          status: f.status,
        }))}
      />

      {/* Paired Daylight Instrument Console (Single Paper Sheet Divided by 1 Hairline — Zero Matryoshka Boxes) */}
      <section className="paper-sheet overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x" style={{ borderColor: 'var(--ledger-rule)' }}>
          {/* Left Instrument: Clearnet vs Nym IPR IP Echo */}
          <div className="p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  Direct Clearnet vs. Nym Exit IP Echo
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-tertiary)' }}>
                  Compares browser clearnet baseline against 3-hop Nym IPR exit. Real IP redacted on export.
                </p>
              </div>
              <button
                type="button"
                onClick={runIpEchoAudit}
                disabled={ipRunning || tunnel.status !== 'ready'}
                className="btn-hairline !py-1.5 !px-3 !text-xs inline-flex items-center gap-1.5"
              >
                <Play className="w-3 h-3" />
                {ipRunning ? 'Probing…' : 'Run IP Echo'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-1 font-mono-tabular">
              <div>
                <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                  Direct Clearnet (Redacted)
                </div>
                <div className="text-[16px] font-semibold mt-1" style={{ color: 'var(--ink-primary)' }}>
                  {ipDiff ? redactIpAddress(ipDiff.directIp) : '—'}
                </div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  {ipDiff?.directMs != null ? `${ipDiff.directMs} ms baseline` : 'Click Run IP Echo'}
                </div>
              </div>

              <div className="pl-4 border-l" style={{ borderColor: 'var(--ledger-rule)' }}>
                <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                  Nym Mixnet IPR Exit
                </div>
                <div className="text-[16px] font-semibold mt-1" style={{ color: 'var(--emerald-day)' }}>
                  {ipDiff?.mixnetIp || tunnel.exitIp || 'Warming…'}
                </div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  {ipDiff?.mixMs != null ? `${ipDiff.mixMs} ms via Sphinx` : '3-layer encrypted'}
                </div>
              </div>
            </div>

            {ipDiff && (
              <div
                className="px-3 py-2 rounded-lg text-xs flex items-center gap-2 font-mono-tabular"
                style={{
                  backgroundColor: ipDiff.changed ? 'var(--emerald-day-soft)' : 'var(--vermilion-day-soft)',
                  color: ipDiff.changed ? 'var(--emerald-day)' : 'var(--vermilion-day)',
                }}
              >
                {ipDiff.changed ? <ShieldCheck className="w-4 h-4 shrink-0" /> : <ShieldAlert className="w-4 h-4 shrink-0" />}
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

          {/* Right Instrument: Controlled Fail-Closed Leak Guard Red-Team Test */}
          <div className="p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  Fail-Closed Leak Guard Bypass Test
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-tertiary)' }}>
                  Fires unrouted <code className="font-mono-tabular">window.fetch(1click)</code> against the CSP + JS bulkhead.
                </p>
              </div>
              <button
                type="button"
                onClick={handleBypassTest}
                className="btn-hairline !py-1.5 !px-3 !text-xs inline-flex items-center gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5" style={{ color: 'var(--vermilion-day)' }} />
                Trigger Bypass Attempt
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1 font-mono-tabular">
              <div>
                <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                  Guard Mode
                </div>
                <div className="text-[15px] font-semibold mt-1" style={{ color: 'var(--emerald-day)' }}>
                  {leakState.failClosed ? 'FAIL_CLOSED' : 'OFF'}
                </div>
              </div>
              <div className="pl-3 border-l" style={{ borderColor: 'var(--ledger-rule)' }}>
                <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                  Protected Hosts
                </div>
                <div className="text-[15px] font-semibold mt-1" style={{ color: 'var(--ink-primary)' }}>
                  6 Omitted
                </div>
              </div>
              <div className="pl-3 border-l" style={{ borderColor: 'var(--ledger-rule)' }}>
                <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                  Blocked Count
                </div>
                <div className="text-[15px] font-semibold mt-1" style={{ color: 'var(--ink-primary)' }}>
                  <RollingNumber value={blockedCount} />
                </div>
              </div>
            </div>

            {bypassResult ? (
              <div
                className="px-3 py-2 rounded-lg text-[11.5px] font-mono-tabular break-all"
                style={{
                  backgroundColor: bypassResult.passed ? 'var(--emerald-day-soft)' : 'var(--vermilion-day-soft)',
                  color: bypassResult.passed ? 'var(--emerald-day)' : 'var(--vermilion-day)',
                }}
              >
                {bypassResult.passed ? 'PASS (BLOCKED) · ' : 'FAIL · '}
                {bypassResult.blockedError}
              </div>
            ) : (
              <div className="text-xs" style={{ color: 'var(--ink-tertiary)' }}>
                Trigger a live bypass attempt to fire a clearnet packet against the Fail-Closed bulkhead above.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Live 4-Flow Mixnet Latency Proof with Proportional Trace Bars */}
      <section className="paper-sheet p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Live 4-Flow Mixnet Latency Proof
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--ink-tertiary)' }}>
              Executes 4 real BNB + NEAR calls directly through the browser Web Worker Sphinx tunnel.
            </p>
          </div>
          <button
            type="button"
            onClick={runFourFlowBenchmark}
            disabled={benchRunning || tunnel.status !== 'ready'}
            className="btn-carbon !py-2 !px-3.5 !text-xs inline-flex items-center gap-1.5"
          >
            <Play className="w-3 h-3" />
            {benchRunning ? 'Running 4 Live Mixnet Flows…' : 'Run All 4 Live Flows'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--ledger-rule)', color: 'var(--ink-tertiary)' }}>
                <th className="py-2.5 pr-4 font-medium">Real Application Flow</th>
                <th className="py-2.5 pr-4 font-medium">Target Host</th>
                <th className="py-2.5 pr-4 font-medium w-44">Latency Trace</th>
                <th className="py-2.5 font-medium">Live Cryptographic Output</th>
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {flows.map((f) => {
                const pct = f.mixMs != null ? Math.max(8, Math.min(100, Math.round((f.mixMs / maxFlowMs) * 100))) : 0;
                return (
                  <tr
                    key={f.id}
                    className="hover:bg-[var(--ledger-hover)] transition-colors"
                    style={{ borderBottom: '1px solid var(--ledger-rule)' }}
                  >
                    <td className="py-3 pr-4 font-sans font-medium" style={{ color: 'var(--ink-primary)' }}>
                      {f.label}
                    </td>
                    <td className="py-3 pr-4 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      {f.host}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="h-1.5 flex-1 rounded-full overflow-hidden"
                          style={{ backgroundColor: 'var(--ledger-subtle)' }}
                        >
                          {f.mixMs != null && (
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${pct}%` }}
                              transition={{ duration: 0.42, ease: EASE_EXPO }}
                              className="h-full rounded-full"
                              style={{
                                backgroundColor:
                                  f.status === 'ok'
                                    ? 'var(--emerald-day)'
                                    : f.status === 'err'
                                      ? 'var(--vermilion-day)'
                                      : 'var(--ink-muted)',
                              }}
                            />
                          )}
                        </div>
                        <span className="w-16 text-right font-semibold" style={{ color: 'var(--ink-primary)' }}>
                          {f.mixMs != null ? `${f.mixMs} ms` : '—'}
                        </span>
                      </div>
                    </td>
                    <td
                      className="py-3"
                      style={{
                        color:
                          f.status === 'ok'
                            ? 'var(--emerald-day)'
                            : f.status === 'err'
                              ? 'var(--vermilion-day)'
                              : 'var(--ink-muted)',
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
      </section>

      {/* Complete 12/12 Outbound Network Flow Coverage Ledger with Interactive Filter Pills */}
      <section className="paper-sheet p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Outbound Network Flow Coverage Ledger (12/12 Accounted)
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--ink-tertiary)' }}>
              Every browser and server request is classified explicitly — zero hidden Wagmi or WalletConnect telemetry.
            </p>
          </div>

          {/* Filter Pills */}
          <div
            className="inline-flex items-center p-0.5 rounded-lg border text-[11.5px] font-medium"
            style={{ backgroundColor: 'var(--ledger-subtle)', borderColor: 'var(--ledger-rule)' }}
            role="group"
            aria-label="Filter network flows by transport"
          >
            {(
              [
                { id: 'all', label: 'All (12)' },
                { id: 'mixnet', label: 'Mixnet (8)' },
                { id: 'clearnet', label: 'Clearnet (4)' },
              ] as const
            ).map((opt) => {
              const active = coverageFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCoverageFilter(opt.id)}
                  className="relative px-2.5 py-1 rounded-md cursor-pointer transition-colors"
                  style={{ color: active ? 'var(--ink-primary)' : 'var(--ink-tertiary)' }}
                >
                  {active && (
                    <motion.span
                      layoutId="coverage-filter-pill"
                      transition={{ duration: 0.22, ease: EASE_EXPO }}
                      className="absolute inset-0 rounded-md shadow-xs"
                      style={{ backgroundColor: 'var(--ledger-paper)', border: '1px solid var(--ledger-rule)' }}
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--ledger-rule)', color: 'var(--ink-tertiary)' }}>
                <th className="py-2.5 pr-4 font-medium">Flow</th>
                <th className="py-2.5 pr-4 font-medium">Host / Endpoint</th>
                <th className="py-2.5 pr-4 font-medium">Runtime</th>
                <th className="py-2.5 pr-4 font-medium">Transport</th>
                <th className="py-2.5 font-medium">Privacy Property / Clearnet Justification</th>
              </tr>
            </thead>
            <tbody>
              {filteredCoverage.map((row) => (
                <tr
                  key={row.flow}
                  className="hover:bg-[var(--ledger-hover)] transition-colors"
                  style={{ borderBottom: '1px solid var(--ledger-rule)' }}
                >
                  <td className="py-2.5 pr-4 font-medium" style={{ color: 'var(--ink-primary)' }}>
                    {row.flow}
                  </td>
                  <td className="py-2.5 pr-4 font-mono-tabular text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    {row.host}
                  </td>
                  <td className="py-2.5 pr-4" style={{ color: 'var(--ink-secondary)' }}>
                    {row.runtime}
                  </td>
                  <td className="py-2.5 pr-4 font-mono-tabular">
                    <span
                      className="inline-block px-2 py-0.5 rounded-md text-[10.5px] font-semibold"
                      style={{
                        backgroundColor:
                          row.route === 'mixnet' ? 'var(--emerald-day-soft)' : 'var(--ledger-subtle)',
                        color: row.route === 'mixnet' ? 'var(--emerald-day)' : 'var(--ink-secondary)',
                      }}
                    >
                      {row.route}
                    </span>
                  </td>
                  <td className="py-2.5" style={{ color: 'var(--ink-secondary)' }}>
                    {row.reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
