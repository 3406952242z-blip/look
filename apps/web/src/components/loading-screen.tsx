"use client";

import { useId } from "react";

/**
 * Full-screen loading screen with the animated look "framing eye".
 * - Corner brackets: gentle pulse (the viewfinder breathing)
 * - Gradient pupil: the AI eye that is "waking up"
 */
export function LoadingScreen() {
  const uid = useId();
  const iris = `look-load-iris-${uid}`;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-5">
        <div className="animate-logo-float">
          <svg
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="size-14 text-foreground"
          >
            <defs>
              <linearGradient id={iris} x1="30" y1="30" x2="70" y2="70" gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor="#8B5CF6" />
                <stop offset="0.55" stopColor="#6366F1" />
                <stop offset="1" stopColor="#06B6D4" />
              </linearGradient>
            </defs>
            {/* Viewfinder brackets */}
            <g
              stroke="currentColor"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-pulse"
            >
              <path d="M14 34 V24 Q14 14 24 14 H34" />
              <path d="M66 14 H76 Q86 14 86 24 V34" />
              <path d="M86 66 V76 Q86 86 76 86 H66" />
              <path d="M34 86 H24 Q14 86 14 76 V66" />
            </g>
            {/* focus reticle ticks */}
            <g fill="currentColor">
              <circle cx="50" cy="33" r="1.8" />
              <circle cx="50" cy="67" r="1.8" />
              <circle cx="33" cy="50" r="1.8" />
              <circle cx="67" cy="50" r="1.8" />
            </g>
            {/* iris ring */}
            <circle cx="50" cy="50" r="24" stroke="currentColor" strokeWidth="2.5" />
            {/* gradient pupil — the "lens breathing" of the loading state */}
            <circle cx="50" cy="50" r="13" fill={`url(#${iris})`} className="animate-pulse" />
            <circle cx="55.5" cy="44.5" r="3" fill="#FFFFFF" />
          </svg>
        </div>
        <span className="text-sm font-semibold tracking-[0.3em] text-foreground/70 lowercase">
          look
        </span>
        <div className="flex items-center gap-1">
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:0ms]" />
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:160ms]" />
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:320ms]" />
        </div>
      </div>
    </div>
  );
}
