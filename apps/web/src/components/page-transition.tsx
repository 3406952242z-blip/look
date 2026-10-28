"use client";

import { motion, useReducedMotion } from "framer-motion";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { DURATION, EASE_OUT } from "@/lib/motion";

/**
 * Route change = a short entrance, nothing else.
 *
 * This used to be <AnimatePresence mode="wait"> with a 200ms exit, so every
 * navigation spent ~400ms blank: the old page faded out before the new one
 * started, which reads as "the app is slow" even when the server answered in
 * 30ms. There is no exit now — the incoming page rises 6px and fades in over
 * 180ms, so the tap feels immediate.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      key={pathname}
      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.fast, ease: EASE_OUT }}
      className="h-full"
    >
      {children}
    </motion.div>
  );
}
