import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  ChevronDown,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Shield,
  Wallet,
} from 'lucide-react';
import {
  ensureNymTunnel,
  getLeakGuardState,
  nymMixFetch,
  subscribeTunnelTelemetry,
  type TunnelTelemetry,
} from '@underbook/privacy-transport';
import {
  authenticatePrivateShard,
  fetchPrivateBalances,
  fetchTokenCatalogSummary,
  type CatalogSummary,
  type PrivateAuthResult,
  type PrivateBalanceItem,
} from '@underbook/intents-core';
import { connectInjectedWallet, createSandboxSigner, type ActiveSigner } from './lib/wallet';
import { JELLY_POP, jellyPillProps } from './lib/jelly';
import { JellyButton, LiquidBackdrop, LiquidSubcard, LiquidTabBar } from './components/LiquidPrimitives';
import { LandingPage } from './components/LandingPage';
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

type AppRoute = 'landing' | 'desk' | 'audit';

const APP_TABS = [
  { id: 'desk', label: 'Trade' },
  { id: 'audit', label: 'Privacy Audit' },
] as const;

/** Subdomain-ready detection (e.g. app.underbook.xyz or desk.underbook.xyz boots straight into App Shell) */
const IS_APP_SUBDOMAIN =
  typeof window !== 'undefined' && /^(app|desk|trade)[.-]/i.test(window.location.hostname);

function resolveRouteFromPath(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/audit' || clean === '/privacy') return 'audit';
  if (clean === '/app' || clean === '/trade' || clean === '/desk') return 'desk';
  return IS_APP_SUBDOMAIN ? 'desk' : 'landing';
}

function pathForRoute(route: AppRoute): string {
  if (route === 'audit') return '/audit';
  if (route === 'desk') return IS_APP_SUBDOMAIN ? '/' : '/app';
  return '/';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => resolveRouteFromPath(window.location.pathname));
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

  const [authLoading, setAuthLoading] = useState(false);
  const [authResult, setAuthResult] = useState<PrivateAuthResult | null>(null);
  const [balances, setBalances] = useState<PrivateBalanceItem[] | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CatalogSummary | null>(null);

  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const popoverWrapRef = useRef<HTMLDivElement | null>(null);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    setStatusPopoverOpen(false);
    const nextPath = pathForRoute(next);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ route: next }, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRouteFromPath(window.location.pathname));
      setStatusPopoverOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!statusPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverWrapRef.current && !popoverWrapRef.current.contains(e.target as Node)) {
        setStatusPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStatusPopoverOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [statusPopoverOpen]);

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

  const handlePrivateAuth = useCallback(async (targetSigner: ActiveSigner) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const mixFn = (url: RequestInfo | URL, init?: RequestInit) =>
        nymMixFetch(url, { ...init, timeoutMs: 45_000 });
      const res = await authenticatePrivateShard({
        address: targetSigner.address,
        signMessage: targetSigner.signMessage,
        fetchFn: mixFn,
      });
      setAuthResult(res);
      const bal = await fetchPrivateBalances(res.accessToken, mixFn);
      setBalances(bal.balances);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // Auto-authenticate ephemeral sandbox signer as soon as Nym tunnel is ready
  useEffect(() => {
    if (signer?.mode === 'sandbox' && tunnel.status === 'ready' && !authResult && !authLoading && !authError) {
      void handlePrivateAuth(signer);
    }
  }, [signer, tunnel.status, authResult, authLoading, authError, handlePrivateAuth]);

  // Index 1Click token & Ondo BSC catalog once Nym tunnel is ready (without racing sandbox auth)
  useEffect(() => {
    if (tunnel.status !== 'ready' || catalog || authLoading) return;
    if (signer?.mode === 'sandbox' && !authResult && !authError) return;
    void fetchTokenCatalogSummary((url, init) => nymMixFetch(url, { ...init, timeoutMs: 45_000 }))
      .then(setCatalog)
      .catch(() => {
        // Silent retry available via Audit tab
      });
  }, [tunnel.status, catalog, authLoading, signer?.mode, authResult, authError]);

  const guardAddress = (apiHealth?.guardContract || ENV_GUARD_ADDRESS || '') as `0x${string}` | '';
  const leakState = getLeakGuardState();

  function handleLaunchSandbox(fresh = false) {
    setWalletError(null);
    setAuthResult(null);
    setBalances(null);
    setAuthError(null);
    setSigner(createSandboxSigner(fresh));
  }

  function handleEnterAppWithSandbox() {
    if (!signer) {
      handleLaunchSandbox(false);
    }
    navigate('desk');
  }

  async function handleConnectWallet() {
    setWalletError(null);
    setAuthResult(null);
    setBalances(null);
    setAuthError(null);
    try {
      const s = await connectInjectedWallet();
      setSigner(s);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    }
  }

  const isMarketing = route === 'landing';
  const activeAppTab: 'desk' | 'audit' = route === 'audit' ? 'audit' : 'desk';

  const nymDotColor =
    tunnel.status === 'ready'
      ? '#0D9488'
      : tunnel.status === 'failed'
        ? '#DC2626'
        : '#D97706';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen relative">
        {/* Sunlit Glacial Pastel Refraction Orbs + Dot Grid Behind Both Worlds */}
        <LiquidBackdrop />

        {/* WORLD 1: PURE PROTOCOL MARKETING WEBSITE (lido.fi style — 100% Dedicated Chrome) */}
        <div className={isMarketing ? 'block' : 'hidden'}>
          <LandingPage
            tunnel={tunnel}
            guardAddress={guardAddress}
            catalog={catalog}
            onLaunchApp={handleEnterAppWithSandbox}
            onOpenAudit={() => navigate('audit')}
          />
        </div>

        {/* WORLD 2: PURE FOCUSED WEB APP (stake.lido.fi style — 100% Dedicated App Chrome) */}
        <div className={isMarketing ? 'hidden' : 'min-h-screen flex flex-col'}>
          {/* Dedicated App Navbar (ONLY Trade & Privacy Audit — Zero Overview Tab) */}
          <header className="sticky top-0 z-50 liquid-nav">
            <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-2.5">
              {/* Left: Brand Logo (Returns to Website /) + App Nav Tabs (Desktop) */}
              <div className="flex items-center gap-5 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('landing')}
                  className="flex items-center gap-2.5 shrink-0 cursor-pointer group focus:outline-none"
                  title="Back to Underbook website"
                >
                  <motion.span
                    {...jellyPillProps}
                    className="jelly-btn-primary w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0"
                  >
                    <Shield className="w-4 h-4 text-white relative z-10" strokeWidth={2} />
                  </motion.span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[16px] sm:text-[17px] font-semibold tracking-[-0.03em] text-[#0F172A]">
                      Underbook
                    </span>
                    <span className="hidden lg:inline-flex items-center gap-0.5 text-[11px] font-medium text-[#64748B] opacity-0 group-hover:opacity-100 transition-opacity">
                      <ArrowLeft className="w-3 h-3" />
                      Site
                    </span>
                  </div>
                </button>

                {/* Pure App Navigation (Trade | Privacy Audit) */}
                <nav className="hidden md:flex" aria-label="App Workspace">
                  <LiquidTabBar
                    tabs={APP_TABS}
                    activeId={activeAppTab}
                    onChange={(tab) => navigate(tab)}
                    layoutId="appNavBubble"
                  />
                </nav>
              </div>

              {/* Right: Unified Nym/Shard Status Popover + Wallet/Sandbox */}
              <div className="flex items-center gap-2 shrink-0">
                <div ref={popoverWrapRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setStatusPopoverOpen((v) => !v)}
                    aria-expanded={statusPopoverOpen}
                    aria-label="Inspect Nym mixnet and Private Shard telemetry"
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full jelly-btn-glass text-[11.5px] font-mono-num whitespace-nowrap cursor-pointer"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: nymDotColor,
                        boxShadow:
                          tunnel.status === 'ready'
                            ? '0 0 8px rgba(13, 148, 136, 0.7)'
                            : tunnel.status === 'failed'
                              ? '0 0 8px rgba(220, 38, 38, 0.65)'
                              : 'none',
                      }}
                    />
                    <span className="font-medium text-[#0F172A]">
                      <span className="sm:hidden">Nym</span>
                      <span className="hidden sm:inline">
                        {tunnel.status === 'ready'
                          ? authResult
                            ? 'Nym · Shard 201'
                            : 'Nym Ready'
                          : tunnel.status === 'failed'
                            ? 'WSS Blocked'
                            : 'Warming…'}
                      </span>
                    </span>
                    <ChevronDown
                      className={`w-3 h-3 text-[#64748B] transition-transform duration-200 ${statusPopoverOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {/* Floating Telemetry & Session Popover */}
                  <AnimatePresence>
                    {statusPopoverOpen && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.94, y: 6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 4 }}
                        transition={JELLY_POP}
                        className="liquid-glass !absolute top-full right-0 mt-2.5 w-[310px] sm:w-[340px] max-w-[calc(100vw-2rem)] p-4 !rounded-[22px] z-50 !bg-white/95"
                      >
                        <div className="relative z-10 space-y-3 text-xs">
                          <LiquidSubcard className="p-3 !rounded-[16px] space-y-1 font-mono-num">
                            <div className="flex items-center justify-between">
                              <span className="text-[#64748B]">Nym 3-Hop Mixnet</span>
                              <span className="font-semibold" style={{ color: nymDotColor }}>
                                {tunnel.status.toUpperCase()}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-[#334155]">
                              <span>Exit IPR</span>
                              <span>{tunnel.exitIp || 'Assigning…'}</span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                              <span>Leak Guard</span>
                              <span>FAIL_CLOSED ({leakState.blockedCount} blocked)</span>
                            </div>
                          </LiquidSubcard>

                          <LiquidSubcard className="p-3 !rounded-[16px] space-y-1.5 font-mono-num">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 text-[#0F172A] font-semibold font-sans">
                                <KeyRound className="w-3.5 h-3.5 text-[#2563EB]" />
                                Private Shard
                              </span>
                              {authResult ? (
                                <span className="jelly-badge-mint px-2 py-0.5 rounded-full text-[10px] font-semibold">
                                  HTTP 201 · {authResult.issuer || 'private-bus'}
                                </span>
                              ) : (
                                <span className="text-[10.5px] text-[#64748B]">
                                  {authLoading ? 'Signing…' : signer ? 'Pending' : 'Idle'}
                                </span>
                              )}
                            </div>

                            {authResult ? (
                              <div className="space-y-0.5 text-[11px] text-[#475569]">
                                <div className="flex justify-between">
                                  <span>Salt</span>
                                  <span className="text-[#0F172A]">{authResult.salt}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>Balances · RTT</span>
                                  <span>
                                    {balances ? `${balances.length} assets` : '…'} · {authResult.latencyMs} ms
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] font-sans text-[#64748B]">
                                {signer
                                  ? 'Authenticates via ERC-191 through Nym.'
                                  : 'Start 1-Click Sandbox or connect wallet.'}
                              </div>
                            )}

                            {signer && (
                              <div className="pt-1">
                                <JellyButton
                                  variant="glass"
                                  onClick={() => void handlePrivateAuth(signer)}
                                  disabled={authLoading || tunnel.status !== 'ready'}
                                  className="w-full !py-1.5 !text-[11px]"
                                >
                                  <RefreshCw className={`w-3 h-3 ${authLoading ? 'animate-spin' : ''}`} />
                                  {authResult ? 'Re-authenticate via Nym' : 'Authenticate Live'}
                                </JellyButton>
                              </div>
                            )}
                          </LiquidSubcard>

                          {guardAddress && (
                            <a
                              href={`https://testnet.bscscan.com/address/${guardAddress}`}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center justify-between px-3 py-2 rounded-[14px] jelly-btn-glass font-mono-num text-[11px] text-[#1D4ED8]"
                            >
                              <span>
                                BSC97 {guardAddress.slice(0, 8)}…{guardAddress.slice(-6)}
                              </span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* App Session Controls */}
                {signer ? (
                  <div className="flex items-center gap-1.5">
                    <span className="jelly-badge-accent px-2.5 sm:px-3 py-1.5 rounded-full text-[11.5px] font-mono-num font-medium whitespace-nowrap">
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
                        title="Generate a fresh ephemeral judge key"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </JellyButton>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <JellyButton
                      variant="glass"
                      onClick={handleConnectWallet}
                      className="hidden sm:inline-flex !px-3 !py-1.5 !text-xs"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      Wallet
                    </JellyButton>
                    <JellyButton
                      variant="primary"
                      onClick={() => handleLaunchSandbox(false)}
                      className="!px-3.5 !py-1.5 !text-xs"
                    >
                      Sandbox
                    </JellyButton>
                  </div>
                )}
              </div>
            </div>

            {/* Mobile App 2-Tab Switcher (<md) */}
            <div className="md:hidden px-4 pb-2.5">
              <LiquidTabBar
                tabs={APP_TABS}
                activeId={activeAppTab}
                onChange={(tab) => navigate(tab)}
                layoutId="mobileAppNavBubble"
                fullWidth
                className="w-full"
              />
            </div>
          </header>

          {/* Quarantined WSS Failure Banner */}
          {tunnel.status === 'failed' && (
            <div className="max-w-[1060px] w-full mx-auto px-4 sm:px-8 pt-4">
              <div className="liquid-glass !rounded-[20px] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="relative z-10 text-[#991B1B]">
                  <strong>Browser Nym WSS Blocked:</strong> {tunnel.error}. Fail-Closed Leak Guard active (
                  <code className="font-mono-num">blocked={leakState.blockedCount}</code>).
                </div>
                <div className="relative z-10 flex items-center gap-2">
                  <JellyButton
                    variant="glass"
                    onClick={() => void ensureNymTunnel({ warmUp: true })}
                    className="!py-1.5 !px-3 !text-xs"
                  >
                    Retry Mixnet
                  </JellyButton>
                  {!diagnosticModeAccepted && (
                    <JellyButton
                      variant="dark"
                      onClick={() => setDiagnosticModeAccepted(true)}
                      className="!py-1.5 !px-3 !text-xs"
                    >
                      Diagnostic Relay
                    </JellyButton>
                  )}
                </div>
              </div>
            </div>
          )}

          {walletError && (
            <div className="max-w-[540px] w-full mx-auto px-4 sm:px-8 pt-4">
              <div className="jelly-badge-rose rounded-[18px] px-4 py-2.5 text-xs">{walletError}</div>
            </div>
          )}

          {/* Centered App Canvas (Both Trade & Audit Stay Mounted So State Never Resets) */}
          <main className="flex-1 w-full max-w-[1080px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
            <div className={activeAppTab === 'desk' ? 'block' : 'hidden'}>
              <DarkDeskTab
                signer={signer}
                tunnel={tunnel}
                apiHealth={apiHealth}
                guardAddress={guardAddress}
                authResult={authResult}
                authLoading={authLoading}
                authError={authError}
                catalog={catalog}
                onLaunchSandbox={() => handleLaunchSandbox(false)}
                onConnectWallet={handleConnectWallet}
                diagnosticModeAccepted={diagnosticModeAccepted}
              />
            </div>

            <div className={activeAppTab === 'audit' ? 'block' : 'hidden'}>
              <NymAuditTab
                tunnel={tunnel}
                apiHealth={apiHealth}
                guardAddress={guardAddress}
                diagnosticModeAccepted={diagnosticModeAccepted}
              />
            </div>
          </main>

          {/* Quiet 1-Line App Footer */}
          <footer className="border-t border-white/75 bg-white/45 backdrop-blur-md py-3 text-[11.5px] text-[#64748B]">
            <div className="max-w-[1200px] mx-auto px-4 sm:px-8 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => navigate('landing')}
                className="hover:text-[#0F172A] transition-colors cursor-pointer"
              >
                ← Underbook Website
              </button>
              <div className="font-mono-num text-[11px]">
                Leak Guard: {leakState.installed && leakState.failClosed ? 'FAIL_CLOSED' : 'OFF'} · Server:{' '}
                {apiHealth?.rssMb ? `${apiHealth.rssMb} MB` : 'warming'}
              </div>
            </div>
          </footer>
        </div>
      </div>
    </MotionConfig>
  );
}
