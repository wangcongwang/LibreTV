/**
 * 系统「正在播放」媒体会话：iOS 锁屏 / 灵动岛、Android 通知栏、桌面媒体键都读这一份数据。
 *
 * 说明：Web 页面只能写入系统级的 Now Playing 卡片，无法自定义灵动岛里的
 * Live Activity 外观——那需要原生 App + ActivityKit。这里保证标题、歌手、
 * 封面、播放状态和进度都齐全，灵动岛/锁屏展示的就是正确的曲目或剧集信息。
 */
export interface NowPlayingMeta {
  title: string;
  artist?: string;
  album?: string;
  /** 封面地址（同源或可跨域访问的绝对/相对路径） */
  artwork?: string;
}

interface NativeMediaBridge {
  update(title: string, artist: string, artwork: string, playing: boolean, positionMs: number, durationMs: number): void;
  clear(): void;
}

function nativeBridge(): NativeMediaBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { LibreMedia?: NativeMediaBridge }).LibreMedia;
}

/** 当前曲目与播放状态：原生通知栏需要 title/artist/封面/进度一整套，缺一项就出不来卡片 */
let currentMeta: NowPlayingMeta | null = null;
let currentPlaying = false;
let currentPosition = 0;
let currentDuration = 0;
let lastNativePushAt = 0;

/**
 * 同步给 Android 壳的原生「正在播放」。
 * 进度每秒都在变，但通知栏不需要这么勤：位置更新最多 1 秒推一次，标题/状态变化立即推。
 */
function pushNative(force: boolean): void {
  const bridge = nativeBridge();
  if (!bridge || !currentMeta) return;
  const now = Date.now();
  if (!force && now - lastNativePushAt < 1000) return;
  lastNativePushAt = now;
  try {
    bridge.update(
      currentMeta.title,
      currentMeta.artist || '',
      absolutize(currentMeta.artwork) || '',
      currentPlaying,
      Math.round(currentPosition * 1000),
      Math.round((Number.isFinite(currentDuration) ? currentDuration : 0) * 1000)
    );
  } catch {
    /* 桥接异常（老版本壳）直接忽略 */
  }
}

function absolutize(src?: string): string | undefined {
  if (!src) return undefined;
  try {
    return new URL(src, typeof window !== 'undefined' ? window.location.origin : 'http://localhost').toString();
  } catch {
    return undefined;
  }
}

export function mediaSessionAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

export function setNowPlaying(meta: NowPlayingMeta): void {
  currentMeta = meta;
  pushNative(true);
  if (!mediaSessionAvailable()) return;
  try {
    if (typeof MediaMetadata === 'undefined') return;
    const art = absolutize(meta.artwork);
    const fallback192 = absolutize('/icons/icon-192.png');
    const fallback512 = absolutize('/icons/icon-512.png');
    const artwork: MediaImage[] = [];
    if (art && art !== fallback192 && art !== fallback512) {
      // 封面用同源绝对地址（/api/cover 会 302 到图床），iOS 控制中心/锁屏按这个地址拉封面
      artwork.push({ src: art });
      artwork.push({ src: art, sizes: '256x256' });
    }
    if (fallback192) artwork.push({ src: fallback192, sizes: '192x192', type: 'image/png' });
    if (fallback512) artwork.push({ src: fallback512, sizes: '512x512', type: 'image/png' });

    navigator.mediaSession.metadata = new MediaMetadata({
      title: meta.title,
      artist: meta.artist || '',
      album: meta.album || '',
      artwork,
    });
  } catch {
    /* 部分内核不支持 MediaMetadata 字段 */
  }
}

export function setPlaybackState(state: 'playing' | 'paused' | 'none'): void {
  currentPlaying = state === 'playing';
  if (state === 'none') {
    currentMeta = null;
    nativeBridge()?.clear();
  } else {
    pushNative(true);
  }
  if (!mediaSessionAvailable()) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    /* 忽略 */
  }
}

/** 同步进度：iOS 锁屏进度条与灵动岛的进度都来自这里 */
export function setPositionState(duration: number, position: number, rate = 1): void {
  currentDuration = duration;
  currentPosition = position;
  pushNative(false);
  if (!mediaSessionAvailable()) return;
  const ms = navigator.mediaSession;
  if (typeof ms.setPositionState !== 'function') return;
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    ms.setPositionState({
      duration,
      playbackRate: Number.isFinite(rate) && rate > 0 ? rate : 1,
      position: Math.max(0, Math.min(position, duration)),
    });
  } catch {
    /* 时长/位置非法时浏览器会抛错，忽略即可 */
  }
}

export function clearNowPlaying(): void {
  currentMeta = null;
  currentPlaying = false;
  nativeBridge()?.clear();
  if (!mediaSessionAvailable()) return;
  try {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
  } catch {
    /* 忽略 */
  }
}
