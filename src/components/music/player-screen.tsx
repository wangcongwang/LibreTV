'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMusicPlayer } from '@/lib/music/store';
import { activeLyricIndex, parseLrc, type LyricLine } from '@/lib/music/lrc';
import { favoriteKey, formatDuration, trackKey } from '@/lib/music/types';
import { CoverArt } from './cover-art';
import { coverSrc } from '@/lib/music/cover';
import { SmartImage } from '@/components/smart-image';
import { useToast } from '@/components/toast';
import { cn } from '@/lib/utils';
import { useTrackDownload } from './use-track-download';
import { TrackActionSheet } from './track-action-sheet';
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
  ShuffleIcon,
} from './player-icons';

const SLEEP_OPTIONS = [0, 15, 30, 60] as const;

/**
 * 沉浸式播放页（全屏浮层）：
 * 深色星空底 + 两侧声波大封面 + 双行渐变歌词预览 + 四键功能行 + 紫青进度条 + 底部 Hi-Res / 空间音效。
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
  const [actionOpen, setActionOpen] = useState(false);
  const [lyricOpen, setLyricOpen] = useState(false);
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [lyricLoading, setLyricLoading] = useState(false);
  const [spatialAudio, setSpatialAudio] = useState(true);
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const favorited = current ? favorites.includes(favoriteKey(current)) : false;
  const { download, isDownloading } = useTrackDownload();
  const { toast } = useToast();

  // 定时关闭
  useEffect(() => {
    if (!sleepMinutes) return;
    const timer = setTimeout(() => {
      if (useMusicPlayer.getState().playing) {
        useMusicPlayer.getState().toggle();
      }
      setSleepMinutes(0);
    }, sleepMinutes * 60_000);
    return () => clearTimeout(timer);
  }, [sleepMinutes]);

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

  // 同步浏览器历史记录，支持手机系统返回键 / 侧滑返回收起全屏播放页
  const pushedRef = useRef(false);
  useEffect(() => {
    if (!open) return;
    const marker = `player-${Date.now()}`;
    window.history.pushState({ ...(window.history.state || {}), __musicModal: marker }, '');
    pushedRef.current = true;

    const onPopState = () => {
      if (!pushedRef.current) return;
      if (window.history.state?.__musicModal === marker) return;
      pushedRef.current = false;
      if (useMusicPlayer.getState().fullOpen) {
        closeFull();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (pushedRef.current) {
        pushedRef.current = false;
        if (window.history.state?.__musicModal === marker) {
          window.history.back();
        }
      }
    };
  }, [open, closeFull]);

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

  // 歌词随播放进度滚动：当前行始终居中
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
  const activeIdx = Math.max(0, activeIndex);
  const prevLine = lines.length > 0 && activeIdx > 0 ? lines[activeIdx - 1]?.text : '';
  const nextLine = lines.length > 0 && activeIdx + 1 < lines.length ? lines[activeIdx + 1]?.text : '';
  const currentLine =
    lines.length > 0
      ? lines[activeIdx]?.text
      : lyricLoading
        ? '歌词加载中…'
        : '暂无歌词 · 请享受音乐';


  const handleCycleSleep = () => {
    const idx = SLEEP_OPTIONS.indexOf(sleepMinutes as (typeof SLEEP_OPTIONS)[number]);
    const nextMin = SLEEP_OPTIONS[(idx + 1) % SLEEP_OPTIONS.length];
    setSleepMinutes(nextMin);
    toast(nextMin === 0 ? '已关闭定时停止' : `将在 ${nextMin} 分钟后停止播放`, 'info');
  };

  return (
    <div className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#0c0e1d] text-white animate-fade-in">
      {/* 背景：深蓝紫柔光 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_10%,#252248_0%,#14162c_48%,#0a0c18_100%)]" />
        <div className="absolute -left-24 top-12 h-72 w-72 rounded-full bg-[#6d5cff]/25 blur-[95px]" />
        <div className="absolute -right-16 top-44 h-64 w-64 rounded-full bg-[#38bdf8]/20 blur-[95px]" />
      </div>

      <div className="relative z-10 mx-auto flex h-full w-full max-w-lg flex-col px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]">
        {/* 顶部：拖动条（点击收起） */}
        <div className="flex justify-center pb-1.5 pt-0.5">
          <button type="button" aria-label="收起播放页" onClick={closeFull} className="h-1 w-[38px] rounded-full bg-white/25" />
        </div>
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="收起播放页"
            onClick={closeFull}
            className="relative z-20 flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-white active:scale-95"
          >
            <ChevronDownIcon className="h-[22px] w-[22px]" />
          </button>
          <div className="flex items-center gap-1.5 rounded-full border-[0.6px] border-white/12 bg-white/[0.07] px-3 py-[5px]">
            <span className={cn('h-1.5 w-1.5 rounded-full', playing ? 'bg-[#22d3ee]' : 'bg-white/45')} />
            <span className="text-[13px] text-white/90">正在播放</span>
          </div>
          <span className="h-9 w-9" aria-hidden />
        </div>

        {/* 封面 + 两侧对称频谱声波 + 歌名/歌词 */}
        <div className={cn('flex flex-col items-center justify-center', lyricOpen ? 'mt-3 flex-none' : 'mt-4 flex-1')}>
          {!lyricOpen && (
            <div className="relative flex w-full items-center justify-center">
              {/* 左侧发光频谱 */}
              <SideWaveSpectrum side="left" playing={playing} />

              <div className="relative z-10">
                <div className="absolute inset-0 -z-10 rounded-[28px] bg-[#7c5cff]/25 blur-3xl" />
                <div
                  className={cn(
                    'relative h-[272px] w-[272px] overflow-hidden rounded-[28px] border border-white/20 shadow-[0_26px_60px_rgba(168,85,247,0.28),0_10px_30px_rgba(236,72,153,0.18)] transition-transform duration-500',
                    playing ? 'scale-[1.01]' : 'scale-100'
                  )}
                >
                  {coverSrc(current) ? (
                    <SmartImage url={coverSrc(current)} mode="direct" alt={current.name} className="h-full w-full object-cover" />
                  ) : (
                    <CoverArt seed={current.album || current.name} className="h-full w-full" />
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(160deg,rgba(255,255,255,0.14),rgba(255,255,255,0)_38%,rgba(8,6,20,0.25)_100%)]" />
                </div>
              </div>

              {/* 右侧发光频谱 */}
              <SideWaveSpectrum side="right" playing={playing} />
            </div>
          )}

          <div className={cn('w-full text-center', lyricOpen ? 'mt-1' : 'mt-6')}>
            <h2 className="truncate text-[22px] font-semibold tracking-tight">{current.name}</h2>
            <p className="mt-1 truncate text-[13px] text-white/60">
              {current.artist}
              {current.album ? ` · ${current.album}` : trial ? ' · 在线试听' : ''}
            </p>
          </div>

          {/* 歌词预览：当前行 + 下一行（点击展开完整歌词） */}
          {!lyricOpen && (
            <button
              type="button"
              onClick={() => setLyricOpen(true)}
              aria-label="查看完整歌词"
              className="mt-4 w-full rounded-2xl bg-white/[0.05] px-3.5 py-2.5 text-left active:opacity-75"
            >
              <p className="w-full truncate text-[14px] font-semibold text-[#d8b4fe]">{currentLine}</p>
              {nextLine && <p className="mt-[3px] w-full truncate text-[12.5px] text-white/40">{nextLine}</p>}
            </button>
          )}
        </div>

        {/* 展开态完整歌词抽屉 */}
        {lyricOpen && (
          <div ref={scrollRef} className="relative mb-2 mt-3 min-h-0 flex-1 overflow-y-auto no-scrollbar">
            {lines.length === 0 ? (
              <p className="py-16 text-center text-sm text-white/45">{lyricLoading ? '歌词加载中…' : '暂无歌词'}</p>
            ) : (
              <div className="space-y-3.5 py-8">
                {lines.map((line, i) => (
                  <p
                    key={`${line.time}-${i}`}
                    data-lyric-index={i}
                    onClick={() => seek(line.time)}
                    className={cn(
                      'cursor-pointer text-center text-[14px] transition-all duration-300',
                      i === activeIndex
                        ? 'scale-[1.04] bg-gradient-to-r from-[#a78bfa] to-[#38bdf8] bg-clip-text font-semibold text-transparent'
                        : 'text-white/35'
                    )}
                  >
                    {line.text}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 4 图标快捷行：喜欢 + 下载 | 词 + 定时关闭 */}
        <div className="mt-3 flex items-center justify-between px-1">
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label={favorited ? '取消收藏' : '收藏'}
              onClick={() => toggleFavorite()}
              className={cn('flex h-8 w-8 items-center justify-center rounded-full active:scale-95', favorited ? 'text-[#ff5f8f]' : 'text-white/75')}
            >
              <HeartIcon className="h-5 w-5" filled={favorited} />
            </button>
            <button
              type="button"
              aria-label={current && isDownloading(current) ? '下载中' : '下载'}
              disabled={!current || isDownloading(current)}
              onClick={() => current && void download(current)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/75 active:scale-95 disabled:opacity-40"
            >
              <DownloadIcon className={cn('h-5 w-5', isDownloading(current) && 'animate-pulse')} />
            </button>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label={lyricOpen ? '收起歌词' : '展开歌词'}
              onClick={() => setLyricOpen((v) => !v)}
              className={cn('flex h-8 w-8 items-center justify-center rounded-full active:scale-95', lyricOpen ? 'text-[#38bdf8]' : 'text-white/75')}
            >
              <LyricIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="加入歌单"
              disabled={!current}
              onClick={() => setActionOpen(true)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/75 active:scale-95 disabled:opacity-40"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
                <path d="M4 7h10M4 12h10M4 17h6" />
                <path d="M18 10v8M14 14h8" />
              </svg>
            </button>
            <button
              type="button"
              aria-label="定时关闭"
              onClick={handleCycleSleep}
              className={cn('relative flex h-8 w-8 items-center justify-center rounded-full active:scale-95', sleepMinutes > 0 ? 'text-[#a78bfa]' : 'text-white/75')}
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
                <circle cx="12" cy="13" r="7.5" />
                <path strokeLinecap="round" d="M12 9.5v3.5l2.2 1.5M9.5 3.5h5" />
              </svg>
              {sleepMinutes > 0 && (
                <span className="absolute -right-1 -top-0.5 rounded-full bg-[#8b6bff] px-1 text-[8px] font-bold leading-tight text-white">
                  {sleepMinutes}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* 进度条 */}
        <div className="mt-2.5">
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
              background: `linear-gradient(to right, #8b5cf6 0%, #38bdf8 ${percent}%, rgba(255,255,255,0.18) ${percent}%, rgba(255,255,255,0.18) 100%)`,
            }}
          />
          <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-white/50">
            <span>{formatDuration(progress)}</span>
            <span>{formatDuration(duration || current.duration)}</span>
          </div>
          {error && <p className="mt-1 text-center text-[11px] text-[#ff9db4]">{error}</p>}
        </div>

        {/* 5 键控制区：循环/随机 | 上一首 | 大圆播放/暂停 | 下一首 | 队列 */}
        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="切换循环模式"
            onClick={cycleRepeat}
            className={cn('flex h-10 w-10 items-center justify-center rounded-full', repeat === 'off' ? 'text-white/60' : 'text-[#a78bfa]')}
          >
            {repeat === 'off' ? <ShuffleIcon className="h-5 w-5" /> : <RepeatIcon className="h-5 w-5" one={repeat === 'one'} />}
          </button>
          <button type="button" aria-label="上一首" onClick={prev} className="flex h-11 w-11 items-center justify-center text-white active:scale-95">
            <PrevIcon className="h-6 w-6" />
          </button>
          <button
            type="button"
            aria-label={playing ? '暂停' : '播放'}
            onClick={toggle}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-[linear-gradient(135deg,#a855f7_0%,#ec4899_48%,#38bdf8_100%)] text-white shadow-[0_10px_32px_rgba(168,85,247,0.5)] active:scale-95"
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
            aria-label="播放队列"
            onClick={() => setQueueOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white/75 active:scale-95"
          >
            <ListIcon className="h-5 w-5" />
          </button>
        </div>

        {/* 底部栏：Hi-Res + 空间音效 */}
        <div className="mt-4 flex items-center justify-between px-1">
          <span className="inline-flex items-center gap-1 rounded-md border border-[#d4a017]/55 bg-[#d4a017]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#f3c64f]">
            <svg className="h-3 w-3" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              <rect x="2" y="6" width="1.8" height="4" rx="0.9" />
              <rect x="5.5" y="3" width="1.8" height="10" rx="0.9" />
              <rect x="9" y="5" width="1.8" height="6" rx="0.9" />
              <rect x="12.5" y="4" width="1.8" height="8" rx="0.9" />
            </svg>
            Hi-Res
          </span>

          <button
            type="button"
            onClick={() => setSpatialAudio((v) => !v)}
            className={cn(
              'inline-flex items-center gap-1.5 text-[11.5px] transition-colors active:scale-95',
              spatialAudio ? 'text-white/85' : 'text-white/40'
            )}
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden>
              <circle cx="12" cy="11" r="2.2" />
              <path strokeLinecap="round" d="M8.5 19a4.5 4.5 0 0 1 7 0M6 11a6 6 0 0 1 12 0M3.5 11a8.5 8.5 0 0 1 17 0" />
            </svg>
            空间音效
          </button>
        </div>
      </div>

      {/* 加入歌单浮层 */}
      <TrackActionSheet track={actionOpen ? current : null} onClose={() => setActionOpen(false)} />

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
                    {coverSrc(track) ? (
                      <SmartImage url={coverSrc(track)} mode="direct" alt={track.name} className="h-full w-full object-cover" />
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

/** 封面左右两侧对称的发光频谱装饰 */
function SideWaveSpectrum({ side, playing }: { side: 'left' | 'right'; playing: boolean }) {
  const heights = side === 'left' ? [12, 24, 38, 52, 66, 44, 28, 16] : [16, 28, 44, 66, 52, 38, 24, 12];
  return (
    <div
      className={cn(
        'pointer-events-none flex items-center gap-[3px] opacity-65 transition-opacity',
        side === 'left' ? 'mr-2.5' : 'ml-2.5',
        playing && 'animate-pulse opacity-90'
      )}
      aria-hidden
    >
      {heights.map((h, i) => (
        <span
          key={i}
          style={{ height: `${h}px` }}
          className={cn(
            'w-[2.5px] rounded-full',
            side === 'left'
              ? 'bg-gradient-to-b from-[#38bdf8]/20 via-[#38bdf8] to-[#818cf8]/20'
              : 'bg-gradient-to-b from-[#a855f7]/20 via-[#a855f7] to-[#ec4899]/20'
          )}
        />
      ))}
    </div>
  );
}
