import type { Playlist, Track } from './types';

/**
 * 统一的封面地址解析。
 *
 * 曲库里多数歌只有歌名/歌手（离线兜底数据），没有可直接渲染的图片地址；
 * 有 picId 的走 /api/cover?id=…，没有的让服务端按「歌名 + 歌手」搜一次再 302 到 CDN。
 * 组件只要拿到非空字符串就直接 SmartImage 渲染，失败再回退到渐变 CoverArt。
 */
export function coverSrc(track?: Track | null): string {
  if (!track) return '';
  if (track.cover) return track.cover;
  if (!track.name) return '';
  // picId 与歌名/歌手一起带上：GD 音乐台挂掉时服务端还能按名称走网易云/Apple 兜底出图
  const q = new URLSearchParams({ source: track.source || 'netease', name: track.name });
  if (track.picId) q.set('id', track.picId);
  if (track.artist) q.set('artist', track.artist);
  return `/api/cover?${q.toString()}`;
}

/** 歌单封面：取第一首能出图的歌 */
export function playlistCover(playlist?: Playlist | null): string {
  if (!playlist) return '';
  for (const track of playlist.tracks) {
    const src = coverSrc(track);
    if (src) return src;
  }
  return '';
}

/** 歌手头像：用其第一首歌的专辑图代头像（曲库没有歌手写真） */
export function artistAvatar(tracks: Track[]): string {
  return coverSrc(tracks[0]);
}
