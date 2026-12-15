'use client';

import { usePathname } from 'next/navigation';
import { useMusicPlayer } from '@/lib/music/store';
import { coverSrc } from '@/lib/music/cover';
import { CoverArt } from './cover-art';
import { SmartImage } from '@/components/smart-image';
import { cn } from '@/lib/utils';

/**
 * 全局音乐悬浮球（对齐安卓右下角圆形播放球）：
 * - 有当前曲目时，在除「听歌」「播放页」以外的页面常驻；
 * - 点击弹出迷你播放条（悬浮窗），再点播放条进入播放页；
 * - 右上角 × 关闭即停止播放并隐藏，再次播放会自动重新出现。
 */
export function MusicFloatingBall({ hidden = false, onOpen }: { hidden?: boolean; onOpen?: () => void } = {}) {
  const pathname = usePathname();
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const progress = useMusicPlayer((s) => s.progress);
  const duration = useMusicPlayer((s) => s.duration);
  const openFull = useMusicPlayer((s) => s.openFull);
  const toggle = useMusicPlayer((s) => s.toggle);
  const stop = useMusicPlayer((s) => s.stop);

  if (!current || hidden) return null;
  if (pathname === '/music' || pathname.startsWith('/music/')) return null;
  if (pathname === '/watch' || pathname.startsWith('/watch/')) return null;

  const percent = duration > 0 ? Math.min(100, (progress / duration) * 100) : 0;

  return (
    <div className="pointer-events-none fixed bottom-[calc(82px+env(safe-area-inset-bottom))] right-4 z-40 print:hidden">
      <div className="pointer-events-auto relative">
        <button
          type="button"
          onClick={() => (onOpen ? onOpen() : openFull())}
          aria-label="打开音乐播放条"
          className={cn(
            'group relative grid h-14 w-14 place-items-center rounded-full',
            'bg-gradient-to-br from-[#8b6bff] to-[#ff6ba8] p-[2px]',
            'shadow-[0_10px_26px_rgba(139,107,255,0.38)] transition-transform active:scale-95'
          )}
        >
          <span className="relative grid h-full w-full place-items-center overflow-hidden rounded-full bg-[#1a1230]">
            {coverSrc(current) ? (
              <SmartImage
                url={coverSrc(current)}
                mode="direct"
                alt={current.name}
                className={cn('h-full w-full object-cover', playing && 'animate-disc')}
              />
            ) : (
              <CoverArt
                seed={current.album || current.name}
                className={cn('h-full w-full', playing && 'animate-disc')}
              />
            )}
            {playing && (
              <span className="absolute inset-0 flex items-end justify-center gap-[2px] pb-2 bg-black/20">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="music-eq w-[2px] rounded-full bg-white/95"
                    style={{ height: 9, animationDelay: `${i * 0.18}s` }}
                  />
                ))}
              </span>
            )}
            {/* 播放进度环 */}
            <span
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                background: `conic-gradient(rgba(255,255,255,0.85) ${percent}%, rgba(255,255,255,0.16) ${percent}%)`,
                WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
                mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
                opacity: 0.9,
              }}
            />
          </span>
        </button>

        {/* 暂停/继续 */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggle();
          }}
          aria-label={playing ? '暂停' : '继续播放'}
          className="absolute -left-1.5 bottom-0 grid h-6 w-6 place-items-center rounded-full border border-white/70 bg-white text-neutral-700 shadow-[0_2px_8px_rgba(0,0,0,0.18)] dark:border-white/20 dark:bg-[#182234] dark:text-white"
        >
          {playing ? (
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1.2" />
              <rect x="14" y="5" width="4" height="14" rx="1.2" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden="true">
              <path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5Z" />
            </svg>
          )}
        </button>

        {/* 关闭并停止播放 */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            stop();
          }}
          aria-label="关闭并停止播放"
          className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full border border-white/70 bg-black/65 text-white shadow-[0_2px_8px_rgba(0,0,0,0.25)]"
        >
          <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}