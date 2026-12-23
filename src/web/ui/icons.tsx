import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Pixel-art garden flower — the Agent Garden mark (crisp rects, no smoothing). */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="1" y="1" width="14" height="14" rx="2" fill="#2b2019" />
      <rect x="3" y="2" width="4" height="3" fill="#ff9f43" />
      <rect x="9" y="2" width="4" height="3" fill="#ff9f43" />
      <rect x="2" y="5" width="3" height="4" fill="#ff9f43" />
      <rect x="11" y="5" width="3" height="4" fill="#ff9f43" />
      <rect x="3" y="9" width="4" height="3" fill="#ff9f43" />
      <rect x="9" y="9" width="4" height="3" fill="#ff9f43" />
      <rect x="5" y="5" width="6" height="6" fill="#f6b24a" />
      <rect x="6" y="6" width="4" height="4" fill="#fff1c4" />
      <rect x="7" y="7" width="2" height="2" fill="#b5533c" />
      <rect x="7" y="12" width="2" height="3" fill="#7cc36b" />
      <rect x="4" y="13" width="3" height="2" fill="#7cc36b" />
      <rect x="9" y="12" width="4" height="2" fill="#5aa65a" />
    </svg>
  );
}

export const MapIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z" />
    <path d="M9 4v13.5M15 6.5V20" />
  </Svg>
);

export const RosterIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.2 19.5c.5-3.3 2.7-5 5.8-5s5.3 1.7 5.8 5" />
    <circle cx="17" cy="9" r="2.4" />
    <path d="M15.6 14.7c2.6-.2 4.6 1.2 5.2 4.3" />
  </Svg>
);

export const HelpIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.6" />
    <path d="M9.4 9.2c.3-1.6 1.4-2.5 2.8-2.5 1.6 0 2.8 1 2.8 2.5 0 1.9-2.7 2-2.7 4" />
    <path d="M12.2 16.6h.01" strokeWidth={2.4} />
  </Svg>
);

export const FolderIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 7.5a2 2 0 0 1 2-2h4.2l2 2.4h6.8a2 2 0 0 1 2 2v7.6a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z" />
    <path d="M3.5 10.5h17" />
  </Svg>
);

export const CloseIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);

export const FocusIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="6.5" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" />
  </Svg>
);

export const CopyIcon = (p: P) => (
  <Svg {...p}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" />
  </Svg>
);

export const PlayIcon = (p: P) => (
  <Svg {...p}>
    <path d="M8 5.2v13.6L19 12 8 5.2Z" fill="currentColor" stroke="none" />
  </Svg>
);

export const LiveIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    <path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4M3.5 3.5a12 12 0 0 0 0 17M20.5 3.5a12 12 0 0 1 0 17" />
  </Svg>
);

export const PlusIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const MinusIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
);

export const ResetViewIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 11.5 12 4l8 7.5" />
    <path d="M6.5 10.5V20h11v-9.5" />
    <path d="M10 20v-5h4v5" />
  </Svg>
);

export const ChevronDown = (p: P) => (
  <Svg {...p}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);

export const ChevronRight = (p: P) => (
  <Svg {...p}>
    <path d="m9 6 6 6-6 6" />
  </Svg>
);

export const ClockIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);

export const SparkIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.4 2.4M15.6 15.6 18 18M18 6l-2.4 2.4M8.4 15.6 6 18" />
  </Svg>
);

export const PuzzleIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9.5 4.5a2 2 0 1 1 4 0c0 .5-.2.8-.2 1.2h3.2a1.5 1.5 0 0 1 1.5 1.5v3.1c.4 0 .8-.2 1.3-.2a2 2 0 1 1 0 4c-.5 0-.9-.2-1.3-.2v3.4a1.5 1.5 0 0 1-1.5 1.5h-3.4c0 .4.2.8.2 1.3a2 2 0 1 1-4 0c0-.5.2-.9.2-1.3H6.3a1.5 1.5 0 0 1-1.5-1.5v-3.2c-.4 0-.8.2-1.2.2a2 2 0 1 1 0-4c.4 0 .8.2 1.2.2V7.2a1.5 1.5 0 0 1 1.5-1.5h3.4c0-.4-.2-.7-.2-1.2Z" />
  </Svg>
);

export const LeafIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 19c0-8 5-13 14-14 0 9-4 14-11 14-.9 0-2-.1-3-.4" />
    <path d="M5 19c3-4 6-6.8 10-9" />
  </Svg>
);

export const ExpandIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
  </Svg>
);

export const MusicIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 18V6.2l10-2v11.3" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="15.5" r="2.5" />
  </Svg>
);
