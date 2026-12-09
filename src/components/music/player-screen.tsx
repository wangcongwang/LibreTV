'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMusicPlayer } from '@/lib/music/store';
import { activeLyricIndex, parseLrc, type LyricLine } from '@/lib/music/lrc';
import { favoriteKey, formatDuration, trackKey } from '@/lib/music/types';
import { CoverArt } from './cover-art';
import { SmartImage } from '@/components/smart-image';
import { cn } from '@/lib/utils';
import { useTrackDownload } from './use-track-download';
import {
  ChevronDownIcon,
  DownloadIcon,
  HeartIcon,
  ListIcon,
  LyricIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RepeatIcon,
} from './player-icons';

/**
 * 沉浸式播放页（全屏浮层）：
 * 深色星空底 + 旋转唱片 + 逐行歌词 + 进度与播放控制 + 播放队列抽屉。
 */
export function PlayerScreen() {
  const open = useMusicPlayer((s) => s.fullOpen);
  const current = useMusicPlayer((s) => s.current);
  const queue = useMusicPlayer((s) => s.queue);
  const index = useMusicPlayer((s) => s.index);
  const playing = useMusicPlayer((s) => s.playing);
  const loading = useMusicPlayer((s) => s.loading);
  const progress = useMusicPlayer((s) => s.progress);
  const duration = useMusicPlayer((s) => s.duration);
  const repeat = useMusicPlayer((s) => s.repeat);
  const trial = useMusicPlayer((s) => s.trial);
  const error = useMusicPlayer((s) => s.error);
  const favorites = useMusicPlayer((s) => s.favorites);
  const closeFull = useMusicPlayer((s) => s.closeFull);
  const toggle = useMusicPlayer((s) => s.toggle);
  const next = useMusicPlayer((s) => s.next);
  const prev = useMusicPlayer((s) => s.prev);
  const seek = useMusicPlayer((s) => s.seek);
  const cycleRepeat = useMusicPlayer((s) => s.cycleRepeat);
  const toggleFavorite = useMusicPlayer((s) => s.toggleFavorite);
  const play = useMusicPlayer((s) => s.play);

  const [queueOpen, setQueueOpen] = useState(false);
  const [lyricOpen, setLyricOpen] = useState(false);
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [lyricLoading, setLyricLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const favorited = current ? favorites.includes(favoriteKey(current)) : false;
  const { download, isDownloading } = useTrackDownload();

  // 锁背景滚动 + Esc 关闭
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (queueOpen) setQueueOpen(false);
        else if (lyricOpen) setLyricOpen(false);
        else closeFull();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, queueOpen, lyricOpen, closeFull]);

  // 取歌词
  useEffect(() => {
    if (!open || !current) return;
    let alive = true;
    setLines([]);
    if (!current.id && !current.previewUrl) return;
    setLyricLoading(true);
    const params = new URLSearchParams({
      type: 'lyric',
      source: current.source,
      id: current.id,
      name: current.name,
      artist: current.artist,
    });
    fetch(`/api/music?${params.toString()}`)
      .then((res) => res.json())
      .then((data: { lyric?: string }) => {
        if (!alive) return;
        setLines(parseLrc(data?.lyric));
      })
      .catch(() => {
        if (alive) setLines([]);
      })
      .finally(() => {
        if (alive) setLyricLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, current]);

  const activeIndex = useMemo(() => activeLyricIndex(lines, progress), [lines, progress]);

  // 歌词随播放进度滚动：当前行始终居中；刚打开或歌词刚加载完也先定位一次
  useEffect(() => {
    if (!lyricOpen) return;
    const container = scrollRef.current;
    if (!container) return;
    if (activeIndex < 0) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const node = container.querySelector<HTMLElement>(`[data-lyric-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeIndex, lyricOpen, lines.length]);

  if (!open || !current) return null;

  const percent = duration > 0 ? Math.min(100, (progress / duration) * 100) : 0;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#0c0a1a] text-white animate-fade-in">
      {/* 背景：随曲目封面变化的柔光 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_20%_0%,#2b1c4d_0%,#150f2b_45%,#0a0817_100%)]" />
        <div className="absolute -left-24 top-10 h-72 w-72 rounded-full bg-[#7c5cff]/30 blur-[90px]" />
        <div className="absolute -right-16 top-40 h-64 w-64 rounded-full bg-[#ff5fa2]/25 blur-[90px]" />
        <div className="absolute left-1/2 top-1/2 h-[540px] w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/5" />
      </div>

      <div className="relative z-10 mx-auto flex h-full w-full max-w-lg flex-col px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))]">
        {/* 顶栏 */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="收起播放页"
            onClick={closeFull}
            className="-ml-1 flex h-10 w-10 items-center justify-center rounded-full text-white/90 active:scale-95"
          >
            <ChevronDownIcon className="h-6 w-6" />
          </button>
          <div className="text-center">
            <p className="text-[13px] font-medium tracking-wide text-white/90">正在播放</p>
            <p className="mt-0.5 text-[10px] text-white/45">{trial ? '在线试听 · 30s' : current.album || '影小集音乐'}</p>
          </div>
          <button
            type="button"
            aria-label={favorited ? '取消收藏' : '收藏'}
            onClick={() => toggleFavorite()}
            className={cn(
              'flex h-10 w-10 items-center justify-center rounded-full active:scale-95',
              favorited ? 'text-[#ff6ba8]' : 'text-white/80'
            )}
          >
            <HeartIcon className="h-5 w-5" filled={favorited} />
          </button>
        </div>

        {/* 封面：圆角方块 + 柔光，播放时轻微呼吸 */}
        <div className={cn('mt-6 flex flex-col items-center justify-center', lyricOpen ? 'flex-none' : 'flex-1')}>
          <div className={cn('relative', lyricOpen && 'hidden')}>
            <div className="absolute inset-0 -z-10 rounded-[34px] bg-[#7c5cff]/30 blur-3xl" />
            <div
              className={cn(
                'relative h-[min(66vw,280px)] w-[min(66vw,280px)] overflow-hidden rounded-[28px] border border-white/15 shadow-[0_30px_80px_rgba(0,0,0,0.55)] transition-transform duration-500',
                playing ? 'scale-[1.01]' : 'scale-100'
              )}
            >
              {current.cover ? (
                <SmartImage url={current.cover} mode="direct" alt={current.name} className="h-full w-full object-cover" />
              ) : (
                <CoverArt seed={current.album || current.name} className="h-full w-full" />
              )}
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(160deg,rgba(255,255,255,0.16),rgba(255,255,255,0)_38%,rgba(8,6,20,0.28)_100%)]" />
            </div>
          </div>

          <div className={cn('w-full text-center', lyricOpen ? 'mt-1' : 'mt-7')}>
            <h2 className="truncate text-[21px] font-semibold tracking-tight">{current.name}</h2>
            <p className="mt-1 truncate text-[13px] text-white/60">{current.artist}</p>
            <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-white/15 px-2 py-[3px] text-[10px] text-white/55">
              <span className="h-1 w-1 rounded-full bg-[#c4a7ff]" />
              空间音效
            </span>
          </div>

          {/* 歌词（收起态只显示一句） */}
          {!lyricOpen && (
            <button
              type="button"
              onClick={() => setLyricOpen(true)}
              aria-label="查看完整歌词"
              className="mt-3 flex h-6 max-w-[320px] items-center justify-center gap-1 text-[13px] text-[#c4a7ff]/90 active:opacity-70"
            >
              <span className="truncate">
                {lines.length > 0
                  ? lines[Math.max(0, activeIndex)]?.text
                  : lyricLoading
                    ? '歌词加载中…'
                    : '暂无歌词 · 请享受音乐'}
              </span>
              {lines.length > 0 && <LyricIcon className="h-3 w-3 shrink-0 opacity-60" />}
            </button>
          )}
        </div>

        {/* 歌词抽屉 */}
        {lyricOpen && (
          <div ref={scrollRef} className="relative mb-2 mt-2 min-h-0 flex-1 overflow-y-auto no-scrollbar">
            {lines.length === 0 ? (
              <p className="py-16 text-center text-sm text-white/45">{lyricLoading ? '歌词加载中…' : '暂无歌词'}</p>
            ) : (
              <div className="space-y-3.5 py-8">
                {lines.map((line, i) => (
                  <p
                    key={`${line.time}-${i}`}
                    data-lyric-index={i}
                    className={cn(
                      'text-center text-[14px] transition-all duration-300',
                      i === activeIndex ? 'scale-[1.04] font-semibold text-white' : 'text-white/35'
                    )}
                  >
                    {line.text}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 进度 */}
        <div className="mt-2">
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.floor(duration || current.duration || 0))}
            step={1}
            value={Math.min(Math.floor(progress), Math.max(1, Math.floor(duration || 1)))}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="播放进度"
            className="music-range w-full"
            style={{
              background: `linear-gradient(to right, #b18cff 0%, #ff7ab8 ${percent}%, rgba(255,255,255,0.18) ${percent}%, rgba(255,255,255,0.18) 100%)`,
            }}
          />
          <div className="mt-1.5 flex justify-between text-[10px] tabular-nums text-white/45">
            <span>{formatDuration(progress)}</span>
            <span>{formatDuration(duration || current.duration)}</span>
          </div>
          {error && <p className="mt-1 text-center text-[11px] text-[#ff9db4]">{error}</p>}
        </div>

        {/* 控制 */}
        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="循环模式"
            onClick={cycleRepeat}
            className={cn('flex h-10 w-10 items-center justify-center rounded-full', repeat === 'off' ? 'text-white/45' : 'text-[#c4a7ff]')}
          >
            <RepeatIcon className="h-5 w-5" one={repeat === 'one'} />
          </button>
          <button type="button" aria-label="上一首" onClick={prev} className="flex h-11 w-11 items-center justify-center text-white active:scale-95">
            <PrevIcon className="h-6 w-6" />
          </button>
          <button
            type="button"
            aria-label={playing ? '暂停' : '播放'}
            onClick={toggle}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#b18cff] via-[#9a6bff] to-[#ff6ba8] text-white shadow-[0_12px_36px_rgba(154,107,255,0.5)] active:scale-95"
          >
            {loading ? (
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            ) : playing ? (
              <PauseIcon className="h-6 w-6" />
            ) : (
              <PlayIcon className="ml-0.5 h-6 w-6" />
            )}
          </button>
          <button type="button" aria-label="下一首" onClick={() => next()} className="flex h-11 w-11 items-center justify-center text-white active:scale-95">
            <NextIcon className="h-6 w-6" />
          </button>
          <button
            type="button"
            aria-label={current && isDownloading(current) ? '下载中' : '下载'}
            disabled={!current || (current ? isDownloading(current) : true)}
            onClick={() => current && void download(current)}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white/60 active:scale-95 disabled:opacity-40"
          >
            <DownloadIcon className="h-5 w-5" />
          </button>
        </div>

        {/* 底栏 */}
        <div className="mt-4 flex items-center justify-center">
          <button
            type="button"
            onClick={() => setQueueOpen(true)}
            className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[12px] text-white/80 active:scale-95"
          >
            <ListIcon className="h-4 w-4" />
            播放队列 {queue.length}
          </button>
        </div>
      </div>

      {/* 队列抽屉 */}
      {queueOpen && (
        <div className="absolute inset-0 z-20 flex flex-col justify-end bg-black/40 animate-fade-in" onClick={() => setQueueOpen(false)}>
          <div
            className="max-h-[70%] rounded-t-3xl bg-[#141127] p-4 pb-[max(16px,env(safe-area-inset-bottom))] animate-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-medium text-white/90">播放队列（{queue.length}）</h3>
              <button type="button" className="text-xs text-white/50" onClick={() => setQueueOpen(false)}>
                关闭
              </button>
            </div>
            <div className="max-h-[52vh] space-y-1 overflow-y-auto no-scrollbar">
              {queue.map((track, i) => (
                <button
                  key={`${trackKey(track)}-${i}`}
                  type="button"
                  onClick={() => {
                    play(track, queue);
                    setQueueOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left',
                    i === index ? 'bg-white/10' : 'active:bg-white/5'
                  )}
                >
                  <span className={cn('w-4 shrink-0 text-center text-[11px] tabular-nums', i === index ? 'text-[#c4a7ff]' : 'text-white/35')}>
                    {i === index && playing ? '♪' : i + 1}
                  </span>
                  <span className="h-9 w-9 shrink-0 overflow-hidden rounded-md">
                    {track.cover ? (
                      <SmartImage url={track.cover} mode="direct" alt={track.name} className="h-full w-full object-cover" />
                    ) : (
                      <CoverArt seed={track.album || track.name} className="h-full w-full" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-[13px]', i === index ? 'text-white' : 'text-white/80')}>{track.name}</span>
                    <span className="block truncate text-[11px] text-white/40">{track.artist}</span>
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-white/35">{formatDuration(track.duration)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
