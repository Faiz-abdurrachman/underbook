import { useEffect, useState } from 'react';
import { ExternalLink, Shield, Terminal } from 'lucide-react';
import {
  ensureNymTunnel,
  getLeakGuardState,
  subscribeTunnelTelemetry,
  type TunnelTelemetry,
} from '@underbook/privacy-transport';
import { connectInjectedWallet, createSandboxSigner, type ActiveSigner } from './lib/wallet';
import { DarkDeskTab } from './components/DarkDeskTab';
import { NymAuditTab } from './components/NymAuditTab';

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
export const API_BASE_URL = RAW_API_BASE
  ? RAW_API_BASE.replace(/\/$/, '')
  : import.meta.env.DEV
    ? 'http://127.0.0.1:8799'
    : '';
export const ENV_GUARD_ADDRESS =
  (import.meta.env.VITE_UNDERBOOK_GUARD_ADDRESS as string | undefined)?.trim() ||
  '0x3078B4434F3cf774608EfA676E86f464Cc2A3203';

export interface ApiHealthState {
  ok: boolean;
  rssMb?: number;
  partnerApiKeyConfigured?: boolean;
  guardContract?: string | null;
  sandboxRelayerReady?: boolean;
  sandboxDailyRemainingWei?: string;
  powLeadingZeroHex?: number;
  nymTunnel?: TunnelTelemetry;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'desk' | 'audit'>('desk');
  const [tunnel, setTunnel] = useState<TunnelTelemetry>(() => ({
    status: 'initializing',
    setupMs: null,
    warmedAt: null,
    exitIp: null,
    error: null,
    preferredIpr: null,
  }));
  const [signer, setSigner] = useState<ActiveSigner | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [apiHealth, setApiHealth] = useState<ApiHealthState | null>(null);
  const [diagnosticModeAccepted, setDiagnosticModeAccepted] = useState(false);

  useEffect(() => {
    const unsub = subscribeTunnelTelemetry(setTunnel);
    return unsub;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadHealth() {
      try {
        const res = await fetch(`${API_BASE_URL}/api/health`);
        if (!res.ok) return;
        const json = (await res.json()) as ApiHealthState;
        if (!cancelled) setApiHealth(json);
      } catch {
        if (!cancelled) setApiHealth({ ok: false });
      }
    }
    void loadHealth();
    const id = window.setInterval(loadHealth, 12_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  const guardAddress = (apiHealth?.guardContract || ENV_GUARD_ADDRESS || '') as `0x${string}` | '';
  const leakState = getLeakGuardState();

  function handleLaunchSandbox(fresh = false) {
    setWalletError(null);
    setSigner(createSandboxSigner(fresh));
  }

  async function handleConnectWallet() {
    setWalletError(null);
    try {
      const s = await connectInjectedWallet();
      setSigner(s);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--blotter-canvas)' }}>
      {/* Top Clearinghouse Header Bar */}
      <header
        className="border-b px-5 py-3 flex flex-wrap items-center justify-between gap-4"
        style={{ borderColor: 'var(--blotter-rule)', backgroundColor: 'var(--blotter-surface)' }}
      >
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <span
              className="w-2.5 h-2.5 rounded-xs inline-block"
              style={{ backgroundColor: 'var(--notary-amber)' }}
              aria-hidden="true"
            />
            <span className="font-semibold tracking-tight text-base" style={{ color: 'var(--ink-primary)' }}>
              Underbook
            </span>
            <span className="text-xs hidden sm:inline" style={{ color: 'var(--ink-tertiary)' }}>
              BNB Chain Dark Limit Desk &amp; SLA Notary
            </span>
          </div>

          <nav className="flex items-center gap-1" aria-label="Primary Workspace">
            <button
              type="button"
              onClick={() => setActiveTab('desk')}
              className="px-3 py-1.5 text-xs font-medium rounded transition-colors flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: activeTab === 'desk' ? 'var(--blotter-surface-raised)' : 'transparent',
                color: activeTab === 'desk' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                borderBottom: activeTab === 'desk' ? '2px solid var(--notary-amber)' : '2px solid transparent',
              }}
            >
              <Terminal className="w-3.5 h-3.5" />
              Dark Order &amp; Live SLA
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className="px-3 py-1.5 text-xs font-medium rounded transition-colors flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: activeTab === 'audit' ? 'var(--blotter-surface-raised)' : 'transparent',
                color: activeTab === 'audit' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                borderBottom: activeTab === 'audit' ? '2px solid var(--notary-amber)' : '2px solid transparent',
              }}
            >
              <Shield className="w-3.5 h-3.5" />
              Nym Routing Audit
            </button>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {/* Live Nym Tunnel Status */}
          <div
            className="px-2.5 py-1 rounded flex items-center gap-2 font-mono-tabular"
            style={{
              backgroundColor:
                tunnel.status === 'ready'
                  ? 'var(--seal-green-soft)'
                  : tunnel.status === 'failed'
                    ? 'var(--breach-red-soft)'
                    : 'var(--blotter-inset)',
              border: '1px solid var(--blotter-rule)',
              color:
                tunnel.status === 'ready'
                  ? 'var(--seal-green)'
                  : tunnel.status === 'failed'
                    ? 'var(--breach-red)'
                    : 'var(--ink-secondary)',
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full inline-block"
              style={{
                backgroundColor:
                  tunnel.status === 'ready'
                    ? 'var(--seal-green)'
                    : tunnel.status === 'failed'
                      ? 'var(--breach-red)'
                      : 'var(--notary-amber)',
              }}
            />
            <span>
              Nym:{' '}
              {tunnel.status === 'ready'
                ? tunnel.exitIp
                  ? `IPR ${tunnel.exitIp}`
                  : `Ready (${tunnel.setupMs}ms)`
                : tunnel.status === 'failed'
                  ? 'WSS Blocked'
                  : 'Warming...'}
            </span>
          </div>

          {/* Deployed BSC Testnet Contract Link */}
          {guardAddress ? (
            <a
              href={`https://testnet.bscscan.com/address/${guardAddress}`}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded flex items-center gap-1 font-mono-tabular hover:underline"
              style={{
                backgroundColor: 'var(--blotter-inset)',
                border: '1px solid var(--blotter-rule)',
                color: 'var(--ink-secondary)',
              }}
            >
              BSC97 Guard {guardAddress.slice(0, 6)}...{guardAddress.slice(-4)}
              <ExternalLink className="w-3 h-3" />
            </a>
          ) : (
            <span
              className="px-2.5 py-1 rounded font-mono-tabular"
              style={{
                backgroundColor: 'var(--blotter-inset)',
                border: '1px solid var(--blotter-rule)',
                color: 'var(--ink-tertiary)',
              }}
            >
              BSC97 Guard: Pending Deploy
            </span>
          )}

          {/* Signer Controls */}
          {signer ? (
            <div className="flex items-center gap-2">
              <span
                className="px-2.5 py-1 rounded font-mono-tabular"
                style={{
                  backgroundColor: 'var(--notary-amber-soft)',
                  color: 'var(--notary-amber)',
                  border: '1px solid rgba(217, 155, 38, 0.35)',
                }}
              >
                {signer.mode === 'sandbox' ? 'Sandbox' : 'Wallet'} {signer.address.slice(0, 6)}...
                {signer.address.slice(-4)}
              </span>
              {signer.mode === 'sandbox' && (
                <button
                  type="button"
                  onClick={() => handleLaunchSandbox(true)}
                  className="btn-secondary !py-1 !px-2 !text-xs"
                  title="Generate a fresh ephemeral secp256k1 judge key"
                >
                  New Key
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => handleLaunchSandbox(false)} className="btn-primary !py-1.5 !px-3">
                1-Click Judge Sandbox
              </button>
              <button type="button" onClick={handleConnectWallet} className="btn-secondary !py-1.5 !px-3">
                Connect Wallet
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Sandbox WSS Blocked Quarantined Warning (Only if browser WSS genuinely fails) */}
      {tunnel.status === 'failed' && (
        <div
          className="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{
            backgroundColor: 'var(--breach-red-soft)',
            borderColor: 'rgba(217, 83, 79, 0.35)',
            color: 'var(--ink-primary)',
          }}
        >
          <div>
            <strong>Browser Nym Mixnet WSS Blocked or Timed Out:</strong> {tunnel.error}. Fail-Closed Leak Guard remains
            active (<code>blockedCount={leakState.blockedCount}</code>). No silent clearnet fallback occurred.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void ensureNymTunnel({ warmUp: true })}
              className="btn-secondary !py-1 !px-2.5 !text-xs"
            >
              Retry Browser Mixnet
            </button>
            {!diagnosticModeAccepted && (
              <button
                type="button"
                onClick={() => setDiagnosticModeAccepted(true)}
                className="btn-secondary !py-1 !px-2.5 !text-xs"
              >
                Acknowledge &amp; Enable Server-Mixnet Diagnostic Read Relay
              </button>
            )}
          </div>
        </div>
      )}

      {walletError && (
        <div
          className="px-5 py-2 border-b text-xs"
          style={{ backgroundColor: 'var(--breach-red-soft)', borderColor: 'rgba(217, 83, 79, 0.3)' }}
        >
          {walletError}
        </div>
      )}

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-5 py-5">
        {activeTab === 'desk' ? (
          <DarkDeskTab
            signer={signer}
            tunnel={tunnel}
            apiHealth={apiHealth}
            guardAddress={guardAddress}
            onLaunchSandbox={() => handleLaunchSandbox(false)}
            onConnectWallet={handleConnectWallet}
            diagnosticModeAccepted={diagnosticModeAccepted}
          />
        ) : (
          <NymAuditTab
            tunnel={tunnel}
            apiHealth={apiHealth}
            guardAddress={guardAddress}
            diagnosticModeAccepted={diagnosticModeAccepted}
          />
        )}
      </main>

      {/* Grounded Footer */}
      <footer
        className="border-t px-5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: 'var(--blotter-rule)', color: 'var(--ink-tertiary)' }}
      >
        <div>
          Underbook v1 · NEAR Confidential Intents (<code className="font-mono-tabular">POST /v0/orders</code>) + Nym{' '}
          <code className="font-mono-tabular">@nymproject/mix-fetch@3.1.2</code> + BSC Testnet{' '}
          <code className="font-mono-tabular">UnderbookGuard.sol</code>
        </div>
        <div className="font-mono-tabular">
          Leak Guard: {leakState.installed && leakState.failClosed ? 'FAIL_CLOSED' : 'OFF'} · Server RSS:{' '}
          {apiHealth?.rssMb ? `${apiHealth.rssMb} MB` : 'offline'} · Zero DB / Zero Mainnet Custody
        </div>
      </footer>
    </div>
  );
}
