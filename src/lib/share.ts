import type { Track } from './music/types';
import { copyToClipboard } from './clipboard';

export interface ShareVideoPayload {
  title: string;
  sourceKey: string;
  sourceUrl?: string;
  vodId?: string;
  index?: number;
  url?: string;
  pic?: string;
  typeName?: string;
  portrait?: boolean;
}

export function buildVideoShareUrl(payload: ShareVideoPayload): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const sp = new URLSearchParams();
  if (payload.sourceKey) sp.set('source', payload.sourceKey);
  if (payload.sourceUrl) sp.set('sourceUrl', payload.sourceUrl);
  if (payload.vodId) sp.set('id', payload.vodId);
  if (typeof payload.index === 'number' && payload.index > 0) sp.set('index', String(payload.index));
  if (payload.title) sp.set('title', payload.title);
  if (!payload.vodId && payload.url) sp.set('url', payload.url);
  if (payload.pic) sp.set('pic', payload.pic);
  if (payload.typeName) sp.set('typeName', payload.typeName);
  if (payload.portrait) sp.set('portrait', '1');
  return `${origin}/watch?${sp.toString()}`;
}

export function buildTrackShareUrl(track: Track): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const sp = new URLSearchParams();
  sp.set('shareType', 'track');
  sp.set('trackId', String(track.id));
  sp.set('trackSource', track.source);
  sp.set('trackName', track.name);
  sp.set('trackArtist', track.artist);
  if (track.album) sp.set('trackAlbum', track.album);
  if (track.cover) sp.set('trackCover', track.cover);
  if (track.duration) sp.set('trackDuration', String(track.duration));
  return `${origin}/music?${sp.toString()}`;
}

export function buildPlaylistShareUrl(playlistId: string, playlistName: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const sp = new URLSearchParams();
  sp.set('shareType', 'playlist');
  sp.set('playlistId', playlistId);
  sp.set('playlistName', playlistName);
  return `${origin}/music?${sp.toString()}`;
}

export async function shareWithFallback(
  title: string,
  text: string,
  url: string
): Promise<'shared' | 'copied' | 'failed'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }
  const ok = await copyToClipboard(`${text}\n${url}`);
  return ok ? 'copied' : 'failed';
}
