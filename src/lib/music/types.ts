/** 音乐模块共享类型：与 GD 音乐台 API 的字段对应 */

export type MusicSource = 'netease' | 'joox' | 'bilibili';

export interface Track {
  /** 曲目 ID（track_id） */
  id: string;
  name: string;
  artist: string;
  album: string;
  /** 专辑图 ID */
  picId: string;
  /** 歌词 ID，一般与曲目 ID 相同 */
  lyricId: string;
  source: MusicSource;
}

export interface PlayUrl {
  url: string;
  br: number;
  size?: number;
  /** 自动换源时命中的曲目 */
  via?: Track;
}

export const MUSIC_SOURCES: { id: MusicSource; label: string }[] = [
  { id: 'netease', label: '网易云' },
  { id: 'joox', label: 'JOOX' },
  { id: 'bilibili', label: 'B站' },
];

export const QUALITY_OPTIONS = [
  { value: 128, label: '标准', hint: '128kbps' },
  { value: 320, label: '高品', hint: '320kbps' },
  { value: 999, label: '无损', hint: 'FLAC' },
] as const;

export type RepeatMode = 'off' | 'all' | 'one';

export function trackKey(t: Pick<Track, 'id' | 'source'>): string {
  return `${t.source}:${t.id}`;
}
