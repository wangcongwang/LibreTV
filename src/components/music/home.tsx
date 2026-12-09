'use client';

import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import type { Track } from '@/lib/music/types';
import { seedTracks } from '@/lib/music/seed';
import { Cover } from './cover';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  HeartIcon,
  MusicNoteIcon,
  PlayIcon,
  SearchIcon,
} from './icons';

/**
 * 音乐模块三个页面：首页 / 每日推荐 / 歌单详情。
 * 视觉统一为「深紫星空 + 玻璃卡 + 霓虹渐变」。
 */

const queue: (() => void)[] = [];
let running = 0;
function schedule<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      running += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          running -= 1;
          setTimeout(() => queue.shift()?.(), 800);
        });
    };
    if (running < 1) run();
    else queue.push(run);
  });
}

async function searchTracks(keyword: string, count: number): Promise<Track[]> {
  const qs = new URLSearchParams({ type: 'search', source: 'netease', name: keyword, count: String(count) });
  const res = await fetch(`/api/music?${qs.toString()}`, { cache: 'no-store' });
  const data = (await res.json()) as { ok?: boolean; list?: Track[] };
  return (data.list || []).filter((t) => t && t.id).slice(0, count);
}

function useTracks(keyword: string, count: number): Track[] {
  const [list, setList] = useState<Track[]>(() => seedTracks(keyword, count));
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void schedule(() => searchTracks(keyword, count))
        .then((real) => {
          if (alive && real.length) setList(real);
        })
        .catch(() => undefined);
    }, 1000);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [keyword, count]);
  return list;
}

/** 深紫星空背景 */
export function AuroraBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0a0713]">
      <div className="absolute inset-0 bg-[radial-gradient(120%_60%_at_50%_-10%,#3b1d63_0%,#1a1030_38%,#0a0713_78%)]" />
      <div className="absolute -left-24 top-1/4 h-[420px] w-[420px] rounded-full bg-[#7c3aed]/25 blur-[120px]" />
      <div className="absolute -right-20 top-[8%] h-[360px] w-[360px] rounded-full bg-[#22d3ee]/15 blur-[120px]" />
      <div className="absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(60%_50%_at_60%_0%,rgba(168,85,247,.22),transparent_70%)]" />
    </div>
  );
}

function fmtTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** 渐变播放圆钮 */
function NeonPlay({ size = 44, onClick, label }: { size?: number; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="relative flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#e879f9] via-[#a855f7] to-[#22d3ee] shadow-[0_0_26px_rgba(168,85,247,.55)] transition active:scale-95"
      style={{ width: size, height: size }}
    >
      <PlayIcon className={size >= 46 ? 'ml-[2px] h-5 w-5' : 'ml-[2px] h-4 w-4'} />
    </button>
  );
}

function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="mb-3 flex items-center justify-between px-5">
      <h2 className="text-[19px] font-semibold tracking-tight text-white">{title}</h2>
      {action ? (
        <button type="button" onClick={onAction} className="flex items-center gap-0.5 text-[12px] text-white/55">
          {action}
          <ChevronRightIcon className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

/** 横向歌单卡（玻璃罩 + 方形封面） */
function PlaylistCard({ track, title, onOpen }: { track: Track; title: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-[136px] shrink-0 snap-start rounded-[18px] border border-white/[0.12] bg-white/[0.07] p-2 text-left backdrop-blur-xl transition active:scale-[.98]"
    >
      <span className="block aspect-square w-full overflow-hidden rounded-[12px]">
        <Cover track={track} className="h-full w-full" />
      </span>
      <span className="mt-2 line-clamp-2 block text-[12px] leading-snug text-white/90">{title}</span>
    </button>
  );
}

/** 歌曲行（每日推荐 / 歌单详情 / 首页新歌速递） */
function TrackRow({
  track,
  index,
  active,
  liked,
  onLike,
  onPlay,
  duration,
}: {
  track: Track;
  index: number;
  active?: boolean;
  liked: boolean;
  onLike: () => void;
  onPlay: () => void;
  duration?: number;
}) {
  return (
    <div className={cn('flex items-center gap-3 px-3 py-2.5', active ? 'bg-white/[0.06]' : '')}>
      <span className="w-6 shrink-0 text-center text-[12px] tabular-nums text-white/35">
        {String(index + 1).padStart(2, '0')}
      </span>
      <button type="button" onClick={onPlay} className="h-12 w-12 shrink-0 overflow-hidden rounded-[10px]">
        <Cover track={track} className="h-full w-full" />
      </button>
      <button type="button" onClick={onPlay} className="min-w-0 flex-1 text-left">
        <span className={cn('block truncate text-[15px]', active ? 'font-semibold text-[#c4b5fd]' : 'text-white/90')}>
          {track.name}
        </span>
        <span className="mt-0.5 block truncate text-[11.5px] text-white/45">{track.artist}</span>
      </button>
      <button type="button" onClick={onLike} aria-label="收藏" className="shrink-0 p-1">
        <HeartIcon filled={liked} className={cn('h-4 w-4', liked ? 'text-[#f472b6]' : 'text-white/25')} />
      </button>
      <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-white/35">
        {duration ? fmtTime(duration) : ''}
      </span>
    </div>
  );
}

/* ---------------- 首页 ---------------- */

export interface MusicHomeProps {
  favorites: Track[];
  isFavorite: (t: Track) => boolean;
  onToggleFavorite: (t: Track) => void;
  onOpenSearch: () => void;
  onOpenDaily: () => void;
  onOpenPlaylist: (title: string, tracks: Track[]) => void;
  onPlay: (track: Track, list: Track[], index: number, title: string) => void;
}

export function MusicHome({
  isFavorite,
  onToggleFavorite,
  onOpenSearch,
  onOpenDaily,
  onOpenPlaylist,
  onPlay,
}: MusicHomeProps) {
  const hour = new Date().getHours();
  const greeting = hour < 6 ? '凌晨好' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

  const daily = useTracks('每日推荐 深夜 慢歌', 8);
  const recommend = useMemo(
    () => [
      { title: '深夜循环', keyword: '深夜 emo' },
      { title: '氛围电子', keyword: '氛围 电子' },
      { title: '日落公路', keyword: '公路 兜风' },
      { title: '治愈钢琴', keyword: '钢琴 治愈' },
      { title: '港风旧梦', keyword: '港风 经典' },
    ],
    []
  );
  const fresh = useTracks('新歌 速递', 6);

  return (
    <div className="relative z-10 min-h-[100dvh] pb-[calc(env(safe-area-inset-bottom)+7rem)]">
      <header className="px-5 pt-[calc(env(safe-area-inset-top)+26px)]">
        <h1 className="text-[30px] font-bold leading-tight tracking-tight text-white">{greeting}</h1>
        <p className="mt-1 text-[12px] text-white/45">把夜晚交给音乐</p>
        <button
          type="button"
          onClick={onOpenSearch}
          className="mt-4 flex h-11 w-full items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.07] px-4 text-left backdrop-blur-xl"
        >
          <SearchIcon className="h-4 w-4 text-white/45" />
          <span className="text-[13px] text-white/45">搜索歌曲、歌手、歌单</span>
        </button>
      </header>

      {/* 每日推荐大卡 */}
      <section className="mt-4 px-5">
        <div className="relative overflow-hidden rounded-[22px] border border-white/[0.14] bg-[linear-gradient(120deg,rgba(168,85,247,.42),rgba(34,211,238,.18))] p-4 backdrop-blur-xl">
          <div className="absolute -right-6 -top-8 h-32 w-32 rounded-full bg-[#22d3ee]/25 blur-2xl" />
          <p className="relative text-[11px] text-white/70">每日推荐 · 为你生成</p>
          <p className="relative mt-6 text-[26px] font-bold tracking-tight text-white">今晚，慢一点</p>
          <p className="relative mt-1 text-[11.5px] text-white/60">{daily.length} 首 · 按你的口味更新</p>
          <div className="mt-3 flex items-center justify-between">
            <div className="flex -space-x-2">
              {daily.slice(0, 3).map((t, i) => (
                <span key={i} className="h-9 w-9 overflow-hidden rounded-lg ring-2 ring-[#0f0a1e]">
                  <Cover track={t} className="h-full w-full" />
                </span>
              ))}
            </div>
            <NeonPlay size={48} label="进入每日推荐" onClick={onOpenDaily} />
          </div>
        </div>
      </section>

      <section className="mt-7">
        <SectionHead title="为你推荐" action="换一批" onAction={onOpenSearch} />
        <div
          className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ paddingLeft: 20, paddingRight: 20 }}
        >
          {recommend.map((item) => (
            <RecommendShelf key={item.title} title={item.title} keyword={item.keyword} onOpen={onOpenPlaylist} />
          ))}
        </div>
      </section>

      <section className="mt-7">
        <SectionHead title="新歌速递" action="更多" onAction={onOpenSearch} />
        <div className="mx-5 overflow-hidden rounded-[18px] border border-white/[0.10] bg-white/[0.05] backdrop-blur-xl">
          {fresh.map((track, i) => (
            <TrackRow
              key={`${track.id || track.name}-${i}`}
              track={track}
              index={i}
              liked={isFavorite(track)}
              onLike={() => onToggleFavorite(track)}
              onPlay={() => onPlay(track, fresh, i, '新歌速递')}
              duration={200 + ((i * 37) % 90)}
            />
          ))}
        </div>
      </section>

      <p className="mt-8 px-5 text-center text-[10.5px] leading-relaxed text-white/25">
        曲目来自 GD 音乐台公开接口，版权归原平台所有，仅供个人试听
      </p>
    </div>
  );
}

function RecommendShelf({
  title,
  keyword,
  onOpen,
}: {
  title: string;
  keyword: string;
  onOpen: (title: string, tracks: Track[]) => void;
}) {
  const list = useTracks(keyword, 8);
  return <PlaylistCard track={list[0]} title={title} onOpen={() => onOpen(title, list)} />;
}

/* ---------------- 每日推荐 ---------------- */

export function MusicDaily({
  isFavorite,
  onToggleFavorite,
  onBack,
  onPlay,
  onPlayAll,
  onShuffle,
}: {
  favorites: Track[];
  isFavorite: (t: Track) => boolean;
  onToggleFavorite: (t: Track) => void;
  onBack: () => void;
  onPlay: (track: Track, list: Track[], index: number, title: string) => void;
  onPlayAll: (list: Track[], title: string) => void;
  onShuffle: (list: Track[], title: string) => void;
}) {
  const [round, setRound] = useState(0);
  const [tag, setTag] = useState('深夜');
  const keywords = ['深夜 慢歌', '夜晚 治愈', '深夜 emo', '轻音乐 助眠'];
  const list = useTracks(keywords[round % keywords.length], 12);
  const now = new Date();
  const dateLabel = `${now.getMonth() + 1} 月 ${now.getDate()} 日`;

  return (
    <div className="relative z-10 min-h-[100dvh] pb-[calc(env(safe-area-inset-bottom)+7rem)]">
      <header className="flex items-center gap-3 px-4 pt-[calc(env(safe-area-inset-top)+14px)]">
        <button type="button" aria-label="返回" onClick={onBack} className="p-1.5 text-white/85">
          <ChevronLeftIcon className="h-6 w-6" />
        </button>
        <h1 className="flex-1 text-center text-[16px] font-medium text-white/90">每日推荐</h1>
        <button type="button" aria-label="播放历史" onClick={onBack} className="p-1.5 text-white/60">
          <MusicNoteIcon className="h-5 w-5" />
        </button>
      </header>

      <div className="px-5 pt-4">
        <h2 className="text-[40px] font-bold leading-none tracking-tight text-white">{dateLabel}</h2>
        <p className="mt-2 text-[12.5px] text-white/50">根据你最近的口味生成 · {list.length} 首</p>

        <div className="mt-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <NeonPlay size={46} label="全部播放" onClick={() => onPlayAll(list, '每日推荐')} />
            <span className="text-[15px] font-medium text-white/90">全部播放</span>
          </div>
          <button
            type="button"
            onClick={() => setRound((r) => r + 1)}
            className="rounded-full border border-white/25 px-4 py-2 text-[13px] text-white/85 backdrop-blur"
          >
            换一批
          </button>
        </div>
      </div>

      <div className="mx-4 mt-5 overflow-hidden rounded-[20px] border border-white/[0.10] bg-white/[0.06] backdrop-blur-xl">
        {list.map((track, i) => (
          <TrackRow
            key={`${track.id || track.name}-${i}`}
            track={track}
            index={i}
            active={i === 0}
            liked={isFavorite(track)}
            onLike={() => onToggleFavorite(track)}
            onPlay={() => onPlay(track, list, i, '每日推荐')}
            duration={212 + ((i * 29) % 120)}
          />
        ))}
      </div>

      <div className="mt-5 flex gap-3 px-5">
        {['通勤', '深夜', '专注'].map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTag(t);
              setRound((r) => r + 1);
            }}
            className={cn(
              'rounded-full border px-5 py-2 text-[13px] backdrop-blur',
              tag === t ? 'border-white/40 bg-white/[0.16] text-white' : 'border-white/15 text-white/60'
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => onShuffle(list, '每日推荐')}
        className="mx-5 mt-6 w-[calc(100%-2.5rem)] rounded-full border border-white/20 py-3 text-[13px] text-white/80 backdrop-blur"
      >
        随机播放这 {list.length} 首
      </button>
    </div>
  );
}

/* ---------------- 歌单详情 ---------------- */

export function MusicPlaylist({
  title,
  tracks,
  isFavorite,
  onToggleFavorite,
  onBack,
  onPlay,
  onPlayAll,
  onShuffle,
  onOpenPlaylist,
}: {
  title: string;
  tracks: Track[];
  isFavorite: (t: Track) => boolean;
  onToggleFavorite: (t: Track) => void;
  onBack: () => void;
  onPlay: (track: Track, list: Track[], index: number, title: string) => void;
  onPlayAll: (list: Track[], title: string) => void;
  onShuffle: (list: Track[], title: string) => void;
  onOpenPlaylist: (title: string, tracks: Track[]) => void;
}) {
  const related = useTracks(`${title} 相似`, 6);
  const total = tracks.length * 218;
  const hours = Math.floor(total / 3600);
  const mins = Math.round((total % 3600) / 60);

  return (
    <div className="relative z-10 min-h-[100dvh] pb-[calc(env(safe-area-inset-bottom)+7rem)]">
      <div className="relative h-[300px] w-full overflow-hidden">
        <div className="absolute inset-0 bg-[linear-gradient(160deg,#2a1745_0%,#4c2a7a_38%,#1b2b4d_72%,#0a0713_100%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_20%_20%,rgba(168,85,247,.45),transparent_65%),radial-gradient(60%_50%_at_80%_30%,rgba(34,211,238,.28),transparent_70%)]" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[#0a0713]" />
        <div className="absolute inset-x-4 top-[calc(env(safe-area-inset-top)+12px)] flex items-center justify-between">
          <button type="button" aria-label="返回" onClick={onBack} className="p-1.5 text-white">
            <ChevronLeftIcon className="h-7 w-7" />
          </button>
          <div className="flex items-center gap-4 text-white/85">
            <HeartIcon filled={tracks.some((t) => isFavorite(t))} className="h-6 w-6" />
            <span className="text-[20px] leading-none">···</span>
          </div>
        </div>
        <div className="absolute inset-x-5 bottom-6">
          <p className="text-[12px] text-white/60">歌单</p>
          <h1 className="mt-1 line-clamp-2 text-[30px] font-bold leading-tight text-white">{title}</h1>
          <p className="mt-1.5 text-[12px] text-white/55">
            {tracks.length} 首 · {hours ? `${hours} 小时 ` : ''}
            {mins} 分
          </p>
          <div className="mt-3 flex items-center gap-3">
            <NeonPlay size={50} label="播放全部" onClick={() => onPlayAll(tracks, title)} />
            <span className="text-[15px] font-medium text-white">播放全部</span>
            <button
              type="button"
              onClick={() => onShuffle(tracks, title)}
              className="ml-2 rounded-full border border-white/30 px-4 py-2 text-[13px] text-white/90 backdrop-blur"
            >
              随机播放
            </button>
          </div>
        </div>
      </div>

      <div className="mt-1">
        {tracks.map((track, i) => (
          <TrackRow
            key={`${track.id || track.name}-${i}`}
            track={track}
            index={i}
            active={i === 0}
            liked={isFavorite(track)}
            onLike={() => onToggleFavorite(track)}
            onPlay={() => onPlay(track, tracks, i, title)}
            duration={220 + ((i * 31) % 120)}
          />
        ))}
        {!tracks.length ? <p className="px-5 py-10 text-center text-[12px] text-white/45">这个歌单还没有歌曲</p> : null}
      </div>

      <section className="mt-7">
        <SectionHead title="听过这张的人还喜欢" action="更多" onAction={onBack} />
        <div
          className="flex snap-x gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ paddingLeft: 20, paddingRight: 20 }}
        >
          {related.map((t, i) => (
            <PlaylistCard
              key={`${t.name}-${i}`}
              track={t}
              title={t.album || t.name}
              onOpen={() => onOpenPlaylist(t.album || t.name, related)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
