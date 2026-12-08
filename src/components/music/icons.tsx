'use client';

import type { SVGProps } from 'react';

/** 音乐页专用线性图标（与站点 24×24/2px 笔画风格一致） */
type P = SVGProps<SVGSVGElement> & { className?: string };

function Base({ className = 'w-5 h-5', children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

export const PlayIcon = (p: P) => (
  <Base {...p}>
    <path d="M7.5 5.6v12.8c0 .8.9 1.3 1.6.9l10.2-6.4a1 1 0 0 0 0-1.8L9.1 4.7c-.7-.4-1.6.1-1.6.9Z" fill="currentColor" stroke="none" />
  </Base>
);

export const PauseIcon = (p: P) => (
  <Base {...p}>
    <rect x="6.5" y="5" width="3.6" height="14" rx="1.3" fill="currentColor" stroke="none" />
    <rect x="13.9" y="5" width="3.6" height="14" rx="1.3" fill="currentColor" stroke="none" />
  </Base>
);

export const PrevIcon = (p: P) => (
  <Base {...p}>
    <path d="M18.5 5.8v12.4c0 .8-.9 1.2-1.5.7l-8-6.2a.9.9 0 0 1 0-1.4l8-6.2c.6-.5 1.5 0 1.5.7Z" fill="currentColor" stroke="none" />
    <rect x="4.8" y="5" width="2.2" height="14" rx="1.1" fill="currentColor" stroke="none" />
  </Base>
);

export const NextIcon = (p: P) => (
  <Base {...p}>
    <path d="M5.5 5.8v12.4c0 .8.9 1.2 1.5.7l8-6.2a.9.9 0 0 0 0-1.4l-8-6.2c-.6-.5-1.5 0-1.5.7Z" fill="currentColor" stroke="none" />
    <rect x="17" y="5" width="2.2" height="14" rx="1.1" fill="currentColor" stroke="none" />
  </Base>
);

export const HeartIcon = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Base {...p}>
    <path
      d="M12 20s-7.5-4.6-7.5-9.6A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20Z"
      fill={filled ? 'currentColor' : 'none'}
    />
  </Base>
);

export const QueueIcon = (p: P) => (
  <Base {...p}>
    <path d="M4 6.5h11M4 12h11M4 17.5h7" />
    <path d="M18.2 10.5v7.2" />
    <circle cx="16.4" cy="18.2" r="1.8" fill="currentColor" stroke="none" />
  </Base>
);

export const ShuffleIcon = (p: P) => (
  <Base {...p}>
    <path d="M4 6.5h3.2c1.2 0 2.3.6 3 1.6l4.1 6.2c.7 1 1.8 1.6 3 1.6H20" />
    <path d="M17.4 13.6 20 16.2l-2.6 2.6" />
    <path d="M4 17.5h3.2c1.2 0 2.3-.6 3-1.6l1.1-1.7" />
    <path d="M13.1 9.1l1.1-1.6c.7-1 1.8-1.6 3-1.6H20" />
    <path d="M17.4 3.4 20 6l-2.6 2.6" />
  </Base>
);

export const RepeatIcon = ({ one, ...p }: P & { one?: boolean }) => (
  <Base {...p}>
    <path d="M17 3.8 20 6.6l-3 2.8" />
    <path d="M20 6.6H7.5A3.5 3.5 0 0 0 4 10.1v1.2" />
    <path d="M7 20.2 4 17.4l3-2.8" />
    <path d="M4 17.4h12.5a3.5 3.5 0 0 0 3.5-3.5v-1.2" />
    {one ? <text x="12" y="14.6" fontSize="7" textAnchor="middle" fill="currentColor" stroke="none">1</text> : null}
  </Base>
);

export const CloseIcon = (p: P) => (
  <Base {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Base>
);

export const MoreIcon = (p: P) => (
  <Base {...p}>
    <circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </Base>
);

export const MusicNoteIcon = (p: P) => (
  <Base {...p}>
    <path d="M9 18V6.8l9-1.8v11" />
    <circle cx="6.8" cy="18" r="2.3" fill="currentColor" stroke="none" />
    <circle cx="15.8" cy="16" r="2.3" fill="currentColor" stroke="none" />
  </Base>
);
