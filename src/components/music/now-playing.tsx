'use client';

import { useEffect, useMemo, useRef } from 'react';
import { cn } from '@/lib/utils';
import { findLyricIndex, type LyricLine } from '@/lib/music/lrc';
import type { RepeatMode, Track } from '@/lib/music/types';
import { proxiedCover, useCoverUrl } from './cover';
import {
  CloseIcon,
  HeartIcon,
  MusicNoteIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  ShuffleIcon,
} from './icons';

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface NowPlayingProps {
  open: boolean;
  track: Track | null;
  playing: boolean;
  progress: number;
  duration: number;
  quality?: number;
  lyric: LyricLine[];
  repeat: RepeatMode;
  shuffle: boolean;
  favorite: boolean;
  similarLoading: boolean;
  onClose: () => void;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleFav: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onOpenQueue: () => void;
  onSimilar: () => void;
}

export function NowPlaying(props: NowPlayingProps) {
  const {
    open,
    track,
    playing,
    progress,
    duration,
    quality,
    lyric,
    repeat,
    shuffle,
    favorite,
    similarLoading,
    onClose,
    onToggle,
    onPrev,
    onNext,
    onSeek,
    onToggleFav,
    onToggleShuffle,
    onCycleRepeat,
    onOpenQueue,
    onSimilar,
  } = props;

  const coverUrl = useCoverUrl(track, open);
  const bg = proxiedCover(coverUrl);
  const activeIndex = useMemo(() => findLyricIndex(lyric, progress), [lyric, progress]);
  const lyricBoxRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const box = lyricBoxRef.current;
    const line = activeRef.current;
    if (!box || !line) return;
    const top = line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2;
    box.scrollTo({ top: Math.max(top, 0), behavior: 'smooth' });
  }, [activeIndex, open]);

  return (
    <div
      aria-hidden={!open}
      className={cn(
        'fixed inset-0 z-[60] transition-transform duration-300 ease-out',
        open ? 'translate-y-0' : 'pointer-events-none translate-y-full'
      )}
    >
      {/* 背景：专辑图模糊 + 深色遮罩 */}
      <div className="absolute inset-0 overflow-hidden bg-[#0b0f18]">
        {bg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={bg} alt="" className="h-full w-full scale-125 object-cover opacity-40 blur-2xl" />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-[#0b0f18]/70 to-[#0b0f18]" />
      </div>

      <div className="relative mx-auto flex h-full w-full max-w-lg flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 text-white">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="收起播放器"
            className="rounded-full bg-white/10 p-2 text-white/90 backdrop-blur transition hover:bg-white/20"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
          <div className="text-[11px] uppercase tracking-[0.2em] text-white/60">正在播放</div>
          <button
            type="button"
            onClick={onOpenQueue}
            aria-label="播放列表"
            className="rounded-full bg-white/10 p-2 text-white/90 backdrop-blur transition hover:bg-white/20"
          >
            <QueueIcon className="h-5 w-5" />
          </button>
        </div>

        {/* 唱片 */}
        <div className="mt-6 flex justify-center">
          <div className="relative h-44 w-44 sm:h-52 sm:w-52">
            <div
              className={cn(
                'absolute inset-0 rounded-full bg-gradient-to-br from-[#2ee8b5]/40 via-[#8b60ff]/40 to-[#f04a85]/40 blur-xl transition-opacity',
                playing ? 'opacity-90' : 'opacity-40'
              )}
            />
            <div className={cn('relative h-full w-full rounded-full p-[3px]', playing && 'animate-disc')}>
              <div className="h-full w-full overflow-hidden rounded-full ring-1 ring-white/15">
                {bg ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={bg} alt={track?.name ?? ''} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-white/10">
                    <MusicNoteIcon className="h-16 w-16 text-white/70" />
                  </div>
                )}
              </div>
              <div className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#0b0f18] ring-2 ring-white/30" />
            </div>
          </div>
        </div>

        {/* 歌名 */}
        <div className="mt-5 text-center">
          <h2 className="truncate text-xl font-semibold">{track?.name || '未在播放'}</h2>
          <p className="mt-1 truncate text-sm text-white/60">
            {track?.artist || '搜索歌曲，开始播放'}
            {track?.album ? ` · ${track.album}` : ''}
          </p>
        </div>

        {/* 歌词 */}
        <div ref={lyricBoxRef} className="no-scrollbar relative mt-4 min-h-0 flex-1 overflow-y-auto py-2 text-center">
          {lyric.length ? (
            lyric.map((line, i) => (
              <p
                key={`${line.time}-${i}`}
                ref={i === activeIndex ? activeRef : undefined}
                className={cn(
                  'mx-auto max-w-[22rem] py-1.5 text-sm leading-6 transition-all duration-300',
                  i === activeIndex ? 'scale-105 font-semibold text-white' : 'text-white/45'
                )}
              >
                {line.text || '♪'}
                {line.trans ? (
                  <span className={cn('mt-0.5 block text-xs', i === activeIndex ? 'text-white/80' : 'text-white/30')}>
                    {line.trans}
                  </span>
                ) : null}
              </p>
            ))
          ) : (
            <p className="pt-6 text-sm text-white/40">暂无歌词</p>
          )}
        </div>

        {/* 进度 */}
        <div className="mt-2">
          <input
            type="range"
            min={0}
            max={Math.max(duration, 1)}
            step={0.5}
            value={Math.min(progress, duration || 1)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="播放进度"
            className="music-range w-full"
          />
          <div className="mt-1 flex justify-between text-[11px] tabular-nums text-white/50">
            <span>{fmt(progress)}</span>
            <span>
              {quality ? `${quality <= 320 ? `${quality}kbps` : '无损'} · ` : ''}
              {fmt(duration)}
            </span>
          </div>
        </div>

        {/* 控制 */}
        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label="随机播放"
            className={cn('rounded-full p-2 transition', shuffle ? 'text-[#3ff0c4]' : 'text-white/60 hover:text-white')}
          >
            <ShuffleIcon className="h-5 w-5" />
          </button>
          <button type="button" onClick={onPrev} aria-label="上一首" className="p-2 text-white/90 transition active:scale-90">
            <PrevIcon className="h-8 w-8" />
          </button>
          <button
            type="button"
            onClick={onToggle}
            aria-label={playing ? '暂停' : '播放'}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-[#0b0f18] shadow-[0_10px_30px_-8px_rgba(255,255,255,0.6)] transition active:scale-95"
          >
            {playing ? <PauseIcon className="h-7 w-7" /> : <PlayIcon className="ml-0.5 h-7 w-7" />}
          </button>
          <button type="button" onClick={onNext} aria-label="下一首" className="p-2 text-white/90 transition active:scale-90">
            <NextIcon className="h-8 w-8" />
          </button>
          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label="循环模式"
            className={cn('rounded-full p-2 transition', repeat === 'off' ? 'text-white/60' : 'text-[#3ff0c4]')}
          >
            <RepeatIcon one={repeat === 'one'} className="h-5 w-5" />
          </button>
        </div>

        {/* 操作 */}
        <div className="mt-4 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={onToggleFav}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs transition',
              favorite ? 'bg-rose-500/25 text-rose-200' : 'bg-white/10 text-white/80 hover:bg-white/20'
            )}
          >
            <HeartIcon filled={favorite} className="h-4 w-4" />
            {favorite ? '已收藏' : '收藏'}
          </button>
          <button
            type="button"
            onClick={onSimilar}
            disabled={similarLoading || !track}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/20 disabled:opacity-40"
          >
            <MusicNoteIcon className="h-4 w-4" />
            {similarLoading ? '找歌中…' : '相似歌曲'}
          </button>
        </div>
      </div>
    </div>
  );
}
