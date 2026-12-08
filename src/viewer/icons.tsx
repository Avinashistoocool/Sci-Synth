import markRaw from '../../docs/brand/sci-synth-mark-32.svg?raw';

type P = { size?: number; className?: string };

const mk =
  (body: React.ReactNode) =>
  ({ size = 18, className }: P) => (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {body}
    </svg>
  );

export const Icon = {
  sidebar: mk(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M5.5 8h1.5M5.5 11h1.5M5.5 14h1.5" />
    </>,
  ),
  panelRight: mk(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
    </>,
  ),
  search: mk(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>,
  ),
  up: mk(<path d="m6 15 6-6 6 6" />),
  down: mk(<path d="m6 9 6 6 6-6" />),
  minus: mk(<path d="M5 12h14" />),
  plus: mk(<path d="M12 5v14M5 12h14" />),
  rotateCw: mk(
    <>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </>,
  ),
  rotateCcw: mk(
    <>
      <path d="M4 11a8 8 0 1 1 2.3 5.7" />
      <path d="M4 4v7h7" />
    </>,
  ),
  print: mk(
    <>
      <path d="M7 9V3h10v6" />
      <rect x="3" y="9" width="18" height="8" rx="2" />
      <path d="M7 14h10v7H7z" />
    </>,
  ),
  download: mk(
    <>
      <path d="M12 4v11m-5-5 5 5 5-5" />
      <path d="M4 19h16" />
    </>,
  ),
  saveAs: mk(
    <>
      <path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M7 3v5h8V3M7 21v-7h7" />
      <path d="m17 14 2 2-4 4h-2v-2z" />
    </>,
  ),
  more: mk(
    <>
      <circle cx="12" cy="5" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="19" r="1.2" fill="currentColor" />
    </>,
  ),
  open: mk(
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1" />
      <path d="M3 7v11a2 2 0 0 0 2 2h13l3-9H7l-3 8" />
    </>,
  ),
  settings: mk(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>,
  ),
  present: mk(
    <>
      <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
    </>,
  ),
  select: mk(<path d="m5 3 14 7-6 2-2 6z" />),
  highlight: mk(
    <>
      <path d="m9 11-5 5v3h6l5-5" />
      <path d="m14 6 4 4-5 5-4-4z" />
      <path d="M13 20h8" />
    </>,
  ),
  pen: mk(
    <>
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" />
    </>,
  ),
  note: mk(
    <>
      <path d="M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M15 21v-6h6M7 8h10M7 12h6" />
    </>,
  ),
  eraser: mk(
    <>
      <path d="m7 21-4-4 11-11 7 7-8 8z" />
      <path d="M21 21H7M9 11l7 7" />
    </>,
  ),
  lasso: mk(
    <>
      <path d="M7 18.5c-2.5-1.2-4-3.3-4-5.5 0-4.4 4-8 9-8s9 3.6 9 8-4 8-9 8c-.8 0-1.6-.1-2.4-.3" />
      <circle cx="8" cy="19" r="1.6" />
      <path d="M8 20.6c0 1.2-.8 1.9-1.8 1.9" />
    </>,
  ),
  sparkle: mk(<path d="M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7zM19 16c.2 1.4.9 2.1 2.3 2.3-1.4.2-2.1.9-2.3 2.3-.2-1.4-.9-2.1-2.3-2.3 1.4-.2 2.1-.9 2.3-2.3z" />),
  first: mk(<path d="M7 5v14M18 6l-6 6 6 6" />),
  last: mk(<path d="M17 5v14M6 6l6 6-6 6" />),
  close: mk(<path d="M6 6l12 12M18 6 6 18" />),
  info: mk(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </>,
  ),
  sun: mk(
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>,
  ),
  moon: mk(<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />),
  trash: mk(
    <>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </>,
  ),
  pageFit: mk(
    <>
      <rect x="6" y="3" width="12" height="18" rx="1.5" />
      <path d="M9 9h6M9 13h6M9 17h3" />
    </>,
  ),
  outline: mk(<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />),
  thumbs: mk(
    <>
      <rect x="4" y="3" width="7" height="8" rx="1" />
      <rect x="13" y="3" width="7" height="8" rx="1" />
      <rect x="4" y="13" width="7" height="8" rx="1" />
      <rect x="13" y="13" width="7" height="8" rx="1" />
    </>,
  ),
  pencilLine: mk(<path d="M3 21h18M5 17l9.5-9.5 3 3L8 20H5z" />),
  keyboard: mk(
    <>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
    </>,
  ),
  props: mk(
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </>,
  ),
};

const markSvg = markRaw
  .replace(/<title>.*?<\/title>/, '')
  .replace('fill="#14213D"', 'fill="var(--mark-ink)"')
  .replace('fill="#1FB5A0"', 'fill="var(--mark-teal)"');

/** Sci-Synth brand mark, coloured by the --mark-ink / --mark-teal CSS variables. */
export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <span
      className="brand-mark"
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markSvg }}
    />
  );
}
