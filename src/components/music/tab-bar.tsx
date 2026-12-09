'use client';

import { cn } from '@/lib/utils';
import type { Track } from '@/lib/music/types';
import { Cover } from './cover';
import { HomeIcon, NextIcon, PauseIcon, PlayIcon, QueueIcon } from './icons';

/**
 * 音乐页专用底部导航：左侧圆形首页按钮 + 右侧迷你播放胶囊。
 * onDark 用于播放页（深色底）适配。
 */
export function MusicTabBar({
  current,
  playing,
  loading,
  onHome,
  onOpenPlayer,
  onTogglePlay,
  onNext,
  onOpenQueue,
  onDark,
}: {
  current?: Track | null;
  playing: boolean;
  loading?: boolean;
  onHome: () => void;
  onOpenPlayer: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onOpenQueue: () => void;
  onDark?: boolean;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom)+10px)]">
      <div className="pointer-events-auto flex items-center gap-2.5">
        <button
          type="button"
          aria-label="回到首页"
          onClick={onHome}
          className={cn(
            'flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full shadow-[0_8px_22px_rgba(0,0,0,.16)] backdrop-blur transition active:scale-95',
            onDark ? 'bg-white/[0.14] text-white' : 'bg-white text-[#ff3a4c]'
          )}
        >
          <HomeIcon className="h-[24px] w-[24px]" />
        </button>

        <div
          className={cn(
            'flex h-[54px] min-w-0 flex-1 items-center gap-2.5 rounded-full pr-2 pl-2 shadow-[0_8px_22px_rgba(0,0,0,.16)] backdrop-blur transition',
            onDark ? 'bg-white/[0.14] text-white' : 'bg-white text-[#111]'
          )}
        >
          <button type="button" onClick={onOpenPlayer} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
            <span className="h-[38px] w-[38px] shrink-0 overflow-hidden rounded-full bg-black/10">
              {current ? (
                <Cover track={current} className="h-full w-full" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[10px] opacity-60">♪</span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-tight">
                {current?.name ?? '挑一首歌开始'}
              </span>
              <span className={cn('mt-0.5 block truncate text-[11px] leading-tight', onDark ? 'text-white/60' : 'text-[#9a9aa0]')}>
                {current?.artist ?? '音乐库 · 每日推荐'}
              </span>
            </span>
          </button>

          <button
            type="button"
            aria-label={playing ? '暂停' : '播放'}
            onClick={onTogglePlay}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#ff3a4c] text-white transition active:scale-95"
          >
            {loading ? (
              <span className="text-[10px]">…</span>
            ) : playing ? (
              <PauseIcon className="h-4 w-4" />
            ) : (
              <PlayIcon className="ml-[1px] h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            aria-label="下一首"
            onClick={onNext}
            className={cn('shrink-0 p-1 transition active:scale-95', onDark ? 'text-white/80' : 'text-[#3a3a3f]')}
          >
            <NextIcon className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            aria-label="播放列表"
            onClick={onOpenQueue}
            className={cn('shrink-0 p-1 transition active:scale-95', onDark ? 'text-white/80' : 'text-[#3a3a3f]')}
          >
            <QueueIcon className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );
}
