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
  if (!mediaSessionAvailable()) return;
  try {
    const art = absolutize(meta.artwork);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: meta.title,
      artist: meta.artist || '',
      album: meta.album || '',
      artwork: art
        ? [
            { src: art, sizes: '96x96' },
            { src: art, sizes: '256x256' },
            { src: art, sizes: '512x512' },
          ]
        : [],
    });
  } catch {
    /* 部分内核不支持 MediaMetadata 字段 */
  }
}

export function setPlaybackState(state: 'playing' | 'paused' | 'none'): void {
  if (!mediaSessionAvailable()) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    /* 忽略 */
  }
}

/** 同步进度：iOS 锁屏进度条与灵动岛的进度都来自这里 */
export function setPositionState(duration: number, position: number, rate = 1): void {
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
  if (!mediaSessionAvailable()) return;
  try {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
  } catch {
    /* 忽略 */
  }
}
