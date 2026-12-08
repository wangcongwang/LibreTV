'use client';

import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '@/lib/utils';

/**
 * 播放页进度条：3px 细轨 + 白色已播进度 + 拖拽圆点。
 * 只负责「拖到哪里」，真正的 seek 在松手后交回调用方，避免拖动过程中反复 seek 卡顿。
 */
export function SeekBar({
  value,
  max,
  onSeek,
  className,
}: {
  value: number;
  max: number;
  onSeek: (sec: number) => void;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);

  const current = drag ?? value;
  const ratio = max > 0 ? Math.min(1, Math.max(0, current / max)) : 0;

  const positionTo = (clientX: number) => {
    const el = trackRef.current;
    if (!el || max <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const r = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setDrag(r * max);
    return r * max;
  };

  const end = () => {
    if (drag !== null) onSeek(drag);
    setDrag(null);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    positionTo(e.clientX);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    positionTo(e.clientX);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={Math.round(max || 0)}
      aria-valuenow={Math.round(current || 0)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onSeek(Math.min(max, value + 5));
        if (e.key === 'ArrowLeft') onSeek(Math.max(0, value - 5));
      }}
      className={cn('relative flex h-7 cursor-pointer touch-none items-center', className)}
    >
      <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/["0.22"]">
        <div className="h-full rounded-full bg-white/90" style={{ width: `${ratio * 100}%` }} />
      </div>
      <span
        className={cn(
          'pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow transition-opacity',
          drag === null ? 'opacity-0' : 'opacity-100'
        )}
        style={{ left: `${ratio * 100}%` }}
      />
    </div>
  );
}
