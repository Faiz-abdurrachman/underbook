import { useId, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Snowflake } from 'lucide-react';
import { JELLY_SPRING } from '../lib/jelly';

/**
 * 1. Cute handcrafted mini Santa cap perched playfully on the Underbook shield logo.
 * Vector-crisp at 22px, zero clipart clutter.
 */
export function BrandSantaCap({ enabled }: { enabled: boolean }) {
  const uid = useId();
  const velvetId = `santa-cap-velvet-${uid}`;

  return (
    <AnimatePresence>
      {enabled && (
        <motion.svg
          initial={{ scale: 0, rotate: -26, opacity: 0 }}
          animate={{ scale: 1, rotate: -14, opacity: 1 }}
          exit={{ scale: 0, rotate: -30, opacity: 0 }}
          transition={JELLY_SPRING}
          viewBox="0 0 36 28"
          aria-hidden="true"
          className="pointer-events-none absolute -top-3 -left-1.5 w-[26px] h-[20px] z-20"
        >
          <defs>
            <linearGradient id={velvetId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FB7185" />
              <stop offset="45%" stopColor="#E11D48" />
              <stop offset="100%" stopColor="#BE123C" />
            </linearGradient>
          </defs>
          <path
            d="M5 19 C7 7, 17 2, 27 8 C29 9.5, 30.5 11.5, 31 13.5 C26.5 11.5, 22.5 13, 22 18.5 Z"
            fill={`url(#${velvetId})`}
          />
          <path
            d="M9.5 14 C11 8.5, 16 6.2, 21.5 7.5"
            fill="none"
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <rect
            x="3.5"
            y="16.5"
            width="20.5"
            height="6.2"
            rx="3.1"
            fill="#FFFFFF"
            stroke="#DBEAFE"
            strokeWidth="0.9"
          />
          <circle cx="31.2" cy="14.2" r="3.4" fill="#FFFFFF" stroke="#DBEAFE" strokeWidth="0.9" />
        </motion.svg>
      )}
    </AnimatePresence>
  );
}

/**
 * 2. Interactive Hanging Crystal Bauble on the Floating Navbar.
 * Zero continuous scroll-listener overhead; swings playfully with frost sparkles on hover or tap!
 */
export function PendulumBauble({ enabled }: { enabled: boolean }) {
  const uid = useId();
  const orbGradId = `crystal-bauble-${uid}`;
  const capGradId = `gold-cap-${uid}`;
  const [tapCount, setTapCount] = useState(0);

  return (
    <AnimatePresence>
      {enabled && (
        <motion.div
          initial={{ opacity: 0, y: -12, scale: 0.7 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.6 }}
          transition={JELLY_SPRING}
          className="hidden sm:block absolute top-full right-8 lg:right-12 pointer-events-auto z-30"
          style={{ transformOrigin: 'top center' }}
        >
          <motion.button
            type="button"
            onClick={() => setTapCount((c) => c + 1)}
            aria-label="Playful holiday crystal ornament"
            title="Tap for winter sparkle"
            whileHover={{ rotate: -11 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 260, damping: 14 }}
            style={{ transformOrigin: 'top center' }}
            className="relative block cursor-pointer focus:outline-none"
          >
            <motion.svg
              key={tapCount}
              initial={tapCount > 0 ? { rotate: 0 } : false}
              animate={tapCount > 0 ? { rotate: [0, -22, 16, -10, 5, 0] } : { rotate: 0 }}
              transition={{ duration: 0.95, ease: 'easeOut' }}
              style={{ transformOrigin: '14px 0px' }}
              width="28"
              height="38"
              viewBox="0 0 28 38"
              className="overflow-visible"
            >
              <defs>
                <radialGradient id={orbGradId} cx="35%" cy="30%" r="68%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="28%" stopColor="#93C5FD" />
                  <stop offset="72%" stopColor="#2563EB" />
                  <stop offset="100%" stopColor="#1E3A8A" />
                </radialGradient>
                <linearGradient id={capGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FDE68A" />
                  <stop offset="50%" stopColor="#D4A754" />
                  <stop offset="100%" stopColor="#B45309" />
                </linearGradient>
              </defs>
              <line x1="14" y1="0" x2="14" y2="12" stroke="#D4A754" strokeWidth="1.25" />
              <path d="M14 13 C10.5 11.5, 8 12.5, 7 15 C9.5 15.5, 12 15, 14 13 Z" fill="#0D9488" />
              <path d="M14 13 C17.5 11.5, 20 12.5, 21 15 C18.5 15.5, 16 15, 14 13 Z" fill="#0D9488" />
              <rect x="11.2" y="11" width="5.6" height="3.2" rx="1.2" fill={`url(#${capGradId})`} />
              <circle cx="14" cy="14.5" r="1.7" fill="#E11D48" />
              <circle
                cx="14"
                cy="24.2"
                r="9.6"
                fill={`url(#${orbGradId})`}
                stroke="rgba(255,255,255,0.82)"
                strokeWidth="1"
              />
              <path
                d="M9.3 20.6 A 6.2 6.2 0 0 1 13.8 17.8"
                fill="none"
                stroke="rgba(255,255,255,0.88)"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <path
                d="M14 20.5 L14.8 23.4 L17.6 24.2 L14.8 25 L14 27.8 L13.2 25 L10.4 24.2 L13.2 23.4 Z"
                fill="rgba(255,255,255,0.82)"
              />
            </motion.svg>

            {tapCount > 0 && (
              <div key={`burst-${tapCount}`} className="pointer-events-none absolute left-1/2 top-6">
                {[
                  { dx: -18, dy: -10 },
                  { dx: 18, dy: -8 },
                  { dx: -14, dy: 14 },
                  { dx: 15, dy: 13 },
                ].map((pt, idx) => (
                  <motion.span
                    key={idx}
                    initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                    animate={{ x: pt.dx, y: pt.dy, scale: [0, 1.1, 0], opacity: [1, 0.9, 0] }}
                    transition={{ duration: 0.62, ease: 'easeOut' }}
                    className="absolute w-1.5 h-1.5 rounded-full bg-[#38BDF8]"
                  />
                ))}
              </div>
            )}
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * 3. Cute Minimal Frost Holly & Snow-Trim Accent for the Main Order Desk Card corner.
 */
export function CardFrostGarnish({ enabled }: { enabled: boolean }) {
  return (
    <AnimatePresence>
      {enabled && (
        <motion.svg
          initial={{ opacity: 0, scale: 0.75, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.75, y: -4 }}
          transition={JELLY_SPRING}
          viewBox="0 0 64 28"
          aria-hidden="true"
          className="pointer-events-none absolute -top-2.5 right-6 w-[56px] h-[24px] z-20"
        >
          <path
            d="M4 14 C10 8, 22 7, 32 10 C42 7, 54 8, 60 14 C56 17, 48 16, 42 15 C36 18, 28 18, 22 15 C16 16, 8 17, 4 14 Z"
            fill="#FFFFFF"
            stroke="#DBEAFE"
            strokeWidth="0.9"
          />
          <path d="M32 12 C27 7, 21 8, 19 12 C23 14, 28 14, 32 12 Z" fill="#0D9488" />
          <path d="M32 12 C37 7, 43 8, 45 12 C41 14, 36 14, 32 12 Z" fill="#0F766E" />
          <circle cx="30" cy="12.5" r="2.2" fill="#E11D48" />
          <circle cx="34.2" cy="12.6" r="2.1" fill="#FB7185" />
          <circle cx="32.1" cy="10.2" r="2.0" fill="#BE123C" />
          <circle cx="29.4" cy="11.8" r="0.6" fill="rgba(255,255,255,0.85)" />
          <circle cx="33.7" cy="12" r="0.55" fill="rgba(255,255,255,0.85)" />
        </motion.svg>
      )}
    </AnimatePresence>
  );
}

/**
 * 4. Featherweight Ambient Winter Snowfall (10 pure-GPU drifting frost crystals).
 */
const SNOWFLAKES = [
  { left: '6%', size: 8, dur: 15, delay: -2, drift: '18px', opacity: 0.45, crystal: true },
  { left: '16%', size: 5, dur: 19, delay: -9, drift: '-14px', opacity: 0.42, crystal: false },
  { left: '26%', size: 8, dur: 17, delay: -5, drift: '20px', opacity: 0.44, crystal: true },
  { left: '38%', size: 5, dur: 21, delay: -14, drift: '-16px', opacity: 0.38, crystal: false },
  { left: '49%', size: 8, dur: 16, delay: -7, drift: '16px', opacity: 0.44, crystal: true },
  { left: '60%', size: 5, dur: 20, delay: -3, drift: '-18px', opacity: 0.4, crystal: false },
  { left: '71%', size: 8, dur: 18, delay: -11, drift: '18px', opacity: 0.45, crystal: true },
  { left: '81%', size: 5, dur: 22, delay: -6, drift: '-14px', opacity: 0.38, crystal: false },
  { left: '90%', size: 8, dur: 16, delay: -13, drift: '16px', opacity: 0.44, crystal: true },
  { left: '96%', size: 5, dur: 19, delay: -4, drift: '-12px', opacity: 0.38, crystal: false },
] as const;

export function WinterSnowfall({ enabled }: { enabled: boolean }) {
  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none"
      style={{ contain: 'strict' }}
    >
      {SNOWFLAKES.map((flake, i) => {
        const style = {
          left: flake.left,
          width: flake.size,
          height: flake.size,
          animationDuration: `${flake.dur}s`,
          animationDelay: `${flake.delay}s`,
          '--flake-drift': flake.drift,
          '--flake-opacity': flake.opacity,
        } as CSSProperties;

        return flake.crystal ? (
          <svg
            key={i}
            viewBox="0 0 16 16"
            style={style}
            className="winter-flake absolute -top-4 text-[#60A5FA]"
          >
            <path
              d="M8 1v14M1 8h14M3.1 3.1l9.8 9.8M12.9 3.1l-9.8 9.8"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <span
            key={i}
            style={style}
            className="winter-flake absolute -top-3 rounded-full bg-white"
          />
        );
      })}
    </div>
  );
}

/**
 * 5. Compact 1-Click Holiday Winter Mode Toggle inside the Floating Navbar.
 */
export function HolidayToggleButton({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onToggle}
      whileHover={{ scale: 1.07 }}
      whileTap={{ scale: 0.9 }}
      transition={JELLY_SPRING}
      aria-pressed={enabled}
      aria-label={enabled ? 'Disable winter holiday ornaments' : 'Enable winter holiday ornaments'}
      title={enabled ? 'Holiday Mode: ON (click to pause)' : 'Holiday Mode: OFF (click for winter ornaments)'}
      className={`relative w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
        enabled
          ? 'bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]'
          : 'jelly-btn-glass text-[#64748B] hover:text-[#0F172A]'
      }`}
    >
      <motion.span
        animate={{ rotate: enabled ? 90 : 0 }}
        transition={JELLY_SPRING}
        className="inline-flex items-center justify-center"
      >
        <Snowflake className="w-3.5 h-3.5" strokeWidth={2.1} />
      </motion.span>
      {enabled && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#E11D48] ring-2 ring-white"
        />
      )}
    </motion.button>
  );
}
