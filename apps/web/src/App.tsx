import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import {
  ensureNymTunnel,
  getLeakGuardState,
  nymMixFetch,
  subscribeTunnelTelemetry,
  type TunnelTelemetry,
} from '@underbook/privacy-transport';
import {
  ONDO_COMPLIANCE_NOTICE,
  authenticatePrivateShard,
  fetchPrivateBalances,
  fetchTokenCatalogSummary,
  type CatalogSummary,
  type PrivateAuthResult,
  type PrivateBalanceItem,
} from '@underbook/intents-core';
import { connectInjectedWallet, createSandboxSigner, type ActiveSigner } from './lib/wallet';
import { JellyButton, LiquidBackdrop } from './components/LiquidPrimitives';
import { WinterSnowfall } from './components/HolidayOrnaments';
import { AppFloatingNav } from './components/FloatingNavbar';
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
  '0x923E265f28a726c9932B92d95F996d05dB60e078';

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

const HOLIDAY_STORAGE_KEY = 'underbook_holiday_mode_v1';

function loadHolidayPreference(): boolean {
  try {
    const saved = window.localStorage.getItem(HOLIDAY_STORAGE_KEY);
    if (saved === 'off') return false;
    if (saved === 'on') return true;
  } catch {
    // Ignore storage access restrictions
  }
  const now = new Date();
  return now.getMonth() === 11 && now.getDate() >= 20;
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => resolveRouteFromPath(window.location.pathname));
  const [holidayMode, setHolidayMode] = useState<boolean>(loadHolidayPreference);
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

  const toggleHolidayMode = useCallback(() => {
    setHolidayMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(HOLIDAY_STORAGE_KEY, next ? 'on' : 'off');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    const nextPath = pathForRoute(next);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ route: next }, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRouteFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen relative overflow-x-clip">
        {/* Sunlit Glacial Pastel Refraction Orbs + Ambient Winter Snowfall Behind Both Worlds */}
        <LiquidBackdrop />
        <WinterSnowfall enabled={holidayMode} />

        {/* WORLD 1: PURE PROTOCOL MARKETING WEBSITE (lido.fi style + Floating Dynamic Dock) */}
        <div className={isMarketing ? 'relative z-10 block' : 'hidden'}>
          <LandingPage
            isActive={isMarketing}
            guardAddress={guardAddress}
            catalog={catalog}
            holidayMode={holidayMode}
            onToggleHoliday={toggleHolidayMode}
            onLaunchApp={() => navigate('desk')}
            onTryDemo={handleEnterAppWithSandbox}
            onOpenAudit={() => navigate('audit')}
          />
        </div>

        {/* WORLD 2: PURE FOCUSED WEB APP (stake.lido.fi style + Floating Dynamic Dock) */}
        <div className={isMarketing ? 'hidden' : 'relative z-10 min-h-screen flex flex-col'}>
          {!isMarketing && (
            <AppFloatingNav
              activeAppTab={activeAppTab}
              tunnel={tunnel}
              signer={signer}
              authResult={authResult}
              authLoading={authLoading}
              balances={balances}
              guardAddress={guardAddress}
              leakBlockedCount={leakState.blockedCount}
              holidayMode={holidayMode}
              onToggleHoliday={toggleHolidayMode}
              onNavigate={navigate}
              onConnectWallet={handleConnectWallet}
              onLaunchSandbox={handleLaunchSandbox}
              onReauth={(s) => void handlePrivateAuth(s)}
            />
          )}

          {/* Top Clearance Spacer Beneath Floating Island Navbar */}
          <div className="h-[82px] sm:h-[88px] shrink-0" aria-hidden="true" />

          {/* Quarantined WSS Failure Banner */}
          {tunnel.status === 'failed' && (
            <div className="max-w-[1160px] w-full mx-auto px-4 sm:px-8 pt-2">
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
            <div className="max-w-[540px] w-full mx-auto px-4 sm:px-8 pt-2">
              <div className="jelly-badge-rose rounded-[18px] px-4 py-2.5 text-xs">{walletError}</div>
            </div>
          )}

          {/* Centered App Canvas (Both Trade & Audit Stay Mounted So State Never Resets) */}
          <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-8 pt-4 sm:pt-6 pb-8">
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
                holidayMode={holidayMode}
                onLaunchSandbox={() => handleLaunchSandbox(false)}
                onConnectWallet={handleConnectWallet}
                onSignIn={(s) => void handlePrivateAuth(s)}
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

          {/* Quiet 1-Line App Footer (Extra bottom padding on <lg so floating mobile dock never overlaps) */}
          <footer className="border-t border-white/75 bg-white/60 pt-3 pb-24 lg:pb-3 text-[11px] text-[#64748B]">
            <div className="max-w-[1160px] mx-auto px-4 sm:px-8 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => navigate('landing')}
                className="hover:text-[#0F172A] transition-colors cursor-pointer font-medium shrink-0"
              >
                ← Underbook
              </button>
              <span className="text-[10.5px] text-[#64748B]/90">{ONDO_COMPLIANCE_NOTICE}</span>
            </div>
          </footer>
        </div>
      </div>
    </MotionConfig>
  );
}
