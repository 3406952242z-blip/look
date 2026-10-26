"use client";

/**
 * Full-screen loading screen with the animated look "framing eye".
 * - Corner brackets: gentle pulse (the viewfinder breathing)
 * - Accent ticks + catchlight: the brand's spark of attention
 */
export function LoadingScreen() {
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
            {/* focus reticle ticks — brand accent */}
            <g fill="#C9E545">
              <circle cx="50" cy="33" r="2.2" />
              <circle cx="50" cy="67" r="2.2" />
              <circle cx="33" cy="50" r="2.2" />
              <circle cx="67" cy="50" r="2.2" />
            </g>
            {/* iris ring */}
            <circle cx="50" cy="50" r="24" stroke="currentColor" strokeWidth="2.5" />
            {/* pupil — the "lens breathing" of the loading state */}
            <circle cx="50" cy="50" r="13" fill="currentColor" className="animate-pulse" />
            <circle cx="55.5" cy="44.5" r="3.2" fill="#C9E545" />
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
