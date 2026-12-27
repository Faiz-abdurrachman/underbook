import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll, useSpring } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Shield,
  Wallet,
} from 'lucide-react';
import type { TunnelTelemetry } from '@underbook/privacy-transport';
import type { PrivateAuthResult, PrivateBalanceItem } from '@underbook/intents-core';
import type { ActiveSigner } from '../lib/wallet';
import { JELLY_POP, JELLY_SPRING, jellyPillProps } from '../lib/jelly';
import { JellyButton, LiquidSubcard, LiquidTabBar } from './LiquidPrimitives';
import { BrandSantaCap, HolidayToggleButton, PendulumBauble } from './HolidayOrnaments';

const GITHUB_REPO_URL = 'https://github.com/Faiz-abdurrachman/underbook';

const MARKETING_LINKS = [
  { id: 'why', label: 'Why Underbook' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'security', label: 'Security' },
  { id: 'faq', label: 'FAQ' },
] as const;

const APP_TABS = [
  { id: 'desk', label: 'Trade' },
  { id: 'audit', label: 'Privacy Audit' },
] as const;

interface MarketingFloatingNavProps {
  holidayMode: boolean;
  onToggleHoliday: () => void;
  onLaunchApp: () => void;
}

export function MarketingFloatingNav({
  holidayMode,
  onToggleHoliday,
  onLaunchApp,
}: MarketingFloatingNavProps) {
  const { scrollYProgress } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const smoothProgress = useSpring(scrollYProgress, { stiffness: 220, damping: 32, restDelta: 0.001 });

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 32);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const ids = MARKETING_LINKS.map((l) => l.id);
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-22% 0px -55% 0px', threshold: [0.1, 0.35, 0.6] }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const highlightedId = hoveredId ?? activeSection;

  return (
    <header className="fixed top-3 inset-x-0 z-50 px-3 sm:px-6 pointer-events-none">
      <div
        className={`pointer-events-auto relative mx-auto w-full rounded-full transition-[max-width,box-shadow,background-color] duration-300 ease-out ${
          scrolled ? 'max-w-[940px] floating-dock-scrolled' : 'max-w-[1160px] floating-dock'
        }`}
      >
        {/* Subtle Scroll-Reading Filament Tucked Along Bottom Glass Rim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full overflow-hidden"
        >
          <motion.div
            style={{ scaleX: smoothProgress, transformOrigin: '0% 50%' }}
            className="absolute bottom-0 left-5 right-5 h-[2px] rounded-full bg-gradient-to-r from-[#2563EB] via-[#38BDF8] to-[#0D9488] opacity-75"
          />
        </div>

        {/* Main Floating Bar Row */}
        <div className="relative z-10 h-[56px] sm:h-[60px] px-2.5 sm:px-4 flex items-center justify-between gap-2 min-w-0">
          {/* Left: Brand Logo + Playful Mini Santa Cap */}
          <button
            type="button"
            onClick={() => {
              setActiveSection(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 pl-1 shrink-0 cursor-pointer group focus:outline-none"
          >
            <div className="relative">
              <BrandSantaCap enabled={holidayMode} />
              <motion.span
                {...jellyPillProps}
                className="jelly-btn-primary w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0"
              >
                <Shield className="w-4 h-4 text-white relative z-10" strokeWidth={2} />
              </motion.span>
            </div>
            <span className="text-[16px] sm:text-[17.5px] font-bold tracking-[-0.03em] text-[#0F172A]">
              Underbook
            </span>
          </button>

          {/* Center: Kinetic Magnetic-Hover Nav Links (Desktop lg+) */}
          <nav
            className="hidden lg:flex items-center gap-0.5 text-[13px] font-medium text-[#475569]"
            aria-label="Website Navigation"
            onMouseLeave={() => setHoveredId(null)}
          >
            {MARKETING_LINKS.map((item) => {
              const isHighlighted = highlightedId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setHoveredId(item.id)}
                  onFocus={() => setHoveredId(item.id)}
                  onClick={() => scrollToSection(item.id)}
                  className={`relative px-3.5 py-1.5 rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    isHighlighted ? 'text-[#0F172A] font-semibold' : 'hover:text-[#0F172A]'
                  }`}
                >
                  {isHighlighted && (
                    <motion.span
                      layoutId="marketingNavLens"
                      transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-[#EFF6FF]/95 border border-[#DBEAFE] shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              onMouseEnter={() => setHoveredId('github')}
              onFocus={() => setHoveredId('github')}
              className={`relative inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full transition-colors whitespace-nowrap ${
                highlightedId === 'github' ? 'text-[#0F172A] font-semibold' : 'hover:text-[#0F172A]'
              }`}
            >
              {highlightedId === 'github' && (
                <motion.span
                  layoutId="marketingNavLens"
                  transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-[#EFF6FF]/95 border border-[#DBEAFE] shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1">
                GitHub
                <ExternalLink className="w-3 h-3 opacity-65" />
              </span>
            </a>
          </nav>

          {/* Right: Holiday Snowflake Toggle + Sculptural Launch App CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <HolidayToggleButton enabled={holidayMode} onToggle={onToggleHoliday} />
            <JellyButton
              variant="dark"
              onClick={onLaunchApp}
              className="!px-4 sm:!px-5 !py-2 !text-[12.5px] sm:!text-[13px]"
            >
              <span>Launch App</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </JellyButton>
          </div>
        </div>

        {/* Playful Swinging Crystal Bauble Suspended Beneath Dock */}
        <PendulumBauble enabled={holidayMode} />
      </div>
    </header>
  );
}

interface AppFloatingNavProps {
  activeAppTab: 'desk' | 'audit';
  tunnel: TunnelTelemetry;
  signer: ActiveSigner | null;
  authResult: PrivateAuthResult | null;
  authLoading: boolean;
  balances: PrivateBalanceItem[] | null;
  guardAddress: `0x${string}` | '';
  leakBlockedCount: number;
  holidayMode: boolean;
  onToggleHoliday: () => void;
  onNavigate: (route: 'landing' | 'desk' | 'audit') => void;
  onConnectWallet: () => void;
  onLaunchSandbox: (fresh?: boolean) => void;
  onReauth: (targetSigner: ActiveSigner) => void;
}

export function AppFloatingNav({
  activeAppTab,
  tunnel,
  signer,
  authResult,
  authLoading,
  balances,
  guardAddress,
  leakBlockedCount,
  holidayMode,
  onToggleHoliday,
  onNavigate,
  onConnectWallet,
  onLaunchSandbox,
  onReauth,
}: AppFloatingNavProps) {
  const [scrolled, setScrolled] = useState(false);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const popoverWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 28);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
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

  const nymDotColor =
    tunnel.status === 'ready'
      ? '#0D9488'
      : tunnel.status === 'failed'
        ? '#DC2626'
        : '#D97706';

  return (
    <>
      <header className="fixed top-3 inset-x-0 z-50 px-3 sm:px-6 pointer-events-none">
        <div
          className={`pointer-events-auto relative mx-auto w-full rounded-full transition-[max-width,box-shadow,background-color] duration-300 ease-out ${
            scrolled ? 'max-w-[920px] floating-dock-scrolled' : 'max-w-[1140px] floating-dock'
          }`}
        >
          <div className="relative z-10 h-[56px] sm:h-[60px] px-2.5 sm:px-4 flex items-center justify-between gap-2 min-w-0">
            {/* Left: Brand Shield + Santa Cap (Returns to Website /) */}
            <div className="flex items-center gap-3 xl:gap-4 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setStatusPopoverOpen(false);
                  onNavigate('landing');
                }}
                className="flex items-center gap-2 sm:gap-2.5 pl-1 shrink-0 cursor-pointer group focus:outline-none"
                title="Back to Underbook website"
              >
                <div className="relative">
                  <BrandSantaCap enabled={holidayMode} />
                  <motion.span
                    {...jellyPillProps}
                    className="jelly-btn-primary w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0"
                  >
                    <Shield className="w-4 h-4 text-white relative z-10" strokeWidth={2} />
                  </motion.span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[15.5px] sm:text-[17px] font-bold tracking-[-0.03em] text-[#0F172A]">
                    Underbook
                  </span>
                  <span className="hidden xl:inline-flex items-center gap-0.5 text-[11px] font-medium text-[#64748B] opacity-0 group-hover:opacity-100 transition-opacity">
                    <ArrowLeft className="w-3 h-3" />
                    Site
                  </span>
                </div>
              </button>

              {/* Desktop Centered App Navigation Pill (lg+) */}
              <nav className="hidden lg:flex shrink-0" aria-label="App Workspace">
                <LiquidTabBar
                  tabs={APP_TABS}
                  activeId={activeAppTab}
                  onChange={(tab) => {
                    setStatusPopoverOpen(false);
                    onNavigate(tab);
                  }}
                  layoutId="appFloatingNavBubble"
                />
              </nav>
            </div>

            {/* Right: Holiday Toggle + Dynamic Island Telemetry + Wallet/Sandbox */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <HolidayToggleButton enabled={holidayMode} onToggle={onToggleHoliday} />

              <div ref={popoverWrapRef} className="relative">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={JELLY_SPRING}
                  onClick={() => setStatusPopoverOpen((v) => !v)}
                  aria-expanded={statusPopoverOpen}
                  aria-label="Inspect Nym mixnet and Private Shard telemetry"
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full jelly-btn-glass text-[11.5px] font-mono-num whitespace-nowrap cursor-pointer"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: nymDotColor }}
                  />
                  <span className="font-semibold text-[#0F172A]">
                    <span className="sm:hidden">Private</span>
                    <span className="hidden sm:inline">
                      {tunnel.status === 'ready'
                        ? authResult
                          ? 'Private · Active'
                          : 'Private · Ready'
                        : tunnel.status === 'failed'
                          ? 'Network Blocked'
                          : 'Connecting…'}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-3 h-3 text-[#64748B] transition-transform duration-200 ${
                      statusPopoverOpen ? 'rotate-180' : ''
                    }`}
                  />
                </motion.button>

                {/* Dynamic Island Expanding Telemetry Tray */}
                <AnimatePresence>
                  {statusPopoverOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.92, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: -4 }}
                      transition={JELLY_POP}
                      className="liquid-glass !absolute top-full right-0 mt-3 w-[300px] sm:w-[340px] max-w-[calc(100vw-2rem)] p-4 !rounded-[24px] z-50 !bg-white/95"
                    >
                      <div className="relative z-10 space-y-3 text-xs">
                        <LiquidSubcard className="p-3 !rounded-[16px] space-y-1 font-mono-num">
                          <div className="flex items-center justify-between">
                            <span className="text-[#64748B] font-medium">Nym 3-Hop Mixnet</span>
                            <span className="font-bold" style={{ color: nymDotColor }}>
                              {tunnel.status.toUpperCase()}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11.5px] text-[#334155]">
                            <span>Exit IPR</span>
                            <span className="font-semibold">{tunnel.exitIp || 'Assigning…'}</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                            <span>Leak Guard</span>
                            <span>FAIL_CLOSED ({leakBlockedCount} blocked)</span>
                          </div>
                        </LiquidSubcard>

                        <LiquidSubcard className="p-3 !rounded-[16px] space-y-1.5 font-mono-num">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-[#0F172A] font-semibold">
                              <KeyRound className="w-3.5 h-3.5 text-[#2563EB]" />
                              Private Shard
                            </span>
                            {authResult ? (
                              <span className="jelly-badge-mint px-2 py-0.5 rounded-full text-[10.5px] font-semibold">
                                HTTP 201 · {authResult.issuer || 'private-bus'}
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#64748B]">
                                {authLoading ? 'Signing…' : signer ? 'Pending' : 'Idle'}
                              </span>
                            )}
                          </div>

                          {authResult ? (
                            <div className="space-y-0.5 text-[11.5px] text-[#475569]">
                              <div className="flex justify-between">
                                <span>Salt</span>
                                <span className="text-[#0F172A] font-medium">{authResult.salt}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Balances · RTT</span>
                                <span>
                                  {balances ? `${balances.length} assets` : '…'} · {authResult.latencyMs} ms
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11.5px] text-[#64748B]">
                              {signer
                                ? 'Authenticates via ERC-191 through Nym.'
                                : 'Start 1-Click Demo or connect wallet.'}
                            </div>
                          )}

                          {signer && (
                            <div className="pt-1">
                              <JellyButton
                                variant="glass"
                                onClick={() => onReauth(signer)}
                                disabled={authLoading || tunnel.status !== 'ready'}
                                className="w-full !py-1.5 !text-[11.5px]"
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
                            className="flex items-center justify-between px-3 py-2 rounded-[14px] jelly-btn-glass font-mono-num text-[11.5px] font-medium text-[#1D4ED8]"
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

              {/* Session Controls */}
              {signer ? (
                <div className="flex items-center gap-1.5">
                  <span className="jelly-badge-accent px-2.5 sm:px-3 py-1.5 rounded-full text-[11.5px] font-mono-num font-semibold whitespace-nowrap">
                    <span className="md:hidden">{signer.address.slice(0, 6)}…</span>
                    <span className="hidden md:inline">
                      {signer.mode === 'sandbox' ? 'Demo' : 'Wallet'} {signer.address.slice(0, 6)}…
                      {signer.address.slice(-4)}
                    </span>
                  </span>
                  {signer.mode === 'sandbox' ? (
                    <>
                      <JellyButton
                        variant="glass"
                        onClick={() => onLaunchSandbox(true)}
                        className="!px-2.5 !py-1.5 !text-[11.5px]"
                        title="Generate a fresh demo key"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </JellyButton>
                      <JellyButton
                        variant="dark"
                        onClick={onConnectWallet}
                        className="hidden sm:inline-flex !px-3 !py-1.5 !text-xs"
                        title="Switch to MetaMask or Rabby on BSC Testnet"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        Connect Wallet
                      </JellyButton>
                    </>
                  ) : (
                    <JellyButton
                      variant="glass"
                      onClick={() => onLaunchSandbox(false)}
                      className="hidden sm:inline-flex !px-3 !py-1.5 !text-xs"
                      title="Switch to 1-Click Judge Sandbox"
                    >
                      Demo
                    </JellyButton>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <JellyButton
                    variant="dark"
                    onClick={onConnectWallet}
                    className="!px-3 !py-1.5 !text-xs"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Connect Wallet</span>
                    <span className="sm:hidden">Wallet</span>
                  </JellyButton>
                  <JellyButton
                    variant="primary"
                    onClick={() => onLaunchSandbox(false)}
                    className="!px-3.5 !py-1.5 !text-xs"
                  >
                    Try Demo
                  </JellyButton>
                </div>
              )}
            </div>
          </div>

          {/* Swinging Crystal Bauble (tucks away cleanly when popover opens) */}
          <PendulumBauble enabled={holidayMode && !statusPopoverOpen} />
        </div>
      </header>

      {/* Mobile & Tablet Floating Bottom Thumb Dock (<lg — iOS 26 / Family Wallet Ergonomics) */}
      <nav
        aria-label="Mobile App Switcher"
        className="lg:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-[330px]"
      >
        <div className="floating-thumb-dock p-1.5 rounded-full">
          <LiquidTabBar
            tabs={APP_TABS}
            activeId={activeAppTab}
            onChange={(tab) => {
              setStatusPopoverOpen(false);
              onNavigate(tab);
            }}
            layoutId="mobileThumbDockBubble"
            fullWidth
            className="w-full !bg-transparent !border-0 !shadow-none !p-0"
          />
        </div>
      </nav>
    </>
  );
}
