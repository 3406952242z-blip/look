import type { SVGProps } from "react";

/**
 * Look brand logo — "viewfinder": four rounded corner brackets framing a
 * lens ring with an aperture dot at the centre. Reads as framing / seeing,
 * which is exactly what a visual-creation tool does.
 *
 * Single-colour (`currentColor`) so the icon adapts to light / dark themes
 * automatically.
 *
 * @example
 * <LoomicLogo className="size-7 text-foreground" />
 */
export function LoomicLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      {/* Viewfinder corner brackets — top-right stays open for the sparkle */}
      <g
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 36 V26 Q12 12 26 12 H36" />
        <path d="M64 12 H68" />
        <path d="M88 32 V36" />
        <path d="M88 64 V74 Q88 88 74 88 H64" />
        <path d="M36 88 H26 Q12 88 12 74 V64" />
      </g>
      {/* AI sparkle at the open corner */}
      <path
        d="M80.5 13 L83 19 L89 21.5 L83 24 L80.5 30 L78 24 L72 21.5 L78 19 Z"
        fill="currentColor"
      />
      {/* Lens ring */}
      <circle cx="50" cy="50" r="15" stroke="currentColor" strokeWidth="8" />
      {/* Aperture dot */}
      <circle cx="50" cy="50" r="4.5" fill="currentColor" />
    </svg>
  );
}

/**
 * Inverted variant for dark backgrounds — same mark, forced white so it
 * stays visible on explicit dark panels (login, OG images).
 */
export function LoomicLogoInverted(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <g
        stroke="white"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 36 V26 Q12 12 26 12 H36" />
        <path d="M64 12 H68" />
        <path d="M88 32 V36" />
        <path d="M88 64 V74 Q88 88 74 88 H64" />
        <path d="M36 88 H26 Q12 88 12 74 V64" />
      </g>
      <path
        d="M80.5 13 L83 19 L89 21.5 L83 24 L80.5 30 L78 24 L72 21.5 L78 19 Z"
        fill="white"
      />
      <circle cx="50" cy="50" r="15" stroke="white" strokeWidth="8" />
      <circle cx="50" cy="50" r="4.5" fill="white" />
    </svg>
  );
}
