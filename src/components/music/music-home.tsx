'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Header } from '@/components/header';
import { cn } from '@/lib/utils';
import {
  AI_TRACKS,
  ALBUMS,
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
import { MAX_USER_PLAYLISTS, useUserPlaylists } from '@/lib/music/user-playlists';
import { favoriteKey, formatDuration, trackKey, type Track } from '@/lib/music/types';
import { CoverArt } from './cover-art';
import { coverSrc, playlistCover } from '@/lib/music/cover';
import { TrackActionSheet } from './track-action-sheet';
import { useTrackDownload } from './use-track-download';
import { SmartImage } from '@/components/smart-image';
import {
  ChevronRightIcon,
  DownloadIcon,
  HeartIcon,
  PauseIcon,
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

const SCOPES = [
  { id: 'all', label: '全部' },
  { id: 'track', label: '歌曲' },
  { id: 'artist', label: '歌手' },
  { id: 'playlist', label: '歌单' },
] as const;

type ScopeId = (typeof SCOPES)[number]['id'];

const ARTIST_GROUPS = [
  { id: 'all', label: '全部' },
  { id: 'male', label: '华语男声' },
  { id: 'female', label: '华语女声' },
  { id: 'band', label: '乐队组合' },
] as const;

type ArtistGroupId = (typeof ARTIST_GROUPS)[number]['id'];

const MALE_ARTISTS = new Set([
  '周杰伦', '陈奕迅', '林俊杰', '朴树', '赵雷', '颜人中', '薛之谦', '毛不易',
  '卢冠廷', '柳爽', '许嵩', '李荣浩', '周深', '汪苏泷', '林宥嘉', '周兴哲',
  '陶喆', '王力宏', '张杰', '李克勤', '张国荣', '谭咏麟', '陈百强', '任贤齐',
  '张信哲', '周传雄', '胡夏', '久石让', '米津玄师',
]);
const FEMALE_ARTISTS = new Set([
  '买辣椒也用券', '刘若英', 'G.E.M. 邓紫棋', '王菲', '莫文蔚', '张靓颖', '一支榴莲',
  '杨丞琳', '孙燕姿', '梁静茹', '田馥甄', '郁可唯', '蔡健雅', '张惠妹', '陈粒',
]);
const BAND_ARTISTS = new Set([
  'Beyond', '逃跑计划', '五月天', '房东的猫', '告五人', '棱镜', '新裤子', '痛仰', '凤凰传奇',
]);

const HOT_KEYWORDS = ['起风了', '晴天', '孤勇者', '周杰伦', '陈奕迅', '深夜', '影视原声'];
const HISTORY_KEY = 'libretv-music-search-history';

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
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeId>('all');
  const [focused, setFocused] = useState(false);
  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [category, setCategory] = useState(MUSIC_CATEGORIES[0].id);
  const [artistGroup, setArtistGroup] = useState<ArtistGroupId>('all');
  const [scrolled, setScrolled] = useState(false);
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [newPlError, setNewPlError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 72);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const play = useMusicPlayer((s) => s.play);
  const openPlaylist = useMusicPlayer((s) => s.openPlaylist);
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const toggle = useMusicPlayer((s) => s.toggle);
  const favorites = useMusicPlayer((s) => s.favorites);
  const toggleFavorite = useMusicPlayer((s) => s.toggleFavorite);
  const myPlaylists = useUserPlaylists((s) => s.playlists);
  const createPlaylist = useUserPlaylists((s) => s.create);

  const q = query.trim();
  const searching = q.length > 0;
  const showFullSearch = !scrolled || searchExpanded || searching || focused;

  // 搜索历史：本地保存最近 8 条，供聚焦搜索框时快速回填
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) setHistory(parsed.filter((x): x is string => typeof x === 'string').slice(0, 8));
      }
    } catch {
      /* 忽略本地存储异常 */
    }
  }, []);

  const commitSearch = (term: string) => {
    const value = term.trim();
    if (!value) return;
    setHistory((prev) => {
      const next = [value, ...prev.filter((x) => x !== value)].slice(0, 8);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        /* 忽略写入失败 */
      }
      return next;
    });
  };

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      /* noop */
    }
  };

  // 本地曲库匹配：歌名 / 歌手 / 专辑 / 歌单名与标签
  const localTracks = useMemo(() => {
    if (!q) return [];
    const kw = q.toLowerCase();
    return TRACKS.filter(
      (t) =>
        t.name.toLowerCase().includes(kw) ||
        t.artist.toLowerCase().includes(kw) ||
        (t.album || '').toLowerCase().includes(kw)
    ).slice(0, 20);
  }, [q]);

  const localPlaylists = useMemo(() => {
    if (!q) return [];
    const kw = q.toLowerCase();
    return PLAYLISTS.filter(
      (p) =>
        p.name.toLowerCase().includes(kw) ||
        (p.desc || '').toLowerCase().includes(kw) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(kw))
    );
  }, [q]);

  // 在线音源：输入停顿 380ms 后自动搜索（不再需要手动点按钮），并随输入变化取消上一次请求
  useEffect(() => {
    if (!q) {
      setRemoteTracks([]);
      setRemoteError('');
      setRemoteLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setRemoteLoading(true);
      setRemoteError('');
      try {
        const res = await fetch(
          `/api/music?type=search&source=netease&name=${encodeURIComponent(q)}&count=24`,
          { signal: controller.signal }
        );
        const data = (await res.json()) as { ok?: boolean; list?: Track[]; error?: string };
        if (!res.ok || !data?.ok) {
          setRemoteTracks([]);
          setRemoteError(data?.error || '在线搜索暂时不可用');
        } else {
          setRemoteTracks(data.list ?? []);
        }
      } catch {
        if (!controller.signal.aborted) {
          setRemoteTracks([]);
          setRemoteError('搜索失败，请检查网络后重试');
        }
      } finally {
        if (!controller.signal.aborted) setRemoteLoading(false);
      }
    }, 380);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [q]);

  // 在线结果：去掉和本地重复的曲目，最多 15 首（iTunes 试听长尾太散）
  const onlineTracks = useMemo(() => {
    const seen = new Set(localTracks.map((t) => `${t.name}__${t.artist}`.toLowerCase()));
    const kw = q.toLowerCase();
    // 拉丁文关键词做一次相关性过滤：iTunes 会把 "zzzzqq" 拆成长尾噪声；
    // 中文关键词不过滤，因为英文音源会把歌手/歌名转写成拼音或英文。
    const hasCjk = /[\u4e00-\u9fa5]/.test(q);
    return remoteTracks
      .filter((t) => {
        const key = `${t.name}__${t.artist}`.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        if (hasCjk) return true;
        return `${t.name} ${t.artist} ${t.album || ''}`.toLowerCase().includes(kw);
      })
      .slice(0, 15);
  }, [localTracks, remoteTracks, q]);

  const mergedTracks = useMemo(() => [...localTracks, ...onlineTracks], [localTracks, onlineTracks]);

  // 歌手只从本地命中聚合：在线音源的英文艺人名会聚出一堆无关结果
  const resultArtists = useMemo(() => {
    if (!searching || localTracks.length === 0) return [];
    const map = new Map<string, Track[]>();
    for (const t of localTracks) {
      const name = t.artist || '未知歌手';
      const list = map.get(name);
      if (list) list.push(t);
      else map.set(name, [t]);
    }
    return Array.from(map, ([name, tracks]) => ({ name, tracks })).slice(0, 12);
  }, [localTracks, searching]);

  const resultPlaylists = localPlaylists;

  const resetToTab = (id: TabId) => {
    setTab(id);
    setQuery('');
    setScope('all');
    setRemoteTracks([]);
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
    <div className="min-h-screen bg-[linear-gradient(180deg,#fdf4ec_0%,#fbf5fa_24%,#f9f7fd_56%,#ffffff_100%)] pb-52 text-neutral-900 [overflow-anchor:none] dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} />

      {/* 顶部：标题 + 常驻搜索框 + 分区 Tab / 搜索结果范围 */}
      <header className="sticky top-0 z-30 bg-[#fdf5ef]/85 px-4 pb-1 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl sm:static sm:pt-5 dark:bg-[#0b101a]/85">
        <div className="mx-auto w-full max-w-3xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h1 className="text-[22px] font-bold tracking-tight">听歌</h1>
              <svg className="h-5 w-6 shrink-0" viewBox="0 0 24 20" fill="none" aria-hidden>
                <defs>
                  <linearGradient id="music-title-wave" x1="0" y1="0" x2="24" y2="0" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#8b6bff" />
                    <stop offset="100%" stopColor="#ff6ba8" />
                  </linearGradient>
                </defs>
                <rect x="1" y="7" width="2.6" height="6" rx="1.3" fill="url(#music-title-wave)" />
                <rect x="6" y="3" width="2.6" height="14" rx="1.3" fill="url(#music-title-wave)" />
                <rect x="11" y="1" width="2.6" height="18" rx="1.3" fill="url(#music-title-wave)" />
                <rect x="16" y="5" width="2.6" height="10" rx="1.3" fill="url(#music-title-wave)" />
                <rect x="21" y="8" width="2.6" height="4" rx="1.3" fill="url(#music-title-wave)" />
              </svg>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="展开搜索"
                onClick={() => {
                  setSearchExpanded(true);
                  requestAnimationFrame(() => searchRef.current?.focus());
                }}
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black/5 bg-white/90 text-neutral-600 shadow-[0_2px_10px_rgba(60,40,110,0.08)] transition-all duration-300 ease-out active:scale-95 dark:border-line dark:bg-surface dark:text-content',
                  showFullSearch ? 'pointer-events-none scale-75 opacity-0' : 'scale-100 opacity-100'
                )}
              >
                <SearchIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className={cn(
              'origin-top transition-all duration-200 ease-out',
              showFullSearch ? 'mt-4 max-h-12 opacity-100' : 'pointer-events-none mt-0 max-h-0 overflow-hidden opacity-0'
            )}
          >
            <form
              className="relative flex h-10 w-full items-center gap-2 rounded-full border border-black/5 bg-white pl-3.5 pr-2.5 shadow-[0_2px_12px_rgba(60,40,110,0.06)] dark:border-line dark:bg-surface"
              onSubmit={(e) => {
                e.preventDefault();
                commitSearch(q);
                searchRef.current?.blur();
              }}
            >
              <SearchIcon className="h-4 w-4 shrink-0 text-neutral-400" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => {
                  setFocused(false);
                }}
                placeholder="搜索歌曲、歌手、歌单..."
                aria-label="搜索歌曲、歌手、歌单"
                enterKeyHint="search"
                className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-neutral-900 outline-none placeholder:text-neutral-400 [&::-webkit-search-cancel-button]:appearance-none dark:text-content"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/[0.07] text-neutral-500 dark:bg-white/10 dark:text-white/70"
                >
                  <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
                    <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              )}
            </form>
          </div>

          {searching ? (
            <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 no-scrollbar">
              {SCOPES.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setScope(sc.id)}
                  className={cn(
                    'shrink-0 rounded-full px-3 py-1 text-[12px] transition-colors',
                    scope === sc.id
                      ? 'border border-[#d8ccff] bg-[#efeaff] font-medium text-[#7c3aed] dark:border-[#8b6bff]/40 dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]'
                      : 'border border-black/5 bg-white/90 text-neutral-600 dark:border-line dark:bg-surface dark:text-muted'
                  )}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-6 overflow-x-auto no-scrollbar sm:gap-8">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => resetToTab(t.id)}
                  className={cn(
                    'relative shrink-0 pb-2 pt-1 text-[14px] transition-colors',
                    tab === t.id ? 'font-semibold text-neutral-900 dark:text-content' : 'text-neutral-500 dark:text-muted'
                  )}
                >
                  {t.label}
                  {tab === t.id && (
                    <span className="absolute bottom-0 left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8]" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 pt-3">
        {focused && !searching ? (
          <SuggestPanel
            history={history}
            onClearHistory={clearHistory}
            onPick={(term) => {
              setQuery(term);
              commitSearch(term);
            }}
          />
        ) : searching ? (
          <SearchResults
            query={q}
            scope={scope}
            tracks={mergedTracks}
            localCount={localTracks.length}
            artists={resultArtists}
            playlists={resultPlaylists}
            searchingRemote={remoteLoading}
            remoteError={remoteError}
            onPlay={(track, queue) => {
              commitSearch(q);
              play(track, queue);
            }}
            onPlayArtist={(tracks) => {
              if (tracks[0]) play(tracks[0], tracks);
            }}
            onOpenPlaylist={(id) => {
              commitSearch(q);
              openPlaylist(id);
            }}
            onPickTerm={(term) => setQuery(term)}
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
              <div className="relative z-10 max-w-[68%]">
                <span className="mb-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10.5px] font-medium text-white/90 backdrop-blur">
                  <span className="text-[#c4b5fd]">✦</span>
                  今日特别推荐
                </span>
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
                    {playlistById(tile.playlistId) ? (
                      <SmartImage url={playlistCover(playlistById(tile.playlistId))} mode="direct" alt={tile.name} className="h-full w-full object-cover" />
                    ) : (
                      <CoverArt seed={tile.playlistId} motif={tile.motif} className="h-full w-full" />
                    )}
                  </span>
                </button>
              ))}
            </section>

            {/* AI 音乐 */}
            <Section
              title="AI 音乐"
              action={
                <button
                  type="button"
                  onClick={() => AI_TRACKS[0] && play(AI_TRACKS[0], AI_TRACKS)}
                  className="flex items-center gap-1 text-[11px] text-neutral-400"
                >
                  <PlayIcon className="h-3 w-3" />
                  播放全部
                  <ChevronRightIcon className="h-3 w-3" />
                </button>
              }
            >
              <button
                type="button"
                onClick={() => openPlaylist('ai-hits')}
                className="mb-3 flex w-full items-center gap-3 rounded-2xl bg-[linear-gradient(120deg,#1b1740_0%,#33205c_55%,#4a2350_100%)] p-3 text-left text-white shadow-[0_10px_26px_rgba(48,30,90,0.28)] active:scale-[0.99]"
              >
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[15px] font-black tracking-tight text-[#c4b5fd]">
                  AI
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">AI 热歌 · 2026</span>
                  <span className="mt-0.5 block truncate text-[11px] text-white/70">
                    网易云等平台年度 AI 歌曲精选 · {AI_TRACKS.length} 首
                  </span>
                </span>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/90 text-neutral-900">
                  <PlayIcon className="ml-0.5 h-3.5 w-3.5" />
                </span>
              </button>
              <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0">
                {AI_TRACKS.map((t) => (
                  <button
                    key={t.id || t.name}
                    type="button"
                    onClick={() => play(t, AI_TRACKS)}
                    className="w-[108px] shrink-0 text-left active:scale-[0.98]"
                  >
                    <div className="relative h-[108px] w-[108px] overflow-hidden rounded-2xl shadow-[0_8px_20px_rgba(60,40,110,0.14)]">
                      {coverSrc(t) ? (
                        <SmartImage url={coverSrc(t)} mode="direct" alt={t.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={t.id || t.name} motif="nebula" className="h-full w-full" />
                      )}
                      <span className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide text-white backdrop-blur-sm">
                        AI
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-[12.5px] font-medium">{t.name}</p>
                    <p className="mt-0.5 truncate text-[10px] text-neutral-400">{t.artist}</p>
                  </button>
                ))}
              </div>
            </Section>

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
                      {playlistCover(p) ? (
                        <SmartImage url={playlistCover(p)} mode="direct" alt={p.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                      )}
                      <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                        <HeadphoneMiniIcon className="h-2.5 w-2.5 shrink-0" />
                        {p.plays}
                      </span>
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
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = [...TRACKS].sort(() => Math.random() - 0.5);
                      play(shuffled[0], shuffled);
                    }}
                    className="flex items-center gap-1 rounded-full border border-black/5 bg-white px-2.5 py-1 text-[11px] text-neutral-700 shadow-sm active:scale-95 dark:border-line dark:bg-surface dark:text-muted"
                  >
                    <ShuffleIcon className="h-3 w-3" />
                    随机播放
                  </button>
                  <button
                    type="button"
                    onClick={() => TRACKS[0] && play(TRACKS[0], TRACKS)}
                    className="flex items-center gap-1 rounded-full border border-black/5 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-800 shadow-sm active:scale-95 dark:border-line dark:bg-surface dark:text-content"
                  >
                    <PlayIcon className="h-3 w-3" />
                    播放全部
                  </button>
                </div>
              }
            >
              <ul className="space-y-0.5">
                {TRACKS.slice(0, 20).map((t, i) => (
                  <TrackRow
                    key={`${t.name}-${i}`}
                    index={i + 1}
                    track={t}
                    queue={TRACKS}
                    showCover
                    goldFirst
                    active={isCurrent(t)}
                    playing={playing}
                    favorite={favorites.includes(favoriteKey(t))}
                    onPlay={() => (isCurrent(t) ? toggle() : play(t, TRACKS))}
                    onToggleFavorite={() => toggleFavorite(t)}
                    onMore={() => setActionTrack(t)}
                  />
                ))}
              </ul>
            </Section>
          </div>
        ) : tab === 'playlist' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-bold tracking-tight">我创建的歌单</h2>
              <button
                type="button"
                onClick={() => {
                  setNewPlName('');
                  setNewPlDesc('');
                  setNewPlError(
                    myPlaylists.length >= MAX_USER_PLAYLISTS
                      ? `最多创建 ${MAX_USER_PLAYLISTS} 个歌单，请先删除一个`
                      : ''
                  );
                  setCreateOpen(true);
                }}
                className="flex items-center gap-1 rounded-full border border-black/8 bg-white px-3 py-1 text-[11.5px] font-medium text-neutral-700 shadow-sm active:scale-95 dark:border-line dark:bg-surface dark:text-content"
              >
                <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden>
                  <path strokeLinecap="round" d="M12 5v14M5 12h14" />
                </svg>
                新建
              </button>
            </div>

            {myPlaylists.length > 0 && (
              <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0">
                {myPlaylists.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => openPlaylist(p.id)}
                    className="w-[108px] shrink-0 text-left active:scale-[0.98]"
                  >
                    <div className="relative h-[108px] w-[108px] overflow-hidden rounded-2xl shadow-[0_8px_20px_rgba(60,40,110,0.14)]">
                      {playlistCover(p) ? (
                        <SmartImage
                          url={playlistCover(p)}
                          mode="direct"
                          alt={p.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <CoverArt
                          seed={p.tracks[0] ? p.tracks[0].album || p.tracks[0].name : p.id}
                          motif={p.tracks[0] ? undefined : p.motif}
                          className="h-full w-full"
                        />
                      )}
                      <span className="absolute left-2 top-2 rounded-full bg-black/40 px-2 py-0.5 text-[10px] text-white backdrop-blur">
                        {p.tracks.length} 首
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-[12.5px] font-semibold">{p.name}</p>
                    <p className="mt-0.5 truncate text-[10.5px] text-neutral-400">
                      {p.desc || `${p.tracks.length} 首 · 我创建`}
                    </p>
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              {PLAYLISTS.map((p) => (
                <button key={p.id} type="button" onClick={() => openPlaylist(p.id)} className="text-left active:scale-[0.98]">
                  <div className="relative aspect-square overflow-hidden rounded-2xl shadow-[0_8px_20px_rgba(60,40,110,0.14)]">
                    {playlistCover(p) ? (
                      <SmartImage url={playlistCover(p)} mode="direct" alt={p.name} className="h-full w-full object-cover" />
                    ) : (
                      <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                    )}
                    <span className="absolute left-2 top-2 rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                      {p.tracks.length} 首
                    </span>
                  </div>
                  <p className="mt-2 truncate text-[13.5px] font-semibold">{p.name}</p>
                  <p className="mt-0.5 truncate text-[11px] text-neutral-400">{p.desc}</p>
                </button>
              ))}
            </div>

            {/* 专辑：曲库里同名专辑聚合，凑两首以上才成一张 */}
            {ALBUMS.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="flex items-baseline justify-between">
                  <p className="text-[13.5px] font-semibold text-neutral-900 dark:text-content">专辑</p>
                  <span className="text-[11px] text-neutral-400">{ALBUMS.length} 张</span>
                </div>
                <div className="grid grid-cols-3 gap-x-3 gap-y-4">
                  {ALBUMS.slice(0, 15).map((album) => (
                    <button
                      key={album.key}
                      type="button"
                      onClick={() => {
                        if (album.tracks[0]) play(album.tracks[0], album.tracks);
                      }}
                      className="text-left active:scale-[0.98]"
                    >
                      <div className="relative aspect-square overflow-hidden rounded-xl shadow-[0_6px_16px_rgba(60,40,110,0.12)]">
                        {coverSrc(album.tracks[0]) ? (
                          <SmartImage url={coverSrc(album.tracks[0])} mode="direct" alt={album.name} className="h-full w-full object-cover" />
                        ) : (
                          <CoverArt seed={album.name} className="h-full w-full" />
                        )}
                      </div>
                      <p className="mt-1.5 truncate text-[12.5px] font-semibold">{album.name}</p>
                      <p className="mt-0.5 truncate text-[10.5px] text-neutral-400">
                        {album.artist} · {album.tracks.length} 首
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : tab === 'rank' ? (
          <div className="space-y-6">
            {/* 顶部榜单卡：热歌榜 / 新歌榜 / 飙升榜 / AI 热播榜 */}
            <div className={cn('grid gap-2.5 pt-1', RANK_BOARDS.length > 3 ? 'grid-cols-2' : 'grid-cols-3')}>
              {RANK_BOARDS.map((board, boardIdx) => {
                const boardTracks = board.trackNames
                  .map((name) => TRACKS.find((t) => t.name === name))
                  .filter((t): t is Track => Boolean(t));

                const headerGradient =
                  board.id === 'hot'
                    ? 'bg-[linear-gradient(135deg,#9b8aff_0%,#f573a8_100%)]'
                    : board.id === 'new'
                      ? 'bg-[linear-gradient(135deg,#9f6bff_0%,#4ea8f8_100%)]'
                      : board.id === 'ai'
                        ? 'bg-[linear-gradient(135deg,#5b5cf6_0%,#a855f7_100%)]'
                        : 'bg-[linear-gradient(135deg,#ff8787_0%,#f45d9b_100%)]';

                const playColor =
                  board.id === 'hot'
                    ? 'text-[#f45d9b]'
                    : board.id === 'new'
                      ? 'text-[#4ea8f8]'
                      : board.id === 'ai'
                        ? 'text-[#7c5cff]'
                        : 'text-[#ff7597]';

                const numColors =
                  board.id === 'hot'
                    ? ['text-[#f43f5e]', 'text-[#ec4899]', 'text-[#f59e0b]']
                    : board.id === 'new' || board.id === 'ai'
                      ? ['text-[#6366f1]', 'text-[#8b5cf6]', 'text-[#f59e0b]']
                      : ['text-[#ef4444]', 'text-[#f43f5e]', 'text-[#f59e0b]'];

                return (
                  <div
                    key={board.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openPlaylist(board.playlistId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openPlaylist(board.playlistId);
                      }
                    }}
                    className="group relative flex min-w-0 cursor-pointer flex-col overflow-visible rounded-2xl border border-black/[0.04] bg-white text-left shadow-[0_6px_18px_rgba(60,40,110,0.08)] transition-transform active:scale-[0.98] dark:border-line dark:bg-surface dark:shadow-none"
                  >
                    {/* 热歌榜右上角火焰角标 */}
                    {boardIdx === 0 && (
                      <span className="pointer-events-none absolute -right-1.5 -top-2.5 z-20 drop-shadow-[0_4px_8px_rgba(249,115,22,0.45)]" aria-hidden>
                        <svg className="h-7 w-7" viewBox="0 0 32 32" fill="none">
                          <path
                            d="M17.5 3c.5 4.2-2.2 6.8-4.5 9.2-2 2.1-3.5 4.4-3.5 7.3A8.5 8.5 0 0 0 18 28a8.5 8.5 0 0 0 8.5-8.5c0-4.6-2.9-8.3-5.8-10.7-.4 2-1.5 3.1-2.7 3.6.9-2.8.8-6.4-.5-9.4Z"
                            fill="url(#hot-flame-grad)"
                          />
                          <path
                            d="M17.2 15.5c-.2 2-1.5 3.2-2.6 4.4-.9 1-1.6 2-1.6 3.3a4 4 0 0 0 8 0c0-2.4-1.8-4.8-3.8-7.7Z"
                            fill="#fde047"
                          />
                          <defs>
                            <linearGradient id="hot-flame-grad" x1="16" y1="3" x2="18" y2="28" gradientUnits="userSpaceOnUse">
                              <stop stopColor="#fb923c" />
                              <stop offset="1" stopColor="#ef4444" />
                            </linearGradient>
                          </defs>
                        </svg>
                      </span>
                    )}

                    {/* 顶部渐变头：三张卡统一高度与底部元素对齐 */}
                    <div className={cn('relative flex h-[86px] flex-col justify-between overflow-hidden rounded-t-2xl p-2.5', headerGradient)}>
                      <div className="relative z-10 min-w-0">
                        <p className="truncate text-[13px] font-bold leading-tight text-white">{board.name}</p>
                        <p className="mt-0.5 truncate text-[10px] text-white/80">{board.hint}</p>
                      </div>

                      {/* 右侧装饰图形（统一贴右下对齐） */}
                      {board.id === 'hot' ? (
                        <svg className="pointer-events-none absolute -bottom-1 right-1 h-14 w-14 text-white/25" viewBox="0 0 48 48" fill="currentColor" aria-hidden>
                          <path d="M26 6c.6 5.5-3 9-6 12-2.7 2.8-4.5 5.8-4.5 9.5a11.5 11.5 0 0 0 23 0c0-6.2-3.8-11-7.6-14.2-.6 2.6-2 4-3.6 4.7 1.2-3.7 1.1-8.4-1.3-12Z" />
                        </svg>
                      ) : board.id === 'new' ? (
                        <svg className="pointer-events-none absolute -bottom-1 right-1 h-12 w-14 text-white/25" viewBox="0 0 56 44" fill="currentColor" aria-hidden>
                          <rect x="4" y="16" width="4" height="12" rx="2" />
                          <rect x="12" y="10" width="4" height="24" rx="2" />
                          <rect x="20" y="4" width="4" height="36" rx="2" />
                          <rect x="28" y="12" width="4" height="20" rx="2" />
                          <rect x="36" y="7" width="4" height="30" rx="2" />
                          <rect x="44" y="14" width="4" height="16" rx="2" />
                        </svg>
                      ) : (
                        <svg className="pointer-events-none absolute -bottom-1 right-1 h-12 w-14 text-white/25" viewBox="0 0 56 44" fill="none" stroke="currentColor" strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                          <path d="M6 34 21 21l10 7L49 10" />
                          <path d="M38 10h11v11" />
                        </svg>
                      )}

                      {/* 底部一行：左下角叠层小封面 + 右下角播放按钮 */}
                      <div className="relative z-10 flex items-center justify-between">
                        <div className="flex items-center -space-x-1.5">
                          {boardTracks.slice(0, 3).map((bt) => (
                            <span
                              key={bt.name}
                              className="h-5 w-5 overflow-hidden rounded border border-white/70 bg-[#1a1230] shadow-sm"
                            >
                              {coverSrc(bt) ? (
                                <SmartImage url={coverSrc(bt)} mode="direct" alt={bt.name} className="h-full w-full object-cover" />
                              ) : (
                                <CoverArt seed={bt.album || bt.name} className="h-full w-full" />
                              )}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          aria-label={`播放 ${board.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (boardTracks[0]) play(boardTracks[0], boardTracks);
                          }}
                          className={cn(
                            'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/95 shadow-sm active:scale-90',
                            playColor
                          )}
                        >
                          <PlayIcon className="ml-0.5 h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {/* 底部前三曲目预览 */}
                    <div className="space-y-1 p-2">
                      {boardTracks.slice(0, 3).map((bt, idx) => (
                        <p key={bt.name} className="truncate text-[10.5px] leading-snug text-neutral-700 dark:text-content">
                          <span className={cn('mr-1 font-bold tabular-nums', numColors[idx] ?? 'text-[#8b6bff]')}>
                            {idx + 1}
                          </span>
                          <span className="font-medium">{bt.name}</span>
                          <span className="text-neutral-400"> · {bt.artist}</span>
                        </p>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 流行音乐榜 */}
            <section>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[18px] font-bold tracking-tight text-neutral-900 dark:text-content">流行音乐榜</h2>
                  <p className="mt-0.5 text-[11px] text-neutral-400">
                    今日更新 · {TRACKS.slice(0, 100).length}首
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const list = TRACKS.slice(0, 100);
                    if (list[0]) play(list[0], list);
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-full border border-black/8 bg-white px-3.5 py-1.5 text-[12px] font-medium text-neutral-800 shadow-[0_2px_8px_rgba(40,30,80,0.06)] active:scale-95 dark:border-line dark:bg-surface dark:text-content"
                >
                  <PlayIcon className="h-3 w-3" />
                  播放全部
                </button>
              </div>

              <ul className="space-y-2">
                {TRACKS.slice(0, 100).map((t, i) => {
                  const rankQueue = TRACKS.slice(0, 100);
                  const trend = i === 0 || i === 3 ? 'up' : 'flat';
                  return (
                    <RankTrackRow
                      key={`${t.name}-rank-${i}`}
                      index={i + 1}
                      trend={trend}
                      track={t}
                      active={isCurrent(t)}
                      playing={playing}
                      favorite={favorites.includes(favoriteKey(t))}
                      onPlay={() => (isCurrent(t) ? toggle() : play(t, rankQueue))}
                      onToggleFavorite={() => toggleFavorite(t)}
                      onMore={() => setActionTrack(t)}
                    />
                  );
                })}
              </ul>
            </section>
          </div>
        ) : tab === 'artist' ? (
          <div className="space-y-4">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 no-scrollbar">
              {ARTIST_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setArtistGroup(g.id)}
                  className={cn(
                    'shrink-0 rounded-full px-3.5 py-1.5 text-[12px] transition-colors',
                    g.id === artistGroup
                      ? 'bg-[linear-gradient(90deg,#8b6bff,#ec4899)] font-medium text-white shadow-[0_6px_16px_rgba(139,107,255,0.28)]'
                      : 'border border-black/5 bg-white text-neutral-600 shadow-sm dark:border-line dark:bg-surface dark:text-muted'
                  )}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-x-3 gap-y-5 pt-1 sm:grid-cols-4">
              {ARTISTS.filter((artist) => {
                if (artistGroup === 'male') return MALE_ARTISTS.has(artist.name);
                if (artistGroup === 'female') return FEMALE_ARTISTS.has(artist.name);
                if (artistGroup === 'band') return BAND_ARTISTS.has(artist.name);
                return true;
              }).map((artist) => (
                <button
                  key={artist.name}
                  type="button"
                  onClick={() => play(artist.tracks[0], artist.tracks)}
                  className="flex flex-col items-center gap-1.5 active:scale-95"
                >
                  <span className="rounded-full bg-[linear-gradient(135deg,#c4b5fd,#f9a8d4)] p-[2.5px] shadow-[0_6px_18px_rgba(60,40,110,0.12)]">
                    <span className="flex h-[74px] w-[74px] items-center justify-center overflow-hidden rounded-full bg-[linear-gradient(140deg,#efe8ff,#ffe3ee)] text-[22px] font-bold text-[#8b6bff] dark:bg-[#141c29]">
                      {coverSrc(artist.tracks[0]) ? (
                        <SmartImage
                          url={coverSrc(artist.tracks[0])}
                          mode="direct"
                          alt={artist.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        artist.name.slice(0, 1)
                      )}
                    </span>
                  </span>
                  <span className="max-w-full truncate text-[12.5px] font-semibold text-neutral-800 dark:text-content">
                    {artist.name}
                  </span>
                  <span className="text-[10.5px] text-neutral-400">{artist.tracks.length}首</span>
                </button>
              ))}
            </div>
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
                      ? 'bg-[linear-gradient(90deg,#8b6bff,#ec4899)] font-medium text-white shadow-[0_6px_16px_rgba(139,107,255,0.28)]'
                      : 'border border-black/5 bg-white text-neutral-600 shadow-sm dark:border-line dark:bg-surface dark:text-muted'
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
                    {playlistCover(p) ? (
                    <SmartImage url={playlistCover(p)} mode="direct" alt={p.name} className="h-full w-full object-cover" />
                  ) : (
                    <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                  )}
                  </div>
                  <p className="mt-2 truncate text-[13.5px] font-semibold">{p.name}</p>
                  <p className="mt-0.5 text-[11px] text-neutral-400">{p.plays}播放</p>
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
                    className="flex items-center gap-1 rounded-full border border-black/8 bg-white px-3 py-1 text-[11.5px] font-medium text-neutral-700 shadow-sm active:scale-95 dark:border-line dark:bg-surface dark:text-content"
                  >
                    <PlayIcon className="h-3 w-3" />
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
      <TrackActionSheet track={actionTrack} onClose={() => setActionTrack(null)} />

      {/* 新建歌单弹层 */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-start justify-center overflow-y-auto bg-black/40 px-3 pb-6 pt-[max(56px,12dvh)] sm:items-center sm:py-6"
          onClick={() => setCreateOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="创建歌单"
            className="max-h-[82dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-4 shadow-[0_20px_50px_rgba(30,20,60,0.28)] dark:bg-surface"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[16px] font-semibold">创建歌单</h3>
            <p className="mt-1 text-[11px] text-neutral-400 dark:text-muted">
              最多创建 {MAX_USER_PLAYLISTS} 个 · 当前 {myPlaylists.length}/{MAX_USER_PLAYLISTS}
            </p>
            <input
              autoFocus
              value={newPlName}
              maxLength={20}
              onChange={(e) => {
                setNewPlName(e.target.value);
                setNewPlError('');
              }}
              placeholder="歌单名称（必填，20 字以内）"
              aria-label="歌单名称"
              className="mt-3 h-10 w-full rounded-xl border border-black/8 bg-black/[0.02] px-3 text-[13px] outline-none placeholder:text-neutral-400 focus:border-[#b9a4ff] dark:border-line dark:bg-white/5"
            />
            <input
              value={newPlDesc}
              maxLength={40}
              onChange={(e) => setNewPlDesc(e.target.value)}
              placeholder="简介（选填）"
              aria-label="歌单简介"
              className="mt-2 h-10 w-full rounded-xl border border-black/8 bg-black/[0.02] px-3 text-[13px] outline-none placeholder:text-neutral-400 focus:border-[#b9a4ff] dark:border-line dark:bg-white/5"
            />
            {newPlError && <p className="mt-2 text-[11.5px] text-[#e5484d]">{newPlError}</p>}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-10 flex-1 rounded-full border border-black/8 bg-white text-[13px] text-neutral-600 active:scale-[0.98] dark:border-line dark:bg-white/5 dark:text-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = createPlaylist(newPlName, newPlDesc);
                  if (!res.ok) {
                    setNewPlError(res.error || '创建失败');
                    return;
                  }
                  setCreateOpen(false);
                  if (res.id) openPlaylist(res.id);
                }}
                disabled={!newPlName.trim()}
                className="h-10 flex-1 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] text-[13px] font-medium text-white shadow-[0_8px_20px_rgba(139,107,255,0.3)] active:scale-[0.98] disabled:opacity-45 disabled:shadow-none"
              >
                创建
              </button>
            </div>
          </div>
        </div>
      )}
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

function RankTrackRow({
  index,
  trend,
  track,
  active,
  playing,
  favorite,
  onPlay,
  onToggleFavorite,
  onMore,
}: {
  index: number;
  trend: 'up' | 'flat';
  track: Track;
  active: boolean;
  playing: boolean;
  favorite: boolean;
  onPlay: () => void;
  onToggleFavorite: () => void;
  onMore: () => void;
}) {
  const { download, isDownloading } = useTrackDownload();
  const downloading = isDownloading(track);
  const rankColor =
    index === 1
      ? 'text-[#d4a017]'
      : index === 2
        ? 'text-neutral-400 dark:text-neutral-400'
        : index === 3
          ? 'text-[#b87333]'
          : 'text-neutral-800 dark:text-content';

  return (
    <li
      className={cn(
        'flex items-center gap-2.5 rounded-2xl border border-black/[0.04] bg-white/95 px-3 py-2.5 shadow-[0_2px_10px_rgba(60,40,110,0.04)] dark:border-line dark:bg-surface dark:shadow-none',
        active && 'border-[#8b6bff]/35 bg-[#8b6bff]/[0.06] dark:bg-[#8b6bff]/10'
      )}
    >
      <button type="button" onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        {/* 排名数字 + 趋势 */}
        <span className="flex w-6 shrink-0 flex-col items-center leading-none">
          <span className={cn('text-[15px] font-bold tabular-nums', active ? 'text-[#7c5cff]' : rankColor)}>
            {String(index).padStart(2, '0')}
          </span>
          {active && playing ? (
            <PauseIcon className="mt-1 h-2.5 w-2.5 text-[#7c5cff]" />
          ) : trend === 'up' ? (
            <span className="mt-0.5 text-[9px] font-medium text-[#ef4444]">▲1</span>
          ) : (
            <span className="mt-0.5 text-[9px] text-neutral-300 dark:text-neutral-500">—</span>
          )}
        </span>

        {/* 正方形圆角封面 */}
        <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#1a1230] shadow-sm">
          {coverSrc(track) ? (
            <SmartImage url={coverSrc(track)} mode="direct" alt={track.name} className="h-full w-full object-cover" />
          ) : (
            <CoverArt seed={track.album || track.name} className="h-full w-full" />
          )}
        </span>

        {/* 歌名 + 歌手 */}
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[14.5px] font-semibold', active ? 'text-[#7c5cff]' : 'text-neutral-900 dark:text-content')}>
            {track.name}
          </span>
          <span className="mt-0.5 block truncate text-[11.5px] text-neutral-400">
            {track.artist}
          </span>
        </span>
      </button>

      {/* 右侧时长与操作 */}
      <span className="shrink-0 text-[12px] tabular-nums text-neutral-400">
        {formatDuration(track.duration)}
      </span>
      <button
        type="button"
        aria-label={downloading ? '下载中' : '下载'}
        disabled={downloading}
        onClick={() => void download(track)}
        className="shrink-0 rounded-full p-1 text-neutral-400 transition-colors hover:text-neutral-600 disabled:opacity-40 dark:text-white/40"
      >
        <DownloadIcon className={cn('h-4 w-4', downloading && 'animate-pulse')} />
      </button>
      <button
        type="button"
        aria-label={favorite ? '取消收藏' : '收藏'}
        onClick={onToggleFavorite}
        className={cn(
          'shrink-0 rounded-full p-1 transition-colors',
          favorite ? 'text-[#ff5f8f]' : 'text-neutral-400 hover:text-neutral-600 dark:text-white/40'
        )}
      >
        <HeartIcon className="h-4 w-4" filled={favorite} />
      </button>
      <button
        type="button"
        aria-label={`更多操作 ${track.name}`}
        onClick={onMore}
        className="shrink-0 rounded-full p-1 text-neutral-400 transition-colors hover:text-neutral-600 dark:text-white/40"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="1.75" />
          <circle cx="12" cy="12" r="1.75" />
          <circle cx="19" cy="12" r="1.75" />
        </svg>
      </button>
    </li>
  );
}

function TrackRow({
  index,
  track,
  active,
  playing,
  favorite,
  query,
  trial,
  showCover,
  goldFirst,
  onPlay,
  onToggleFavorite,
  onMore,
}: {
  index: number;
  track: Track;
  queue: Track[];
  active: boolean;
  playing: boolean;
  favorite: boolean;
  query?: string;
  trial?: boolean;
  showCover?: boolean;
  goldFirst?: boolean;
  onPlay: () => void;
  onToggleFavorite: () => void;
  onMore?: () => void;
}) {
  const { download, isDownloading } = useTrackDownload();
  const downloading = isDownloading(track);
  return (
    <li className={cn('flex items-center gap-2.5 rounded-xl px-1.5 py-2', active && 'bg-[#8b6bff]/8')}>
      <button type="button" onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <span
          className={cn(
            'w-5 shrink-0 text-center text-[13px] tabular-nums',
            active
              ? 'font-semibold text-[#8b6bff]'
              : goldFirst && index === 1
                ? 'font-bold text-[#d4a017]'
                : 'text-neutral-400'
          )}
        >
          {active && playing ? '♪' : String(index).padStart(2, '0')}
        </span>
        {showCover && (
          <span className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-[#1a1230] shadow-sm">
            {coverSrc(track) ? (
              <SmartImage url={coverSrc(track)} mode="direct" alt={track.name} className="h-full w-full object-cover" />
            ) : (
              <CoverArt seed={track.album || track.name} className="h-full w-full" />
            )}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[14px] font-medium', active ? 'text-[#7c5cff]' : 'text-neutral-900 dark:text-content')}>
            <Highlight text={track.name} query={query} />
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-neutral-400">
            <span className="truncate">
              <Highlight text={track.artist} query={query} />
            </span>
            {trial && (
              <span className="shrink-0 rounded-full bg-[#8b6bff]/12 px-1.5 py-[1px] text-[9px] text-[#7c5cff] dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]">
                试听
              </span>
            )}
          </span>
        </span>
      </button>
      <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">{formatDuration(track.duration)}</span>
      <button
        type="button"
        aria-label={downloading ? '下载中' : '下载'}
        disabled={downloading}
        onClick={() => void download(track)}
        className="shrink-0 rounded-full p-1 text-neutral-300 transition-colors hover:text-neutral-500 disabled:opacity-40 dark:text-white/25"
      >
        <DownloadIcon className={cn('h-4 w-4', downloading && 'animate-pulse')} />
      </button>
      <button
        type="button"
        aria-label={favorite ? '取消收藏' : '收藏'}
        onClick={onToggleFavorite}
        className={cn(
          'shrink-0 rounded-full p-1 transition-colors',
          favorite ? 'text-[#ff5f8f]' : 'text-neutral-300 hover:text-neutral-500 dark:text-white/25'
        )}
      >
        <HeartIcon className="h-4 w-4" filled={favorite} />
      </button>
      {onMore && (
        <button
          type="button"
          aria-label={`更多操作 ${track.name}`}
          onClick={onMore}
          className="shrink-0 rounded-full p-1 text-neutral-300 transition-colors hover:text-neutral-500 dark:text-white/25"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <circle cx="5" cy="12" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="19" cy="12" r="1.75" />
          </svg>
        </button>
      )}
    </li>
  );
}

function SearchResults({
  query,
  scope,
  tracks,
  localCount,
  artists,
  playlists,
  searchingRemote,
  remoteError,
  onPlay,
  onPlayArtist,
  onOpenPlaylist,
  onPickTerm,
  favorites,
  onToggleFavorite,
  isCurrent,
  playing,
  onToggle,
}: {
  query: string;
  scope: ScopeId;
  tracks: Track[];
  localCount: number;
  artists: { name: string; tracks: Track[] }[];
  playlists: typeof PLAYLISTS;
  searchingRemote: boolean;
  remoteError: string;
  onPlay: (track: Track, queue?: Track[]) => void;
  onPlayArtist: (tracks: Track[]) => void;
  onOpenPlaylist: (id: string) => void;
  onPickTerm: (term: string) => void;
  favorites: string[];
  onToggleFavorite: (track: Track) => void;
  isCurrent: (track: Track) => boolean;
  playing: boolean;
  onToggle: () => void;
}) {
  const total = tracks.length;
  const showTracks = scope === 'all' || scope === 'track' || (scope === 'artist' && artists.length > 0);
  const showArtists = (scope === 'all' || scope === 'artist') && artists.length > 0;
  const showPlaylists = (scope === 'all' || scope === 'playlist') && playlists.length > 0;
  const empty = !searchingRemote && total === 0 && artists.length === 0 && playlists.length === 0;
  const summary =
    searchingRemote && total === 0 && playlists.length === 0 && artists.length === 0
      ? '正在搜索…'
      : scope === 'playlist'
        ? `找到 ${playlists.length} 个相关歌单`
        : scope === 'artist'
          ? `找到 ${artists.length} 位相关歌手`
          : total > 0
            ? `找到 ${total} 首歌曲`
            : artists.length > 0 || playlists.length > 0
              ? '为你找到相关内容'
              : '没有匹配结果';

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="truncate text-[12px] text-neutral-400" role="status">
          {summary}
        </p>
        {showTracks && total > 1 && (
          <button
            type="button"
            onClick={() => onPlay(tracks[0], tracks)}
            className="flex shrink-0 items-center gap-1 rounded-full bg-[linear-gradient(90deg,#8b6bff,#ff6ba8)] px-3 py-1 text-[11px] font-medium text-white shadow-[0_4px_12px_rgba(139,107,255,0.32)] active:scale-95"
          >
            <PlayIcon className="h-3 w-3" />
            播放全部
          </button>
        )}
      </div>

      {showArtists && (
        <Section title="歌手">
          <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0">
            {artists.map((a) => (
              <button
                key={a.name}
                type="button"
                onClick={() => onPlayArtist(a.tracks)}
                className="w-[72px] shrink-0 text-center active:scale-95"
              >
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[linear-gradient(140deg,#efe8ff,#ffe3ee)] text-[18px] font-semibold text-[#8b6bff] shadow-[0_6px_18px_rgba(60,40,110,0.12)] dark:bg-surface">
                  {a.name.slice(0, 1)}
                </span>
                <span className="mt-1.5 block truncate text-[11.5px] text-neutral-700 dark:text-content">
                  <Highlight text={a.name} query={query} />
                </span>
                <span className="block text-[9px] text-neutral-400">{a.tracks.length} 首</span>
              </button>
            ))}
          </div>
        </Section>
      )}

      {showPlaylists && (
        <Section title="相关歌单">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {playlists.map((p) => (
              <button key={p.id} type="button" onClick={() => onOpenPlaylist(p.id)} className="text-left active:scale-[0.98]">
                <div className="aspect-square overflow-hidden rounded-2xl shadow-[0_8px_20px_rgba(60,40,110,0.14)]">
                  {playlistCover(p) ? (
                    <SmartImage url={playlistCover(p)} mode="direct" alt={p.name} className="h-full w-full object-cover" />
                  ) : (
                    <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                  )}
                </div>
                <p className="mt-1.5 truncate text-[13px] font-medium">
                  <Highlight text={p.name} query={query} />
                </p>
                <p className="truncate text-[10px] text-neutral-400">
                  {p.tracks.length} 首 · {p.plays}
                </p>
              </button>
            ))}
          </div>
        </Section>
      )}

      {showTracks && total > 0 && (
        <div className="space-y-4">
          {localCount > 0 && (
            <ul className="space-y-0.5">
              {tracks.slice(0, localCount).map((t, i) => (
                <TrackRow
                  key={`${trackKey(t)}-local-${i}`}
                  index={i + 1}
                  track={t}
                  queue={tracks}
                  query={query}
                  active={isCurrent(t)}
                  playing={playing}
                  favorite={favorites.includes(favoriteKey(t))}
                  onPlay={() => (isCurrent(t) ? onToggle() : onPlay(t, tracks))}
                  onToggleFavorite={() => onToggleFavorite(t)}
                />
              ))}
            </ul>
          )}

          {total - localCount > 0 && (
            <Section
              title="在线音源"
              action={
                <span className="text-[10.5px] text-neutral-400">
                  {tracks.slice(localCount).every((t) => t.preview) ? '试听片段可直接播放' : '整首可播放'}
                </span>
              }
            >
              <ul className="space-y-0.5">
                {tracks.slice(localCount).map((t, i) => (
                  <TrackRow
                    key={`${trackKey(t)}-online-${i}`}
                    index={localCount + i + 1}
                    track={t}
                    queue={tracks}
                    query={query}
                    showCover
                    trial={Boolean(t.preview)}
                    active={isCurrent(t)}
                    playing={playing}
                    favorite={favorites.includes(favoriteKey(t))}
                    onPlay={() => (isCurrent(t) ? onToggle() : onPlay(t, tracks))}
                    onToggleFavorite={() => onToggleFavorite(t)}
                  />
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}

      {searchingRemote && total === 0 && (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-1.5 py-2">
              <span className="h-3 w-4 rounded bg-black/5 dark:bg-white/10" />
              <span className="h-3 flex-1 rounded bg-black/5 dark:bg-white/10" />
              <span className="h-3 w-8 rounded bg-black/5 dark:bg-white/10" />
            </div>
          ))}
        </div>
      )}

      {remoteError && !searchingRemote && total === 0 && (
        <div className="rounded-2xl border border-black/5 bg-white/70 p-5 text-center dark:border-line dark:bg-surface/70">
          <p className="text-[12.5px] font-medium text-neutral-600 dark:text-muted">{remoteError}</p>
          <p className="mt-1 text-[11px] text-neutral-400">换个关键词试试，或稍后再搜</p>
        </div>
      )}

      {empty && (
        <div className="rounded-2xl border border-dashed border-black/10 bg-white/60 p-6 text-center dark:border-line dark:bg-surface/60">
          <p className="text-[13px] font-medium">没有找到「{query}」</p>
          <p className="mt-1 text-[11.5px] text-neutral-400">试试歌名、歌手，或从热门搜索里挑一个</p>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {HOT_KEYWORDS.slice(0, 4).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onPickTerm(k)}
                className="rounded-full bg-[#efeaff] px-2.5 py-1 text-[11px] text-[#7c3aed] dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]"
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 搜索框聚焦且未输入时的引导面板：历史 + 热门 */
function SuggestPanel({
  history,
  onClearHistory,
  onPick,
}: {
  history: string[];
  onClearHistory: () => void;
  onPick: (term: string) => void;
}) {
  return (
    <div className="space-y-5" onMouseDown={(e) => e.preventDefault()}>
      {history.length > 0 && (
        <Section
          title="搜索历史"
          action={
            <button type="button" onClick={onClearHistory} className="text-[11px] text-neutral-400 active:opacity-60">
              清空
            </button>
          }
        >
          <div className="flex flex-wrap gap-2">
            {history.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onPick(h)}
                className="max-w-full truncate rounded-full border border-black/5 bg-white px-3 py-1 text-[12px] text-neutral-600 shadow-sm active:scale-95 dark:border-line dark:bg-surface dark:text-muted"
              >
                {h}
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section title="热门搜索">
        <div className="flex flex-wrap gap-2">
          {HOT_KEYWORDS.map((k, i) => (
            <button
              key={k}
              type="button"
              onClick={() => onPick(k)}
              className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[12px] text-neutral-600 shadow-sm active:scale-95 dark:bg-surface dark:text-muted"
            >
              <span className={cn('text-[10px] font-semibold', i < 3 ? 'text-[#ff5f8f]' : 'text-[#a99ad6]')}>{i + 1}</span>
              {k}
            </button>
          ))}
        </div>
      </Section>

      <p className="px-1 text-[11px] leading-relaxed text-neutral-400">
        支持歌名、歌手、专辑与歌单；本地曲库优先命中，未命中时自动在线检索（部分音源为试听片段）。
      </p>
    </div>
  );
}

/** 命中关键词高亮 */
function Highlight({ text, query }: { text: string; query?: string }) {
  const q = (query || '').trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className="text-[#8b6bff]">{text.slice(idx, idx + q.length)}</span>
      {text.slice(idx + q.length)}
    </>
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
