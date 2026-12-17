'use client';

import { useMusicPlayer } from '@/lib/music/store';
import { CoverArt } from './cover-art';
import { coverSrc } from '@/lib/music/cover';
import { NextIcon, PauseIcon, PlayIcon } from './player-icons';
import { SmartImage } from '@/components/smart-image';
import { cn } from '@/lib/utils';

/**
 * 悬浮迷你播放条（与安卓 MusicMiniBar 一致）：
 * 圆角 24 白卡，播放时外圈跑一条紫粉青流光描边；圆形封面 40；
 * 歌名 13.5 + 歌手 11 两行；渐变圆形播放键 34、下一首 21、收起 18、关闭 16；
 * 底部 2dp 渐变进度条。点击卡片主体进入沉浸播放页。
 */
export function MusicMiniPlayer({ onMinimize, onClose }: { onMinimize?: () => void; onClose?: () => void }) {
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const progress = useMusicPlayer((s) => s.progress);
  const duration = useMusicPlayer((s) => s.duration);
  const toggle = useMusicPlayer((s) => s.toggle);
  const next = useMusicPlayer((s) => s.next);
  const openFull = useMusicPlayer((s) => s.openFull);
  const stop = useMusicPlayer((s) => s.stop);

  if (!current) return null;

  const total = duration > 0 ? duration : current.duration || 1;
  const percent = Math.min(100, (progress / total) * 100);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 px-3.5 py-1.5">
      <div
        className={cn(
          'pointer-events-auto relative overflow-hidden rounded-[24px] border-[0.8px] bg-white/[0.97] shadow-[0_8px_22px_rgba(40,28,80,0.16)] dark:bg-[#141828]/[0.96]',
          playing ? 'border-[#ec4899]/60' : 'border-line'
        )}
      >
        <button type="button" aria-label="展开播放页" onClick={openFull} className="flex w-full items-center gap-2.5 px-2 pb-[9px] pt-[7px] text-left">
          <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-white/15 bg-[#1a1230]">
            {coverSrc(current) ? (
              <SmartImage url={coverSrc(current)} mode="direct" alt={current.name} className="h-full w-full object-cover" />
            ) : (
              <CoverArt seed={current.album || current.name} className="h-full w-full" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold text-neutral-900 dark:text-content">{current.name}</span>
            <span className="block truncate text-[11px] text-neutral-400 dark:text-faint">{current.artist || '正在播放'}</span>
          </span>
        </button>

        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          <button
            type="button"
            aria-label={playing ? '暂停' : '播放'}
            onClick={toggle}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#a43cf4_50%,#ff6ba8_100%)] text-white active:scale-90"
          >
            {playing ? <PauseIcon className="h-[19px] w-[19px]" /> : <PlayIcon className="h-[19px] w-[19px]" />}
          </button>
          <button type="button" aria-label="下一首" onClick={() => next()} className="flex h-[30px] w-[30px] items-center justify-center text-neutral-900 active:scale-90 dark:text-content">
            <NextIcon className="h-[21px] w-[21px]" />
          </button>
          <button type="button" aria-label="收起播放条" onClick={() => onMinimize?.()} className="flex h-[26px] w-[26px] items-center justify-center text-neutral-400 active:scale-90 dark:text-faint">
            <ChevronDown className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            aria-label="关闭浮窗并停止播放"
            title="关闭并停止播放"
            onClick={() => (onClose ? onClose() : stop())}
            className="flex h-[26px] w-[26px] items-center justify-center text-neutral-400 active:scale-90 dark:text-faint"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 底部 2dp 渐变进度条 */}
        <span className="absolute bottom-0 left-4 right-4 h-[2px] overflow-hidden rounded-full bg-neutral-200/80 dark:bg-white/10">
          <span className="block h-full rounded-full bg-[linear-gradient(90deg,#8b6bff,#ec4899,#22d3ee)]" style={{ width: `${percent}%` }} />
        </span>
      </div>
    </div>
  );
}

function ChevronDown({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
