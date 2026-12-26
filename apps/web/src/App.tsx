import { useEffect, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { ExternalLink, RefreshCw, Shield, Wallet } from 'lucide-react';
import {
  ensureNymTunnel,
  getLeakGuardState,
  subscribeTunnelTelemetry,
  type TunnelTelemetry,
} from '@underbook/privacy-transport';
import { connectInjectedWallet, createSandboxSigner, type ActiveSigner } from './lib/wallet';
import { JELLY_SPRING, jellyPillProps } from './lib/jelly';
import { JellyButton, LiquidBackdrop, LiquidTabBar } from './components/LiquidPrimitives';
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

const NAV_TABS = [
  { id: 'desk', label: 'Dark Order & Live SLA' },
  { id: 'audit', label: 'Nym Routing Audit' },
] as const;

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
      <div className="min-h-screen flex flex-col relative">
        {/* Sunlit Glacial Pastel Refraction Orbs + Dot Grid Behind All Liquid Glass */}
        <LiquidBackdrop />

        {/* Sticky Frosted Liquid Navbar (64px single-line desktop & mobile) */}
        <header className="sticky top-0 z-30 liquid-nav">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
            {/* Left: Squishy Jelly Brand Orb + Wordmark */}
            <div className="flex items-center gap-2.5 shrink-0">
              <motion.div
                {...jellyPillProps}
                className="jelly-btn-primary w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-default"
                aria-hidden="true"
              >
                <Shield className="w-4 h-4 text-white relative z-10" strokeWidth={2} />
              </motion.div>
              <div className="flex items-baseline gap-2">
                <span className="text-[17px] font-semibold tracking-[-0.03em] text-[#0F172A]">
                  Underbook
                </span>
                <span className="hidden xl:inline text-[11.5px] font-medium text-[#64748B]">
                  BNB Dark Desk
                </span>
              </div>
            </div>

            {/* Center: Desktop Floating Concave Liquid Tab Switcher */}
            <nav className="hidden md:flex" aria-label="Primary Workspace">
              <LiquidTabBar
                tabs={NAV_TABS}
                activeId={activeTab}
                onChange={setActiveTab}
                layoutId="mainNavBubble"
              />
            </nav>

            {/* Right: Telemetry Pills & Squishy Jelly CTAs (Single-Line on 390px) */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Live Nym IPR Glass Pill */}
              <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full jelly-btn-glass text-[11.5px] font-mono-num whitespace-nowrap">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      tunnel.status === 'ready'
                        ? '#0D9488'
                        : tunnel.status === 'failed'
                          ? '#DC2626'
                          : '#D97706',
                    boxShadow:
                      tunnel.status === 'ready'
                        ? '0 0 8px rgba(13, 148, 136, 0.72)'
                        : tunnel.status === 'failed'
                          ? '0 0 8px rgba(220, 38, 38, 0.65)'
                          : 'none',
                  }}
                />
                <span className="text-[#0F172A] font-medium">
                  {tunnel.status === 'ready'
                    ? tunnel.exitIp
                      ? `IPR ${tunnel.exitIp}`
                      : 'Nym Ready'
                    : tunnel.status === 'failed'
                      ? 'WSS Blocked'
                      : 'Warming…'}
                </span>
              </div>

              {/* Verified BSC Testnet Guard Link */}
              {guardAddress ? (
                <motion.a
                  href={`https://testnet.bscscan.com/address/${guardAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  whileHover={{ scale: 1.04, y: -1 }}
                  whileTap={{ scaleX: 1.07, scaleY: 0.9 }}
                  transition={JELLY_SPRING}
                  className="hidden xl:inline-flex items-center gap-1 px-3 py-1.5 rounded-full jelly-btn-glass text-[11.5px] font-mono-num text-[#334155] whitespace-nowrap"
                >
                  <span>
                    BSC97 {guardAddress.slice(0, 6)}…{guardAddress.slice(-4)}
                  </span>
                  <ExternalLink className="w-3 h-3 opacity-65" />
                </motion.a>
              ) : null}

              {/* Signer Session Controls */}
              {signer ? (
                <div className="flex items-center gap-1.5">
                  <span className="jelly-badge-accent px-3 py-1.5 rounded-full text-[11.5px] font-mono-num font-medium whitespace-nowrap">
                    <span className="sm:hidden">{signer.address.slice(0, 6)}…</span>
                    <span className="hidden sm:inline">
                      {signer.mode === 'sandbox' ? 'Sandbox' : 'Wallet'} {signer.address.slice(0, 6)}…
                      {signer.address.slice(-4)}
                    </span>
                  </span>
                  {signer.mode === 'sandbox' && (
                    <JellyButton
                      variant="glass"
                      onClick={() => handleLaunchSandbox(true)}
                      className="!px-2.5 !py-1.5 !text-[11.5px]"
                      title="Generate a fresh ephemeral secp256k1 judge key"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">New Key</span>
                    </JellyButton>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <JellyButton
                    variant="glass"
                    onClick={handleConnectWallet}
                    className="!px-3 !py-1.5 !text-xs"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Connect Wallet</span>
                    <span className="sm:hidden">Wallet</span>
                  </JellyButton>
                  <JellyButton
                    variant="primary"
                    onClick={() => handleLaunchSandbox(false)}
                    className="!px-3.5 !py-1.5 !text-xs"
                  >
                    <span className="hidden sm:inline">1-Click Judge Sandbox</span>
                    <span className="sm:hidden">Sandbox</span>
                  </JellyButton>
                </div>
              )}
            </div>
          </div>

          {/* Mobile Full-Width Liquid Tab Switcher (<md) */}
          <div className="md:hidden px-4 pb-3">
            <LiquidTabBar
              tabs={NAV_TABS}
              activeId={activeTab}
              onChange={setActiveTab}
              layoutId="mobileNavBubble"
              fullWidth
              className="w-full"
            />
          </div>
        </header>

        {/* Sandbox WSS Blocked Quarantined Warning (Only if browser WSS genuinely fails) */}
        {tunnel.status === 'failed' && (
          <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-8 pt-4">
            <div className="liquid-glass !rounded-[20px] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
              <div className="relative z-10 text-[#991B1B]">
                <strong>Browser Nym Mixnet WSS Blocked or Timed Out:</strong> {tunnel.error}. Fail-Closed Leak Guard
                remains active (<code className="font-mono-num">blockedCount={leakState.blockedCount}</code>). No silent
                clearnet fallback occurred.
              </div>
              <div className="relative z-10 flex items-center gap-2">
                <JellyButton
                  variant="glass"
                  onClick={() => void ensureNymTunnel({ warmUp: true })}
                  className="!py-1.5 !px-3 !text-xs"
                >
                  Retry Browser Mixnet
                </JellyButton>
                {!diagnosticModeAccepted && (
                  <JellyButton
                    variant="dark"
                    onClick={() => setDiagnosticModeAccepted(true)}
                    className="!py-1.5 !px-3 !text-xs"
                  >
                    Enable Diagnostic Read Relay
                  </JellyButton>
                )}
              </div>
            </div>
          </div>
        )}

        {walletError && (
          <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-8 pt-4">
            <div className="jelly-badge-rose rounded-[18px] px-4 py-2.5 text-xs">{walletError}</div>
          </div>
        )}

        {/* Centered Calm Breathing Canvas (Both tabs stay mounted so live state persists across switches) */}
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
          <div className={activeTab === 'desk' ? 'block' : 'hidden'}>
            <DarkDeskTab
              signer={signer}
              tunnel={tunnel}
              apiHealth={apiHealth}
              guardAddress={guardAddress}
              onLaunchSandbox={() => handleLaunchSandbox(false)}
              onConnectWallet={handleConnectWallet}
              diagnosticModeAccepted={diagnosticModeAccepted}
            />
          </div>
          <div className={activeTab === 'audit' ? 'block' : 'hidden'}>
            <NymAuditTab
              tunnel={tunnel}
              apiHealth={apiHealth}
              guardAddress={guardAddress}
              diagnosticModeAccepted={diagnosticModeAccepted}
            />
          </div>
        </main>

        {/* Grounded Translucent Liquid Footer */}
        <footer className="border-t border-white/75 bg-white/45 backdrop-blur-md py-3.5 text-xs text-[#64748B]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-8 flex flex-wrap items-center justify-between gap-2">
            <div>
              Underbook v1 · NEAR Confidential Intents (<code className="font-mono-num">POST /v0/orders</code>) · Nym{' '}
              <code className="font-mono-num">@nymproject/mix-fetch@3.1.2</code> · BSC Testnet{' '}
              <code className="font-mono-num">UnderbookGuard.sol</code>
            </div>
            <div className="font-mono-num text-[11px]">
              Leak Guard: {leakState.installed && leakState.failClosed ? 'FAIL_CLOSED' : 'OFF'} · Server RSS:{' '}
              {apiHealth?.rssMb ? `${apiHealth.rssMb} MB` : 'offline'} · Zero DB / Zero Mainnet Custody
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
