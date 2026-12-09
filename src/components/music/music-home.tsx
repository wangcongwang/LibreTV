'use client';

import { useMemo, useState } from 'react';
import { Header } from '@/components/header';
import { cn } from '@/lib/utils';
import {
  ARTISTS,
  HOME_TILES,
  MUSIC_CATEGORIES,
  PLAYLISTS,
  RANK_BOARDS,
  RECOMMEND_POOL,
  TRACKS,
  playlistById,
} from '@/lib/music/catalog';
import { useMusicPlayer } from '@/lib/music/store';
import { favoriteKey, formatDuration, trackKey, type Track } from '@/lib/music/types';
import { CoverArt } from './cover-art';
import { SmartImage } from '@/components/smart-image';
import {
  ChevronRightIcon,
  HeartIcon,
  MoreIcon,
  PlayIcon,
  SearchIcon,
  ShuffleIcon,
} from './player-icons';

const TABS = [
  { id: 'recommend', label: '推荐' },
  { id: 'playlist', label: '歌单' },
  { id: 'rank', label: '排行榜' },
  { id: 'artist', label: '歌手' },
  { id: 'category', label: '分类' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const TILE_GRADIENTS: Record<string, string> = {
  new: 'bg-[linear-gradient(135deg,#ff6b6b_0%,#e64962_100%)] shadow-[0_8px_18px_rgba(230,73,98,0.28)]',
  daily: 'bg-[linear-gradient(135deg,#56b4f9_0%,#3a82f6_100%)] shadow-[0_8px_18px_rgba(58,130,246,0.28)]',
  mandarin: 'bg-[linear-gradient(135deg,#5278e8_0%,#394bb8_100%)] shadow-[0_8px_18px_rgba(57,75,184,0.28)]',
};

/**
 * 听歌主页：推荐 / 歌单 / 排行榜 / 歌手 / 分类 五个分区。
 * 视觉按设计稿：暖色柔光顶栏、音乐特辑深色波浪卡、三色渐变快捷入口、精选歌单与简洁热门歌曲行。
 */
export function MusicHome() {
  const [tab, setTab] = useState<TabId>('recommend');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [online, setOnline] = useState<Track[] | null>(null);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState('');
  const [category, setCategory] = useState(MUSIC_CATEGORIES[0].id);

  const play = useMusicPlayer((s) => s.play);
  const openPlaylist = useMusicPlayer((s) => s.openPlaylist);
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const toggle = useMusicPlayer((s) => s.toggle);
  const favorites = useMusicPlayer((s) => s.favorites);
  const toggleFavorite = useMusicPlayer((s) => s.toggleFavorite);

  const q = query.trim();
  const searching = q.length > 0;

  const localTracks = useMemo(() => {
    if (!q) return [];
    return TRACKS.filter((t) => t.name.includes(q) || t.artist.includes(q)).slice(0, 12);
  }, [q]);

  const localPlaylists = useMemo(() => {
    if (!q) return [];
    return PLAYLISTS.filter((p) => p.name.includes(q) || (p.tags || []).some((t) => t.includes(q)));
  }, [q]);

  const runOnlineSearch = async () => {
    if (!q) return;
    setOnlineLoading(true);
    setOnlineError('');
    try {
      const res = await fetch(`/api/music?type=search&source=netease&name=${encodeURIComponent(q)}&count=20`);
      const data = (await res.json()) as { ok?: boolean; list?: Track[]; error?: string };
      if (data?.list?.length) setOnline(data.list);
      else {
        setOnline([]);
        setOnlineError(data?.error || '没有找到相关歌曲');
      }
    } catch {
      setOnline([]);
      setOnlineError('搜索失败，请检查网络后重试');
    } finally {
      setOnlineLoading(false);
    }
  };

  const activeCategory = MUSIC_CATEGORIES.find((c) => c.id === category) ?? MUSIC_CATEGORIES[0];
  const categoryPlaylists = (activeCategory?.playlistIds || [])
    .map((id) => playlistById(id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const categoryTracks = Array.from(
    new Map(categoryPlaylists.flatMap((p) => p.tracks).map((t) => [t.name, t] as const)).values()
  ).slice(0, 10);

  const isCurrent = (track: Track) => Boolean(current && trackKey(current) === trackKey(track));

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#fdf4ec_0%,#fbf5fa_24%,#f9f7fd_56%,#ffffff_100%)] pb-40 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} />

      {/* 顶部：标题 + 可展开搜索 + 分区 Tab */}
      <header className="sticky top-0 z-30 bg-[#fdf5ef]/85 px-4 pb-1 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl sm:static sm:pt-5 dark:bg-[#0b101a]/85">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3">
          <h1 className="text-[22px] font-bold tracking-tight">听歌</h1>
          <button
            type="button"
            aria-label={searchOpen ? '收起搜索' : '搜索歌曲'}
            onClick={() => {
              if (searchOpen && !q) setSearchOpen(false);
              else setSearchOpen((v) => !v);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-600 active:scale-95 dark:text-content"
          >
            <SearchIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        {searchOpen && (
          <form
            className="mx-auto mt-2 flex h-9 w-full max-w-3xl items-center gap-1.5 rounded-full border border-black/5 bg-white pl-3 pr-2 shadow-[0_2px_10px_rgba(60,40,110,0.06)] dark:border-line dark:bg-surface"
            onSubmit={(e) => {
              e.preventDefault();
              void runOnlineSearch();
            }}
          >
            <SearchIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOnline(null);
                setOnlineError('');
              }}
              placeholder="搜索歌曲、歌单、歌手..."
              aria-label="搜索歌曲"
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-neutral-900 outline-none placeholder:text-neutral-400 [&::-webkit-search-cancel-button]:appearance-none dark:text-content"
            />
            {q && (
              <button type="submit" className="shrink-0 rounded-full bg-[#8b6bff] px-2.5 py-1 text-[10px] font-medium text-white">
                搜索
              </button>
            )}
          </form>
        )}

        {/* 分区 Tab */}
        <div className="mx-auto mt-2 flex w-full max-w-3xl items-center gap-6 overflow-x-auto no-scrollbar sm:gap-8">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setQuery('');
                setOnline(null);
              }}
              className={cn(
                'relative shrink-0 pb-2 pt-1 text-[14px] transition-colors',
                tab === t.id && !searching ? 'font-semibold text-neutral-900 dark:text-content' : 'text-neutral-500 dark:text-muted'
              )}
            >
              {t.label}
              {tab === t.id && !searching && (
                <span className="absolute bottom-0 left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8]" />
              )}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 pt-3">
        {searching ? (
          <SearchResults
            localTracks={localTracks}
            playlists={localPlaylists}
            online={online}
            loading={onlineLoading}
            error={onlineError}
            onSearchOnline={runOnlineSearch}
            onPlay={(track, queue) => play(track, queue)}
            onOpenPlaylist={openPlaylist}
            favorites={favorites}
            onToggleFavorite={toggleFavorite}
            isCurrent={isCurrent}
            playing={playing}
            onToggle={toggle}
          />
        ) : tab === 'recommend' ? (
          <div className="space-y-6">
            {/* 音乐特辑 */}
            <section className="relative overflow-hidden rounded-2xl bg-[linear-gradient(125deg,#181c3a_0%,#291c48_60%,#3b1f4f_100%)] p-4 text-white shadow-[0_14px_32px_rgba(36,24,80,0.24)]">
              <WaveArt className="pointer-events-none absolute -right-4 bottom-0 h-full w-[60%] opacity-90" />
              <div className="relative z-10 max-w-[66%]">
                <h2 className="text-[16px] font-bold leading-snug">音乐特辑 · 发现好声音</h2>
                <p className="mt-1 text-[11px] leading-relaxed text-white/75">根据你的状态，推荐适合此时的旋律</p>
                <button
                  type="button"
                  onClick={() => play(RECOMMEND_POOL[0], RECOMMEND_POOL)}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-[linear-gradient(90deg,#8b6bff,#ff6ba8)] px-3.5 py-1.5 text-[11.5px] font-medium text-white shadow-[0_6px_16px_rgba(139,107,255,0.45)] active:scale-95"
                >
                  <PlayIcon className="h-3 w-3" />
                  播放推荐
                </button>
              </div>
            </section>

            {/* 三个全彩渐变快捷入口 */}
            <section className="grid grid-cols-3 gap-2.5">
              {HOME_TILES.map((tile) => (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => openPlaylist(tile.playlistId)}
                  className={cn(
                    'relative h-[74px] overflow-hidden rounded-2xl p-2.5 text-left text-white active:scale-[0.98]',
                    TILE_GRADIENTS[tile.id] ?? TILE_GRADIENTS.mandarin
                  )}
                >
                  <p className="relative z-10 truncate text-[13px] font-semibold leading-tight">{tile.name}</p>
                  <p className="relative z-10 mt-0.5 truncate text-[10px] text-white/80">{tile.hint}</p>
                  <span className="pointer-events-none absolute -bottom-2 -right-2 h-11 w-11 overflow-hidden rounded-full border-2 border-white/25 shadow-md">
                    <CoverArt seed={tile.playlistId} motif={tile.motif} className="h-full w-full" />
                  </span>
                </button>
              ))}
            </section>

            {/* 精选歌单 */}
            <Section
              title="精选歌单"
              action={
                <button type="button" onClick={() => setTab('playlist')} className="flex items-center text-[11px] text-neutral-400">
                  查看更多
                  <ChevronRightIcon className="h-3 w-3" />
                </button>
              }
            >
              <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0">
                {PLAYLISTS.slice(0, 5).map((p) => (
                  <button key={p.id} type="button" onClick={() => openPlaylist(p.id)} className="w-[108px] shrink-0 text-left active:scale-[0.98]">
                    <div className="relative h-[108px] w-[108px] overflow-hidden rounded-2xl shadow-[0_8px_20px_rgba(60,40,110,0.14)]">
                      <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                      <span className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-neutral-900 shadow backdrop-blur">
                        <PlayIcon className="ml-0.5 h-3 w-3" />
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-[12.5px] font-medium">{p.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-[10px] text-neutral-400">
                      <HeadphoneMiniIcon className="h-2.5 w-2.5 shrink-0" />
                      {p.plays}
                    </p>
                  </button>
                ))}
              </div>
            </Section>

            {/* 热门歌曲 */}
            <Section
              title="热门歌曲"
              action={
                <button
                  type="button"
                  onClick={() => {
                    const shuffled = [...TRACKS].sort(() => Math.random() - 0.5);
                    play(shuffled[0], shuffled);
                  }}
                  className="flex items-center gap-1 rounded-full border border-black/5 bg-white px-2.5 py-1 text-[11px] text-neutral-700 shadow-sm dark:border-line dark:bg-surface dark:text-muted"
                >
                  <ShuffleIcon className="h-3 w-3" />
                  随机播放
                </button>
              }
            >
              <ul className="space-y-0.5">
                {TRACKS.slice(0, 8).map((t, i) => (
                  <TrackRow
                    key={`${t.name}-${i}`}
                    index={i + 1}
                    track={t}
                    queue={TRACKS}
                    active={isCurrent(t)}
                    playing={playing}
                    favorite={favorites.includes(favoriteKey(t))}
                    onPlay={() => (isCurrent(t) ? toggle() : play(t, TRACKS))}
                    onToggleFavorite={() => toggleFavorite(t)}
                  />
                ))}
              </ul>
            </Section>
          </div>
        ) : tab === 'playlist' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {PLAYLISTS.map((p) => (
                <button key={p.id} type="button" onClick={() => openPlaylist(p.id)} className="text-left active:scale-[0.98]">
                  <div className="relative aspect-square overflow-hidden rounded-2xl shadow-[0_8px_20px_rgba(60,40,110,0.14)]">
                    <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                    <span className="absolute left-2 top-2 rounded-full bg-black/35 px-2 py-0.5 text-[10px] text-white backdrop-blur">
                      {p.tracks.length} 首
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-[13px] font-medium">{p.name}</p>
                  <p className="truncate text-[10px] text-neutral-400">{p.desc}</p>
                </button>
              ))}
            </div>
          </div>
        ) : tab === 'rank' ? (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2.5">
              {RANK_BOARDS.map((board) => (
                <button
                  key={board.id}
                  type="button"
                  onClick={() => {
                    const tracks = board.trackNames
                      .map((name) => TRACKS.find((t) => t.name === name))
                      .filter((t): t is Track => Boolean(t));
                    if (tracks[0]) play(tracks[0], tracks);
                  }}
                  className="overflow-hidden rounded-2xl bg-white text-left shadow-[0_4px_16px_rgba(60,40,110,0.08)] active:scale-[0.98] dark:bg-surface"
                >
                  <div className="h-16 bg-[linear-gradient(120deg,#b18cff,#ff6ba8)] p-2">
                    <p className="text-[12px] font-semibold text-white">{board.name}</p>
                    <p className="text-[9px] text-white/70">{board.hint}</p>
                  </div>
                  <div className="space-y-0.5 p-2">
                    {board.trackNames.map((name, i) => (
                      <p key={name} className="truncate text-[10px] text-neutral-600 dark:text-muted">
                        <span className="mr-1 font-semibold text-[#8b6bff]">{i + 1}</span>
                        {name}
                      </p>
                    ))}
                  </div>
                </button>
              ))}
            </div>

            <Section title="流行音乐榜">
              <ul className="space-y-0.5">
                {TRACKS.slice(4, 12).map((t, i) => (
                  <TrackRow
                    key={`${t.name}-rank-${i}`}
                    index={i + 1}
                    track={t}
                    queue={TRACKS.slice(4, 12)}
                    active={isCurrent(t)}
                    playing={playing}
                    favorite={favorites.includes(favoriteKey(t))}
                    onPlay={() => (isCurrent(t) ? toggle() : play(t, TRACKS.slice(4, 12)))}
                    onToggleFavorite={() => toggleFavorite(t)}
                  />
                ))}
              </ul>
            </Section>
          </div>
        ) : tab === 'artist' ? (
          <div className="grid grid-cols-3 gap-x-3 gap-y-5 pt-1 sm:grid-cols-5">
            {ARTISTS.map((artist) => (
              <button
                key={artist.name}
                type="button"
                onClick={() => play(artist.tracks[0], artist.tracks)}
                className="flex flex-col items-center gap-1.5 active:scale-95"
              >
                <span className="flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[linear-gradient(140deg,#efe8ff,#ffe3ee)] text-[18px] font-semibold text-[#8b6bff] shadow-[0_6px_18px_rgba(60,40,110,0.12)] dark:bg-surface">
                  {artist.name.slice(0, 1)}
                </span>
                <span className="max-w-full truncate text-[11px] text-neutral-700 dark:text-content">{artist.name}</span>
                <span className="text-[9px] text-neutral-400">{artist.tracks.length} 首</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 no-scrollbar">
              {MUSIC_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    'shrink-0 rounded-full px-3.5 py-1.5 text-[12px] transition-colors',
                    c.id === category
                      ? 'bg-[linear-gradient(90deg,#8b6bff,#ff6ba8)] font-medium text-white shadow-[0_6px_16px_rgba(139,107,255,0.28)]'
                      : 'bg-white text-neutral-600 shadow-sm dark:bg-surface dark:text-muted'
                  )}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {categoryPlaylists.map((p) => (
                <button key={p.id} type="button" onClick={() => openPlaylist(p.id)} className="text-left active:scale-[0.98]">
                  <div className="aspect-square overflow-hidden rounded-2xl shadow-[0_8px_20px_rgba(60,40,110,0.14)]">
                    <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                  </div>
                  <p className="mt-1.5 truncate text-[13px] font-medium">{p.name}</p>
                  <p className="text-[10px] text-neutral-400">{p.tracks.length} 首 · {p.plays}</p>
                </button>
              ))}
            </div>

            {categoryTracks.length > 0 && (
              <Section
                title="本类精选"
                action={
                  <button
                    type="button"
                    onClick={() => categoryTracks[0] && play(categoryTracks[0], categoryTracks)}
                    className="text-[11px] text-neutral-400"
                  >
                    播放全部
                  </button>
                }
              >
                <ul className="space-y-0.5">
                  {categoryTracks.map((t, i) => (
                    <TrackRow
                      key={`${t.name}-${i}`}
                      index={i + 1}
                      track={t}
                      queue={categoryTracks}
                      active={isCurrent(t)}
                      playing={playing}
                      favorite={favorites.includes(favoriteKey(t))}
                      onPlay={() => (isCurrent(t) ? toggle() : play(t, categoryTracks))}
                      onToggleFavorite={() => toggleFavorite(t)}
                    />
                  ))}
                </ul>
              </Section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex items-center justify-between">
        <h2 className="text-[16px] font-bold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function TrackRow({
  index,
  track,
  active,
  playing,
  favorite,
  onPlay,
  onToggleFavorite,
}: {
  index: number;
  track: Track;
  queue: Track[];
  active: boolean;
  playing: boolean;
  favorite: boolean;
  onPlay: () => void;
  onToggleFavorite: () => void;
}) {
  return (
    <li className={cn('flex items-center gap-3 rounded-xl px-1.5 py-2', active && 'bg-[#8b6bff]/8')}>
      <button type="button" onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className={cn('w-5 shrink-0 text-center text-[12px] tabular-nums', active ? 'font-semibold text-[#8b6bff]' : 'text-neutral-400')}>
          {active && playing ? '♪' : String(index).padStart(2, '0')}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[14px] font-medium', active ? 'text-[#7c5cff]' : 'text-neutral-900 dark:text-content')}>
            {track.name}
          </span>
          <span className="block truncate text-[11px] text-neutral-400">{track.artist}</span>
        </span>
      </button>
      <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">{formatDuration(track.duration)}</span>
      <button
        type="button"
        aria-label={favorite ? '取消收藏' : '收藏'}
        onClick={onToggleFavorite}
        className={cn(
          'shrink-0 rounded-full p-1 transition-colors',
          favorite ? 'text-[#ff5f8f]' : 'text-neutral-300 hover:text-neutral-500 dark:text-white/25'
        )}
      >
        {favorite ? <HeartIcon className="h-4 w-4" filled /> : <MoreIcon className="h-4 w-4" />}
      </button>
    </li>
  );
}

function SearchResults({
  localTracks,
  playlists,
  online,
  loading,
  error,
  onSearchOnline,
  onPlay,
  onOpenPlaylist,
  favorites,
  onToggleFavorite,
  isCurrent,
  playing,
  onToggle,
}: {
  localTracks: Track[];
  playlists: typeof PLAYLISTS;
  online: Track[] | null;
  loading: boolean;
  error: string;
  onSearchOnline: () => void;
  onPlay: (track: Track, queue?: Track[]) => void;
  onOpenPlaylist: (id: string) => void;
  favorites: string[];
  onToggleFavorite: (track: Track) => void;
  isCurrent: (track: Track) => boolean;
  playing: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="space-y-5">
      {localTracks.length > 0 && (
        <Section title="曲库匹配">
          <ul className="space-y-0.5">
            {localTracks.map((t, i) => (
              <TrackRow
                key={`${t.name}-${i}`}
                index={i + 1}
                track={t}
                queue={localTracks}
                active={isCurrent(t)}
                playing={playing}
                favorite={favorites.includes(favoriteKey(t))}
                onPlay={() => (isCurrent(t) ? onToggle() : onPlay(t, localTracks))}
                onToggleFavorite={() => onToggleFavorite(t)}
              />
            ))}
          </ul>
        </Section>
      )}

      {playlists.length > 0 && (
        <Section title="相关歌单">
          <div className="grid grid-cols-2 gap-3">
            {playlists.map((p) => (
              <button key={p.id} type="button" onClick={() => onOpenPlaylist(p.id)} className="text-left active:scale-[0.98]">
                <div className="aspect-square overflow-hidden rounded-2xl">
                  <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                </div>
                <p className="mt-1.5 truncate text-[13px] font-medium">{p.name}</p>
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section
        title="全网搜索"
        action={
          <button type="button" onClick={onSearchOnline} className="rounded-full bg-[#8b6bff] px-3 py-1 text-[11px] text-white">
            搜索在线音源
          </button>
        }
      >
        {loading ? (
          <p className="py-6 text-center text-[12px] text-neutral-400">正在搜索…</p>
        ) : online && online.length > 0 ? (
          <ul className="space-y-0.5">
            {online.map((t, i) => (
              <li key={`${trackKey(t)}-${i}`} className={cn('flex items-center gap-2.5 rounded-xl px-1.5 py-1.5', isCurrent(t) && 'bg-[#8b6bff]/10')}>
                <button type="button" onClick={() => onPlay(t, online)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                  <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                    {t.cover ? (
                      <SmartImage url={t.cover} mode="direct" alt={t.name} className="h-full w-full object-cover" />
                    ) : (
                      <CoverArt seed={t.album || t.name} className="h-full w-full" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">{t.name}</span>
                    <span className="block truncate text-[11px] text-neutral-400">{t.artist}</span>
                  </span>
                  {t.preview && (
                    <span className="shrink-0 rounded-full bg-[#8b6bff]/12 px-1.5 py-[1px] text-[9px] text-[#7c5cff]">试听</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : online && online.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-neutral-400">{error || '没有找到相关歌曲'}</p>
        ) : (
          <p className="py-4 text-center text-[12px] text-neutral-400">点击「搜索在线音源」，从网易云 / iTunes 试听里找这首歌</p>
        )}
      </Section>
    </div>
  );
}

function HeadphoneMiniIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" d="M4 13a8 8 0 0 1 16 0" />
      <rect x="3" y="13" width="3.5" height="6" rx="1.5" />
      <rect x="17.5" y="13" width="3.5" height="6" rx="1.5" />
    </svg>
  );
}

/** 特辑卡右侧的声波装饰线 */
function WaveArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 160" fill="none" aria-hidden>
      <defs>
        <linearGradient id="music-hero-wave" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8b6bff" stopOpacity="0" />
          <stop offset="40%" stopColor="#b18cff" />
          <stop offset="100%" stopColor="#ff6ba8" />
        </linearGradient>
      </defs>
      {Array.from({ length: 9 }).map((_, i) => (
        <path
          key={i}
          d={`M0 ${80 + i * 3} C 46 ${40 + i * 6}, 78 ${130 - i * 4}, 120 ${78 + i * 2} S 176 ${26 + i * 5}, 200 ${64 + i}`}
          stroke="url(#music-hero-wave)"
          strokeWidth={1.4}
          opacity={0.85 - i * 0.07}
        />
      ))}
    </svg>
  );
}
