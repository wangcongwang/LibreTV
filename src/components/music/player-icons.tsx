'use client';

/**
 * 播放器图标：面状/线状混排，与设计稿的圆润播放控件保持一致。
 * 全部 24×24，颜色继承 currentColor，尺寸由 className 控制。
 */

type P = { className?: string };

const base = 'shrink-0';

export function PlayIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8.4 5.1a1 1 0 0 1 1.53-.85l9.1 6.05a1.6 1.6 0 0 1 0 2.66l-9.1 6.05a1 1 0 0 1-1.53-.85V5.1Z" />
    </svg>
  );
}

export function PauseIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6.5" y="4.5" width="4" height="15" rx="1.6" />
      <rect x="13.5" y="4.5" width="4" height="15" rx="1.6" />
    </svg>
  );
}

export function PrevIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="4" y="5" width="2.6" height="14" rx="1.3" />
      <path d="M19.4 6.1a1 1 0 0 0-1.53-.85l-8.2 5.05a1.6 1.6 0 0 0 0 2.7l8.2 5.05a1 1 0 0 0 1.53-.85V6.1Z" />
    </svg>
  );
}

export function NextIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="17.4" y="5" width="2.6" height="14" rx="1.3" />
      <path d="M4.6 6.1a1 1 0 0 1 1.53-.85l8.2 5.05a1.6 1.6 0 0 1 0 2.7l-8.2 5.05a1 1 0 0 1-1.53-.85V6.1Z" />
    </svg>
  );
}

export function ShuffleIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h3.2l9.6 12H20M4 18h3.2l2.4-3M14.2 9 16.8 6H20" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m17.6 3.8 2.6 2.4-2.6 2.4M17.6 15.4l2.6 2.4-2.6 2.4" />
    </svg>
  );
}

export function RepeatIcon({ className = 'w-5 h-5', one = false }: P & { one?: boolean }) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 12V9.5A3.5 3.5 0 0 1 7.5 6H19m0 0-2.6-2.6M19 6l-2.6 2.6" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 12v2.5a3.5 3.5 0 0 1-3.5 3.5H5m0 0 2.6 2.6M5 18l2.6-2.6" />
      {one && <path strokeLinecap="round" strokeLinejoin="round" d="M12.2 10.4 11 11.3M11.4 10.5v3.6m-1.6 0h3.2" />}
    </svg>
  );
}

export function HeartIcon({ className = 'w-5 h-5', filled = false }: P & { filled?: boolean }) {
  return (
    <svg
      className={`${base} ${className}`}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.7}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0 1 12 7.9a4.1 4.1 0 0 1 7.5 2.7C19.5 15.4 12 20 12 20Z"
      />
    </svg>
  );
}

export function ListIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" d="M4 7h11M4 12h11M4 17h7M17.5 15.5v5M17.5 15.5l3-1v5" />
      <circle cx="16.2" cy="20.2" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ChevronDownIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ChevronRightIcon({ className = 'w-4 h-4' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function MoreIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

export function ShareIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <circle cx="17" cy="6" r="2.4" />
      <circle cx="7" cy="12" r="2.4" />
      <circle cx="17" cy="18" r="2.4" />
      <path strokeLinecap="round" d="m9.2 10.8 5.6-3.2M9.2 13.2l5.6 3.2" />
    </svg>
  );
}

export function LyricIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path strokeLinecap="round" d="M7 9h10M7 13h7M7 17h4" />
    </svg>
  );
}

export function SearchIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.8-4.8M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z" />
    </svg>
  );
}

export function SlidersIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} aria-hidden>
      <path strokeLinecap="round" d="M5 7h9M18 7h1M5 17h2M11 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

export function DownloadIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v12m0 0 4.2-4.2M12 16l-4.2-4.2M5 20h14" />
    </svg>
  );
}

export function PlusIcon({ className = 'w-5 h-5' }: P) {
  return (
    <svg className={`${base} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" d="M12 5v14M5 12h14" />
    </svg>
  );
}
