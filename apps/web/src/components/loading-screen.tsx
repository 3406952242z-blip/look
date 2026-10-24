"use client";

/**
 * Full-screen loading screen with animated Loomic logo.
 * - Body blob: gentle float + breathing
 * - Star eye: slow rotation (sparkle)
 * - Smile: stroke draw-in animation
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
              strokeWidth="8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-pulse"
            >
              <path d="M12 36 V26 Q12 12 26 12 H36" />
              <path d="M64 12 H68" />
              <path d="M88 32 V36" />
              <path d="M88 64 V74 Q88 88 74 88 H64" />
              <path d="M36 88 H26 Q12 88 12 74 V64" />
            </g>
            <path
              d="M80.5 13 L83 19 L89 21.5 L83 24 L80.5 30 L78 24 L72 21.5 L78 19 Z"
              fill="currentColor"
            />
            {/* Lens ring */}
            <circle cx="50" cy="50" r="15" stroke="currentColor" strokeWidth="8" />
            {/* Aperture dot — the "lens breathing" of the loading state */}
            <circle cx="50" cy="50" r="4.5" fill="currentColor" className="animate-pulse" />
          </svg>
        </div>
        <div className="flex items-center gap-1">
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:0ms]" />
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:160ms]" />
          <span className="h-1 w-1 rounded-full bg-foreground/30 animate-loading-dot [animation-delay:320ms]" />
        </div>
      </div>
    </div>
  );
}
