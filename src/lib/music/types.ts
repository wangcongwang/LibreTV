/**
 * 音乐模块共享类型。
 * 曲目既能来自在线音源（id + source），也能来自本地精选曲库（catalog，id 为空时的名称检索）。
 */

export type MusicSource = 'netease' | 'joox' | 'bilibili' | 'tencent' | 'kuwo' | 'itunes';

export interface Track {
  /** 音源侧曲目 ID；精选曲库条目为空，播放时按「歌名 + 歌手」现搜 */
  id: string;
  name: string;
  artist: string;
  album: string;
  source: MusicSource;
  /** 专辑图 ID（GD 音乐台） */
  picId?: string;
  /** 歌词 ID（GD 音乐台） */
  lyricId?: string;
  /** 时长（秒），来自精选曲库或接口 */
  duration?: number;
  /** 直链封面（iTunes 等） */
  cover?: string;
  /** 试听直链（iTunes 30s 预览） */
  previewUrl?: string;
  /** 仅试听：音源只有 30s 预览片段 */
  preview?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  desc?: string;
  /** 展示用播放量文案 */
  plays?: string;
  owner?: string;
  tags?: string[];
  /** 无真实封面时用于生成 SVG 封面的图案 */
  motif?: 'nebula' | 'mist' | 'city' | 'sunset';
  tracks: Track[];
}

/** 曲目唯一键：有 ID 用音源 + ID，没有则用歌名 + 歌手 */
export function trackKey(track: Pick<Track, 'id' | 'source' | 'name' | 'artist'>): string {
  return track.id ? `${track.source}:${track.id}` : `${track.name}__${track.artist}`;
}

/** 秒 → mm:ss */
export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** 收藏用的稳定键：同一首歌即使换音源（精选库 → 在线曲目）也仍然命中 */
export function favoriteKey(track: Pick<Track, 'name' | 'artist'>): string {
  return `${track.name.trim()}__${track.artist.trim()}`;
}
