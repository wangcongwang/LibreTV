'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useMusicPlayer, hydrateMusicPlayer } from '@/lib/music/store';
import { MusicMiniPlayer } from './mini-player';
import { PlayerScreen } from './player-screen';
import { PlaylistSheet } from './playlist-sheet';
import { SmartImage } from '@/components/smart-image';
import { CoverArt } from './cover-art';
import { coverSrc } from '@/lib/music/cover';
import { cn } from '@/lib/utils';

const COVER_SIZE = 56;
const LONG_PRESS_MS = 280;

/**
 * 全站音乐浮层：迷你播放条 + 其他页面的右下角正方形悬浮封面 + 沉浸播放页 + 歌单详情。
 * 挂在 Providers 里，切页面不会中断播放；
 * - 在「听歌」页面（/music）显示完整迷你播放条；
 * - 在其他页面有音乐在播时，于右下角悬浮正方形封面：
 *   - 短按跳转到 /music；
 *   - 长按可自由拖动，拖动时底部出现关闭按钮，拖入关闭区域松手即可关闭播放。
 */
export function MusicLayer() {
  const pathname = usePathname();
  const router = useRouter();
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const stop = useMusicPlayer((s) => s.stop);

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [overClose, setOverClose] = useState(false);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);
  const dragSessionRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    active: boolean;
  } | null>(null);

  useEffect(() => {
    hydrateMusicPlayer();
  }, []);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // 切换曲目或停止播放后清理拖拽状态
  useEffect(() => {
    if (!current) {
      setDragging(false);
      setOverClose(false);
      setPos(null);
    }
  }, [current]);

  const showMini = pathname === '/music' || pathname.startsWith('/music/');

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const checkOverClose = (x: number, y: number) => {
    const closeEl = closeRef.current;
    if (!closeEl) return false;
    const rect = closeEl.getBoundingClientRect();
    const coverCenterX = x + COVER_SIZE / 2;
    const coverCenterY = y + COVER_SIZE / 2;
    const closeCenterX = rect.left + rect.width / 2;
    const closeCenterY = rect.top + rect.height / 2;
    const distance = Math.hypot(coverCenterX - closeCenterX, coverCenterY - closeCenterY);
    return distance <= Math.max(rect.width, rect.height) / 2 + 28;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = buttonRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    suppressClickRef.current = false;
    dragSessionRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      active: false,
    };

    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      const session = dragSessionRef.current;
      if (!session) return;
      session.active = true;
      suppressClickRef.current = true;
      setDragging(true);
      setPos({ x: session.originX, y: session.originY });
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.(15);
      }
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;

    const dx = e.clientX - session.startX;
    const dy = e.clientY - session.startY;

    if (!session.active) {
      if (Math.hypot(dx, dy) > 10) {
        clearLongPress();
      }
      return;
    }

    const maxX = Math.max(8, window.innerWidth - COVER_SIZE - 8);
    const maxY = Math.max(8, window.innerHeight - COVER_SIZE - 8);
    const nextX = Math.min(maxX, Math.max(8, session.originX + dx));
    const nextY = Math.min(maxY, Math.max(8, session.originY + dy));

    setPos({ x: nextX, y: nextY });
    setOverClose(checkOverClose(nextX, nextY));
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    clearLongPress();
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;

    try {
      buttonRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (session.active) {
      const shouldClose = pos ? checkOverClose(pos.x, pos.y) : overClose;
      setDragging(false);
      setOverClose(false);
      dragSessionRef.current = null;
      if (shouldClose) {
        setPos(null);
        stop();
      }
      return;
    }

    dragSessionRef.current = null;
  };

  return (
    <>
      {current && showMini ? <MusicMiniPlayer /> : null}
      {current && !showMini ? (
        <>
          {dragging && (
            <div className="pointer-events-none fixed inset-x-0 bottom-[calc(24px+env(safe-area-inset-bottom))] z-[95] flex flex-col items-center justify-center gap-1.5 sm:bottom-8">
              <div
                ref={closeRef}
                className={cn(
                  'flex h-14 w-14 items-center justify-center rounded-full border backdrop-blur-md transition-all duration-150',
                  overClose
                    ? 'scale-110 border-red-400/70 bg-[#ef4444] text-white shadow-[0_10px_28px_rgba(239,68,68,0.45)]'
                    : 'border-white/25 bg-neutral-900/80 text-white shadow-[0_8px_24px_rgba(0,0,0,0.3)]'
                )}
              >
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </div>
              <span
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-sm transition-colors',
                  overClose
                    ? 'bg-[#ef4444]/90 text-white'
                    : 'bg-neutral-900/70 text-white/90'
                )}
              >
                {overClose ? '松手关闭播放' : '拖到此处关闭'}
              </span>
            </div>
          )}

          <button
            ref={buttonRef}
            type="button"
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onClick={() => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              router.push('/music');
            }}
            aria-label={`正在播放 ${current.name}，点击前往听歌页面，长按可拖动`}
            title={`${current.name} · ${current.artist}`}
            style={pos ? { left: pos.x, top: pos.y } : undefined}
            className={cn(
              'fixed z-[94] h-14 w-14 touch-none select-none overflow-hidden rounded-2xl border border-white/60 bg-[#1a1230] shadow-[0_10px_28px_rgba(38,24,78,0.28)]',
              !pos && 'right-4 bottom-[calc(82px+env(safe-area-inset-bottom))] sm:bottom-6',
              dragging
                ? overClose
                  ? 'scale-90 opacity-85 ring-2 ring-red-400/80'
                  : 'scale-105 shadow-[0_16px_36px_rgba(38,24,78,0.4)] ring-2 ring-[#8b6bff]'
                : cn('transition-transform active:scale-95', playing && 'ring-2 ring-[#8b6bff]/70')
            )}
          >
            {coverSrc(current) ? (
              <SmartImage
                url={coverSrc(current)}
                mode="direct"
                alt={current.name}
                className="pointer-events-none h-full w-full object-cover"
              />
            ) : (
              <CoverArt seed={current.album || current.name} className="pointer-events-none h-full w-full" />
            )}
            {playing && (
              <span className="pointer-events-none absolute inset-0 flex items-end justify-center gap-[2.5px] bg-black/25 pb-2">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="music-eq w-[2.5px] rounded-full bg-white/95"
                    style={{ height: 10, animationDelay: `${i * 0.18}s` }}
                  />
                ))}
              </span>
            )}
          </button>
        </>
      ) : null}
      <PlayerScreen />
      <PlaylistSheet />
    </>
  );
}
