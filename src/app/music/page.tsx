'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { setNowPlaying, setPlaybackState, setPositionState } from '@/lib/media-session';
import { useToast } from '@/components/toast';
import { cn } from '@/lib/utils';
import { findLyricIndex, mergeTranslation, parseLrc, type LyricLine } from '@/lib/music/lrc';
import {
  MUSIC_SOURCES,
  QUALITY_OPTIONS,
  trackKey,
  type MusicSource,
  type RepeatMode,
  type Track,
} from '@/lib/music/types';
import { Cover, proxiedCover, useCoverUrl } from '@/components/music/cover';
import { useCoverTheme } from '@/components/music/player-theme';
import { SeekBar } from '@/components/music/seek-bar';
import { MusicLibrary, type LibraryTab } from '@/components/music/library';
import { MusicMenu, STATIONS, type Station } from '@/components/music/menu';
import { seedList } from '@/lib/music/seed';
import { MusicHome, MusicDaily, MusicPlaylist, AuroraBackdrop } from '@/components/music/home';
import { MusicTabBar } from '@/components/music/tab-bar';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  HeartIcon,
  MenuIcon,
  MoreIcon,
  MusicNoteIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  SearchIcon,
  ShareIcon,
  ShuffleIcon,
} from '@/components/music/icons';

const FAV_KEY = 'libretv-music-favorites';
const RECENT_KEY = 'libretv-music-recent';
const STATION_COVER_KEY = 'libretv-music-station-covers';
const MAX_RECENT = 50;

const FRESH_KEYWORDS = ['新歌', '宝藏歌曲', '独立音乐', '治愈系', 'citypop', '粤语经典'];

type MusicResponse = { ok?: boolean; error?: string; [k: string]: unknown };
const trackCache = new Map<string, Track[]>();
const stationCoverCache = new Map<string, string>();

async function fetchMusic(params: Record<string, string | number>): Promise<MusicResponse> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`/api/music?${qs.toString()}`, { cache: 'no-store' });
  return (await res.json()) as MusicResponse;
}

async function searchTracks(keyword: string, source: MusicSource = 'netease', count = 12): Promise<Track[]> {
  const key = `${source}:${keyword}:${count}`;
  const hit = trackCache.get(key);
  if (hit) return hit;
  const data = await fetchMusic({ type: 'search', source, name: keyword, count });
  // 服务端已做多源自动切换，这里保留每首歌自己的源，避免把曲目错标成请求源
  const list = ((data.list as Track[]) || []).filter((t) => t && t.id).map((t) => ({ ...t, source: t.source || source }));
  if (list.length) trackCache.set(key, list);
  return list;
}

async function loadStationCover(station: Station): Promise<string> {
  const hit = stationCoverCache.get(station.id);
  if (hit) return hit;
  try {
    const list = await searchTracks(station.keyword, 'netease', 3);
    for (const track of list) {
      if (!track.picId) continue;
      const pic = await fetchMusic({ type: 'pic', source: 'netease', id: track.picId, size: 500 });
      if (pic.ok && pic.url) {
        stationCoverCache.set(station.id, String(pic.url));
        return String(pic.url);
      }
    }
  } catch {
    /* 封面失败不影响点播 */
  }
  return '';
}

function readList(key: string): Track[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(raw) ? (raw as Track[]).filter((t) => t && t.name) : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: Track[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* 忽略配额错误 */
  }
}

function readStationCovers(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(STATION_COVER_KEY) || '{}');
    return raw && typeof raw === 'object' ? (raw as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function fmtDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function MusicPage() {
  const { toast } = useToast();
  const audioRef = useRef<HTMLAudioElement>(null);
  const lyricBoxRef = useRef<HTMLDivElement>(null);

  // —— 音乐库（搜索/收藏/最近） ——
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<MusicSource>('netease');
  const [quality, setQuality] = useState<number>(320);
  const [tab, setTab] = useState<LibraryTab>('search');
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  const [favorites, setFavorites] = useState<Track[]>([]);
  const [recent, setRecent] = useState<Track[]>([]);

  // —— 播放状态 ——
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueTitle, setQueueTitle] = useState('');
  const [index, setIndex] = useState(-1);
  const [current, setCurrent] = useState<Track | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loadingTrack, setLoadingTrack] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [actualQuality, setActualQuality] = useState<number | undefined>(undefined);
  const [repeat, setRepeat] = useState<RepeatMode>('all');
  const [shuffle, setShuffle] = useState(false);

  // —— 界面层 ——
  const [lyric, setLyric] = useState<LyricLine[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [lyricMode, setLyricMode] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [stationCovers, setStationCovers] = useState<Record<string, string>>({});
  const [busyStation, setBusyStation] = useState<string | null>(null);
  /** 左侧抽屉里的分类详情：每个分类都是一份单独整理好的歌单 */
  const [category, setCategory] = useState<{ key: string; title: string; tracks: Track[]; loading: boolean } | null>(
    null
  );
  const [similarLoading, setSimilarLoading] = useState(false);
  /** home = 音乐首页（QQ 音乐风信息流）；player = 全屏播放页 */
  const [view, setView] = useState<'home' | 'daily' | 'playlist' | 'player'>('home');
  const [playlistView, setPlaylistView] = useState<{ title: string; tracks: Track[] } | null>(null);
  const router = useRouter();

  useEffect(() => {
    setFavorites(readList(FAV_KEY));
    setRecent(readList(RECENT_KEY));
    setStationCovers(readStationCovers());
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
    };
  }, []);

  // 封面：既用于主题取色，也用于大图展示
  const coverUrl = useCoverUrl(current, true);
  const theme = useCoverTheme(proxiedCover(coverUrl));

  // 抽屉首次打开时按需补电台封面（结果写缓存，避免反复打上游限流）
  useEffect(() => {
    if (!menuOpen) return;
    let alive = true;
    void (async () => {
      for (const station of STATIONS) {
        if (stationCovers[station.id]) continue;
        const cover = await loadStationCover(station);
        if (!alive) return;
        if (!cover) continue;
        const next = { ...stationCovers, [station.id]: cover };
        setStationCovers(next);
        try {
          localStorage.setItem(STATION_COVER_KEY, JSON.stringify(next));
        } catch {
          /* 忽略 */
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [menuOpen, stationCovers]);

  const search = useCallback(async () => {
    const name = query.trim();
    if (!name) {
      toast('输入歌名、歌手或专辑再搜索', 'info');
      return;
    }
    setSearching(true);
    setTab('search');
    try {
      const list = await searchTracks(name, source, 30);
      setResults(list);
      setSearched(true);
      if (!list.length) toast('没有找到相关歌曲，换个源试试', 'warning');
    } catch {
      toast('搜索失败，请稍后重试', 'error');
    } finally {
      setSearching(false);
    }
  }, [query, source, toast]);

  /** 解析播放地址；当前源不可用时按歌名+歌手自动换源 */
  const resolvePlayUrl = useCallback(
    async (track: Track): Promise<{ url: string; br: number; via?: Track } | null> => {
      const tryUrl = async (s: MusicSource, id: string) => {
        const d = await fetchMusic({ type: 'url', source: s, id, br: quality });
        return d.ok && d.url ? { url: String(d.url), br: Number(d.br) || quality } : null;
      };
      const direct = track.id ? await tryUrl(track.source, track.id) : null;
      if (direct) return direct;
      for (const s of MUSIC_SOURCES) {
        if (track.id && s.id === track.source) continue;
        const r = await fetchMusic({ type: 'search', source: s.id, name: `${track.name} ${track.artist}`.trim(), count: 5 });
        const cand = (r.list as Track[] | undefined)?.[0];
        if (!cand) continue;
        const hit = await tryUrl(s.id, cand.id);
        if (hit) return { ...hit, via: { ...cand, source: s.id } };
      }
      return null;
    },
    [quality]
  );

  const loadLyric = useCallback(async (track: Track) => {
    setLyric([]);
    try {
      const d = await fetchMusic({
        type: 'lyric',
        source: track.source,
        id: track.lyricId || track.id,
        name: track.name,
        artist: track.artist,
      });
      if (!d.ok) return;
      const main = parseLrc(String(d.lyric || ''));
      const trans = parseLrc(String(d.tlyric || ''));
      setLyric(mergeTranslation(main, trans));
    } catch {
      /* 忽略歌词失败 */
    }
  }, []);

  const updateMediaSession = useCallback((track: Track, cover?: string) => {
    // 曲名/歌手/封面写入系统媒体会话：iOS 锁屏与灵动岛的「正在播放」都读这一份
    setNowPlaying({
      title: track.name,
      artist: track.artist,
      album: track.album,
      artwork: proxiedCover(cover),
    });
  }, []);

  const startPlay = useCallback(
    async (track: Track, opts?: { list?: Track[]; index?: number; title?: string }) => {
      if (opts?.list) {
        setQueue(opts.list);
        setIndex(opts.index ?? Math.max(opts.list.findIndex((t) => trackKey(t) === trackKey(track)), 0));
      } else if (typeof opts?.index === 'number') {
        setIndex(opts.index);
      }
      if (opts?.title) setQueueTitle(opts.title);
      setCurrent(track);
      setView('player');
      setLoadingTrack(true);
      try {
        // 上游多源轮询最坏会拖到几十秒，这里兜一个总超时，别让用户一直看「加载中」
        const hit = await Promise.race([
          resolvePlayUrl(track),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 12_000)),
        ]);
        if (!hit) {
          toast(`「${track.name}」暂无可用音源`, 'error');
          return false;
        }
        const finalTrack = hit.via ?? track;
        setCurrent(finalTrack);
        setActualQuality(hit.br);
        setLyricMode(false);
        const audio = audioRef.current;
        if (audio) {
          audio.src = hit.url;
          setLoaded(true);
          try {
            await audio.play();
          } catch {
            toast('播放被浏览器拦截，请再点一次播放', 'warning');
          }
        }
        void loadLyric(finalTrack);
        updateMediaSession(finalTrack);
        void (async () => {
          const pic = await fetchMusic({ type: 'pic', source: finalTrack.source, id: finalTrack.picId, size: 500 }).catch(
            () => null
          );
          if (pic?.ok && pic.url) updateMediaSession(finalTrack, String(pic.url));
        })();
        setRecent((prev) => {
          const next = [finalTrack, ...prev.filter((t) => trackKey(t) !== trackKey(finalTrack))].slice(0, MAX_RECENT);
          writeList(RECENT_KEY, next);
          return next;
        });
        if (hit.via && trackKey(hit.via) !== trackKey(track)) {
          toast(`「${track.name}」当前源不可用，已自动换源播放`, 'info');
        }
        return true;
      } catch {
        toast('播放失败，请稍后重试', 'error');
        return false;
      } finally {
        setLoadingTrack(false);
      }
    },
    [loadLyric, resolvePlayUrl, toast, updateMediaSession]
  );

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!current || !loaded) {
      const start = current ?? results[0] ?? favorites[0] ?? recent[0];
      if (!start) {
        setLibraryOpen(true);
        setTab('search');
        return;
      }
      const list = queue.length ? queue : results.length ? results : favorites.length ? favorites : recent;
      void startPlay(start, { list, index: Math.max(0, list.findIndex((t) => trackKey(t) === trackKey(start))) });
      return;
    }
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        toast('播放失败，请稍后重试', 'error');
      }
    } else {
      audio.pause();
    }
  }, [current, favorites, loaded, queue, recent, results, startPlay, toast]);

  const playAt = useCallback(
    (i: number) => {
      if (!queue.length) return;
      const next = (i + queue.length) % queue.length;
      void startPlay(queue[next], { index: next });
    },
    [queue, startPlay]
  );

  const handleEnded = useCallback(() => {
    const audio = audioRef.current;
    if (repeat === 'one' && audio) {
      audio.currentTime = 0;
      void audio.play();
      return;
    }
    if (!queue.length) return;
    if (index >= queue.length - 1 && repeat === 'off') {
      setPlaying(false);
      return;
    }
    if (shuffle && queue.length > 1) {
      let next = index;
      while (next === index) next = Math.floor(Math.random() * queue.length);
      playAt(next);
      return;
    }
    playAt(index + 1);
  }, [index, playAt, queue, repeat, shuffle]);

  const seek = useCallback((sec: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(sec)) return;
    audio.currentTime = sec;
    setProgress(sec);
    setPositionState(audio.duration || 0, sec);
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const handlers: [MediaSessionAction, (() => void) | null][] = [
      ['play', () => void togglePlay()],
      ['pause', () => audioRef.current?.pause()],
      ['previoustrack', () => playAt(index - 1)],
      ['nexttrack', () => playAt(index + 1)],
    ];
    for (const [action, handler] of handlers) {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        /* 部分浏览器不支持个别动作 */
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          /* 忽略 */
        }
      }
    };
  }, [index, playAt, togglePlay]);

  const isFavoriteTrack = useCallback(
    (track: Track) => favorites.some((t) => trackKey(t) === trackKey(track)),
    [favorites]
  );

  const toggleFavorite = useCallback(
    (track: Track) => {
      setFavorites((prev) => {
        const exists = prev.some((t) => trackKey(t) === trackKey(track));
        const next = exists ? prev.filter((t) => trackKey(t) !== trackKey(track)) : [track, ...prev];
        writeList(FAV_KEY, next);
        toast(exists ? '已取消收藏' : '已加入收藏', 'success');
        return next;
      });
    },
    [toast]
  );

  const findSimilar = useCallback(async () => {
    if (!current || similarLoading) return;
    setSimilarLoading(true);
    try {
      const seen = new Set([trackKey(current), ...queue.map(trackKey)]);
      const picked: Track[] = [];
      for (const name of [current.artist, current.album].filter(Boolean)) {
        const d = await fetchMusic({ type: 'search', source: current.source, name, count: 20 });
        for (const t of (d.list as Track[] | undefined) || []) {
          const item = { ...t, source: current.source };
          if (seen.has(trackKey(item))) continue;
          seen.add(trackKey(item));
          picked.push(item);
          if (picked.length >= 10) break;
        }
        if (picked.length >= 10) break;
      }
      if (!picked.length) {
        toast('没找到相似歌曲', 'warning');
        return;
      }
      setQueue((prev) => [...prev, ...picked]);
      toast(`已加入 ${picked.length} 首相似歌曲到播放列表`, 'success');
    } catch {
      toast('相似歌曲获取失败', 'error');
    } finally {
      setSimilarLoading(false);
    }
  }, [current, queue, similarLoading, toast]);

  /** 打开分类歌单：抽屉里先看列表，再挑歌或「播放全部」 */
  const openCategory = useCallback(
    (key: string, title: string, opts?: { tracks?: Track[]; keyword?: string }) => {
      if (opts?.tracks) {
        setCategory({ key, title, tracks: opts.tracks, loading: false });
        return;
      }
      const seeds = seedList(key);
      setCategory({ key, title, tracks: seeds, loading: true });
      void (async () => {
        try {
          const list = await searchTracks(opts?.keyword || title, 'netease', 20);
          const tracks = list.length ? list : seeds;
          setCategory((prev) => (prev && prev.key === key ? { ...prev, tracks, loading: false } : prev));
          if (!list.length) toast('音乐接口暂时不可用，先放一份歌单，点歌会自动重试取流', 'warning');
        } catch {
          setCategory((prev) => (prev && prev.key === key ? { ...prev, tracks: seeds, loading: false } : prev));
          toast('音乐接口暂时不可用，先放一份歌单，点歌会自动重试取流', 'warning');
        }
      })();
    },
    [toast]
  );

  const onQuick = useCallback(
    (key: 'private' | 'hot' | 'fresh' | 'favorite') => {
      if (key === 'favorite') {
        if (!favorites.length) {
          openCategory('favorite', '我喜欢的', { tracks: seedList('favorite') });
          toast('还没有收藏，先放一份歌单，收藏后会替换成你自己的', 'info');
          return;
        }
        openCategory('favorite', '我喜欢的', { tracks: favorites });
        return;
      }
      if (key === 'private') {
        const seen = new Set<string>();
        const mixed = [...favorites, ...recent].filter((t) => {
          const k = trackKey(t);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        openCategory('private', '私人推荐', mixed.length ? { tracks: mixed } : { tracks: seedList('private') });
        return;
      }
      if (key === 'hot') {
        openCategory('hot', '热歌熟悉', { keyword: '热歌' });
        return;
      }
      const word = FRESH_KEYWORDS[Math.floor(Math.random() * FRESH_KEYWORDS.length)];
      openCategory(`fresh-${word}`, `新鲜探索 · ${word}`, { keyword: word });
    },
    [favorites, openCategory, recent]
  );

  const onPlayStation = useCallback(
    (station: Station) => {
      openCategory(station.id, station.title, { keyword: station.keyword });
    },
    [openCategory]
  );

  /** 播放分类里的某一首（队列就是该分类歌单） */
  const onPlayCategoryTrack = useCallback(
    (track: Track, list: Track[], i: number, title: string) => {
      setMenuOpen(false);
      setCategory(null);
      void startPlay(track, { list, index: i, title });
    },
    [startPlay]
  );

  const onPlayCategoryAll = useCallback(
    (list: Track[], title: string) => {
      if (!list.length) {
        toast('这个分类还没有歌曲', 'info');
        return;
      }
      setMenuOpen(false);
      setCategory(null);
      void startPlay(list[0], { list, index: 0, title });
    },
    [startPlay, toast]
  );

  const share = useCallback(async () => {
    const text = current ? `${current.name} - ${current.artist}` : 'LibreTV 音乐';
    try {
      if (navigator.share) {
        await navigator.share({ title: text, text, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(window.location.href);
        toast('链接已复制', 'success');
      }
    } catch {
      /* 用户取消分享 */
    }
  }, [current, toast]);

  const cycleQuality = useCallback(() => {
    const i = QUALITY_OPTIONS.findIndex((q) => q.value === quality);
    const next = QUALITY_OPTIONS[(i + 1) % QUALITY_OPTIONS.length];
    setQuality(next.value);
    toast(`音质切换为${next.label}（${next.hint}），下一首生效`, 'info');
  }, [quality, toast]);

  const lyricIndex = useMemo(() => findLyricIndex(lyric, progress), [lyric, progress]);
  const currentLyric = lyricIndex >= 0 ? lyric[lyricIndex] : null;
  const nextLyric = lyricIndex + 1 < lyric.length ? lyric[lyricIndex + 1] : null;

  useEffect(() => {
    if (!lyricMode) return;
    const box = lyricBoxRef.current;
    if (!box) return;
    const line = box.querySelector<HTMLElement>(`[data-line="${lyricIndex}"]`);
    line?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [lyricIndex, lyricMode]);

  const qualityMeta = QUALITY_OPTIONS.find((q) => q.value === quality) ?? QUALITY_OPTIONS[1];
  const badge = quality >= 999 ? 'SQ' : quality >= 320 ? 'HQ' : 'LQ';
  const hasNext = queue.length > 0 && (index < queue.length - 1 || repeat !== 'off');

  return (
    <>
      <AuroraBackdrop />

      {view !== 'player' ? (
        <>
          {view === 'home' ? (
            <MusicHome
              favorites={favorites}
              isFavorite={isFavoriteTrack}
              onToggleFavorite={toggleFavorite}
              onOpenSearch={() => {
                setLibraryOpen(true);
                setTab('search');
              }}
              onOpenDaily={() => setView('daily')}
              onOpenPlaylist={(title, tracks) => {
                setPlaylistView({ title, tracks });
                setView('playlist');
              }}
              onPlay={(track, list, index, title) => {
                void startPlay(track, { list, index, title });
              }}
            />
          ) : null}

          {view === 'daily' ? (
            <MusicDaily
              favorites={favorites}
              isFavorite={isFavoriteTrack}
              onToggleFavorite={toggleFavorite}
              onBack={() => setView('home')}
              onPlay={(track, list, index, title) => {
                void startPlay(track, { list, index, title });
              }}
              onPlayAll={(list, title) => {
                if (!list.length) return;
                void startPlay(list[0], { list, index: 0, title });
              }}
              onShuffle={(list, title) => {
                if (!list.length) return;
                const i = Math.floor(Math.random() * list.length);
                setShuffle(true);
                void startPlay(list[i], { list, index: i, title });
              }}
            />
          ) : null}

          {view === 'playlist' && playlistView ? (
            <MusicPlaylist
              title={playlistView.title}
              tracks={playlistView.tracks}
              isFavorite={isFavoriteTrack}
              onToggleFavorite={toggleFavorite}
              onBack={() => setView('home')}
              onPlay={(track, list, index, title) => {
                void startPlay(track, { list, index, title });
              }}
              onPlayAll={(list, title) => {
                if (!list.length) return;
                void startPlay(list[0], { list, index: 0, title });
              }}
              onShuffle={(list, title) => {
                if (!list.length) return;
                const i = Math.floor(Math.random() * list.length);
                setShuffle(true);
                void startPlay(list[i], { list, index: i, title });
              }}
              onOpenPlaylist={(title, tracks) => setPlaylistView({ title, tracks })}
            />
          ) : null}
        </>
      ) : null}

      <div
      className={cn(
        'relative z-10 flex min-h-[100dvh] flex-col overflow-hidden text-white',
        view === 'player' ? '' : 'hidden'
      )}
      style={{ background: 'linear-gradient(180deg, #1b1030 0%, #140c22 55%, #0a0713 100%)' }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_55%_at_50%_0%,rgba(255,255,255,.12),transparent_62%)]"
      />

      <div className="relative flex min-h-[100dvh] flex-col">
        {/* 顶栏：收起 / 正在播放 / 队列 */}
        <header className="flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+12px)]">
          <button
            type="button"
            aria-label="收起播放页"
            onClick={() => setView('home')}
            className="rounded-full p-2 text-white/85 transition active:scale-95"
          >
            <ChevronDownIcon className="h-7 w-7" />
          </button>
          <span className="text-[15px] font-medium text-white/90">正在播放</span>
          <button
            type="button"
            aria-label="播放列表"
            onClick={() => setQueueOpen(true)}
            className="rounded-full p-2 text-white/85 transition active:scale-95"
          >
            <QueueIcon className="h-6 w-6" />
          </button>
        </header>

        {/* 方形封面 / 歌词 */}
        <div className="mt-6 px-8">
          <div className="relative aspect-square w-full overflow-hidden rounded-[26px] border border-white/[0.12] bg-white/[0.06] shadow-[0_30px_70px_rgba(0,0,0,.5)]">
            {lyricMode ? (
              <>
                <div ref={lyricBoxRef} className="h-full overflow-y-auto px-5 py-8 text-center">
                  {lyric.length ? (
                    lyric.map((line, i) => (
                      <button
                        key={`${line.time}-${i}`}
                        type="button"
                        data-line={i}
                        onClick={() => seek(line.time)}
                        className={cn(
                          'block w-full py-1.5 text-[13.5px] leading-snug transition-colors',
                          i === lyricIndex ? 'font-semibold text-white' : 'text-white/40'
                        )}
                      >
                        {line.text || ' '}
                        {line.trans ? (
                          <span className={cn('mt-0.5 block text-[11px]', i === lyricIndex ? 'text-white/70' : 'text-white/30')}>
                            {line.trans}
                          </span>
                        ) : null}
                      </button>
                    ))
                  ) : (
                    <p className="pt-20 text-xs text-white/40">暂无歌词</p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="收起歌词"
                  onClick={() => setLyricMode(false)}
                  className="absolute right-3 top-3 rounded-full bg-black/30 p-1.5 text-white/80"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!current) {
                    setLibraryOpen(true);
                    setTab('search');
                    return;
                  }
                  setLyricMode(true);
                }}
                className="block h-full w-full"
                aria-label={current ? '查看歌词' : '搜索歌曲'}
              >
                {current ? (
                  <Cover track={current} lazy={false} className="h-full w-full" />
                ) : (
                  <span className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[radial-gradient(120%_100%_at_30%_10%,rgba(168,85,247,.35),rgba(34,211,238,.12))]">
                    <MusicNoteIcon className="h-10 w-10 text-white/70" />
                    <span className="text-[12.5px] text-white/60">从每日推荐挑一首，开始今晚的循环</span>
                  </span>
                )}
                {loadingTrack ? (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                    <span className="flex items-end gap-1">
                      <i className="music-eq h-4 w-1 rounded-full bg-white" style={{ animationDelay: '0ms' }} />
                      <i className="music-eq h-6 w-1 rounded-full bg-white" style={{ animationDelay: '140ms' }} />
                      <i className="music-eq h-5 w-1 rounded-full bg-white" style={{ animationDelay: '280ms' }} />
                    </span>
                  </span>
                ) : null}
              </button>
            )}
          </div>
        </div>

        {/* 曲名 / 歌手 */}
        <div className="mt-7 px-8 text-center">
          <h1 className="line-clamp-2 text-[26px] font-bold leading-tight tracking-tight text-white">
            {current?.name ?? '今晚听点什么'}
          </h1>
          <p className="mt-2 text-[13px] text-white/55">
            {current ? [current.artist, current.album].filter(Boolean).join(' · ') : '还没有播放中的歌曲'}
          </p>
        </div>

        {/* 进度 */}
        <div className="mt-6 px-8">
          <SeekBar value={progress} max={duration} onSeek={seek} className="w-full" />
          <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-white/40">
            <span>{fmtDuration(progress)}</span>
            <span>{fmtDuration(duration)}</span>
          </div>
        </div>

        {/* 控制行 */}
        <div className="mt-3 flex items-center justify-between px-9">
          <button
            type="button"
            aria-label={shuffle ? '随机播放：开' : '随机播放：关'}
            onClick={() => setShuffle((v) => !v)}
            className={cn('p-2 transition active:scale-95', shuffle ? 'text-[#c084fc]' : 'text-white/70')}
          >
            <ShuffleIcon className="h-6 w-6" />
          </button>
          <button
            type="button"
            aria-label="上一首"
            onClick={() => playAt(index - 1)}
            className="p-2 text-white/90 transition active:scale-95"
          >
            <PrevIcon className="h-7 w-7" />
          </button>
          <button
            type="button"
            onClick={() => void togglePlay()}
            aria-label={playing ? '暂停' : '播放'}
            className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-gradient-to-br from-[#e879f9] via-[#a855f7] to-[#22d3ee] text-white shadow-[0_0_36px_rgba(168,85,247,.6)] transition active:scale-95"
          >
            {loadingTrack ? (
              <span className="text-[11px]">…</span>
            ) : playing ? (
              <PauseIcon className="h-8 w-8" />
            ) : (
              <PlayIcon className="ml-1 h-8 w-8" />
            )}
          </button>
          <button
            type="button"
            aria-label="下一首"
            onClick={() => playAt(index + 1)}
            className="relative p-2 text-white/90 transition active:scale-95"
          >
            <NextIcon className="h-7 w-7" />
            {hasNext ? <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#f472b6]" /> : null}
          </button>
          <button
            type="button"
            aria-label="循环模式"
            onClick={() => setRepeat((m) => (m === 'all' ? 'one' : m === 'one' ? 'off' : 'all'))}
            className={cn('p-2 transition active:scale-95', repeat !== 'off' ? 'text-[#67e8f9]' : 'text-white/70')}
          >
            <RepeatIcon one={repeat === 'one'} className="h-6 w-6" />
          </button>
        </div>

        {/* 接下来播放 */}
        <div className="mt-6">
          <div className="flex items-center justify-between px-8">
            <span className="text-[15px] font-semibold text-white/90">接下来播放 · 为你推荐</span>
            <button
              type="button"
              onClick={() => setQueueOpen(true)}
              className="flex items-center gap-0.5 text-[11.5px] text-white/45"
            >
              更多
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
          <div
            className="mt-3 flex snap-x gap-3 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ paddingLeft: 32, paddingRight: 32 }}
          >
            {(queue.length ? queue.slice(index + 1).concat(queue.slice(0, index)) : []).slice(0, 6).map((track, i) => (
              <button
                key={`${track.id || track.name}-next-${i}`}
                type="button"
                onClick={() => playAt(queue.findIndex((t) => trackKey(t) === trackKey(track)))}
                className="w-[116px] shrink-0 snap-start rounded-[18px] border border-white/[0.12] bg-white/[0.07] p-2 text-left backdrop-blur-xl"
              >
                <span className="block aspect-square w-full overflow-hidden rounded-[12px]">
                  <Cover track={track} className="h-full w-full" />
                </span>
                <span className="mt-2 block truncate text-[11.5px] text-white/85">{track.name}</span>
                <span className="block truncate text-[10px] text-white/35">{track.artist}</span>
              </button>
            ))}
            {!queue.length ? (
              <p className="px-1 py-6 text-[11.5px] text-white/35">先播一首，这里会显示接下来的曲目</p>
            ) : null}
          </div>
        </div>
        <div className="h-[calc(env(safe-area-inset-bottom)+28px)]" />
      </div>
    </div>

      <MusicMenu
        open={menuOpen}
        onClose={() => {
          setMenuOpen(false);
          setCategory(null);
        }}
        onSearchOpen={() => {
          setMenuOpen(false);
          setLibraryOpen(true);
          setTab('search');
        }}
        onQuick={onQuick}
        stations={STATIONS}
        covers={stationCovers}
        busyStation={busyStation}
        onPlayStation={onPlayStation}
        category={category}
        onCloseCategory={() => setCategory(null)}
        onPlayCategoryAll={onPlayCategoryAll}
        onPlayCategoryTrack={onPlayCategoryTrack}
        favoriteCount={favorites.length}
        recentCount={recent.length}
      />

      <MusicLibrary
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        query={query}
        onQueryChange={setQuery}
        onSearch={() => void search()}
        searching={searching}
        source={source}
        onSourceChange={setSource}
        quality={quality}
        onQualityChange={setQuality}
        tab={tab}
        onTabChange={setTab}
        results={results}
        favorites={favorites}
        recent={recent}
        current={current}
        playing={playing}
        onPlay={(track, list, i) => {
          setLibraryOpen(false);
          void startPlay(track, { list, index: i, title: tab === 'favorite' ? '我喜欢的' : tab === 'recent' ? '最近播放' : '搜索结果' });
        }}
        onToggleFavorite={toggleFavorite}
        isFavorite={isFavoriteTrack}
      />

      {/* 播放列表 */}
      {queueOpen ? (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <button
            type="button"
            aria-label="关闭播放列表"
            onClick={() => setQueueOpen(false)}
            className="music-fade absolute inset-0 bg-black/45"
          />
          <div className="music-sheet relative flex max-h-[70dvh] flex-col overflow-hidden rounded-t-[26px] bg-[#241b15] text-white">
            <div className="flex items-center justify-between px-5 pb-3 pt-4">
              <span className="text-[14px] font-semibold">
                播放列表 <span className="text-white/45">{queue.length}</span>
              </span>
              <button type="button" onClick={() => setQueueOpen(false)} className="rounded-full p-1.5 text-white/60">
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+14px)]">
              {queue.map((track, i) => (
                <button
                  key={`${trackKey(track)}-q-${i}`}
                  type="button"
                  onClick={() => {
                    playAt(i);
                    setQueueOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 px-5 py-2.5 text-left',
                    i === index ? 'bg-white/[0.08]' : ''
                  )}
                >
                  <span className="w-5 shrink-0 text-center text-[11px] tabular-nums text-white/35">
                    {i === index && playing ? '♪' : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-[13px]', i === index ? 'text-white' : 'text-white/85')}>
                      {track.name}
                    </span>
                    <span className="block truncate text-[11px] text-white/40">{track.artist}</span>
                  </span>
                </button>
              ))}
              {!queue.length ? <p className="px-5 py-10 text-center text-xs text-white/40">播放列表还是空的</p> : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* 更多 */}
      {moreOpen ? (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <button
            type="button"
            aria-label="关闭更多"
            onClick={() => setMoreOpen(false)}
            className="music-fade absolute inset-0 bg-black/45"
          />
          <div className="music-sheet relative overflow-hidden rounded-t-[26px] bg-[#241b15] pb-[calc(env(safe-area-inset-bottom)+8px)] text-white">
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <span className="text-[14px] font-semibold">更多</span>
              <button type="button" onClick={() => setMoreOpen(false)} className="rounded-full p-1.5 text-white/60">
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>
            {[
              {
                label: current && isFavoriteTrack(current) ? '取消收藏' : '收藏这首歌',
                disabled: !current,
                onClick: () => {
                  if (current) toggleFavorite(current);
                  setMoreOpen(false);
                },
              },
              { label: '找相似歌曲', disabled: !current || similarLoading, onClick: () => { setMoreOpen(false); void findSimilar(); } },
              { label: '播放列表', disabled: false, onClick: () => { setMoreOpen(false); setQueueOpen(true); } },
              { label: `音质：${qualityMeta.label}（${qualityMeta.hint}）`, disabled: false, onClick: cycleQuality },
              {
                label: shuffle ? '随机播放：开' : '随机播放：关',
                disabled: false,
                onClick: () => {
                  setShuffle((v) => !v);
                  setMoreOpen(false);
                },
              },
              {
                label: repeat === 'all' ? '列表循环' : repeat === 'one' ? '单曲循环' : '顺序播放',
                disabled: false,
                onClick: () => setRepeat((m) => (m === 'all' ? 'one' : m === 'one' ? 'off' : 'all')),
              },
              { label: '分享', disabled: false, onClick: () => { setMoreOpen(false); void share(); } },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={item.disabled}
                onClick={item.onClick}
                className="flex w-full items-center justify-between px-5 py-3.5 text-left text-[14px] text-white/90 transition active:bg-white/5 disabled:opacity-40"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => {
          const audio = e.currentTarget;
          setProgress(audio.currentTime);
          setPositionState(audio.duration || 0, audio.currentTime);
        }}
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          setDuration(audio.duration || 0);
          setPositionState(audio.duration || 0, audio.currentTime);
        }}
        onPlay={() => {
          setPlaying(true);
          setPlaybackState('playing');
        }}
        onPause={() => {
          setPlaying(false);
          setPlaybackState('paused');
        }}
        onEnded={handleEnded}
        onError={() => {
          if (current && !loadingTrack) toast('播放中断，试试下一首', 'warning');
        }}
      />

      {view !== 'player' ? (
      <MusicTabBar
        onDark
        hasTrack={Boolean(current)}
        active={view === 'home' ? 'discover' : undefined}
        onHome={() => {
          setMenuOpen(false);
          setCategory(null);
          setQueueOpen(false);
          setMoreOpen(false);
          router.push('/');
        }}
        onDiscover={() => setView('home')}
        onSearch={() => {
          setLibraryOpen(true);
          setTab('search');
        }}
        onPlayer={() => setView('player')}
      />
      ) : null}
    </>
  );
}
