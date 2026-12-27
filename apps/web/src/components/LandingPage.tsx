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
import type { Address } from 'viem';
import { JELLY_GENTLE } from '../lib/jelly';
import { JellyButton, LiquidCard, LiquidSubcard } from './LiquidPrimitives';
import { MarketingFloatingNav } from './FloatingNavbar';
import { SplitProofPlate } from './SplitProofVaultSlip';

interface LandingPageProps {
  isActive: boolean;
  guardAddress: Address | '';
  catalog: CatalogSummary | null;
  holidayMode: boolean;
  onToggleHoliday: () => void;
  onLaunchApp: () => void;
  onTryDemo: () => void;
  onOpenAudit: () => void;
}

const GITHUB_REPO_URL = 'https://github.com/Faiz-abdurrachman/underbook';

const PROBLEMS = [
  {
    icon: EyeOff,
    tag: 'BSC Ledger',
    title: 'Copy-bots scrape resting orders',
    body: 'Public DEX limit books expose wallet inventory and entry prices seconds after inclusion.',
  },
  {
    icon: ClockAlert,
    tag: 't/42926 & t/42994',
    title: 'Stalled payouts leave zero receipts',
    body: '$25.8K and $998 filled dark orders stalled up to 9 days with zero on-chain proof.',
  },
  {
    icon: Radio,
    tag: 'NEAR tee.md L51',
    title: 'Direct API calls reveal your IP',
    body: 'Clearnet API calls tie your IP address and timing directly to Private Shard sessions.',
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
    feature: 'Your IP hidden across 3-hop Nym network',
    dex: false,
    rawNear: false,
    underbook: true,
  },
  {
    feature: 'Direct IP leaks blocked automatically',
    dex: false,
    rawNear: false,
    underbook: true,
  },
  {
    feature: 'Encrypted payout deadline locked on BSC',
    dex: false,
    rawNear: false,
    underbook: true,
  },
  {
    feature: 'Downloadable claim proof if a payout stalls',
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
    body: 'Sign once to stage private BNB/USDT limit orders off the public book.',
  },
  {
    num: '02',
    icon: Waypoints,
    title: 'Mask your IP',
    body: 'Every price check, login, and blockchain read routes through 3-hop Nym.',
  },
  {
    num: '03',
    icon: ShieldCheck,
    title: 'Lock the deadline',
    body: 'Anchor an encrypted payout deadline on BSC for instant dispute proof.',
  },
] as const;

const FAQS = [
  {
    q: 'Do I need MetaMask or testnet BNB?',
    a: 'No. Try 1-Click Demo creates an in-browser key, connects over Nym, and locks gasless proofs on BSC Testnet 97. Direct EIP-1193 wallets are also supported.',
  },
  {
    q: 'What does BscScan see on-chain?',
    a: 'Only an encrypted bytes32 keccak256 hash, an Intel TDX witness root, and your payout deadline. Zero token pairs, trade side, size, or limit price are written on-chain.',
  },
  {
    q: 'How is this different from AOTrust or a swap mixer?',
    a: 'AOTrust proves completed payments. Underbook hides resting POST /v0/orders limit orders, notarizes unpaid payout breaches (Dec 2026 t/42926 & t/42994), and masks IP traffic via Nym.',
  },
  {
    q: 'What if I clear my browser cache before a payout stalls?',
    a: 'Your recovery key derives deterministically via personal_sign("Underbook-SLA-Salt-v1:97:<orderRef>"). Reconnecting the same wallet recovers the exact order proof.',
  },
  {
    q: 'Are Ondo BSC equities traded live?',
    a: `Live execution is restricted to permissionless BNB / USDT. Ondo BSC equities (29 assets) are read-only catalog telemetry. ${ONDO_COMPLIANCE_NOTICE}`,
  },
] as const;

export function LandingPage({
  isActive,
  guardAddress,
  catalog,
  holidayMode,
  onToggleHoliday,
  onLaunchApp,
  onTryDemo,
  onOpenAudit,
}: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const bscContractUrl = guardAddress
    ? `https://testnet.bscscan.com/address/${guardAddress}`
    : 'https://testnet.bscscan.com/address/0x923E265f28a726c9932B92d95F996d05dB60e078';
  const sourcifyUrl = guardAddress
    ? `https://repo.sourcify.dev/97/${guardAddress}`
    : 'https://repo.sourcify.dev/97/0x923E265f28a726c9932B92d95F996d05dB60e078';
  const auditReportUrl = `${GITHUB_REPO_URL}/blob/master/docs/SECURITY_AUDIT.md`;

  return (
    <div className="min-h-screen flex flex-col">
      {/* KINETIC FLOATING GLACIAL DYNAMIC DOCK NAVBAR */}
      {isActive && (
        <MarketingFloatingNav
          holidayMode={holidayMode}
          onToggleHoliday={onToggleHoliday}
          onLaunchApp={onLaunchApp}
        />
      )}

      {/* Top Clearance Spacer Beneath Floating Island Navbar */}
      <div className="h-[82px] sm:h-[90px] shrink-0" aria-hidden="true" />

      {/* MAIN EDITORIAL SCROLL CANVAS */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-8">
        {/* SECTION 1: MONUMENTAL LIDO-STYLE HERO */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center py-8 sm:py-14 lg:py-16">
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

            <p className="text-[15.5px] sm:text-[17px] leading-relaxed text-[#475569] max-w-[470px]">
              Hide resting BNB/USDT orders from copy-bots, mask your IP through Nym, and lock verifiable payout deadlines on BSC.
            </p>

            {/* Clean Metric Row */}
            <div className="flex flex-wrap items-center gap-6 sm:gap-8 pt-1">
              <div>
                <div className="font-mono-num text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#0F172A]">
                  0 B
                </div>
                <div className="text-[12px] text-[#64748B]">Public leak</div>
              </div>

              <div className="h-9 w-[1px] bg-slate-300/80" aria-hidden="true" />

              <div>
                <div className="font-mono-num text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#0F172A]">
                  3 Hops
                </div>
                <div className="text-[12px] text-[#64748B]">Hidden IP</div>
              </div>

              <div className="h-9 w-[1px] bg-slate-300/80" aria-hidden="true" />

              <div>
                <div className="font-mono-num text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#0B746A]">
                  30 s
                </div>
                <div className="text-[12px] text-[#64748B]">Payout proof</div>
              </div>
            </div>

            {/* Primary Conversion Row */}
            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <JellyButton variant="primary" onClick={onTryDemo} className="!px-6 !py-3.5 !text-[14px]">
                <span>Try 1-Click Demo</span>
                <ArrowRight className="w-4 h-4" />
              </JellyButton>

              <JellyButton variant="glass" onClick={onOpenAudit} className="!px-5 !py-3.5 !text-[13.5px]">
                <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
                <span>Privacy Audit</span>
              </JellyButton>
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
              badgeText="Live Preview"
              holidayMode={holidayMode}
            />
          </motion.div>
        </section>

        {/* SECTION 2: WHY UNDERBOOK + 3-COLUMN COMPARISON MATRIX */}
        <section id="why" className="scroll-mt-24 py-12 sm:py-16 space-y-8">
          <h2 className="max-w-2xl text-[28px] sm:text-[36px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
            Privacy without accountability breaks when payouts stall.
          </h2>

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
                    <th className="py-3 pr-4 font-medium">Protection</th>
                    <th className="py-3 px-3 md:px-4 font-medium text-center whitespace-nowrap">Public DEX</th>
                    <th className="py-3 px-3 md:px-4 font-medium text-center whitespace-nowrap">Raw NEAR</th>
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
          <h2 className="max-w-xl text-[28px] sm:text-[36px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
            Three steps from private order to verified receipt.
          </h2>

          <LiquidCard className="p-6 sm:p-7">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <LiquidSubcard key={step.num} className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="jelly-badge-accent px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-semibold">
                        {step.num}
                      </span>
                      <Icon className="w-4.5 h-4.5 text-[#0D9488]" />
                    </div>
                    <h3 className="text-[16px] font-semibold text-[#0F172A]">{step.title}</h3>
                    <p className="text-[13px] leading-relaxed text-[#475569]">{step.body}</p>
                  </LiquidSubcard>
                );
              })}
            </div>
          </LiquidCard>
        </section>

        {/* SECTION 4: SECURITY & VERIFIED ON-CHAIN PROOF */}
        <section id="security" className="scroll-mt-24 py-12 sm:py-16 space-y-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="max-w-xl text-[28px] sm:text-[36px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
              Audited on-chain and at the network layer.
            </h2>

            <JellyButton variant="glass" onClick={onOpenAudit} className="!px-4 !py-2.5 !text-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0D9488]" />
              Run Privacy Audit
            </JellyButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono-num">
            <LiquidCard hoverLift className="p-5">
              <div className="text-[11px] text-[#64748B]">BSC Testnet Contract</div>
              <a
                href={bscContractUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#1D4ED8] hover:underline"
              >
                {guardAddress ? `${guardAddress.slice(0, 6)}…${guardAddress.slice(-4)}` : '0x923E…e078'}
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
              <div className="text-[11px] text-[#64748B]">Security &amp; Fuzz Audit</div>
              <a
                href={auditReportUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#0B746A] hover:underline"
              >
                17/17 + Medusa &amp; Echidna
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <div className="mt-1.5 text-[11.5px] font-sans text-[#475569]">
                100% lines · 512k invariant calls
              </div>
            </LiquidCard>

            <LiquidCard hoverLift className="p-5">
              <div className="text-[11px] text-[#64748B]">Browser Leak Guard</div>
              <div className="mt-2 text-[15px] font-semibold text-[#0F172A]">0 Clearnet Leaks</div>
              <div className="mt-1.5 text-[11.5px] font-sans text-[#475569]">
                FAIL_CLOSED · 6 CSP hosts
              </div>
            </LiquidCard>

            <LiquidCard hoverLift className="p-5">
              <div className="text-[11px] text-[#64748B]">1Click Catalog</div>
              <div className="mt-2 text-[15px] font-semibold text-[#0F172A]">
                {catalog ? `${catalog.totalTokens} Assets · ${catalog.ondoBscCount} Ondo` : '266 Assets · 29 Ondo'}
              </div>
              <div className="mt-1.5 text-[11.5px] font-sans text-[#475569]">
                BNB/USDT live · BSC Mainnet ready
              </div>
            </LiquidCard>
          </div>
        </section>

        {/* SECTION 5: FAQ ACCORDION */}
        <section id="faq" className="scroll-mt-24 py-12 sm:py-16 space-y-6">
          <h2 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#0F172A]">
            Common questions
          </h2>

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
              <h2 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.03em] leading-[1.12] text-white">
                Test live on BSC Testnet.
              </h2>
              <p className="text-[14px] text-[#CBD5E1]">
                No MetaMask. No mainnet funds. Real Nym privacy and on-chain proofs.
              </p>
            </div>

            <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
              <JellyButton variant="primary" onClick={onTryDemo} className="!px-6 !py-3.5 !text-[14px]">
                <span>Try 1-Click Demo</span>
                <ArrowRight className="w-4 h-4" />
              </JellyButton>
              <button
                type="button"
                onClick={onOpenAudit}
                className="px-5 py-3.5 rounded-full border border-white/20 bg-white/10 hover:bg-white/15 text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
              >
                Privacy Audit
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* SECTION 7: PROTOCOL FOOTER */}
      <footer className="border-t border-white/80 bg-white/75 mt-8">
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
                Dark limit desk &amp; SLA notary on BNB Chain.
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
                    BscScan Testnet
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
                    GitHub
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
                <li>BSC Mainnet Ready</li>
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
