'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Track } from './types';
import { favoriteKey, trackKey } from './types';
import { coverSrc } from './cover';
import {
  clearNowPlaying,
  mediaSessionAvailable,
  setNowPlaying,
  setPlaybackState,
  setPositionState,
} from '@/lib/media-session';
import { installNativeMediaControl, registerNativeMediaHandler } from '@/lib/native-media';

/**
 * 全站音乐播放器状态。
 *
 * - 音频元素是模块级单例，切页面不会中断播放（听歌 → 短剧/我的 仍能继续听）；
 * - 曲目播放前先解析直链：精选曲库条目按「歌名 + 歌手」现搜，失败时提示而不再空转；
 * - 收藏、最近听过、音量、循环模式持久化到 localStorage。
 */

export type RepeatMode = 'off' | 'all' | 'one';

interface MusicStore {
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  loading: boolean;
  trial: boolean;
  error: string | null;
  progress: number;
  duration: number;
  volume: number;
  repeat: RepeatMode;
  fullOpen: boolean;
  musicBarMinimized: boolean;
  myPlaylistsOpen: boolean;
  playlistOpen: string | null;
  favorites: string[];
  favoriteTracks: Track[];
  recent: Track[];
  playCounts: Record<string, number>;

  play: (track: Track, queue?: Track[]) => void;
  toggle: () => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  cycleRepeat: () => void;
  toggleFavorite: (track?: Track | null) => void;
  isFavorite: (track?: Track | null) => boolean;
  openFull: () => void;
  closeFull: () => void;
  setMusicBarMinimized: (minimized: boolean) => void;
  toggleMusicBarMinimized: () => void;
  setMyPlaylistsOpen: (open: boolean) => void;
  openPlaylist: (id: string) => void;
  closePlaylist: () => void;
  clearError: () => void;
  removeRecent: (track: Track) => void;
  clearRecent: () => void;
  stop: () => void;
  onEnded: () => void;
}

let audio: HTMLAudioElement | null = null;
let resolveSeq = 0;
let lastPositionSync = 0;
let consecutiveErrors = 0;
let switchingSource = false;
let nowPlayingSyncTimer: ReturnType<typeof setTimeout> | null = null;

interface CachedPlayable {
  track: Track;
  url: string;
  trial: boolean;
  expiresAt: number;
}

const RESOLVED_CACHE_TTL = 10 * 60 * 1000;
const resolvedCache = new Map<string, CachedPlayable>();
const prefetchingKeys = new Set<string>();

function getCachedPlayable(track: Track): CachedPlayable | null {
  const key = favoriteKey(track);
  const hit = resolvedCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    resolvedCache.delete(key);
    return null;
  }
  return hit;
}

function setCachedPlayable(track: Track, value: { track: Track; url: string; trial: boolean }) {
  const entry: CachedPlayable = {
    ...value,
    expiresAt: Date.now() + RESOLVED_CACHE_TTL,
  };
  resolvedCache.set(favoriteKey(track), entry);
  resolvedCache.set(favoriteKey(value.track), entry);
}

function syncMusicMetadata(track: Track | null) {
  if (!track) {
    clearNowPlaying();
    return;
  }
  setNowPlaying({
    title: track.name,
    artist: track.artist || '未知歌手',
    album: track.album || '影小集音乐',
    artwork: coverSrc(track) || track.cover || '/icons/icon-512.png',
  });
}

const MEDIA_ACTIONS: MediaSessionAction[] = [
  'play',
  'pause',
  'previoustrack',
  'nexttrack',
  'seekto',
  'seekbackward',
  'seekforward',
  'stop',
];

function registerMusicMediaHandlers() {
  if (!mediaSessionAvailable()) return;
  const ms = navigator.mediaSession;
  const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      /* 部分浏览器/iOS WebKit 不支持特定 action，忽略 */
    }
  };

  setHandler('play', () => {
    const state = useMusicPlayer.getState();
    if (!state.playing) state.toggle();
  });
  setHandler('pause', () => {
    const state = useMusicPlayer.getState();
    if (state.playing) state.toggle();
  });
  setHandler('previoustrack', () => useMusicPlayer.getState().prev());
  setHandler('nexttrack', () => useMusicPlayer.getState().next(false));
  setHandler('seekto', (details) => {
    if (typeof details.seekTime === 'number') {
      useMusicPlayer.getState().seek(details.seekTime);
    }
  });
  setHandler('seekbackward', (details) => {
    const state = useMusicPlayer.getState();
    state.seek(Math.max(0, state.progress - (details.seekOffset || 10)));
  });
  setHandler('seekforward', (details) => {
    const state = useMusicPlayer.getState();
    state.seek(state.progress + (details.seekOffset || 10));
  });
  setHandler('stop', () => useMusicPlayer.getState().stop());
}

function clearMusicMediaHandlers() {
  if (!mediaSessionAvailable()) return;
  for (const action of MEDIA_ACTIONS) {
    try {
      navigator.mediaSession.setActionHandler(action, null);
    } catch {
      /* 忽略 */
    }
  }
}

/**
 * iOS 自动连播切换 audio.src 会短暂重置系统媒体会话，
 * 出声后再补推一次元数据/播放状态，避免控制中心卡片停留在空态或上一首。
 */
function republishNowPlaying(delay = 250) {
  if (typeof window === 'undefined') return;
  if (nowPlayingSyncTimer) clearTimeout(nowPlayingSyncTimer);
  nowPlayingSyncTimer = setTimeout(() => {
    nowPlayingSyncTimer = null;
    const state = useMusicPlayer.getState();
    if (!state.current || !audio || audio.paused || audio.ended) return;
    registerMusicMediaHandlers();
    syncMusicMetadata(state.current);
    setPlaybackState('playing');
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setPositionState(audio.duration, audio.currentTime, audio.playbackRate || 1);
    }
  }, delay);
}

let visibilityBound = false;

function ensureAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (audio) {
    if (!audio.isConnected && document.body) {
      document.body.appendChild(audio);
    }
    return audio;
  }
  const el = document.createElement('audio');
  el.preload = 'auto';
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', '');
  // 不用 display:none：部分 iOS Safari 版本会对彻底隐藏的 audio 不挂 Control Center「正在播放」卡片，
  // 改用 1px 移出屏幕的方式隐藏（同样不可见，但保留系统媒体会话感知）
  el.style.cssText = 'position:fixed;left:-9999px;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  el.setAttribute('aria-hidden', 'true');
  el.tabIndex = -1;
  if (document.body) {
    document.body.appendChild(el);
  } else {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        if (!el.isConnected && document.body) document.body.appendChild(el);
      },
      { once: true }
    );
  }
  el.volume = useMusicPlayer.getState().volume;
  el.addEventListener('timeupdate', () => {
    const currentTime = el.currentTime;
    useMusicPlayer.setState({ progress: currentTime });
    if (currentTime > 3) prefetchNextTrack();
    if (Math.abs(currentTime - lastPositionSync) >= 1) {
      lastPositionSync = currentTime;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setPositionState(el.duration, currentTime, el.playbackRate || 1);
      }
    }
  });
  el.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      useMusicPlayer.setState({ duration: el.duration });
      setPositionState(el.duration, el.currentTime, el.playbackRate || 1);
    }
    syncMusicMetadata(useMusicPlayer.getState().current);
  });
  el.addEventListener('durationchange', () => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      useMusicPlayer.setState({ duration: el.duration });
      setPositionState(el.duration, el.currentTime, el.playbackRate || 1);
    }
  });
  el.addEventListener('seeked', () => {
    lastPositionSync = el.currentTime;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setPositionState(el.duration, el.currentTime, el.playbackRate || 1);
    }
  });
  el.addEventListener('playing', () => {
    consecutiveErrors = 0;
    switchingSource = false;
    useMusicPlayer.setState({ playing: true, loading: false, error: null });
    registerMusicMediaHandlers();
    syncMusicMetadata(useMusicPlayer.getState().current);
    setPlaybackState('playing');
    lastPositionSync = el.currentTime;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setPositionState(el.duration, el.currentTime, el.playbackRate || 1);
    }
    republishNowPlaying();
    prefetchNextTrack();
  });
  el.addEventListener('pause', () => {
    // 切歌/换 src 瞬间浏览器会触发 pause，不能把系统媒体会话置为 paused
    if (el.ended || switchingSource) return;
    useMusicPlayer.setState({ playing: false });
    if (useMusicPlayer.getState().current) {
      setPlaybackState('paused');
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setPositionState(el.duration, el.currentTime, el.playbackRate || 1);
      }
    }
  });
  el.addEventListener('waiting', () => {
    useMusicPlayer.setState({ loading: true });
  });
  el.addEventListener('error', () => {
    if (!el.src) return;
    const { current, queue } = useMusicPlayer.getState();
    if (current) resolvedCache.delete(favoriteKey(current));
    if (queue.length > 1 && consecutiveErrors < Math.min(queue.length - 1, 3)) {
      consecutiveErrors += 1;
      useMusicPlayer.getState().next(true);
      return;
    }
    useMusicPlayer.setState({ playing: false, loading: false, error: '音频加载失败，换一首试试' });
    setPlaybackState('paused');
  });
  el.addEventListener('ended', () => useMusicPlayer.getState().onEnded());
  if (!visibilityBound && typeof document !== 'undefined') {
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      const state = useMusicPlayer.getState();
      if (document.hidden && state.current && state.playing) {
        registerMusicMediaHandlers();
        syncMusicMetadata(state.current);
        setPlaybackState('playing');
        if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
          setPositionState(audio.duration, audio.currentTime, audio.playbackRate || 1);
        }
      }
    });
  }
  audio = el;
  return el;
}

function isSameTrack(a: Track, b: Track | null): boolean {
  if (!b) return false;
  return trackKey(a) === trackKey(b) || favoriteKey(a) === favoriteKey(b);
}

/** 通过服务端代理把「歌名 + 歌手」解析成可播放直链 */
export async function resolvePlayable(
  track: Track,
  opts: { allowPreview?: boolean } = {}
): Promise<{ track: Track; url: string; trial: boolean }> {
  const allowPreview = opts.allowPreview !== false;

  const fetchResolvedUrl = async (target: Track): Promise<{ track: Track; url: string; trial: boolean } | null> => {
    if (!target.id || !target.source) return null;
    try {
      const res = await fetch(
        `/api/music?type=url&source=${encodeURIComponent(target.source)}&id=${encodeURIComponent(target.id)}&br=320&name=${encodeURIComponent(target.name)}&artist=${encodeURIComponent(target.artist)}`
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; url?: string; trial?: boolean; error?: string };
      if (!data?.url) return null;
      if (!allowPreview && data.trial) return null;
      return { track: target, url: data.url, trial: Boolean(data.trial) };
    } catch {
      return null;
    }
  };

  // 播放允许使用试听直链；下载（allowPreview=false）跳过试听，继续找完整音源
  if (track.previewUrl && allowPreview) return { track, url: track.previewUrl, trial: true };

  const direct = await fetchResolvedUrl(track);
  if (direct) return direct;

  const query = `${track.name} ${track.artist}`.trim();
  if (!query) throw new Error('音源暂不可用');
  const normalized = (s: string) => s.replace(/[\s（(].*?[)）]/g, '').trim();
  const targetName = normalized(track.name);
  let previewFallback: { track: Track; url: string; trial: boolean } | null = null;
  let lastError: string | undefined;

  // 逐个兜底源搜索：先网易，再酷我（服务端内部还会兜底 iTunes）
  for (const source of ['netease', 'kuwo']) {
    let data: { ok?: boolean; list?: Track[]; error?: string };
    try {
      const res = await fetch(`/api/music?type=search&source=${source}&name=${encodeURIComponent(query)}&count=8`);
      data = (await res.json()) as { ok?: boolean; list?: Track[]; error?: string };
    } catch {
      continue;
    }
    const list = data?.list ?? [];
    if (!list.length) {
      lastError = lastError || data?.error;
      continue;
    }
    const exact = list.filter((t) => normalized(t.name) === targetName);
    const partial = list.filter((t) => normalized(t.name) !== targetName && normalized(t.name).includes(targetName));
    const rest = list.filter((t) => !exact.includes(t) && !partial.includes(t));
    const candidates = [...exact, ...partial, ...rest].slice(0, 5);

    for (const hit of candidates) {
      if (!hit.id) continue;
      const merged: Track = { ...track, ...hit, duration: hit.duration || track.duration };
      if (merged.previewUrl) {
        if (allowPreview && !previewFallback) previewFallback = { track: merged, url: merged.previewUrl, trial: true };
        continue;
      }
      const resolved = await fetchResolvedUrl(merged);
      if (resolved) return resolved;
    }
  }

  if (previewFallback) return previewFallback;
  throw new Error(lastError || '该曲目暂无可用音源');
}

function prefetchNextTrack() {
  const { queue, index, repeat } = useMusicPlayer.getState();
  if (queue.length <= 1 || repeat === 'one') return;
  const last = index >= queue.length - 1;
  if (last && repeat === 'off') return;
  const nextTrack = queue[last ? 0 : index + 1];
  if (!nextTrack) return;
  const key = favoriteKey(nextTrack);
  if (getCachedPlayable(nextTrack) || prefetchingKeys.has(key)) return;
  prefetchingKeys.add(key);
  void resolvePlayable(nextTrack)
    .then((resolved) => {
      setCachedPlayable(nextTrack, resolved);
    })
    .catch(() => {
      /* 预解析失败时静默忽略，切歌时再重试 */
    })
    .finally(() => {
      prefetchingKeys.delete(key);
    });
}

async function playResolved(el: HTMLAudioElement, track: Track, resolved: { track: Track; url: string; trial: boolean }, seq: number) {
  // 解析出的真实曲目信息回填队列，列表里也能显示封面/时长
  useMusicPlayer.setState((state) => ({
    current: resolved.track,
    queue: state.queue.map((t) => (isSameTrack(t, track) ? resolved.track : t)),
    trial: resolved.trial,
    duration: resolved.track.duration ?? 0,
  }));
  registerMusicMediaHandlers();
  syncMusicMetadata(resolved.track);

  switchingSource = true;
  el.src = resolved.url;
  el.volume = useMusicPlayer.getState().volume;
  // 同步发起 play()，确保在 ended 事件栈内保留 iOS/移动端后台播放权限
  const playPromise = el.play();
  const watchdog = setTimeout(() => {
    if (seq === resolveSeq && useMusicPlayer.getState().loading) {
      useMusicPlayer.setState({ loading: false, error: '音频加载较慢，请检查网络后重试' });
    }
  }, 12_000);
  try {
    await playPromise;
  } catch (err) {
    if (seq === resolveSeq) switchingSource = false;
    throw err;
  } finally {
    clearTimeout(watchdog);
  }
  if (seq !== resolveSeq) {
    el.pause();
    return;
  }
  consecutiveErrors = 0;
  switchingSource = false;
  // iOS Safari 只在真正出声播放后才把会话挂到控制中心/锁屏：播放确认后再同步一次元数据与状态
  registerMusicMediaHandlers();
  syncMusicMetadata(useMusicPlayer.getState().current ?? resolved.track);
  setPlaybackState('playing');
  if (Number.isFinite(el.duration) && el.duration > 0) {
    setPositionState(el.duration, el.currentTime, el.playbackRate || 1);
  }
  useMusicPlayer.setState({ playing: true, loading: false });
  republishNowPlaying();
}

async function loadAndPlay(track: Track, auto = false) {
  const el = ensureAudio();
  if (!el) return;
  const seq = ++resolveSeq;
  useMusicPlayer.setState({
    loading: true,
    error: null,
    progress: 0,
    duration: track.duration ?? 0,
    playing: false,
  });
  try {
    const cached = getCachedPlayable(track);
    if (cached) {
      await playResolved(el, track, cached, seq);
      return;
    }
    const resolved = await resolvePlayable(track);
    if (seq !== resolveSeq) return;
    setCachedPlayable(track, resolved);
    await playResolved(el, track, resolved, seq);
  } catch (err) {
    if (seq !== resolveSeq) return;
    resolvedCache.delete(favoriteKey(track));
    const raw = err instanceof Error ? err.message : '';
    // 浏览器自动播放拦截属于常见行为，直接在暂停态等用户点播放，不弹提示
    if (/interact|NotAllowedError/i.test(raw)) {
      useMusicPlayer.setState({ loading: false, playing: false, error: '' });
      return;
    }
    const { queue } = useMusicPlayer.getState();
    if (auto && queue.length > 1 && consecutiveErrors < Math.min(queue.length - 1, 3)) {
      consecutiveErrors += 1;
      useMusicPlayer.getState().next(true);
      return;
    }
    const message = /supported source|not supported|no supported/i.test(raw)
      ? '当前音频格式不受支持'
      : /音源|暂无可用|不可用/.test(raw)
        ? raw
        : '音频加载失败，换一首试试';
    useMusicPlayer.setState({ loading: false, playing: false, error: message });
  }
}

/** 持久化字段：只存用户资产（收藏/最近听过/播放次数）与偏好，不存播放进度 */
type PersistedMusic = Pick<MusicStore, 'volume' | 'repeat' | 'favorites' | 'favoriteTracks' | 'recent' | 'playCounts'>;

export const useMusicPlayer = create<MusicStore>()(
  persist<MusicStore, [], [], PersistedMusic>(
    (set, get) => ({
      queue: [],
      index: -1,
      current: null,
      playing: false,
      loading: false,
      trial: false,
      error: null,
      progress: 0,
      duration: 0,
      volume: 0.8,
      repeat: 'all',
      fullOpen: false,
      musicBarMinimized: false,
      myPlaylistsOpen: false,
      playlistOpen: null,
      favorites: [],
      favoriteTracks: [],
      recent: [],
      playCounts: {},

      play: (track, queue) => {
        consecutiveErrors = 0;
        const base = queue && queue.length ? queue : get().queue;
        const inQueue = base.findIndex((t) => isSameTrack(t, track));
        const list = inQueue >= 0 || base.length === 0 ? base : [...base, track];
        const idx = inQueue >= 0 ? inQueue : Math.max(0, list.length - 1);
        const key = favoriteKey(track);
        set((state) => ({
          queue: list.length ? list : [track],
          index: idx,
          current: track,
          error: null,
          recent: [track, ...state.recent.filter((t) => !isSameTrack(t, track))].slice(0, 30),
          playCounts: { ...state.playCounts, [key]: (state.playCounts[key] ?? 0) + 1 },
        }));
        // 在点击事件的同步栈里先写入 Media Session 元数据：iOS Safari 对控制中心卡片的接管更可靠
        registerMusicMediaHandlers();
        syncMusicMetadata(track);
        void loadAndPlay(track, false);
      },

      toggle: () => {
        const el = ensureAudio();
        const state = get();
        if (!el) return;
        if (!state.current) {
          // 什么都没选：直接播最近听过或第一首推荐
          const fallback = state.recent[0];
          if (fallback) get().play(fallback, [fallback]);
          return;
        }
        if (state.playing) {
          el.pause();
          set({ playing: false });
          return;
        }
        consecutiveErrors = 0;
        if (el.src && el.src !== window.location.href) {
          registerMusicMediaHandlers();
          syncMusicMetadata(state.current);
          void el.play().then(
            () => set({ playing: true, error: null }),
            () => set({ error: '音频加载失败，换一首试试' })
          );
          return;
        }
        void loadAndPlay(state.current, false);
      },

      next: (auto = false) => {
        const { queue, index, repeat } = get();
        if (queue.length === 0) return;
        if (!auto) consecutiveErrors = 0;
        const last = index >= queue.length - 1;
        if (last && repeat === 'off' && auto) {
          set({ playing: false, progress: 0 });
          return;
        }
        const nextIndex = last ? 0 : index + 1;
        const track = queue[nextIndex];
        const key = favoriteKey(track);
        set((state) => ({
          index: nextIndex,
          current: track,
          recent: [track, ...state.recent.filter((t) => !isSameTrack(t, track))].slice(0, 30),
          playCounts: { ...state.playCounts, [key]: (state.playCounts[key] ?? 0) + 1 },
        }));
        // 自动连播/手动切歌都先把新曲目写进系统媒体会话，避免解析音源期间卡片停留在旧歌或空态
        registerMusicMediaHandlers();
        syncMusicMetadata(track);
        void loadAndPlay(track, auto);
      },

      prev: () => {
        const { queue, index, progress } = get();
        if (queue.length === 0) return;
        consecutiveErrors = 0;
        // 播放超过 3 秒先回到本曲开头（与主流播放器一致）
        if (progress > 3) {
          get().seek(0);
          return;
        }
        const prevIndex = index <= 0 ? queue.length - 1 : index - 1;
        const track = queue[prevIndex];
        set({ index: prevIndex, current: track });
        registerMusicMediaHandlers();
        syncMusicMetadata(track);
        void loadAndPlay(track, false);
      },

      seek: (seconds) => {
        const el = ensureAudio();
        if (!el) return;
        const target = Math.max(0, Math.min(seconds, el.duration || seconds));
        try {
          el.currentTime = target;
          set({ progress: target });
        } catch {
          /* 元数据未就绪时忽略 */
        }
      },

      setVolume: (volume) => {
        const v = Math.max(0, Math.min(1, volume));
        const el = ensureAudio();
        if (el) el.volume = v;
        set({ volume: v });
      },

      cycleRepeat: () =>
        set((state) => ({
          repeat: state.repeat === 'all' ? 'one' : state.repeat === 'one' ? 'off' : 'all',
        })),

      toggleFavorite: (track) => {
        const target = track ?? get().current;
        if (!target) return;
        const key = favoriteKey(target);
        set((state) => {
          const exists = state.favorites.includes(key);
          return {
            favorites: exists
              ? state.favorites.filter((k) => k !== key)
              : [key, ...state.favorites],
            favoriteTracks: exists
              ? state.favoriteTracks.filter((t) => favoriteKey(t) !== key)
              : [target, ...state.favoriteTracks.filter((t) => favoriteKey(t) !== key)],
          };
        });
      },

      isFavorite: (track) => {
        const target = track ?? get().current;
        if (!target) return false;
        return get().favorites.includes(favoriteKey(target));
      },

      openFull: () => set({ fullOpen: true }),
      closeFull: () => set({ fullOpen: false }),
      setMusicBarMinimized: (minimized) => set({ musicBarMinimized: minimized }),
      toggleMusicBarMinimized: () => set((state) => ({ musicBarMinimized: !state.musicBarMinimized })),
      setMyPlaylistsOpen: (open) => set({ myPlaylistsOpen: open }),
      openPlaylist: (id) => set({ playlistOpen: id }),
      closePlaylist: () => set({ playlistOpen: null }),
      clearError: () => set({ error: null }),
      removeRecent: (track) =>
        set((state) => ({ recent: state.recent.filter((t) => !isSameTrack(t, track)) })),
      clearRecent: () => set({ recent: [] }),

      stop: () => {
        resolveSeq += 1;
        lastPositionSync = 0;
        clearMusicMediaHandlers();
        clearNowPlaying();
        if (audio) {
          audio.pause();
          try {
            audio.currentTime = 0;
          } catch {
            /* ignore */
          }
          audio.removeAttribute('src');
          audio.load();
        }
        set({
          current: null,
          playing: false,
          loading: false,
          trial: false,
          error: null,
          progress: 0,
          duration: 0,
          fullOpen: false,
        });
      },

      onEnded: () => {
        const { repeat } = get();
        if (repeat === 'one') {
          get().seek(0);
          const el = ensureAudio();
          registerMusicMediaHandlers();
          syncMusicMetadata(get().current);
          setPlaybackState('playing');
          void el?.play();
          republishNowPlaying();
          return;
        }
        get().next(true);
      },
    }),
    {
      name: 'libretv-music-player',
      skipHydration: true,
      partialize: (state) => ({
        volume: state.volume,
        repeat: state.repeat,
        favorites: state.favorites,
        favoriteTracks: state.favoriteTracks,
        recent: state.recent,
        playCounts: state.playCounts,
      }),
    }
  )
);

/** 在客户端挂载后恢复本地状态（收藏/最近听过/音量） */
export function hydrateMusicPlayer(): void {
  if (typeof window === 'undefined') return;
  void useMusicPlayer.persist.rehydrate();
}

/**
 * 原生通知栏按钮（播放/暂停/上下首/进度）回到网页播放器。
 * 只在有当前曲目时接管：视频页打开时会注册优先级更高的控制器。
 */
if (typeof window !== 'undefined') {
  installNativeMediaControl();
  registerNativeMediaHandler((action) => {
    const state = useMusicPlayer.getState();
    if (!state.current) return false;
    if (action === 'play') {
      if (!state.playing) state.toggle();
      return true;
    }
    if (action === 'pause') {
      if (state.playing) state.toggle();
      return true;
    }
    if (action === 'next') {
      state.next(false);
      return true;
    }
    if (action === 'prev') {
      state.prev();
      return true;
    }
    if (action === 'stop') {
      state.stop();
      return true;
    }
    if (action.startsWith('seek:')) {
      const ms = Number(action.slice(5));
      if (Number.isFinite(ms) && ms >= 0) state.seek(ms / 1000);
      return true;
    }
    return false;
  });
}
