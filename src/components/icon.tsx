'use client';

import { useId, type ReactNode } from 'react';

/**
 * 统一图标集（Heroicons outline 风格，24×24 线性）。
 * 替代此前散落在各处的 Unicode 符号（✎ ✕ ⟳ ⚡ ⇩）：同一笔画粗细与网格，
 * 不会因字体/平台不同而粗细不一，与顶部导航的图标风格保持一致。
 */

export type IconName =
  | 'close'
  | 'edit'
  | 'refresh'
  | 'bolt'
  | 'download'
  | 'chevronDown'
  | 'plus'
  | 'search'
  | 'clock'
  | 'check'
  | 'arrowDown'
  | 'undo'
  | 'trash'
  | 'filter'
  | 'link'
  | 'alert'
  | 'gear'
  | 'home'
  | 'music'
  | 'drama'
  | 'menu';

const PATHS: Record<IconName, ReactNode> = {
  close: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />,
  edit: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.863 4.487Zm0 0L19.5 7.125"
    />
  ),
  refresh: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"
    />
  ),
  bolt: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="m3.75 13.5 10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75Z"
    />
  ),
  download: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3"
    />
  ),
  chevronDown: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m19.5 8.25-7.5 7.5-7.5-7.5" />,
  plus: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.5v15m7.5-7.5h-15" />,
  search: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
    />
  ),
  clock: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
    />
  ),
  check: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m4.5 12.75 6 6 9-13.5" />,
  arrowDown: (
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
  ),
  undo: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3"
    />
  ),
  trash: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
    />
  ),
  filter: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z"
    />
  ),
  link: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244"
    />
  ),
  alert: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
    />
  ),
  gear: (
    <>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065Z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
    </>
  ),
  home: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="m2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75"
    />
  ),
  /** 汉堡菜单（移动端顶栏折叠入口） */
  menu: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />,
  music: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M9 18V6.6l10-2v11.2M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm10-2.2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z"
    />
  ),
  /** 短剧：竖屏播放框 */
  drama: (
    <>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M3.75 6.75A2.25 2.25 0 0 1 6 4.5h12a2.25 2.25 0 0 1 2.25 2.25v10.5A2.25 2.25 0 0 1 18 19.5H6a2.25 2.25 0 0 1-2.25-2.25V6.75Z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.5 9.4v5.2l4.4-2.6-4.4-2.6Z" />
    </>
  ),
};

export function Icon({ name, className = 'w-5 h-5' }: { name: IconName; className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}

/** 影小集无背景 Logo 图标：color 为彩色渐变态（顶部与底部选中态），black 为黑色默认态 */
export function LogoMark({ variant = 'color', className = 'w-6 h-6' }: { variant?: 'color' | 'black'; className?: string }) {
  const uid = useId().replace(/:/g, '');
  if (variant === 'black') {
    return (
      <svg className={className} viewBox="0 0 1024 1024" fill="none" stroke="currentColor" aria-hidden>
        <g strokeWidth="52" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="488" cy="242" r="88" />
          <circle cx="654" cy="212" r="108" />
          <rect x="336" y="330" width="466" height="390" rx="58" />
          <path d="M 802 426 L 942 332 L 942 636 L 802 562 Z" />
        </g>
        <path
          d="M 104 294 Q 104 234 156 264 L 620 532 Q 672 562 620 592 L 156 824 Q 104 854 104 794 Z"
          strokeWidth="54"
          strokeLinejoin="round"
          fill="currentColor"
          fillOpacity="0.08"
        />
        <path
          d="M 218 228 Q 218 164 274 196 L 806 502 Q 862 534 806 566 L 274 872 Q 218 904 218 840 Z"
          strokeWidth="56"
          strokeLinejoin="round"
          fill="currentColor"
          fillOpacity="0.12"
        />
        <path
          d="M 338 352 Q 338 334 354 343 L 652 515 Q 668 524 652 533 L 354 705 Q 338 714 338 696 Z"
          fill="currentColor"
          stroke="none"
        />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 1024 1024" aria-hidden>
      <defs>
        <linearGradient id={`${uid}-neon`} x1="8%" y1="35%" x2="94%" y2="55%">
          <stop offset="0%" stopColor="#2ee8b5" />
          <stop offset="28%" stopColor="#33a8ff" />
          <stop offset="56%" stopColor="#8b60ff" />
          <stop offset="80%" stopColor="#f04a85" />
          <stop offset="100%" stopColor="#ff9952" />
        </linearGradient>
        <linearGradient id={`${uid}-cam`} x1="25%" y1="15%" x2="95%" y2="85%">
          <stop offset="0%" stopColor="#4e79ff" />
          <stop offset="42%" stopColor="#9e6bff" />
          <stop offset="72%" stopColor="#f05a7e" />
          <stop offset="100%" stopColor="#ff9a52" />
        </linearGradient>
        <linearGradient id={`${uid}-g1`} x1="0%" y1="20%" x2="100%" y2="80%">
          <stop offset="0%" stopColor="#2ee8b5" stopOpacity="0.24" />
          <stop offset="55%" stopColor="#33a8ff" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#8b60ff" stopOpacity="0.08" />
        </linearGradient>
        <linearGradient id={`${uid}-g2`} x1="0%" y1="20%" x2="100%" y2="80%">
          <stop offset="0%" stopColor="#33a8ff" stopOpacity="0.26" />
          <stop offset="50%" stopColor="#8b60ff" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#f04a85" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={`${uid}-inner`} x1="0%" y1="25%" x2="100%" y2="65%">
          <stop offset="0%" stopColor="#32e4ff" />
          <stop offset="48%" stopColor="#6e78ff" />
          <stop offset="80%" stopColor="#c466e0" />
          <stop offset="100%" stopColor="#ff9f66" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${uid}-cam)`} strokeWidth="28" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <circle cx="488" cy="242" r="88" />
        <circle cx="488" cy="242" r="36" strokeWidth="18" />
        <circle cx="654" cy="212" r="108" />
        <circle cx="654" cy="212" r="44" strokeWidth="18" />
        <rect x="336" y="330" width="466" height="390" rx="58" />
        <path d="M 802 426 L 938 332 Q 946 326 946 336 L 946 632 Q 946 642 936 636 L 802 562 Z" />
      </g>
      <path
        d="M 104 294 Q 104 234 156 264 L 620 532 Q 672 562 620 592 L 156 824 Q 104 854 104 794 Z"
        fill={`url(#${uid}-g1)`}
        stroke={`url(#${uid}-neon)`}
        strokeWidth="28"
        strokeLinejoin="round"
      />
      <path
        d="M 218 228 Q 218 164 274 196 L 806 502 Q 862 534 806 566 L 274 872 Q 218 904 218 840 Z"
        fill={`url(#${uid}-g2)`}
        stroke={`url(#${uid}-neon)`}
        strokeWidth="30"
        strokeLinejoin="round"
      />
      <path
        d="M 338 352 Q 338 334 354 343 L 652 515 Q 668 524 652 533 L 354 705 Q 338 714 338 696 Z"
        fill={`url(#${uid}-inner)`}
      />
    </svg>
  );
}

/** 底部导航面图标：未选中态为纯黑面状图标，选中态为与首页 Logo 一致的霓虹渐变彩色面图标 */
export function NavSolidIcon({
  name,
  variant = 'black',
  className = 'w-7 h-7',
}: {
  name: 'home' | 'clock' | 'download' | 'gear' | 'music' | 'drama' | 'mine' | 'headphone';
  variant?: 'black' | 'color' | 'outline';
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const fill = variant === 'color' ? `url(#${uid}-grad)` : 'currentColor';

  // 底部导航未选中态：与设计稿一致的线性图标（1.7 描边）
  if (variant === 'outline') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        {name === 'home' && (
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 10.6 12 3.8l8 6.8V19a1.7 1.7 0 0 1-1.7 1.7h-3.6v-5.3H9.3v5.3H5.7A1.7 1.7 0 0 1 4 19v-8.4Z"
          />
        )}
        {name === 'drama' && (
          <>
            <rect x="3.3" y="4.7" width="17.4" height="14.6" rx="3.6" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 9.3v5.4l4.7-2.7-4.7-2.7Z" />
          </>
        )}
        {name === 'download' && (
          <>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.6v10.1m0 0 3.5-3.5M12 13.7 8.5 10.2" />
            <path strokeLinecap="round" d="M4.6 16.5v1.6a2.3 2.3 0 0 0 2.3 2.3h10.2a2.3 2.3 0 0 0 2.3-2.3v-1.6" />
          </>
        )}
        {name === 'mine' && (
          <>
            <circle cx="12" cy="7.7" r="3.9" />
            <path strokeLinecap="round" d="M4.9 20.2c.7-3.3 3.6-5.5 7.1-5.5s6.4 2.2 7.1 5.5" />
          </>
        )}
        {name === 'headphone' && (
          <>
            <path strokeLinecap="round" d="M4.6 15.1v-2.5a7.4 7.4 0 0 1 14.8 0v2.5" />
            <rect x="3.1" y="13.6" width="3.4" height="5.6" rx="1.7" />
            <rect x="17.5" y="13.6" width="3.4" height="5.6" rx="1.7" />
          </>
        )}
        {name === 'music' && (
          <>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 17.4V6.1l9-1.8v9.4" />
            <circle cx="6.9" cy="17.9" r="2.2" />
            <circle cx="15.9" cy="16.1" r="2.2" />
          </>
        )}
        {name === 'clock' && (
          <>
            <circle cx="12" cy="12" r="8.6" />
            <path strokeLinecap="round" d="M12 7.6V12l3 1.9" />
          </>
        )}
        {name === 'gear' && (
          <>
            <circle cx="12" cy="12" r="3.1" />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M10.4 3.7h3.2l.5 2.2 1.9 1.1 2.1-.8 1.6 2.8-1.6 1.6v2.2l1.6 1.6-1.6 2.8-2.1-.8-1.9 1.1-.5 2.2h-3.2l-.5-2.2-1.9-1.1-2.1.8L4.3 15.4l1.6-1.6v-2.2l-1.6-1.6L5.9 7.2l2.1.8 1.9-1.1.5-2.2Z"
            />
          </>
        )}
      </svg>
    );
  }

  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden>
      {variant === 'color' && (
        <defs>
          <linearGradient id={`${uid}-grad`} x1="0%" y1="15%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="#b18cff" />
            <stop offset="55%" stopColor="#c86bff" />
            <stop offset="100%" stopColor="#ff6ba8" />
          </linearGradient>
        </defs>
      )}
      {name === 'home' && (
        <path
          fill={fill}
          d="M11.28 3.2a1.2 1.2 0 0 1 1.44 0l7.4 5.55c.31.24.49.61.49 1v8.95a2.2 2.2 0 0 1-2.2 2.2h-3.1a1 1 0 0 1-1-1v-4.6H9.7v4.6a1 1 0 0 1-1 1h-3.1a2.2 2.2 0 0 1-2.2-2.2V9.75c0-.39.18-.76.49-1l7.39-5.55Z"
        />
      )}
      {name === 'drama' && (
        <g fill={fill}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M6.1 3.7h11.8a3.4 3.4 0 0 1 3.4 3.4v9.8a3.4 3.4 0 0 1-3.4 3.4H6.1a3.4 3.4 0 0 1-3.4-3.4V7.1a3.4 3.4 0 0 1 3.4-3.4Zm.5 2.5h10.8v11.6H6.6V6.2Z"
          />
          <path d="M10.3 9.1v5.8l5-2.9-5-2.9Z" />
        </g>
      )}
      {name === 'mine' && (
        <g fill={fill}>
          <circle cx="12" cy="7.8" r="4.3" />
          <path d="M12 13.6c4.2 0 7.6 2.3 7.6 5.1 0 1.2-.95 2.1-2.1 2.1H6.5c-1.15 0-2.1-.9-2.1-2.1 0-2.8 3.4-5.1 7.6-5.1Z" />
        </g>
      )}
      {name === 'headphone' && (
        <g fill="none" stroke={fill} strokeWidth="2.3" strokeLinecap="round">
          <path d="M5.2 14v-1.8a6.8 6.8 0 0 1 13.6 0V14" />
          <rect x="3.5" y="12.8" width="4.1" height="6.6" rx="2.05" fill={fill} stroke="none" />
          <rect x="16.4" y="12.8" width="4.1" height="6.6" rx="2.05" fill={fill} stroke="none" />
        </g>
      )}
      {name === 'music' && (
        <g fill={fill}>
          <path d="M8.5 4.2 18.9 2.3a.85.85 0 0 1 1 .82v2.56a.85.85 0 0 1-.67.83L9.4 8.3a.85.85 0 0 1-1.03-.83V5.02a.85.85 0 0 1 .13-.82Z" />
          <rect x="8.55" y="6.9" width="1.55" height="8.6" rx=".77" />
          <rect x="17.85" y="5.1" width="1.55" height="7.9" rx=".77" />
          <ellipse cx="7.1" cy="16.7" rx="2.55" ry="2.25" />
          <ellipse cx="16.4" cy="14.2" rx="2.55" ry="2.25" />
        </g>
      )}
      {name === 'clock' && (
        <path
          fill={fill}
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM12.75 6a.75.75 0 0 0-1.5 0v6c0 .414.336.75.75.75h4.5a.75.75 0 0 0 0-1.5h-3.75V6Z"
        />
      )}
      {name === 'download' && (
        <path
          fill={fill}
          fillRule="evenodd"
          clipRule="evenodd"
          d="M6 2.75h12A3.25 3.25 0 0 1 21.25 6v12A3.25 3.25 0 0 1 18 21.25H6A3.25 3.25 0 0 1 2.75 18V6A3.25 3.25 0 0 1 6 2.75Zm6 12.15a.9.9 0 0 1-.64-.26l-3.6-3.6a.9.9 0 1 1 1.28-1.28L11.1 11.8V6.75a.9.9 0 0 1 1.8 0v5.05l2.06-2.04a.9.9 0 1 1 1.28 1.28l-3.6 3.6a.9.9 0 0 1-.64.26Zm-4.5 1.5h9a.9.9 0 0 1 0 1.8h-9a.9.9 0 0 1 0-1.8Z"
        />
      )}
      {name === 'gear' && (
        <path
          fill={fill}
          fillRule="evenodd"
          clipRule="evenodd"
          d="M11.078 2.25c-.917 0-1.699.663-1.85 1.567L9.05 4.889c-.02.12-.115.26-.297.348a7.493 7.493 0 0 0-.986.57c-.166.115-.334.126-.45.083L6.3 5.508a1.875 1.875 0 0 0-2.282.819l-.922 1.597a1.875 1.875 0 0 0 .432 2.385l.84.692c.095.078.17.229.154.43a7.598 7.598 0 0 0 0 1.139c.015.2-.059.352-.153.43l-.841.692a1.875 1.875 0 0 0-.432 2.385l.922 1.597a1.875 1.875 0 0 0 2.282.818l1.019-.382c.115-.043.283-.031.45.082.312.214.641.405.985.57.182.088.277.228.297.35l.178 1.071c.151.904.933 1.567 1.85 1.567h1.844c.916 0 1.699-.663 1.85-1.567l.178-1.072c.02-.12.114-.26.297-.349.344-.165.673-.356.985-.57.167-.114.335-.125.45-.082l1.02.382a1.875 1.875 0 0 0 2.28-.819l.923-1.597a1.875 1.875 0 0 0-.432-2.385l-.84-.692c-.095-.078-.17-.229-.154-.43a7.614 7.614 0 0 0 0-1.139c-.016-.2.059-.352.153-.43l.84-.692c.708-.582.891-1.59.433-2.385l-.922-1.597a1.875 1.875 0 0 0-2.282-.818l-1.02.382c-.114.043-.282.031-.449-.083a7.49 7.49 0 0 0-.985-.57c-.183-.087-.277-.227-.297-.348l-.179-1.072a1.875 1.875 0 0 0-1.85-1.567h-1.843ZM12 15.75a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Z"
        />
      )}
    </svg>
  );
}
