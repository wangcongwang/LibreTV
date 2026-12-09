'use client';

import { cn } from '@/lib/utils';
import { HomeIcon, SearchIcon } from './icons';

/** 星球图标：发现/推荐入口的渐变球体 */
function PlanetIcon({ className }: { className?: string }) {
  return (
    <span className={cn('relative block', className)}>
      <span className="absolute inset-0 rounded-full bg-[conic-gradient(from_210deg,#f0abfc,#c084fc,#38bdf8,#c084fc,#f0abfc)] shadow-[0_0_16px_rgba(168,85,247,.75)]" />
      <span className="absolute left-[18%] top-[22%] h-[26%] w-[26%] rounded-full bg-white/70 blur-[1px]" />
      <span className="absolute inset-0 rounded-full ring-1 ring-white/40" />
    </span>
  );
}

/**
 * 音乐模块底部导航：左侧圆角方形首页钮 + 右侧玻璃胶囊（发现 / 搜索 / 音乐）。
 */
export function MusicTabBar({
  onHome,
  onDiscover,
  onSearch,
  onPlayer,
  active,
  onDark = true,
  hasTrack,
}: {
  onHome: () => void;
  onDiscover: () => void;
  onSearch: () => void;
  onPlayer: () => void;
  active?: 'home' | 'discover' | 'player';
  onDark?: boolean;
  hasTrack?: boolean;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)]">
      <div className="pointer-events-auto flex items-center gap-3">
        <button
          type="button"
          aria-label="回到首页"
          onClick={onHome}
          className={cn(
            'flex h-[52px] w-[76px] shrink-0 items-center justify-center rounded-[26px] border backdrop-blur-xl transition active:scale-95',
            onDark
              ? 'border-white/[0.16] bg-white/[0.10] text-white shadow-[0_8px_24px_rgba(0,0,0,.35)]'
              : 'border-white/60 bg-white text-[#7c3aed] shadow-[0_8px_24px_rgba(0,0,0,.12)]'
          )}
        >
          <HomeIcon className="h-6 w-6" />
        </button>

        <div
          className={cn(
            'relative flex h-[52px] flex-1 items-center justify-around rounded-[26px] border backdrop-blur-xl',
            onDark
              ? 'border-white/[0.16] bg-white/[0.09] shadow-[0_8px_24px_rgba(0,0,0,.35)]'
              : 'border-white/60 bg-white shadow-[0_8px_24px_rgba(0,0,0,.12)]'
          )}
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-8 -bottom-[6px] h-4 rounded-full bg-[#a855f7]/45 blur-xl"
          />
          <button
            type="button"
            aria-label="发现"
            onClick={onDiscover}
            className="relative flex h-full flex-1 items-center justify-center transition active:scale-95"
          >
            <PlanetIcon className={cn('h-6 w-6', active === 'discover' ? 'opacity-100' : 'opacity-85')} />
          </button>
          <button
            type="button"
            aria-label="搜索"
            onClick={onSearch}
            className={cn(
              'relative flex h-full flex-1 items-center justify-center transition active:scale-95',
              onDark ? 'text-white/85' : 'text-[#3a3a3f]'
            )}
          >
            <SearchIcon className="h-[22px] w-[22px]" />
          </button>
          <button
            type="button"
            aria-label="音乐"
            onClick={onPlayer}
            className={cn(
              'relative flex h-full flex-1 items-center justify-center transition active:scale-95',
              onDark ? 'text-white/85' : 'text-[#3a3a3f]'
            )}
          >
            <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M9 18V6l10-2v12" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="6.5" cy="18" r="2.5" />
              <circle cx="16.5" cy="16" r="2.5" />
            </svg>
            {hasTrack ? (
              <span className="absolute right-[26%] top-[26%] h-1.5 w-1.5 rounded-full bg-[#f472b6]" />
            ) : null}
          </button>
        </div>
      </div>
    </div>
  );
}
