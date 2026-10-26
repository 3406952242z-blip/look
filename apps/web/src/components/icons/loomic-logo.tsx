import { useId, type SVGProps } from "react";

/**
 * look brand logo — "the framing eye" (取景之眼): four viewfinder corner
 * brackets + focus-reticle ticks around an iris ring whose pupil is an
 * indigo→cyan gradient with a catchlight. The eye is the AI that looks at
 * your reference and creates; the brackets are the viewfinder you frame
 * ideas in.
 *
 * @example
 * <LoomicLogo className="size-7" />
 */
export function LoomicLogo(props: SVGProps<SVGSVGElement>) {
  const uid = useId();
  const iris = `look-iris-${uid}`;
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <defs>
        <linearGradient id={iris} x1="30" y1="30" x2="70" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8B5CF6" />
          <stop offset="0.55" stopColor="#6366F1" />
          <stop offset="1" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      {/* viewfinder corner brackets */}
      <g
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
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
      {/* gradient pupil — the AI eye */}
      <circle cx="50" cy="50" r="13" fill={`url(#${iris})`} />
      {/* catchlight */}
      <circle cx="55.5" cy="44.5" r="3" fill="#FFFFFF" />
    </svg>
  );
}

/**
 * Inverted variant for explicit dark panels (login, OG images) — brackets
 * forced white, pupil keeps the brand gradient.
 */
export function LoomicLogoInverted(props: SVGProps<SVGSVGElement>) {
  const uid = useId();
  const iris = `look-iris-inv-${uid}`;
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <defs>
        <linearGradient id={iris} x1="30" y1="30" x2="70" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#A78BFA" />
          <stop offset="0.55" stopColor="#818CF8" />
          <stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
      </defs>
      <g
        stroke="white"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M14 34 V24 Q14 14 24 14 H34" />
        <path d="M66 14 H76 Q86 14 86 24 V34" />
        <path d="M86 66 V76 Q86 86 76 86 H66" />
        <path d="M34 86 H24 Q14 86 14 76 V66" />
      </g>
      <g fill="white">
        <circle cx="50" cy="33" r="1.8" />
        <circle cx="50" cy="67" r="1.8" />
        <circle cx="33" cy="50" r="1.8" />
        <circle cx="67" cy="50" r="1.8" />
      </g>
      <circle cx="50" cy="50" r="24" stroke="white" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="13" fill={`url(#${iris})`} />
      <circle cx="55.5" cy="44.5" r="3" fill="#FFFFFF" />
    </svg>
  );
}

/**
 * Horizontal lockup: mark + geometric lowercase "look" wordmark. The second
 * "o" is stroked with the brand gradient so the name reads as a pair of
 * eyes — one human (framing), one AI (gradient).
 */
export function LookWordmark(props: SVGProps<SVGSVGElement>) {
  const uid = useId();
  const iris = `look-iris-wm-${uid}`;
  const word = `look-word-${uid}`;
  return (
    <svg
      viewBox="0 0 186 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <defs>
        <linearGradient id={iris} x1="30" y1="30" x2="70" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8B5CF6" />
          <stop offset="0.55" stopColor="#6366F1" />
          <stop offset="1" stopColor="#06B6D4" />
        </linearGradient>
        <linearGradient id={word} x1="134" y1="35" x2="170" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      {/* mark */}
      <g stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 34 V24 Q14 14 24 14 H34" />
        <path d="M66 14 H76 Q86 14 86 24 V34" />
        <path d="M86 66 V76 Q86 86 76 86 H66" />
        <path d="M34 86 H24 Q14 86 14 76 V66" />
      </g>
      <g fill="currentColor">
        <circle cx="50" cy="33" r="1.8" />
        <circle cx="50" cy="67" r="1.8" />
        <circle cx="33" cy="50" r="1.8" />
        <circle cx="67" cy="50" r="1.8" />
      </g>
      <circle cx="50" cy="50" r="24" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="13" fill={`url(#${iris})`} />
      <circle cx="55.5" cy="44.5" r="3" fill="#FFFFFF" />
      {/* wordmark: l o o k (geometric lowercase; second o = gradient eye) */}
      <g stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M108 16 V72" />
        <circle cx="131" cy="53" r="18" />
        <path d="M172 36 V72" />
        <path d="M180 56 L186 72" />
      </g>
      <circle cx="158" cy="53" r="18" stroke={`url(#${word})`} strokeWidth="9" />
    </svg>
  );
}
