'use client';

import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import type { Track } from '@/lib/music/types';
import { seedTracks } from '@/lib/music/seed';
import { Cover } from './cover';
import {
  ChevronRightIcon,
  HeartIcon,
  MenuIcon,
  MusicNoteIcon,
  PlayIcon,
  SearchIcon,
} from './icons';

/**
 * 音乐首页：按 UI 稿做的 QQ 音乐风格信息流。
 * 数据一律走 /api/music 的真实检索，上游不可用时用内置曲目占位（不伪造播放量）。
 */

type Loader = (keyword: string, count: number) => Promise<Track[]>;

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
          setTimeout(() => queue.shift()?.(), 900);
        });
    };
    if (running < 1) run();
    else queue.push(run);
  });
}

const musicLoader: Loader = async (keyword, count) => {
  const qs = new URLSearchParams({ type: 'search', source: 'netease', name: keyword, count: String(count) });
  const res = await fetch(`/api/music?${qs.toString()}`, { cache: 'no-store' });
  const data = (await res.json()) as { ok?: boolean; list?: Track[] };
  return (data.list || []).filter((t) => t && t.id).slice(0, count);
};

/** 板块数据：先出占位，再排队换成真实曲目 */
function useRail(keyword: string, count: number): Track[] {
  const [list, setList] = useState<Track[]>(() => seedTracks(keyword, count));
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void schedule(() => musicLoader(keyword, count))
        .then((real) => {
          if (alive && real.length) setList(real);
        })
        .catch(() => undefined);
    }, 1200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [keyword, count]);
  return list;
}

interface Rail {
  title: string;
  keyword: string;
  count?: number;
}

const SONG_RAILS: Rail[] = [
  { title: '值得一键收藏的好歌', keyword: '收藏 好歌', count: 3 },
  { title: '只为你精选', keyword: '精选 热播', count: 3 },
  { title: '新歌精选', keyword: '新歌 精选', count: 3 },
];

const PLAYLIST_RAILS: { title: string; keyword: string }[] = [
  { title: '抖音DJ热歌 · 解锁你的必听曲', keyword: '抖音 dj 热歌' },
  { title: '怀旧粤语 · 岁月中最熟悉的声音', keyword: '粤语 经典 怀旧' },
  { title: '免费网络歌曲 · 那些年的情绪', keyword: '网络歌曲 回忆' },
  { title: '通勤 · 无聊克星', keyword: '通勤 节奏' },
  { title: '职场必备“舒缓键”', keyword: '工作 放松 纯音乐' },
];

const ARTIST_RAILS: { title: string; keyword: string }[] = [
  { title: 'BEST · 痛仰乐队 | 中国公路摇滚史诗', keyword: '痛仰乐队' },
  { title: 'BEST · 八三天乐团 | 宝岛热血摇滚', keyword: '八三夭' },
  { title: 'BEST · TFBOYS | 青春无畏少年游', keyword: 'TFBOYS' },
  { title: 'BEST · 五月天 | 后青春期的诗', keyword: '五月天' },
];

const GENRE_RAILS: { title: string; keyword: string }[] = [
  { title: '温柔的港风情书', keyword: '港风 温柔' },
  { title: '旅途民谣手册', keyword: '民谣 旅途' },
  { title: '日本舒缓民谣', keyword: '日系 民谣 舒缓' },
  { title: '90s | 粤语男歌手精选', keyword: '90年代 粤语 男歌手' },
];

const FOCUS_RAILS: { title: string; keyword: string }[] = [
  { title: '开启专注模式 · 学习', keyword: '学习 专注 纯音乐' },
  { title: '深夜 emo · 慢歌', keyword: '深夜 emo' },
  { title: '助眠 · 一起睡大觉', keyword: '助眠 轻音乐' },
];

const ALBUM_RAILS: { title: string; keyword: string }[] = [
  { title: '原色 TRUE COLOR', keyword: '原色 宋茜' },
  { title: 'BiiG', keyword: 'BIGBANG' },
  { title: 'NO LABELS', keyword: 'YEONJUN' },
];

const HOT_RAILS: { title: string; keyword: string }[] = [
  { title: '恋人图鉴BGM大赏 · 重力系', keyword: '恋人 图鉴 bgm' },
  { title: '稳住了！慌啥子嘛，好运在路上', keyword: '好运 治愈' },
  { title: '一不小心惹了全世界的身体', keyword: '热梗 搞笑' },
];

const TV_RAILS: { title: string; keyword: string }[] = [
  { title: '大唐妖探 | 机关长安城奇遇', keyword: '大唐妖探' },
  { title: '两京十五日 | 落难太子求生记', keyword: '两京十五日' },
  { title: '十万狂花入梦来 | 情深成缚', keyword: '十万狂花入梦来' },
];

const RANKS: { title: string; keyword: string; tone: string }[] = [
  { title: '热歌榜', keyword: '热歌', tone: 'text-[#ff3a4c]' },
  { title: '新歌榜', keyword: '新歌', tone: 'text-[#22a06b]' },
  { title: '飙升榜', keyword: '飙升', tone: 'text-[#3b7bff]' },
];

function SectionHead({ title, onMore }: { title: string; onMore?: () => void }) {
  return (
    <div className="mb-3 flex items-center justify-between px-5">
      <h2 className="text-[21px] font-bold tracking-tight text-[#111]">{title}</h2>
      {onMore ? (
        <button type="button" onClick={onMore} aria-label={`${title} 更多`} className="p-1 text-[#9a9aa0]">
          <ChevronRightIcon className="h-5 w-5" />
        </button>
      ) : null}
    </div>
  );
}

function SongRow({
  track,
  tag,
  liked,
  onLike,
  onPlay,
}: {
  track: Track;
  tag?: string;
  liked: boolean;
  onLike: () => void;
  onPlay: () => void;
}) {
  return (
    <div className="flex items-center gap-3 px-5 py-2.5">
      <button type="button" onClick={onPlay} className="h-[58px] w-[58px] shrink-0 overflow-hidden rounded-[10px]">
        <Cover track={track} className="h-full w-full" />
      </button>
      <button type="button" onClick={onPlay} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[17px] font-medium text-[#111]">{track.name}</span>
        <span className="mt-1 flex items-center gap-1.5">
          {tag ? (
            <span className="shrink-0 rounded-[4px] bg-[#ffe9ec] px-1 py-[1px] text-[10px] leading-[15px] text-[#ff3a4c]">
              {tag}
            </span>
          ) : null}
          <span className="truncate text-[12px] text-[#8b8b90]">{track.artist}</span>
        </span>
      </button>
      <button type="button" onClick={onLike} aria-label="收藏" className="shrink-0 p-1.5">
        <HeartIcon filled={liked} className={cn('h-[22px] w-[22px]', liked ? 'text-[#ff3a4c]' : 'text-[#c4c4c8]')} />
      </button>
    </div>
  );
}

function SongSection({
  rail,
  favorites,
  onToggleFavorite,
  onPlay,
  onMore,
}: {
  rail: Rail;
  favorites: Track[];
  onToggleFavorite: (t: Track) => void;
  onPlay: (t: Track, list: Track[], i: number, title: string) => void;
  onMore: () => void;
}) {
  const list = useRail(rail.keyword, rail.count ?? 3);
  const tags = useMemo(() => ['本周热播', '热门铃声', 'VIP'], []);
  return (
    <section className="mt-7">
      <div className="mb-1 flex items-center gap-2 px-5">
        <h2 className="text-[21px] font-bold tracking-tight text-[#111]">{rail.title}</h2>
        <button
          type="button"
          onClick={() => list[0] && onPlay(list[0], list, 0, rail.title)}
          aria-label={`播放 ${rail.title}`}
          className="flex h-6 w-6 items-center justify-center rounded-full bg-[#ff3a4c] text-white shadow-[0_4px_10px_rgba(255,58,76,.35)]"
        >
          <PlayIcon className="ml-[1px] h-3 w-3" />
        </button>
      </div>
      {list.map((track, i) => (
        <SongRow
          key={`${track.id || track.name}-${i}`}
          track={track}
          tag={tags[i % tags.length]}
          liked={favorites.some((f) => f.name === track.name && f.artist === track.artist)}
          onLike={() => onToggleFavorite(track)}
          onPlay={() => onPlay(track, list, i, rail.title)}
        />
      ))}
      <button type="button" onClick={onMore} className="sr-only">
        更多
      </button>
    </section>
  );
}

function CoverRail({
  title,
  items,
  onPick,
}: {
  title: string;
  items: { title: string; keyword: string }[];
  onPick: (title: string, tracks: Track[]) => void;
}) {
  return (
    <section className="mt-7">
      <SectionHead title={title} />
      <div
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ paddingLeft: 20, paddingRight: 20, scrollPaddingLeft: 20 }}
      >
        {items.map((item) => (
          <RailCard key={item.title} item={item} onPick={onPick} />
        ))}
      </div>
    </section>
  );
}

function RailCard({ item, onPick }: { item: { title: string; keyword: string }; onPick: (t: string, l: Track[]) => void }) {
  const list = useRail(item.keyword, 6);
  const tint = useMemo(() => {
    const palettes = [
      'from-[#ff8f6b] to-[#d63c53]',
      'from-[#f4c15d] to-[#a5701f]',
      'from-[#7f9cf5] to-[#33427a]',
      'from-[#59c4a8] to-[#1f5c4e]',
      'from-[#c58ff0] to-[#5a3479]',
      'from-[#74c0e3] to-[#2b5b74]',
    ];
    let h = 0;
    for (let i = 0; i < item.keyword.length; i += 1) h = (h * 31 + item.keyword.charCodeAt(i)) % 997;
    return palettes[h % palettes.length];
  }, [item.keyword]);
  return (
    <button
      type="button"
      onClick={() => onPick(item.title, list)}
      className="w-[152px] shrink-0 snap-start text-left"
    >
      <span
        className={cn(
          'relative block h-[152px] w-[152px] overflow-hidden rounded-[14px] bg-gradient-to-br text-white shadow-[0_6px_16px_rgba(0,0,0,.12)]',
          tint
        )}
      >
        <span className="absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.22] backdrop-blur">
          <MusicNoteIcon className="h-3.5 w-3.5 text-white" />
        </span>
        <span className="absolute inset-x-3 top-1/2 -translate-y-1/2 text-[13px] font-bold uppercase tracking-[0.24em] text-white/45">
          PLAYLIST
        </span>
        <span className="absolute bottom-3 left-3 flex items-center gap-1 text-[11px] text-white/85">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.22] backdrop-blur">
            <PlayIcon className="ml-[1px] h-3 w-3" />
          </span>
          {list.length} 首
        </span>
      </span>
      <span className="mt-2 line-clamp-2 block text-[13px] leading-snug text-[#2b2b2f]">{item.title}</span>
    </button>
  );
}

function RankRail() {
  return (
    <section className="mt-7">
      <SectionHead title="排行榜" />
      <div
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ paddingLeft: 20, paddingRight: 20, scrollPaddingLeft: 20 }}
      >
        {RANKS.map((rank) => (
          <RankCard key={rank.title} rank={rank} />
        ))}
      </div>
    </section>
  );
}

function RankCard({ rank }: { rank: { title: string; keyword: string; tone: string } }) {
  const list = useRail(rank.keyword, 3);
  return (
    <div className="w-[248px] shrink-0 snap-start rounded-[16px] bg-white p-4 shadow-[0_6px_18px_rgba(0,0,0,.06)]">
      <div className="flex items-start justify-between">
        <div>
          <p className={cn('text-[11px] font-bold tracking-[0.18em]', rank.tone)}>TOP LIST</p>
          <p className="mt-1 text-[22px] font-bold text-[#111]">{rank.title}</p>
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#ff3a4c] text-white">
          <PlayIcon className="ml-[1px] h-4 w-4" />
        </span>
      </div>
      <div className="mt-3 space-y-2.5">
        {list.map((track, i) => (
          <div key={`${track.name}-${i}`} className="flex items-center gap-2.5">
            <span className="w-4 shrink-0 text-[13px] font-semibold tabular-nums text-[#8b8b90]">{i + 1}</span>
            <span className="h-9 w-9 shrink-0 overflow-hidden rounded-md">
              <Cover track={track} className="h-full w-full" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] text-[#111]">{track.name}</span>
              <span className="block truncate text-[11px] text-[#9a9aa0]">{track.artist}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface MusicHomeProps {
  onOpenMenu: () => void;
  onOpenSearch: () => void;
  favorites: Track[];
  isFavorite: (t: Track) => boolean;
  onToggleFavorite: (t: Track) => void;
  onPlay: (track: Track, list: Track[], index: number, title: string) => void;
  onPlayList: (list: Track[], title: string) => void;
}

export function MusicHome({
  onOpenMenu,
  onOpenSearch,
  favorites,
  onToggleFavorite,
  onPlay,
  onPlayList,
}: MusicHomeProps) {
  const [tab, setTab] = useState<'featured' | 'playlist' | 'artist' | 'rank'>('featured');
  const tabs = [
    { id: 'featured' as const, label: '精选' },
    { id: 'playlist' as const, label: '歌单' },
    { id: 'artist' as const, label: '歌手' },
    { id: 'rank' as const, label: '排行榜' },
  ];
  const noop = () => undefined;

  return (
    <div className="min-h-[100dvh] bg-[#f4f4f6] pb-[calc(env(safe-area-inset-bottom)+6.5rem)] text-[#111]">
      <header className="px-5 pt-[calc(env(safe-area-inset-top)+18px)]">
        <div className="flex items-center justify-between">
          <h1 className="text-[34px] font-bold leading-none tracking-tight">首页</h1>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="打开菜单"
              onClick={onOpenMenu}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-[0_4px_12px_rgba(0,0,0,.08)]"
            >
              <MenuIcon className="h-5 w-5 text-[#3a3a3f]" />
            </button>
            <button
              type="button"
              aria-label="搜索"
              onClick={onOpenSearch}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-[0_4px_12px_rgba(0,0,0,.08)]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#b8a3ff] to-[#7a5cf0]">
                <SearchIcon className="h-4 w-4 text-white" />
              </span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                'shrink-0 rounded-full px-4 py-2 text-[14px] transition',
                tab === item.id
                  ? 'bg-[#2a2a2e] font-semibold text-white'
                  : 'bg-white text-[#4a4a50] shadow-[0_2px_8px_rgba(0,0,0,.05)]'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {tab === 'featured' ? (
        <>
          <SongSection
            rail={SONG_RAILS[0]}
            favorites={favorites}
            onToggleFavorite={onToggleFavorite}
            onPlay={onPlay}
            onMore={onOpenSearch}
          />

          <CoverRail
            title="宝藏歌单推荐"
            items={PLAYLIST_RAILS}
            onPick={(title, tracks) => onPlayList(tracks, title)}
          />

          <CoverRail
            title="为你精选的艺人歌单"
            items={ARTIST_RAILS}
            onPick={(title, tracks) => onPlayList(tracks, title)}
          />

          <SongSection
            rail={SONG_RAILS[1]}
            favorites={favorites}
            onToggleFavorite={onToggleFavorite}
            onPlay={onPlay}
            onMore={onOpenSearch}
          />

          <CoverRail title="串烧歌单精选" items={PLAYLIST_RAILS.slice(1)} onPick={(t, l) => onPlayList(l, t)} />
          <CoverRail title="你的曲风探索指南" items={GENRE_RAILS} onPick={(t, l) => onPlayList(l, t)} />
          <CoverRail title="开启专注模式" items={FOCUS_RAILS} onPick={(t, l) => onPlayList(l, t)} />
          <CoverRail title="数字专辑" items={ALBUM_RAILS} onPick={(t, l) => onPlayList(l, t)} />
          <CoverRail title="近期热点追踪" items={HOT_RAILS} onPick={(t, l) => onPlayList(l, t)} />
          <CoverRail title="影视 · 速递" items={TV_RAILS} onPick={(t, l) => onPlayList(l, t)} />

          <RankRail />

          <SongSection
            rail={SONG_RAILS[2]}
            favorites={favorites}
            onToggleFavorite={onToggleFavorite}
            onPlay={onPlay}
            onMore={onOpenSearch}
          />

          <CoverRail
            title="歌单 · 漫游"
            items={[...GENRE_RAILS, ...FOCUS_RAILS, ...ALBUM_RAILS]}
            onPick={(title, tracks) => onPlayList(tracks, title)}
          />
        </>
      ) : null}

      {tab === 'playlist' ? (
        <div className="mt-5 grid grid-cols-2 gap-3 px-5">
          {[...PLAYLIST_RAILS, ...ARTIST_RAILS, ...GENRE_RAILS, ...FOCUS_RAILS].map((item) => (
            <GridCard key={item.title} item={item} onPick={(t, l) => onPlayList(l, t)} />
          ))}
        </div>
      ) : null}

      {tab === 'artist' ? (
        <div className="mt-5 grid grid-cols-2 gap-3 px-5">
          {ARTIST_RAILS.map((item) => (
            <GridCard key={item.title} item={item} onPick={(t, l) => onPlayList(l, t)} round />
          ))}
        </div>
      ) : null}

      {tab === 'rank' ? (
        <div className="mt-5 space-y-4 px-5">
          {RANKS.map((rank) => (
            <RankCard key={rank.title} rank={rank} />
          ))}
        </div>
      ) : null}

      <p className="mt-8 px-5 text-center text-[11px] leading-relaxed text-[#a1a1a6]">
        曲目来自 GD 音乐台公开接口，版权归原平台所有，仅供个人试听
      </p>
      <button type="button" onClick={noop} className="sr-only">
        占位
      </button>
    </div>
  );
}

function GridCard({
  item,
  onPick,
  round,
}: {
  item: { title: string; keyword: string };
  onPick: (t: string, l: Track[]) => void;
  round?: boolean;
}) {
  const list = useRail(item.keyword, 8);
  return (
    <button type="button" onClick={() => onPick(item.title, list)} className="text-left">
      <span
        className={cn(
          'relative block aspect-square w-full overflow-hidden bg-gradient-to-br from-[#8ea0f5] to-[#3c3f7a]',
          round ? 'rounded-full' : 'rounded-[14px]'
        )}
      >
        <span className="absolute inset-x-3 bottom-2.5 line-clamp-2 text-[13px] font-semibold text-white drop-shadow">
          {item.title}
        </span>
        <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.24]">
          <PlayIcon className="ml-[1px] h-3 w-3 text-white" />
        </span>
      </span>
      <span className="mt-2 line-clamp-2 block text-[12.5px] leading-snug text-[#2b2b2f]">{item.title}</span>
    </button>
  );
}
