import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ClockAlert,
  ExternalLink,
  EyeOff,
  Lock,
  Radio,
  Shield,
  ShieldCheck,
  Waypoints,
  X,
} from 'lucide-react';
import { ONDO_COMPLIANCE_NOTICE, type CatalogSummary } from '@underbook/intents-core';
import type { TunnelTelemetry } from '@underbook/privacy-transport';
import type { Address } from 'viem';
import { JELLY_GENTLE, jellyPillProps } from '../lib/jelly';
import { JellyButton, LiquidCard, LiquidSubcard } from './LiquidPrimitives';
import { SplitProofPlate } from './SplitProofVaultSlip';

interface LandingPageProps {
  tunnel: TunnelTelemetry;
  guardAddress: Address | '';
  catalog: CatalogSummary | null;
  onLaunchApp: () => void;
  onOpenAudit: () => void;
}

const GITHUB_REPO_URL = 'https://github.com/Faiz-abdurrachman/underbook';

const PROBLEMS = [
  {
    icon: EyeOff,
    tag: 'BSC Public Ledger',
    title: 'Copy-bots scrape resting orders',
    body: 'Public DEX limit books expose wallet inventory, entry prices, and timing seconds after block inclusion.',
  },
  {
    icon: ClockAlert,
    tag: 'Dec 2026 · t/42926 & t/42994',
    title: 'Stalled payouts leave zero receipts',
    body: '$25.8K and $998 filled dark orders stalled up to 9 days with no immutable on-chain SLA proof.',
  },
  {
    icon: Radio,
    tag: 'NEAR tee.md · Line 51',
    title: 'Direct API calls reveal your IP',
    body: 'Clearnet requests bind residential IP addresses and request timing directly to Private Shard sessions.',
  },
] as const;

const COMPARISON_ROWS = [
  {
    feature: 'Order size & limit price hidden from copy-bots',
    dex: false,
    rawNear: true,
    underbook: true,
  },
  {
    feature: 'Residential IP masked via 3-hop Nym Sphinx',
    dex: false,
    rawNear: false,
    underbook: true,
  },
  {
    feature: 'Fail-Closed CSP blocking clearnet bypasses',
    dex: false,
    rawNear: false,
    underbook: true,
  },
  {
    feature: 'On-chain blinded payout SLA deadline on BSC',
    dex: false,
    rawNear: false,
    underbook: true,
  },
  {
    feature: 'Cache-safe selective-disclosure Dispute JSON',
    dex: false,
    rawNear: false,
    underbook: true,
  },
] as const;

const STEPS = [
  {
    num: '01',
    icon: Lock,
    title: 'Hide the order',
    body: 'Sign an ERC-191 ownership intent and stage dark BNB/USDT limit orders on NEAR Private Shards.',
  },
  {
    num: '02',
    icon: Waypoints,
    title: 'Mask the network',
    body: 'Route Private Shard auth, quotes, TDX checkpoints, and BSC RPC reads through 3-hop Nym Sphinx.',
  },
  {
    num: '03',
    icon: ShieldCheck,
    title: 'Anchor the deadline',
    body: 'Lock a salted bytes32 SLA hash on BSC Testnet so stalled payouts produce cryptographic dispute proof.',
  },
] as const;

const FAQS = [
  {
    q: 'Do I need MetaMask or testnet BNB to test Underbook?',
    a: 'No. Clicking Launch App starts 1-Click Judge Sandbox with an ephemeral in-browser secp256k1 key, live ERC-191 auth over Nym, and gasless Hashcash-gated EIP-712 anchoring on BSC Testnet 97. Direct EIP-1193 browser wallets are also supported with zero Wagmi or WalletConnect telemetry.',
  },
  {
    q: 'What does BscScan see when I anchor an order SLA?',
    a: 'Only a blinded bytes32 keccak256 commitment, an Intel TDX witness root, and your immutable SLA deadline timestamp. Zero token addresses, zero trade side, zero size, and zero limit price are written on-chain.',
  },
  {
    q: 'How is Underbook different from AOTrust or a standard swap mixer?',
    a: 'AOTrust generates receipts for completed payments. Underbook focuses on resting POST /v0/orders dark limit orders and notarizes deadlines for unpaid or stalled payout breaches (like the Dec 2026 gov.near.org/t/42926 and t/42994 incidents), while closing NEAR tee.md L51 IP tracking with Nym.',
  },
  {
    q: 'What happens if my browser cache is cleared during a multi-day payout stall?',
    a: 'Underbook derives your commitment salt deterministically via personal_sign("Underbook-SLA-Salt-v1:97:<orderRef>"). Reconnecting the same wallet re-derives the exact preimage so verifyPreimage() still passes after any cache wipe.',
  },
  {
    q: 'Does Underbook trade Ondo BSC tokenised equities live?',
    a: `Default live execution is restricted to permissionless BNB / USDT. Ondo BSC equities (29 assets indexed from 1Click) are displayed strictly as read-only catalog telemetry. ${ONDO_COMPLIANCE_NOTICE}`,
  },
] as const;

export function LandingPage({
  tunnel,
  guardAddress,
  catalog,
  onLaunchApp,
  onOpenAudit,
}: LandingPageProps) {
  const [showBanner, setShowBanner] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const bscContractUrl = guardAddress
    ? `https://testnet.bscscan.com/address/${guardAddress}`
    : 'https://testnet.bscscan.com/address/0x3078B4434F3cf774608EfA676E86f464Cc2A3203';
  const sourcifyUrl = guardAddress
    ? `https://repo.sourcify.dev/97/${guardAddress}`
    : 'https://repo.sourcify.dev/97/0x3078B4434F3cf774608EfA676E86f464Cc2A3203';

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* TOP ANNOUNCEMENT BAR (Thin Obsidian Ribbon — Dismissible ala lido.fi) */}
      <AnimatePresence initial={false}>
        {showBanner && (
          <motion.div
            initial={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={JELLY_GENTLE}
            className="overflow-hidden bg-[#0B1222] text-[#E2E8F0] border-b border-white/10"
          >
            <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-3 text-[11.5px] sm:text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#0D9488] shrink-0" />
                <span className="text-[#E2E8F0]">
                  Live on BSC Testnet 97 · NEAR Confidential Intents + Nym 3-Hop Mixnet
                </span>
                <button
                  type="button"
                  onClick={onLaunchApp}
                  className="text-[#7DD3FC] font-semibold hover:underline cursor-pointer whitespace-nowrap"
                >
                  Try 1-Click Sandbox →
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowBanner(false)}
                aria-label="Dismiss announcement"
                className="p-1 rounded-full hover:bg-white/10 text-[#94A3B8] hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PURE PROTOCOL MARKETING NAVBAR (Zero App Tabs, Zero Wallet/Nym Clutter — ala lido.fi) */}
      <header className="sticky top-0 z-50 liquid-nav">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-4 min-w-0">
          {/* Left: Brand Logo */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer focus:outline-none"
          >
            <motion.span
              {...jellyPillProps}
              className="jelly-btn-primary w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            >
              <Shield className="w-4 h-4 text-white relative z-10" strokeWidth={2} />
            </motion.span>
            <span className="text-[17px] sm:text-[18px] font-semibold tracking-[-0.03em] text-[#0F172A]">
              Underbook
            </span>
          </button>

          {/* Center: Clean Editorial Anchor Links (Desktop lg+) */}
          <nav className="hidden lg:flex items-center gap-6 xl:gap-7 text-[13.5px] font-medium text-[#475569]" aria-label="Website Navigation">
            <button
              type="button"
              onClick={() => scrollToSection('why')}
              className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
            >
              Why Underbook
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('security')}
              className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
            >
              Security
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('faq')}
              className="hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
            >
              FAQ
            </button>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#0F172A] transition-colors whitespace-nowrap"
            >
              GitHub
              <ExternalLink className="w-3 h-3 opacity-65" />
            </a>
          </nav>

          {/* Right: Single Sculptural Launch App CTA */}
          <JellyButton variant="dark" onClick={onLaunchApp} className="!px-4 sm:!px-5 !py-2 sm:!py-2.5 !text-[13px]">
            <span>Launch App</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </JellyButton>
        </div>
      </header>

      {/* MAIN EDITORIAL SCROLL CANVAS */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-8">
        {/* SECTION 1: MONUMENTAL LIDO-STYLE HERO */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center py-10 sm:py-16 lg:py-20">
          {/* Left: Authoritative Headline + Big KPI Strip + Launch CTA */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={JELLY_GENTLE}
            className="lg:col-span-6 space-y-6"
          >
            <h1 className="text-[38px] sm:text-[52px] font-semibold tracking-[-0.04em] leading-[1.05] text-[#0F172A]">
              Private BNB limit orders, notarized.
            </h1>

            <p className="text-[15.5px] sm:text-[17px] leading-relaxed text-[#475569] max-w-[490px]">
              Stage resting BNB/USDT orders on NEAR Private Shards, mask every call through 3-hop Nym Sphinx, and anchor
              immutable payout deadlines on BSC.
            </p>

            {/* Lido-Inspired Clean Metric Row */}
            <div className="flex flex-wrap items-center gap-6 sm:gap-8 pt-1">
              <div>
                <div className="font-mono-num text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#0F172A]">
                  0 B
                </div>
                <div className="text-[12px] text-[#64748B]">On-chain order leak</div>
              </div>

              <div className="h-9 w-[1px] bg-slate-300/80" aria-hidden="true" />

              <div>
                <div className="font-mono-num text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#0F172A]">
                  3-Hop
                </div>
                <div className="text-[12px] text-[#64748B]">Nym Sphinx mixnet</div>
              </div>

              <div className="h-9 w-[1px] bg-slate-300/80" aria-hidden="true" />

              <div>
                <div className="font-mono-num text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#0B746A]">
                  11/11
                </div>
                <div className="text-[12px] text-[#64748B]">Foundry tests passed</div>
              </div>
            </div>

            {/* Primary Conversion Row */}
            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <JellyButton variant="primary" onClick={onLaunchApp} className="!px-6 !py-3.5 !text-[14px]">
                <span>Launch Desk · 1-Click Sandbox</span>
                <ArrowRight className="w-4 h-4" />
              </JellyButton>

              <JellyButton variant="glass" onClick={onOpenAudit} className="!px-5 !py-3.5 !text-[13.5px]">
                <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
                <span>Privacy Audit</span>
              </JellyButton>
            </div>

            {/* Ultra-Quiet Background Pre-Warm Status Line */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#64748B]">
              <span className="inline-flex items-center gap-1.5 font-mono-num">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      tunnel.status === 'ready'
                        ? '#0D9488'
                        : tunnel.status === 'failed'
                          ? '#DC2626'
                          : '#D97706',
                  }}
                />
                {tunnel.status === 'ready'
                  ? `Nym pre-warmed (${tunnel.exitIp || 'ready'})`
                  : tunnel.status === 'failed'
                    ? 'Fail-Closed guard active'
                    : 'Pre-warming Nym for instant app launch'}
              </span>
              <span aria-hidden="true">·</span>
              <span>No MetaMask required</span>
            </div>
          </motion.div>

          {/* Right: Interactive Sculptural Obsidian Split-Proof Prism */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...JELLY_GENTLE, delay: 0.06 }}
            className="lg:col-span-6 min-w-0"
          >
            <SplitProofPlate
              side="BUY"
              quantityBnb="0.20"
              limitPriceUsdt="450"
              slaWindowSec={30}
              layoutId="marketingHeroXray"
              initialSplitPct={50}
              badgeText="Interactive Preview"
              hintText="Drag the crystal blade — BscScan sees 0 bytes of your trade"
            />
          </motion.div>
        </section>

        {/* SECTION 2: WHY UNDERBOOK + 3-COLUMN COMPARISON MATRIX */}
        <section id="why" className="scroll-mt-24 py-12 sm:py-16 space-y-8">
          <div className="max-w-2xl space-y-2">
            <div className="font-mono-num text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[#2563EB]">
              Why Underbook
            </div>
            <h2 className="text-[28px] sm:text-[36px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
              Privacy without accountability breaks when payouts stall.
            </h2>
            <p className="text-[14.5px] leading-relaxed text-[#475569]">
              750ms BSC blocks cut mempool sandwiches by 95%, leaving three harder leaks for active limit-order desks.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PROBLEMS.map((item) => {
              const Icon = item.icon;
              return (
                <LiquidCard key={item.title} hoverLift className="p-6">
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-10 h-10 rounded-2xl liquid-subcard flex items-center justify-center shrink-0">
                        <Icon className="w-4.5 h-4.5 text-[#2563EB]" />
                      </div>
                      <span className="font-mono-num text-[10.5px] text-[#64748B] truncate">{item.tag}</span>
                    </div>
                    <div>
                      <h3 className="text-[16px] font-semibold text-[#0F172A]">{item.title}</h3>
                      <p className="text-[13.5px] mt-1.5 leading-relaxed text-[#475569]">{item.body}</p>
                    </div>
                  </div>
                </LiquidCard>
              );
            })}
          </div>

          {/* Crisp 3-Column Comparison Matrix (Responsive Cards on <sm, Table on sm+) */}
          <LiquidCard className="overflow-hidden">
            {/* Mobile Stacked Comparison (<sm) */}
            <div className="sm:hidden divide-y divide-white/75 p-4 space-y-3">
              {COMPARISON_ROWS.map((row) => (
                <div key={row.feature} className="pt-3 first:pt-0 space-y-2">
                  <div className="text-[13px] font-medium text-[#0F172A]">{row.feature}</div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-num">
                    <div className="liquid-subcard px-2 py-1.5 flex items-center justify-between">
                      <span className="text-[#64748B]">DEX</span>
                      {row.dex ? (
                        <Check className="w-3.5 h-3.5 text-[#0D9488]" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-[#94A3B8]" />
                      )}
                    </div>
                    <div className="liquid-subcard px-2 py-1.5 flex items-center justify-between">
                      <span className="text-[#64748B]">NEAR</span>
                      {row.rawNear ? (
                        <Check className="w-3.5 h-3.5 text-[#0D9488]" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-[#94A3B8]" />
                      )}
                    </div>
                    <div className="jelly-badge-mint rounded-[14px] px-2 py-1.5 flex items-center justify-between font-semibold">
                      <span>Underbook</span>
                      <Check className="w-3.5 h-3.5" />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop & Tablet Comparison Table (sm+) */}
            <div className="hidden sm:block px-5 sm:px-7 py-4">
              <table className="w-full text-[13px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/80 text-[#64748B]">
                    <th className="py-3 pr-4 font-medium">Protection Layer</th>
                    <th className="py-3 px-3 md:px-4 font-medium text-center whitespace-nowrap">Public DEX</th>
                    <th className="py-3 px-3 md:px-4 font-medium text-center whitespace-nowrap">Raw NEAR Shard</th>
                    <th className="py-3 pl-3 md:pl-4 font-semibold text-center text-[#1D4ED8] whitespace-nowrap">Underbook</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/65">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.feature} className="hover:bg-white/45 transition-colors">
                      <td className="py-3.5 pr-4 font-medium text-[#0F172A]">{row.feature}</td>
                      <td className="py-3.5 px-3 md:px-4 text-center">
                        {row.dex ? (
                          <Check className="w-4 h-4 text-[#0D9488] mx-auto" />
                        ) : (
                          <X className="w-4 h-4 text-[#94A3B8] mx-auto" />
                        )}
                      </td>
                      <td className="py-3.5 px-3 md:px-4 text-center">
                        {row.rawNear ? (
                          <Check className="w-4 h-4 text-[#0D9488] mx-auto" />
                        ) : (
                          <X className="w-4 h-4 text-[#94A3B8] mx-auto" />
                        )}
                      </td>
                      <td className="py-3.5 pl-3 md:pl-4 text-center">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full jelly-badge-mint">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </LiquidCard>
        </section>

        {/* SECTION 3: HOW IT WORKS (3-STEP FLOW) */}
        <section id="how-it-works" className="scroll-mt-24 py-12 sm:py-16 space-y-7">
          <div className="max-w-xl space-y-2">
            <div className="font-mono-num text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[#0D9488]">
              How it works
            </div>
            <h2 className="text-[28px] sm:text-[36px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
              Three steps from hidden order to verifiable receipt.
            </h2>
          </div>

          <LiquidCard className="p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <LiquidSubcard key={step.num} className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="jelly-badge-accent px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-semibold">
                        Step {step.num}
                      </span>
                      <Icon className="w-4.5 h-4.5 text-[#0D9488]" />
                    </div>
                    <h3 className="text-[16px] font-semibold text-[#0F172A]">{step.title}</h3>
                    <p className="text-[13px] leading-relaxed text-[#475569]">{step.body}</p>
                  </LiquidSubcard>
                );
              })}
            </div>

            {/* Clean Architectural Pipeline Strip */}
            <div className="liquid-subcard px-4 py-3 flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center sm:justify-between gap-1.5 sm:gap-2 font-mono-num text-[11.5px] text-[#334155]">
              <span>Browser Web Worker (smolmix-wasm)</span>
              <span className="text-[#2563EB] hidden sm:inline">→</span>
              <span>3-Hop Nym Sphinx IPR</span>
              <span className="text-[#2563EB] hidden sm:inline">→</span>
              <span>NEAR Private Shard + Intel TDX</span>
              <span className="text-[#2563EB] hidden sm:inline">→</span>
              <span className="font-semibold text-[#0B746A]">BSC97 UnderbookGuard.sol</span>
            </div>
          </LiquidCard>
        </section>

        {/* SECTION 4: SECURITY & VERIFIED ON-CHAIN PROOF */}
        <section id="security" className="scroll-mt-24 py-12 sm:py-16 space-y-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-xl space-y-2">
              <div className="font-mono-num text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[#2563EB]">
                Verified Security
              </div>
              <h2 className="text-[28px] sm:text-[36px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
                Auditable on-chain and at the network layer.
              </h2>
            </div>

            <JellyButton variant="glass" onClick={onOpenAudit} className="!px-4 !py-2.5 !text-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0D9488]" />
              Run Live Browser Privacy Audit
            </JellyButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono-num">
            <LiquidCard hoverLift className="p-5">
              <div className="text-[11px] text-[#64748B]">BSC Testnet Notary</div>
              <a
                href={bscContractUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#1D4ED8] hover:underline"
              >
                {guardAddress ? `${guardAddress.slice(0, 6)}…${guardAddress.slice(-4)}` : '0x3078…3203'}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <div className="mt-1.5 text-[11.5px] font-sans text-[#475569]">
                Chain 97 ·{' '}
                <a href={sourcifyUrl} target="_blank" rel="noreferrer" className="underline hover:text-[#0F172A]">
                  Sourcify exact_match
                </a>
              </div>
            </LiquidCard>

            <LiquidCard hoverLift className="p-5">
              <div className="text-[11px] text-[#64748B]">Smart Contract Suite</div>
              <div className="mt-2 text-[15px] font-semibold text-[#0B746A]">11 / 11 Foundry Pass</div>
              <div className="mt-1.5 text-[11.5px] font-sans text-[#475569]">
                256-run fuzz · anti-front-run keys
              </div>
            </LiquidCard>

            <LiquidCard hoverLift className="p-5">
              <div className="text-[11px] text-[#64748B]">Browser Leak Guard</div>
              <div className="mt-2 text-[15px] font-semibold text-[#0F172A]">0 Clearnet Leaks</div>
              <div className="mt-1.5 text-[11.5px] font-sans text-[#475569]">
                FAIL_CLOSED + 6 CSP-omitted hosts
              </div>
            </LiquidCard>

            <LiquidCard hoverLift className="p-5">
              <div className="text-[11px] text-[#64748B]">1Click Live Telemetry</div>
              <div className="mt-2 text-[15px] font-semibold text-[#0F172A]">
                {catalog ? `${catalog.totalTokens} Assets · ${catalog.ondoBscCount} Ondo` : '266 Assets · 29 Ondo'}
              </div>
              <div className="mt-1.5 text-[11.5px] font-sans text-[#475569]">
                BNB/USDT live · Arbitrum USDG v2
              </div>
            </LiquidCard>
          </div>
        </section>

        {/* SECTION 5: FAQ ACCORDION (Answers Judge & Trader Questions Outside the App) */}
        <section id="faq" className="scroll-mt-24 py-12 sm:py-16 space-y-6">
          <div className="max-w-xl space-y-2">
            <div className="font-mono-num text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[#2563EB]">
              FAQ
            </div>
            <h2 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
              Common questions
            </h2>
          </div>

          <LiquidCard className="divide-y divide-white/75 overflow-hidden">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full px-5 sm:px-7 py-4.5 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-white/40 transition-colors"
                  >
                    <span className="text-[14.5px] font-semibold text-[#0F172A]">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#64748B] shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={JELLY_GENTLE}
                        className="overflow-hidden"
                      >
                        <p className="px-5 sm:px-7 pb-5 text-[13.5px] leading-relaxed text-[#475569]">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </LiquidCard>
        </section>

        {/* SECTION 6: CLOSING DARK OBSIDIAN CTA BANNER */}
        <section className="py-10 sm:py-14">
          <div className="obsidian-liquid-glass p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="relative z-10 space-y-2 max-w-xl">
              <div className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[#7DD3FC]">
                Ready in 60 seconds
              </div>
              <h2 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.03em] leading-[1.12] text-white">
                Test a dark BNB/USDT order live on BSC Testnet.
              </h2>
              <p className="text-[14px] text-[#CBD5E1]">
                Zero MetaMask setup. Zero mainnet funds. Real Nym Sphinx egress and real UnderbookGuard.sol proofs.
              </p>
            </div>

            <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
              <JellyButton variant="primary" onClick={onLaunchApp} className="!px-6 !py-3.5 !text-[14px]">
                <span>Launch 1-Click Sandbox</span>
                <ArrowRight className="w-4 h-4" />
              </JellyButton>
              <button
                type="button"
                onClick={onOpenAudit}
                className="px-5 py-3.5 rounded-full border border-white/20 bg-white/10 hover:bg-white/15 text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
              >
                Open Privacy Audit
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* SECTION 7: PROPER 4-COLUMN PROTOCOL FOOTER (ala lido.fi) */}
      <footer className="border-t border-white/80 bg-white/55 backdrop-blur-md mt-8">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-10 space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 text-xs">
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center gap-2">
                <span className="jelly-btn-primary w-7 h-7 rounded-full inline-flex items-center justify-center">
                  <Shield className="w-3.5 h-3.5 text-white relative z-10" strokeWidth={2} />
                </span>
                <span className="text-[16px] font-semibold tracking-[-0.03em] text-[#0F172A]">Underbook</span>
              </div>
              <p className="text-[13px] leading-relaxed text-[#475569] max-w-sm">
                Confidential BNB/USDT limit-order desk powered by NEAR Confidential Intents, 3-hop Nym Sphinx mixnet,
                and a blinded BSC Testnet SLA notary.
              </p>
            </div>

            <div className="lg:col-span-2 space-y-2.5">
              <div className="font-semibold text-[#0F172A]">App</div>
              <ul className="space-y-2 text-[#475569]">
                <li>
                  <button type="button" onClick={onLaunchApp} className="hover:text-[#0F172A] cursor-pointer">
                    Dark Limit Desk
                  </button>
                </li>
                <li>
                  <button type="button" onClick={onOpenAudit} className="hover:text-[#0F172A] cursor-pointer">
                    Privacy Audit
                  </button>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-3 space-y-2.5">
              <div className="font-semibold text-[#0F172A]">Verification</div>
              <ul className="space-y-2 text-[#475569]">
                <li>
                  <a href={bscContractUrl} target="_blank" rel="noreferrer" className="hover:text-[#0F172A] inline-flex items-center gap-1">
                    BscScan Testnet Contract
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </li>
                <li>
                  <a href={sourcifyUrl} target="_blank" rel="noreferrer" className="hover:text-[#0F172A] inline-flex items-center gap-1">
                    Sourcify Exact Match
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </li>
                <li>
                  <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="hover:text-[#0F172A] inline-flex items-center gap-1">
                    GitHub Source Code
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-2 space-y-2.5">
              <div className="font-semibold text-[#0F172A]">Stack</div>
              <ul className="space-y-2 font-mono-num text-[11.5px] text-[#475569]">
                <li>NEAR POST /v0/orders</li>
                <li>Nym mix-fetch@3.1.2</li>
                <li>BSC Testnet 97</li>
                <li>Arbitrum USDG v2</li>
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-white/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[11px] text-[#64748B]">
            <p className="max-w-3xl leading-relaxed">{ONDO_COMPLIANCE_NOTICE}</p>
            <span className="font-mono-num whitespace-nowrap shrink-0">Zero DB · Zero Custody</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
