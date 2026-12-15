'use client';

import { useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useMusicPlayer } from '@/lib/music/store';
import { coverSrc } from '@/lib/music/cover';
import { CoverArt } from './cover-art';
import { SmartImage } from '@/components/smart-image';
import { cn } from '@/lib/utils';

/**
 * 全局音乐悬浮球（对齐安卓 DesktopMusicBubbleView / FloatingMusicBubbleOverlay）：
 * - 56px 白底圆 + 48px 旋转封面 + 2px 霓虹环，播放时有光晕与水波纹；
 * - 单击进入播放；
 * - 长按 420ms 后进入拖动，底部出现关闭区，拖到关闭区松手停止播放，否则停在拖到的位置；
 * - 听歌页与播放页不显示。
 */
export function MusicFloatingBall({ hidden = false, onOpen }: { hidden?: boolean; onOpen?: () => void } = {}) {
  const pathname = usePathname();
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const openFull = useMusicPlayer((s) => s.openFull);
  const stop = useMusicPlayer((s) => s.stop);

  const wrapRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const skipClickRef = useRef(false);
  const dragRef = useRef({
    active: false,
    longPressed: false,
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
  });
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [overClose, setOverClose] = useState(false);

  if (!current || hidden) return null;
  if (pathname === '/music' || pathname.startsWith('/music/')) return null;
  if (pathname === '/watch' || pathname.startsWith('/watch/')) return null;

  const clearLongPress = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos({ x: rect.left, y: rect.top });
    dragRef.current = {
      active: true,
      longPressed: false,
      startX: e.clientX,
      startY: e.clientY,
      baseX: rect.left,
      baseY: rect.top,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    clearLongPress();
    timerRef.current = window.setTimeout(() => {
      if (!dragRef.current.active) return;
      dragRef.current.longPressed = true;
      setDragging(true);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.(10);
    }, 420);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;

    // 长按计时未完成时移动超过阈值：视为普通手势，取消长按
    if (!dragRef.current.longPressed) {
      if (Math.hypot(dx, dy) > 10) clearLongPress();
      return;
    }

    const size = 56;
    const x = Math.min(window.innerWidth - size - 8, Math.max(8, dragRef.current.baseX + dx));
    const y = Math.min(window.innerHeight - size - 8, Math.max(8, dragRef.current.baseY + dy));
    setPos({ x, y });
    const zone = document.getElementById('yxj-music-close');
    if (zone) {
      const r = zone.getBoundingClientRect();
      const distance = Math.hypot(x + size / 2 - (r.left + r.width / 2), y + size / 2 - (r.top + r.height / 2));
      setOverClose(distance < 52);
    }
  };

  const onPointerUp = () => {
    clearLongPress();
    if (dragRef.current.longPressed) {
      if (overClose) stop();
      setDragging(false);
      setOverClose(false);
      skipClickRef.current = true;
      window.setTimeout(() => {
        skipClickRef.current = false;
      }, 320);
    }
    dragRef.current.active = false;
    dragRef.current.longPressed = false;
  };

  return (
    <>
      {dragging && (
        <div
          id="yxj-music-close"
          className={cn(
            'fixed bottom-[calc(env(safe-area-inset-bottom)+96px)] left-1/2 z-50 grid h-14 w-14 -translate-x-1/2 place-items-center rounded-full border text-white shadow-xl transition-all',
            overClose ? 'scale-110 border-white/90 bg-rose-500' : 'border-white/40 bg-slate-800/85'
          )}
          aria-hidden
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </div>
      )}

      <div
        ref={wrapRef}
        className={cn(
          'pointer-events-none fixed z-40 print:hidden',
          !pos && 'bottom-[calc(82px+env(safe-area-inset-bottom))] right-4'
        )}
        style={pos ? { left: pos.x, top: pos.y } : undefined}
      >
        <div className={cn('pointer-events-auto relative transition-transform', dragging && 'scale-105')}>
          {playing && (
            <>
              <span className="pointer-events-none absolute -inset-2 rounded-full bg-[#a43cf4]/30 blur-md" aria-hidden />
              <span className="music-orb-ripple pointer-events-none absolute -inset-1 rounded-full" aria-hidden />
            </>
          )}
          <button
            type="button"
            onClick={() => {
              if (skipClickRef.current || dragRef.current.longPressed) return;
              if (onOpen) onOpen();
              else openFull();
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            aria-label="打开音乐播放，长按可拖动"
            className="relative grid h-14 w-14 touch-none place-items-center rounded-full bg-white shadow-[0_10px_24px_rgba(60,40,110,0.22)] active:scale-95 dark:bg-[#0d1526]"
          >
            <span
              className="relative grid h-12 w-12 place-items-center rounded-full p-[2px]"
              style={{ background: 'conic-gradient(from 0deg,#2ee8b5,#33a8ff,#8b60ff,#f04a85,#2ee8b5)' }}
            >
              <span className="relative h-full w-full overflow-hidden rounded-full bg-[#1a1230]">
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
              </span>
            </span>
          </button>
        </div>
      </div>
    </>
  );
}
