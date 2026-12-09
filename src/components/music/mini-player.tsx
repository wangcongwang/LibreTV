'use client';

import { useMusicPlayer } from '@/lib/music/store';
import { formatDuration } from '@/lib/music/types';
import { CoverArt } from './cover-art';
import { coverSrc } from '@/lib/music/cover';
import { ListIcon, NextIcon, PauseIcon, PlayIcon } from './player-icons';
import { SmartImage } from '@/components/smart-image';
import { cn } from '@/lib/utils';

/**
 * 悬浮迷你播放条：有当前曲目时常驻在底部导航上方。
 * 点击信息区进入沉浸播放页，右侧可直接暂停/下一首/打开队列。
 */
export function MusicMiniPlayer({ onOpenQueue }: { onOpenQueue?: () => void }) {
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const loading = useMusicPlayer((s) => s.loading);
  const progress = useMusicPlayer((s) => s.progress);
  const duration = useMusicPlayer((s) => s.duration);
  const trial = useMusicPlayer((s) => s.trial);
  const error = useMusicPlayer((s) => s.error);
  const toggle = useMusicPlayer((s) => s.toggle);
  const next = useMusicPlayer((s) => s.next);
  const openFull = useMusicPlayer((s) => s.openFull);
  const stop = useMusicPlayer((s) => s.stop);

  if (!current) return null;

  const percent = duration > 0 ? Math.min(100, (progress / duration) * 100) : 0;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(70px+env(safe-area-inset-bottom))] z-40 px-3 sm:bottom-4 sm:px-0">
      <div className="pointer-events-auto mx-auto max-w-3xl overflow-hidden rounded-2xl border border-black/5 bg-white/95 shadow-[0_10px_28px_rgba(38,28,80,0.12)] backdrop-blur-xl dark:border-line dark:bg-[#141c29]/95">
        <div className="flex items-center gap-2.5 px-3 py-2">
          <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={openFull}>
            <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#1a1230]">
              {coverSrc(current) ? (
                <SmartImage url={coverSrc(current)} mode="direct" alt={current.name} className="h-full w-full object-cover" />
              ) : (
                <CoverArt seed={current.album || current.name} className="h-full w-full" />
              )}
              {playing && (
                <span className="absolute inset-0 flex items-end justify-center gap-[2px] pb-1.5 bg-black/25">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="music-eq w-[2px] rounded-full bg-white/95"
                      style={{ height: 8, animationDelay: `${i * 0.18}s` }}
                    />
                  ))}
                </span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-semibold text-neutral-900 dark:text-content">
                  {current.name} · {current.artist}
                </span>
                {trial && (
                  <span className="shrink-0 rounded-full bg-[#8b6bff]/12 px-1.5 py-[1px] text-[9px] font-medium text-[#7c5cff]">
                    试听
                  </span>
                )}
              </span>
              <span className="mt-1 flex items-center gap-2">
                <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">
                  {formatDuration(progress)}
                </span>
                <span className="relative h-[3px] flex-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-white/15">
                  <span
                    className="block h-full rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] transition-[width] duration-300"
                    style={{ width: `${percent}%` }}
                  />
                </span>
                <span className={cn('shrink-0 text-[10px] tabular-nums', error ? 'text-danger' : 'text-neutral-400')}>
                  {error ? '加载失败' : loading ? '…' : formatDuration(duration || current.duration)}
                </span>
              </span>
            </span>
          </button>

          <button
            type="button"
            aria-label={playing ? '暂停' : '播放'}
            onClick={toggle}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-900 active:scale-95 dark:text-content"
          >
            {playing ? <PauseIcon className="h-5 w-5" /> : <PlayIcon className="h-5 w-5" />}
          </button>
          <button
            type="button"
            aria-label="下一首"
            onClick={() => next()}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-900 active:scale-95 dark:text-content"
          >
            <NextIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="播放列表"
            onClick={onOpenQueue ?? openFull}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-900 active:scale-95 dark:text-content"
          >
            <ListIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="关闭播放"
            title="关闭并停止播放"
            onClick={stop}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-black/5 hover:text-neutral-700 active:scale-95 dark:text-white/50 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
