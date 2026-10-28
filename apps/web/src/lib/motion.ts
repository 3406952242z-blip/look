import type { Transition, Variants } from "framer-motion";

/**
 * Shared motion presets. Entrances are short and ease-out so an element arrives
 * immediately and settles (Linear ships 0.1-0.4s); exits are faster than
 * entrances because nobody watches a thing disappear.
 */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;

export const DURATION = {
  micro: 0.12,
  fast: 0.18,
  base: 0.24,
  slow: 0.4,
} as const;

export const springSoft: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 32,
  mass: 0.7,
};

export const fadeRise: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.base, ease: EASE_OUT, delay: i * 0.06 },
  }),
};

export const staggerContainer: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.045, delayChildren: 0.02 } },
};

export const cardItem: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.base, ease: EASE_OUT },
  },
};

export const hoverLift = {
  y: -3,
  transition: { duration: DURATION.fast, ease: EASE_OUT },
} as const;

export const pressScale = {
  scale: 0.985,
  transition: { duration: DURATION.micro },
} as const;
