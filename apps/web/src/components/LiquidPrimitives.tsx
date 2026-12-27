import React from 'react';
import { motion, type HTMLMotionProps } from 'motion/react';
import {
  JELLY_GENTLE,
  JELLY_SPRING,
  JELLY_TAB_SLIDE,
  jellyButtonProps,
  jellyCardHoverProps,
  jellyTileProps,
} from '../lib/jelly';

/**
 * 1. Lightweight Sunlit Pastel Backdrop + Architectural Dot Anchor.
 * Uses pure static radial gradients (0% GPU blur/animation tax so scroll stays 60-120fps).
 */
export function LiquidBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none"
    >
      <div className="glacial-dot-grid absolute inset-0 opacity-65" />
      <div
        className="absolute -top-36 -left-36 w-[640px] h-[640px] rounded-full"
        style={{
          background: 'radial-gradient(circle, rgba(59, 130, 246, 0.16) 0%, rgba(59, 130, 246, 0.05) 42%, transparent 70%)',
        }}
      />
      <div
        className="absolute top-6 -right-36 w-[600px] h-[600px] rounded-full"
        style={{
          background: 'radial-gradient(circle, rgba(34, 211, 238, 0.15) 0%, rgba(34, 211, 238, 0.04) 44%, transparent 70%)',
        }}
      />
      <div
        className="absolute bottom-0 left-1/3 w-[680px] h-[520px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(16, 185, 129, 0.11) 0%, rgba(129, 140, 248, 0.06) 45%, transparent 72%)',
        }}
      />
    </div>
  );
}

/** 2. Primary Liquid Glass Card (auto-wraps children in relative z-10 above specular glaze) */
interface LiquidCardProps extends HTMLMotionProps<'div'> {
  hoverLift?: boolean;
  children: React.ReactNode;
}

export function LiquidCard({
  hoverLift = false,
  className = '',
  children,
  ...rest
}: LiquidCardProps) {
  return (
    <motion.div
      whileHover={hoverLift ? jellyCardHoverProps.whileHover : undefined}
      transition={JELLY_GENTLE}
      className={`liquid-glass ${className}`}
      {...rest}
    >
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

/** 3. Nested Squishy Liquid Cushion (stat boxes, input tiles, proof strips) */
export function LiquidSubcard({
  interactive = false,
  className = '',
  children,
  ...rest
}: HTMLMotionProps<'div'> & { interactive?: boolean }) {
  return (
    <motion.div
      whileHover={interactive ? jellyTileProps.whileHover : undefined}
      whileTap={interactive ? jellyTileProps.whileTap : undefined}
      transition={JELLY_SPRING}
      className={`liquid-subcard ${className}`}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/** 4. Squishy "Agar-Agar" Glossy Button */
type JellyVariant = 'primary' | 'dark' | 'glass';

interface JellyButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: JellyVariant;
  children: React.ReactNode;
}

export function JellyButton({
  variant = 'primary',
  className = '',
  disabled,
  children,
  ...rest
}: JellyButtonProps) {
  const variantCls =
    variant === 'primary'
      ? 'jelly-btn-primary'
      : variant === 'dark'
        ? 'jelly-btn-dark'
        : 'jelly-btn-glass text-[#0F172A]';

  return (
    <motion.button
      type="button"
      disabled={disabled}
      whileHover={disabled ? undefined : jellyButtonProps.whileHover}
      whileTap={disabled ? undefined : jellyButtonProps.whileTap}
      transition={JELLY_SPRING}
      className={`${variantCls} inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
      {...rest}
    >
      <span className="relative z-10 inline-flex items-center justify-center gap-1.5">{children}</span>
    </motion.button>
  );
}

/** 5. Segmented Liquid Tab Bar with Sliding Glass Bubble (layoutId) */
export function LiquidTabBar<T extends string>({
  tabs,
  activeId,
  onChange,
  layoutId,
  className = '',
  fullWidth = false,
}: {
  tabs: ReadonlyArray<{ id: T; label: string; dotColor?: string }>;
  activeId: T;
  onChange: (id: T) => void;
  layoutId: string;
  className?: string;
  fullWidth?: boolean;
}) {
  return (
    <div
      className={`liquid-well ${fullWidth ? 'grid' : 'inline-flex'} items-center gap-1 p-1 rounded-full ${className}`}
      style={fullWidth ? { gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` } : undefined}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <motion.button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            whileTap={{ scaleX: 1.06, scaleY: 0.91 }}
            transition={JELLY_SPRING}
            className={`relative px-3.5 py-1.5 rounded-full text-[12.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
              active ? 'text-[#0F172A]' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={JELLY_TAB_SLIDE}
                className="liquid-tab-bubble absolute inset-0 rounded-full"
              />
            )}
            <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
              {tab.dotColor && (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: active ? tab.dotColor : '#94A3B8' }}
                />
              )}
              {tab.label}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
