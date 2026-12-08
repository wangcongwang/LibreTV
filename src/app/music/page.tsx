'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from '@/components/header';
import { useToast } from '@/components/toast';
import { cn } from '@/lib/utils';
import { parseLrc, mergeTranslation, type LyricLine } from '@/lib/music/lrc';
import {
  MUSIC_SOURCES,
  QUALITY_OPTIONS,
  trackKey,
  type MusicSource,
  type RepeatMode,
  type Track,
} from '@/lib/music/types';
import { Cover, proxiedCover } from '@/components/music/cover';
import { NowPlaying } from '@/components/music/now-playing';
import {
  HeartIcon,
  MusicNoteIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  QueueIcon,
  CloseIcon,
} from '@/components/music/icons';

const FAV_KEY = 'libretv-music-favorites';
const RECENT_KEY = 'libretv-music-recent';
const MAX_RECENT = 50;

function readList(key: string): Track[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(raw) ? (raw as Track[]).filter((t) => t && t.id) : [];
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

function fmtDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function MusicPage() {
  const { toast } = useToast();
  const audioRef = useRef<HTMLAudioElement>(null);

  const [query, setQuery] = useState('');
  const [source, setSource] = useState<MusicSource>('netease');
  const [quality, setQuality] = useState<number>(320);
  const [tab, setTab] = useState<'search' | 'favorite' | 'recent'>('search');
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  const [favorites, setFavorites] = useState<Track[]>([]);
  const [recent, setRecent] = useState<Track[]>([]);

  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(-1);
  const [current, setCurrent] = useState<Track | null>(null);

  const [playing, setPlaying] = useState(false);
  const [loadingTrack, setLoadingTrack] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [actualQuality, setActualQuality] = useState<number | undefined>(undefined);

  const [lyric, setLyric] = useState<LyricLine[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('all');
  const [shuffle, setShuffle] = useState(false);
  const [similarLoading, setSimilarLoading] = useState(false);

  useEffect(() => {
    setFavorites(readList(FAV_KEY));
    setRecent(readList(RECENT_KEY));
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
    };
  }, []);

  const api = useCallback(async (params: Record<string, string | number>) => {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    const res = await fetch(`/api/music?${qs.toString()}`, { cache: 'no-store' });
    return (await res.json()) as { ok?: boolean; error?: string; [k: string]: unknown };
  }, []);

  const search = useCallback(async () => {
    const name = query.trim();
    if (!name) {
      toast('输入歌名、歌手或专辑再搜索', 'info');
      return;
    }
    setSearching(true);
    setTab('search');
    try {
      const data = await api({ type: 'search', source, name, count: 30 });
      if (!data.ok) throw new Error(data.error || '搜索失败');
      const list = ((data.list as Track[]) || []).map((t) => ({ ...t, source }));
      setResults(list);
      setSearched(true);
      if (!list.length) toast('没有找到相关歌曲，换个源试试', 'warning');
    } catch {
      toast('搜索失败，请稍后重试', 'error');
    } finally {
      setSearching(false);
    }
  }, [api, query, source, toast]);

  /** 解析播放地址；当前源不可用时按歌名+歌手自动换源（对应音乐台「播放失败自动换源」） */
  const resolvePlayUrl = useCallback(
    async (track: Track): Promise<{ url: string; br: number; via?: Track } | null> => {
      const tryUrl = async (s: MusicSource, id: string) => {
        const d = await api({ type: 'url', source: s, id, br: quality });
        return d.ok && d.url ? { url: String(d.url), br: Number(d.br) || quality } : null;
      };
      const direct = await tryUrl(track.source, track.id);
      if (direct) return direct;
      for (const s of MUSIC_SOURCES) {
        if (s.id === track.source) continue;
        const r = await api({ type: 'search', source: s.id, name: `${track.name} ${track.artist}`.trim(), count: 5 });
        const cand = (r.list as Track[] | undefined)?.[0];
        if (!cand) continue;
        const hit = await tryUrl(s.id, cand.id);
        if (hit) return { ...hit, via: { ...cand, source: s.id } };
      }
      return null;
    },
    [api, quality]
  );

  const loadLyric = useCallback(
    async (track: Track) => {
      setLyric([]);
      try {
        const d = await api({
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
    },
    [api]
  );

  const updateMediaSession = useCallback((track: Track, cover?: string) => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const art = proxiedCover(cover);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.name,
        artist: track.artist,
        album: track.album,
        artwork: art ? [{ src: new URL(art, window.location.origin).toString(), sizes: '500x500' }] : [],
      });
    } catch {
      /* 忽略 */
    }
  }, []);

  const startPlay = useCallback(
    async (track: Track, opts?: { list?: Track[]; index?: number }) => {
      if (opts?.list) {
        setQueue(opts.list);
        setIndex(opts.index ?? Math.max(opts.list.findIndex((t) => trackKey(t) === trackKey(track)), 0));
      } else if (typeof opts?.index === 'number') {
        setIndex(opts.index);
      }
      setLoadingTrack(true);
      try {
        const hit = await resolvePlayUrl(track);
        if (!hit) {
          toast(`「${track.name}」暂无可用音源`, 'error');
          return;
        }
        const finalTrack = hit.via ?? track;
        setCurrent(finalTrack);
        setActualQuality(hit.br);
        const audio = audioRef.current;
        if (audio) {
          audio.src = hit.url;
          try {
            await audio.play();
          } catch {
            toast('播放被浏览器拦截，请再点一次播放', 'warning');
          }
        }
        void loadLyric(finalTrack);
        updateMediaSession(finalTrack);
        void (async () => {
          const pic = await api({ type: 'pic', source: finalTrack.source, id: finalTrack.picId, size: 500 }).catch(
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
      } catch {
        toast('播放失败，请稍后重试', 'error');
      } finally {
        setLoadingTrack(false);
      }
    },
    [api, loadLyric, resolvePlayUrl, toast, updateMediaSession]
  );

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!current) {
      const start = results[0] || favorites[0] || recent[0];
      if (start) void startPlay(start, { list: results.length ? results : favorites.length ? favorites : recent });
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
  }, [current, favorites, recent, results, startPlay, toast]);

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
    if (!audio) return;
    audio.currentTime = sec;
    setProgress(sec);
  }, []);

  // 锁屏 / 耳机线控 / 键盘媒体键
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
  const isFavorite = Boolean(current && favorites.some((t) => trackKey(t) === trackKey(current)));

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

  /** 相似歌曲：以歌手为主、专辑为辅做二次检索（Embeat 声学推荐需自建服务，这里先用可落地的启发式） */
  const findSimilar = useCallback(async () => {
    if (!current || similarLoading) return;
    setSimilarLoading(true);
    try {
      const seen = new Set([trackKey(current), ...queue.map(trackKey)]);
      const picked: Track[] = [];
      for (const name of [current.artist, current.album].filter(Boolean)) {
        const d = await api({ type: 'search', source: current.source, name, count: 20 });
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
  }, [api, current, queue, similarLoading, toast]);

  const list = tab === 'search' ? results : tab === 'favorite' ? favorites : recent;

  const pageHint = useMemo(() => {
    if (tab === 'favorite') return favorites.length ? null : '还没有收藏，点歌曲右侧的心形即可收藏';
    if (tab === 'recent') return recent.length ? null : '播放过的歌曲会出现在这里';
    if (searched && !results.length) return '没有结果，换个关键字或音乐源';
    if (!searched) return '支持歌名、歌手、专辑；默认网易云，可切 JOOX / B站';
    return null;
  }, [favorites.length, recent.length, results.length, searched, tab]);

  return (
    <div className="relative min-h-screen bg-page text-content">
      <Header showSearch={false} showFilter={false} />

      <main className="mx-auto w-full max-w-3xl px-3 pb-44 pt-2 sm:px-4 sm:pb-32">
        {/* 顶部渐变主视觉 */}
        <section className="relative overflow-hidden rounded-3xl border border-line bg-card p-5 shadow-sm">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full bg-gradient-to-br from-[#2ee8b5]/35 via-[#33a8ff]/35 to-[#8b60ff]/35 blur-2xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-20 -left-10 h-44 w-44 rounded-full bg-gradient-to-br from-[#f04a85]/30 to-[#ff9952]/30 blur-2xl"
          />
          <div className="relative">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2ee8b5] via-[#8b60ff] to-[#f04a85] text-white shadow-md">
                <MusicNoteIcon className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-lg font-bold leading-tight">音乐</h1>
                <p className="text-[11px] text-muted">搜索 · 播放 · 歌词 · 收藏 · 自动换源</p>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <div className="relative flex-1">
                <MusicNoteIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void search();
                  }}
                  placeholder="搜歌名 / 歌手 / 专辑"
                  enterKeyHint="search"
                  className="h-10 w-full rounded-full border border-line bg-chip pl-9 pr-3 text-sm text-content outline-none placeholder:text-faint focus:border-accent/60"
                />
              </div>
              <button
                type="button"
                onClick={() => void search()}
                disabled={searching}
                className="h-10 shrink-0 rounded-full bg-accent px-4 text-sm font-medium text-on-accent transition hover:bg-accent-hover disabled:opacity-50"
              >
                {searching ? '搜索中' : '搜索'}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="inline-flex rounded-full bg-chip p-0.5">
                {MUSIC_SOURCES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSource(s.id)}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
                      source === s.id ? 'bg-surface text-content shadow-sm' : 'text-muted hover:text-content'
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-full bg-chip p-0.5">
                {QUALITY_OPTIONS.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    title={q.hint}
                    onClick={() => setQuality(q.value)}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
                      quality === q.value ? 'bg-surface text-content shadow-sm' : 'text-muted hover:text-content'
                    )}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 列表切换 */}
        <div className="mt-4 flex items-center gap-1 rounded-full bg-chip p-1">
          {(
            [
              { id: 'search', label: `搜索${results.length ? ` ${results.length}` : ''}` },
              { id: 'favorite', label: `收藏${favorites.length ? ` ${favorites.length}` : ''}` },
              { id: 'recent', label: `最近${recent.length ? ` ${recent.length}` : ''}` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'flex-1 rounded-full py-1.5 text-xs font-medium transition-colors',
                tab === t.id ? 'bg-surface text-content shadow-sm' : 'text-muted hover:text-content'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 列表 */}
        <div className="mt-3 overflow-hidden rounded-2xl border border-line bg-card">
          {list.length ? (
            list.map((track, i) => {
              const active = current ? trackKey(current) === trackKey(track) : false;
              return (
                <div
                  key={`${trackKey(track)}-${i}`}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2.5 transition-colors',
                    i > 0 && 'border-t border-line/70',
                    active ? 'bg-accent/5' : 'hover:bg-hover/40'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => void startPlay(track, { list, index: i })}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    aria-label={`播放 ${track.name}`}
                  >
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl">
                      <Cover track={track} className="h-full w-full" />
                      {active && playing ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45">
                          <span className="flex items-end gap-[2px]">
                            <i className="music-eq h-2 w-[3px] rounded-full bg-white" style={{ animationDelay: '0ms' }} />
                            <i className="music-eq h-3 w-[3px] rounded-full bg-white" style={{ animationDelay: '160ms' }} />
                            <i className="music-eq h-2 w-[3px] rounded-full bg-white" style={{ animationDelay: '320ms' }} />
                          </span>
                        </span>
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate text-sm font-medium', active ? 'text-accent' : 'text-content')}>
                        {track.name}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-muted">
                        {track.artist}
                        {track.album ? ` · ${track.album}` : ''}
                      </div>
                    </div>
                  </button>
                  <span className="hidden shrink-0 text-[10px] uppercase tracking-wide text-faint sm:block">
                    {MUSIC_SOURCES.find((s) => s.id === track.source)?.label ?? track.source}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(track)}
                    aria-label={favorites.some((t) => trackKey(t) === trackKey(track)) ? '取消收藏' : '收藏'}
                    className={cn(
                      'shrink-0 rounded-full p-2 transition-colors',
                      favorites.some((t) => trackKey(t) === trackKey(track))
                        ? 'text-rose-500'
                        : 'text-faint hover:text-content'
                    )}
                  >
                    <HeartIcon
                      filled={favorites.some((t) => trackKey(t) === trackKey(track))}
                      className="h-4 w-4"
                    />
                  </button>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2ee8b5]/25 via-[#8b60ff]/25 to-[#f04a85]/25 text-accent">
                <MusicNoteIcon className="h-6 w-6" />
              </span>
              <p className="text-xs text-muted">{pageHint}</p>
            </div>
          )}
        </div>

        <p className="mt-4 px-1 text-center text-[10px] leading-relaxed text-faint">
          音乐数据来自 GD 音乐台（music.gdstudio.xyz），仅供学习使用；请支持正版音乐。
        </p>
      </main>

      {/* 迷你播放器 */}
      {current ? (
        <div
          className={cn(
            'fixed inset-x-2 z-40 overflow-hidden rounded-2xl border border-line bg-surface/95 shadow-lg backdrop-blur',
            'bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.4rem)] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[22rem]'
          )}
        >
          <div className="h-0.5 w-full bg-line">
            <div
              className="h-full bg-gradient-to-r from-[#2ee8b5] via-[#8b60ff] to-[#f04a85] transition-[width]"
              style={{ width: `${duration ? Math.min((progress / duration) * 100, 100) : 0}%` }}
            />
          </div>
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            <button
              type="button"
              onClick={() => {
                setExpanded(true);
              }}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              aria-label="展开播放器"
            >
              <div className={cn('h-10 w-10 shrink-0 overflow-hidden rounded-full', playing && 'animate-disc')}>
                <Cover track={current} lazy={false} className="h-full w-full" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-content">{current.name}</div>
                <div className="truncate text-[10px] text-muted">
                  {loadingTrack ? '加载中…' : current.artist}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={playing ? '暂停' : '播放'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition active:scale-95"
            >
              {playing ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="ml-0.5 h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => playAt(index + 1)}
              aria-label="下一首"
              className="shrink-0 rounded-full p-1.5 text-muted transition hover:text-content"
            >
              <NextIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setQueueOpen(true)}
              aria-label="播放列表"
              className="shrink-0 rounded-full p-1.5 text-muted transition hover:text-content"
            >
              <QueueIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* 播放列表抽屉 */}
      {queueOpen ? (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="关闭播放列表"
            onClick={() => setQueueOpen(false)}
            className="absolute inset-0 bg-black/45"
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[70vh] overflow-hidden rounded-t-3xl border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
            <div className="flex items-center justify-between px-4 py-3">
              <div className="text-sm font-semibold">
                播放列表 <span className="text-muted">({queue.length})</span>
              </div>
              <button type="button" onClick={() => setQueueOpen(false)} className="rounded-full p-1.5 text-muted">
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[calc(70vh-3.5rem)] overflow-y-auto">
              {queue.map((track, i) => (
                <button
                  key={`${trackKey(track)}-q-${i}`}
                  type="button"
                  onClick={() => {
                    playAt(i);
                    setQueueOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors',
                    i === index ? 'bg-accent/10' : 'hover:bg-hover/50'
                  )}
                >
                  <span className="w-5 shrink-0 text-center text-[11px] tabular-nums text-faint">
                    {i === index && playing ? '♪' : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-sm', i === index ? 'text-accent' : 'text-content')}>
                      {track.name}
                    </span>
                    <span className="block truncate text-[11px] text-muted">{track.artist}</span>
                  </span>
                  <span className="w-10 shrink-0 text-right text-[10px] tabular-nums text-faint">
                    {i === index ? fmtDuration(duration) : ''}
                  </span>
                </button>
              ))}
              {!queue.length ? <p className="px-4 py-8 text-center text-xs text-muted">播放列表还是空的</p> : null}
            </div>
          </div>
        </div>
      ) : null}

      <NowPlaying
        open={expanded}
        track={current}
        playing={playing}
        progress={progress}
        duration={duration}
        quality={actualQuality}
        lyric={lyric}
        repeat={repeat}
        shuffle={shuffle}
        favorite={isFavorite}
        similarLoading={similarLoading}
        onClose={() => setExpanded(false)}
        onToggle={() => void togglePlay()}
        onPrev={() => playAt(index - 1)}
        onNext={() => playAt(index + 1)}
        onSeek={seek}
        onToggleFav={() => current && toggleFavorite(current)}
        onToggleShuffle={() => setShuffle((v) => !v)}
        onCycleRepeat={() => setRepeat((m) => (m === 'all' ? 'one' : m === 'one' ? 'off' : 'all'))}
        onOpenQueue={() => setQueueOpen(true)}
        onSimilar={() => void findSimilar()}
      />

      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={handleEnded}
        onError={() => {
          if (current && !loadingTrack) toast('播放中断，试试下一首', 'warning');
        }}
      />
    </div>
  );
}
