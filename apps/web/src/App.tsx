import { useEffect, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { ExternalLink, RefreshCw } from 'lucide-react';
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

const EASE_EXPO: [number, number, number, number] = [0.19, 1, 0.22, 1];

function UnderbookEmblem() {
  return (
    <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="7" fill="#0E1014" />
      <path d="M5 7C5 5.89543 5.89543 5 7 5H16V27H7C5.89543 27 5 26.1046 5 25V7Z" fill="#F4F5F7" />
      <rect x="8.5" y="10" width="4.5" height="1.8" rx="0.9" fill="#0E1014" fillOpacity="0.32" />
      <rect x="8.5" y="14.5" width="4.5" height="1.8" rx="0.9" fill="#0E1014" fillOpacity="0.6" />
      <rect x="8.5" y="19" width="3" height="1.8" rx="0.9" fill="#0E1014" fillOpacity="0.32" />
      <rect x="19" y="11" width="5" height="2" rx="1" fill="#F5F7FA" />
      <rect x="19" y="15.5" width="3.5" height="2" rx="1" fill="#3ECF95" />
      <rect x="15.25" y="3" width="1.5" height="26" rx="0.75" fill="#C68B1B" />
    </svg>
  );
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
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col ledger-canvas">
        {/* Top Swiss Clearinghouse Navigation Bar */}
        <header
          className="sticky top-0 z-40 border-b backdrop-blur-md"
          style={{
            borderColor: 'var(--ledger-rule)',
            backgroundColor: 'rgba(255, 255, 255, 0.92)',
          }}
        >
          <div className="max-w-[1280px] mx-auto px-5 sm:px-6 min-h-[60px] py-2.5 flex flex-wrap items-center justify-between gap-4">
            {/* Brand Identity */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2.5">
                <UnderbookEmblem />
                <span className="font-semibold tracking-tight text-[15px]" style={{ color: 'var(--ink-primary)' }}>
                  Underbook
                </span>
              </div>
              <span className="hidden lg:inline-block w-px h-4" style={{ backgroundColor: 'var(--ledger-rule-strong)' }} />
              <span
                className="hidden lg:inline font-mono-tabular text-[11px] tracking-[0.08em] uppercase"
                style={{ color: 'var(--ink-tertiary)' }}
              >
                BNB Clearing Desk
              </span>
            </div>

            {/* Center Segmented Workspace Navigation */}
            <nav
              className="inline-flex items-center p-1 rounded-xl border"
              style={{
                backgroundColor: 'var(--ledger-subtle)',
                borderColor: 'var(--ledger-rule)',
              }}
              aria-label="Primary Workspace"
            >
              {(
                [
                  { id: 'desk', label: 'Dark Order & Live SLA' },
                  { id: 'audit', label: 'Nym Routing Audit' },
                ] as const
              ).map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className="relative px-3.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer transition-colors"
                    style={{
                      color: isActive ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    }}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="workspace-nav-pill"
                        transition={{ duration: 0.26, ease: EASE_EXPO }}
                        className="absolute inset-0 rounded-lg shadow-xs"
                        style={{
                          backgroundColor: 'var(--ledger-paper)',
                          border: '1px solid var(--ledger-rule)',
                        }}
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right Telemetry & Session Controls */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Live Nym Tunnel Pill */}
              <div
                className="px-2.5 py-1.5 rounded-lg border flex items-center gap-2 font-mono-tabular text-[11px]"
                style={{
                  backgroundColor: 'var(--ledger-paper)',
                  borderColor: 'var(--ledger-rule)',
                  color:
                    tunnel.status === 'ready'
                      ? 'var(--emerald-day)'
                      : tunnel.status === 'failed'
                        ? 'var(--vermilion-day)'
                        : 'var(--ink-secondary)',
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full inline-block shrink-0"
                  style={{
                    backgroundColor:
                      tunnel.status === 'ready'
                        ? 'var(--emerald-day)'
                        : tunnel.status === 'failed'
                          ? 'var(--vermilion-day)'
                          : 'var(--brass-metal)',
                  }}
                />
                <span>
                  {tunnel.status === 'ready'
                    ? tunnel.exitIp
                      ? `IPR ${tunnel.exitIp}`
                      : `Nym Ready`
                    : tunnel.status === 'failed'
                      ? 'WSS Blocked'
                      : 'Nym Warming…'}
                </span>
              </div>

              {/* Verified BSC Testnet Guard Contract */}
              {guardAddress ? (
                <a
                  href={`https://testnet.bscscan.com/address/${guardAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-mono-tabular text-[11px] hover:border-[var(--ink-primary)] transition-colors"
                  style={{
                    backgroundColor: 'var(--ledger-paper)',
                    borderColor: 'var(--ledger-rule)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  BSC97 {guardAddress.slice(0, 6)}…{guardAddress.slice(-4)}
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              ) : null}

              {/* Signer Controls */}
              {signer ? (
                <div className="flex items-center gap-1.5">
                  <span
                    className="px-2.5 py-1.5 rounded-lg border font-mono-tabular text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--brass-soft)',
                      borderColor: 'rgba(198, 139, 27, 0.28)',
                      color: 'var(--brass-day)',
                    }}
                  >
                    {signer.mode === 'sandbox' ? 'Sandbox' : 'Wallet'} {signer.address.slice(0, 6)}…
                    {signer.address.slice(-4)}
                  </span>
                  {signer.mode === 'sandbox' && (
                    <button
                      type="button"
                      onClick={() => handleLaunchSandbox(true)}
                      className="btn-hairline !px-2.5 !py-1.5 !text-[11px] inline-flex items-center gap-1"
                      title="Generate a fresh ephemeral secp256k1 judge key"
                    >
                      <RefreshCw className="w-3 h-3" />
                      New Key
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleLaunchSandbox(false)}
                    className="btn-carbon !py-1.5 !px-3 !text-xs"
                  >
                    1-Click Judge Sandbox
                  </button>
                  <button
                    type="button"
                    onClick={handleConnectWallet}
                    className="btn-hairline !py-1.5 !px-3 !text-xs"
                  >
                    Connect Wallet
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Sandbox WSS Blocked Quarantined Warning (Only if browser WSS genuinely fails) */}
        {tunnel.status === 'failed' && (
          <div
            className="border-b px-5 py-3 text-xs"
            style={{
              backgroundColor: 'var(--vermilion-day-soft)',
              borderColor: 'rgba(196, 40, 49, 0.22)',
              color: 'var(--ink-primary)',
            }}
          >
            <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-3">
              <div>
                <strong style={{ color: 'var(--vermilion-day)' }}>Browser Nym Mixnet WSS Blocked or Timed Out:</strong>{' '}
                {tunnel.error}. Fail-Closed Leak Guard remains active (
                <code className="font-mono-tabular">blockedCount={leakState.blockedCount}</code>). No silent clearnet
                fallback occurred.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void ensureNymTunnel({ warmUp: true })}
                  className="btn-hairline !py-1 !px-2.5 !text-xs"
                >
                  Retry Browser Mixnet
                </button>
                {!diagnosticModeAccepted && (
                  <button
                    type="button"
                    onClick={() => setDiagnosticModeAccepted(true)}
                    className="btn-hairline !py-1 !px-2.5 !text-xs"
                  >
                    Acknowledge &amp; Enable Server-Mixnet Diagnostic Read Relay
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {walletError && (
          <div
            className="border-b px-5 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--vermilion-day-soft)',
              borderColor: 'rgba(196, 40, 49, 0.22)',
              color: 'var(--vermilion-day)',
            }}
          >
            <div className="max-w-[1280px] mx-auto">{walletError}</div>
          </div>
        )}

        {/* Main Clearinghouse Workspace */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-5 sm:px-6 py-7 sm:py-9">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.26, ease: EASE_EXPO }}
          >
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
          </motion.div>
        </main>

        {/* Minimal Grounded Swiss Ledger Footer */}
        <footer
          className="border-t py-3.5 text-xs"
          style={{
            borderColor: 'var(--ledger-rule)',
            backgroundColor: 'rgba(255, 255, 255, 0.72)',
            color: 'var(--ink-tertiary)',
          }}
        >
          <div className="max-w-[1280px] mx-auto px-5 sm:px-6 flex flex-wrap items-center justify-between gap-2">
            <div>
              Underbook v1 · NEAR Confidential Intents (<code className="font-mono-tabular">POST /v0/orders</code>) · Nym{' '}
              <code className="font-mono-tabular">@nymproject/mix-fetch@3.1.2</code> · BSC Testnet{' '}
              <code className="font-mono-tabular">UnderbookGuard.sol</code>
            </div>
            <div className="font-mono-tabular text-[11px]">
              Leak Guard: {leakState.installed && leakState.failClosed ? 'FAIL_CLOSED' : 'OFF'} · Server RSS:{' '}
              {apiHealth?.rssMb ? `${apiHealth.rssMb} MB` : 'offline'} · Zero DB / Zero Mainnet Custody
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
