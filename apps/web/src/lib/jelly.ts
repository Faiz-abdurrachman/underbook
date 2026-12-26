import type { Transition } from 'motion/react';

/**
 * Calibrated "Agar-Agar" Jelly Physics Module for motion/react.
 * Uses volume-preserving squash-and-stretch (scaleX > 1, scaleY < 1 on press)
 * scaled by physical element weight.
 */

export const JELLY_SPRING: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 15,
  mass: 0.72,
};

export const JELLY_GENTLE: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 18,
  mass: 0.85,
};

export const JELLY_POP: Transition = {
  type: 'spring',
  stiffness: 480,
  damping: 16,
  mass: 0.68,
};

export const JELLY_TAB_SLIDE: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 22,
  mass: 0.75,
};

export const jellyButtonProps = {
  whileHover: { scale: 1.032, y: -1.5 },
  whileTap: { scaleX: 1.08, scaleY: 0.88, y: 1.5 },
  transition: JELLY_SPRING,
};

export const jellyPillProps = {
  whileHover: { scale: 1.045, y: -1.5 },
  whileTap: { scaleX: 1.09, scaleY: 0.87, y: 1 },
  transition: JELLY_SPRING,
};

export const jellyCardHoverProps = {
  whileHover: { y: -3, scale: 1.006 },
  transition: JELLY_GENTLE,
};

export const jellyTileProps = {
  whileHover: { scale: 1.015, y: -1.5 },
  whileTap: { scaleX: 1.025, scaleY: 0.968, y: 0.5 },
  transition: JELLY_SPRING,
};
