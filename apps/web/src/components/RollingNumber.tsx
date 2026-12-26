import { AnimatePresence, motion } from 'motion/react';

interface RollingNumberProps {
  value: string | number;
  className?: string;
  style?: React.CSSProperties;
}

const EASE_EXPO: [number, number, number, number] = [0.19, 1, 0.22, 1];

export function RollingNumber({ value, className = '', style }: RollingNumberProps) {
  const str = String(value);

  return (
    <span
      className={`inline-flex items-baseline overflow-hidden font-mono-tabular ${className}`}
      style={style}
      aria-live="polite"
    >
      {str.split('').map((char, idx) => {
        const isDigit = /\d/.test(char);
        if (!isDigit) {
          return (
            <span key={`sep-${idx}-${char}`} className="inline-block">
              {char}
            </span>
          );
        }
        return (
          <span key={`pos-${idx}`} className="relative inline-block h-[1.15em] overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={`${idx}-${char}`}
                initial={{ y: '75%', opacity: 0 }}
                animate={{ y: '0%', opacity: 1 }}
                exit={{ y: '-75%', opacity: 0 }}
                transition={{ duration: 0.28, ease: EASE_EXPO }}
                className="inline-block leading-[1.15em]"
              >
                {char}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}
