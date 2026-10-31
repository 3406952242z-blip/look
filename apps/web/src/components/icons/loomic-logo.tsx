import type { SVGProps } from "react";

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
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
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
      {/* focus reticle ticks — brand accent */}
      <g fill="#C9E545">
        <circle cx="50" cy="33" r="2.2" />
        <circle cx="50" cy="67" r="2.2" />
        <circle cx="33" cy="50" r="2.2" />
        <circle cx="67" cy="50" r="2.2" />
      </g>
      {/* iris ring */}
      <circle cx="50" cy="50" r="24" stroke="currentColor" strokeWidth="2.5" />
      {/* pupil: solid, friendly, printable in one colour */}
      <circle cx="50" cy="50" r="13" fill="currentColor" />
      {/* catchlight in brand accent */}
      <circle cx="55.5" cy="44.5" r="3.2" fill="#C9E545" />
    </svg>
  );
}

/**
 * Inverted variant for explicit dark panels (login, OG images) — brackets
 * forced white, pupil keeps the brand gradient.
 */
export function LoomicLogoInverted(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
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
      <g fill="#C9E545">
        <circle cx="50" cy="33" r="2.2" />
        <circle cx="50" cy="67" r="2.2" />
        <circle cx="33" cy="50" r="2.2" />
        <circle cx="67" cy="50" r="2.2" />
      </g>
      <circle cx="50" cy="50" r="24" stroke="white" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="13" fill="white" />
      <circle cx="55.5" cy="44.5" r="3.2" fill="#C9E545" />
    </svg>
  );
}

/**
 * Horizontal lockup: mark + geometric lowercase "look" wordmark. The second
 * "o" is stroked with the brand gradient so the name reads as a pair of
 * eyes — one human (framing), one AI (gradient).
 */
export function LookWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 186 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      {/* mark */}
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
      <g fill="currentColor">
        <circle cx="50" cy="33" r="1.8" />
        <circle cx="50" cy="67" r="1.8" />
        <circle cx="33" cy="50" r="1.8" />
        <circle cx="67" cy="50" r="1.8" />
      </g>
      <circle cx="50" cy="50" r="24" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="13" fill="currentColor" />
      <circle cx="55.5" cy="44.5" r="3.2" fill="#C9E545" />
      {/* wordmark: l o o k (geometric lowercase; second o = brand accent) */}
      <g
        stroke="currentColor"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M108 16 V72" />
        <circle cx="131" cy="53" r="18" />
        <path d="M172 36 V72" />
        <path d="M180 56 L186 72" />
      </g>
      <circle cx="158" cy="53" r="18" stroke="#C9E545" strokeWidth="9" />
    </svg>
  );
}
