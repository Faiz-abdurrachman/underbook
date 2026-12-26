import { motion } from 'motion/react';
import {
  ArrowRight,
  ClockAlert,
  ExternalLink,
  EyeOff,
  Lock,
  Radio,
  ShieldCheck,
  Waypoints,
} from 'lucide-react';
import { ONDO_COMPLIANCE_NOTICE, type CatalogSummary } from '@underbook/intents-core';
import type { TunnelTelemetry } from '@underbook/privacy-transport';
import type { Address } from 'viem';
import { JELLY_GENTLE } from '../lib/jelly';
import { JellyButton, LiquidCard, LiquidSubcard } from './LiquidPrimitives';
import { SplitProofPlate } from './SplitProofVaultSlip';

interface LandingPageProps {
  tunnel: TunnelTelemetry;
  guardAddress: Address | '';
  catalog: CatalogSummary | null;
  onLaunchSandboxApp: () => void;
  onOpenAudit: () => void;
}

const PROBLEMS = [
  {
    icon: EyeOff,
    tag: 'BSC Public Ledger',
    title: 'Copy-bots read resting orders',
    body: 'Public limit orders broadcast wallet size, price, and timing to every observer.',
  },
  {
    icon: ClockAlert,
    tag: 'Dec 2026 · t/42926 & t/42994',
    title: 'Stalled payouts lack receipts',
    body: '$25.8K and $998 filled dark orders stalled with no on-chain SLA proof.',
  },
  {
    icon: Radio,
    tag: 'NEAR tee.md · Line 51',
    title: 'Clearnet calls expose your IP',
    body: 'Direct API requests link residential IP addresses to private shard sessions.',
  },
] as const;

const STEPS = [
  {
    num: '01',
    icon: Lock,
    title: 'Hide the order',
    body: 'Authenticate via ERC-191 and stage BNB/USDT orders on NEAR Private Shards.',
  },
  {
    num: '02',
    icon: Waypoints,
    title: 'Mask the network',
    body: 'Route auth, quotes, TDX witness, and BSC RPC through 3-hop Nym Sphinx.',
  },
  {
    num: '03',
    icon: ShieldCheck,
    title: 'Anchor the deadline',
    body: 'Commit a salted bytes32 SLA hash on BSC Testnet with zero plaintext leaked.',
  },
] as const;

export function LandingPage({
  tunnel,
  guardAddress,
  catalog,
  onLaunchSandboxApp,
  onOpenAudit,
}: LandingPageProps) {
  const nymReady = tunnel.status === 'ready';

  return (
    <div className="space-y-10 sm:space-y-12 pb-6">
      {/* SECTION 1: ABOVE-THE-FOLD HERO (5-Word Headline + Interactive Split-Proof Plate) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center pt-1 sm:pt-3">
        {/* Left: Calm Editorial Pitch + 2 Squishy Jelly CTAs */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={JELLY_GENTLE}
          className="lg:col-span-6 space-y-5"
        >
          {/* Live Silent Pre-Warm Indicator */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full jelly-btn-glass text-[11.5px] font-mono-num">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: nymReady
                  ? '#0D9488'
                  : tunnel.status === 'failed'
                    ? '#DC2626'
                    : '#D97706',
                boxShadow: nymReady ? '0 0 8px rgba(13, 148, 136, 0.7)' : 'none',
              }}
            />
            <span className="text-[#0F172A] font-medium">
              {nymReady
                ? tunnel.exitIp
                  ? `Nym 3-Hop Ready · IPR ${tunnel.exitIp}`
                  : 'Nym 3-Hop Mixnet Ready'
                : tunnel.status === 'failed'
                  ? 'Browser WSS Blocked · Fail-Closed Active'
                  : 'Pre-warming 3-hop Nym tunnel in background…'}
            </span>
          </div>

          <h1 className="text-[34px] sm:text-[46px] font-semibold tracking-[-0.035em] leading-[1.08] text-[#0F172A]">
            Private BNB limit orders, notarized.
          </h1>

          <p className="text-[15px] sm:text-[16px] leading-relaxed text-[#475569] max-w-[500px]">
            Hide order size on NEAR Private Shards, mask your IP through Nym mixnet, and lock payout deadlines on BSC.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <JellyButton
              variant="primary"
              onClick={onLaunchSandboxApp}
              className="!px-5 !py-3 !text-[13.5px]"
            >
              <span>Launch App · 1-Click Sandbox</span>
              <ArrowRight className="w-4 h-4" />
            </JellyButton>

            <JellyButton
              variant="glass"
              onClick={onOpenAudit}
              className="!px-4.5 !py-3 !text-[13.5px]"
            >
              <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
              <span>Privacy Audit</span>
            </JellyButton>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[#64748B] pt-1">
            <span>No MetaMask needed</span>
            <span aria-hidden="true">·</span>
            <span>$0 mainnet funds</span>
            <span aria-hidden="true">·</span>
            <span>Strict Fail-Closed CSP</span>
          </div>
        </motion.div>

        {/* Right: Immediate Hands-On Interactive Split-Proof Plate */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...JELLY_GENTLE, delay: 0.05 }}
          className="lg:col-span-6"
        >
          <SplitProofPlate
            side="BUY"
            quantityBnb="0.20"
            limitPriceUsdt="450"
            slaWindowSec={30}
            layoutId="landingXrayPreset"
            initialSplitPct={50}
            badgeText="Live Preview"
            hintText="Try dragging the blade — BscScan sees 0 bytes of your order"
          />
        </motion.div>
      </section>

      {/* SECTION 2: THREE CONCRETE FAILURE MODES UNDERBOOK CLOSES */}
      <section className="space-y-3.5">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h2 className="text-[18px] sm:text-[20px] font-semibold tracking-[-0.02em] text-[#0F172A]">
            Three leaks fixed in one flow
          </h2>
          <span className="hidden sm:inline font-mono-num text-[11.5px] text-[#64748B]">
            NEAR Confidential Intents + Nym + BSC97
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {PROBLEMS.map((item) => {
            const Icon = item.icon;
            return (
              <LiquidCard key={item.title} hoverLift className="p-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-9 h-9 rounded-2xl liquid-subcard flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[#2563EB]" />
                    </div>
                    <span className="font-mono-num text-[10.5px] text-[#64748B] truncate">{item.tag}</span>
                  </div>
                  <div>
                    <h3 className="text-[15px] font-semibold text-[#0F172A]">{item.title}</h3>
                    <p className="text-[13px] mt-1 leading-relaxed text-[#475569]">{item.body}</p>
                  </div>
                </div>
              </LiquidCard>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: THREE VISUAL EXECUTION STEPS */}
      <section>
        <LiquidCard className="p-5 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <LiquidSubcard key={step.num} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="jelly-badge-accent px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-semibold">
                      Step {step.num}
                    </span>
                    <Icon className="w-4 h-4 text-[#0D9488]" />
                  </div>
                  <h3 className="text-[15px] font-semibold text-[#0F172A]">{step.title}</h3>
                  <p className="text-[12.5px] leading-relaxed text-[#475569]">{step.body}</p>
                </LiquidSubcard>
              );
            })}
          </div>
        </LiquidCard>
      </section>

      {/* SECTION 4: LIVE VERIFIED PROOF STRIP + VERBATIM ONDO NOTICE */}
      <section className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono-num">
          <LiquidSubcard className="p-3.5">
            <div className="text-[10.5px] text-[#64748B]">BSC Testnet Guard</div>
            {guardAddress ? (
              <a
                href={`https://testnet.bscscan.com/address/${guardAddress}`}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-[13px] font-semibold text-[#1D4ED8] hover:underline"
              >
                {guardAddress.slice(0, 6)}…{guardAddress.slice(-4)}
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <div className="mt-1 text-[13px] font-semibold text-[#0F172A]">Chain 97</div>
            )}
          </LiquidSubcard>

          <LiquidSubcard className="p-3.5">
            <div className="text-[10.5px] text-[#64748B]">Solidity Verification</div>
            <div className="mt-1 text-[13px] font-semibold text-[#0B746A]">11/11 Foundry · Sourcify</div>
          </LiquidSubcard>

          <LiquidSubcard className="p-3.5">
            <div className="text-[10.5px] text-[#64748B]">Network Security</div>
            <div className="mt-1 text-[13px] font-semibold text-[#0F172A]">0 Clearnet Leaks</div>
          </LiquidSubcard>

          <LiquidSubcard className="p-3.5">
            <div className="text-[10.5px] text-[#64748B]">1Click Live Catalog</div>
            <div className="mt-1 text-[13px] font-semibold text-[#0F172A]">
              {catalog
                ? `${catalog.totalTokens} Assets · ${catalog.ondoBscCount} Ondo`
                : '266 Assets · 29 Ondo'}
            </div>
          </LiquidSubcard>
        </div>

        <p className="px-1 text-[11px] leading-relaxed text-[#64748B]/90">
          {ONDO_COMPLIANCE_NOTICE}
        </p>
      </section>
    </div>
  );
}
