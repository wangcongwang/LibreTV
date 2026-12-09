'use client';

import { db, type DownloadTaskEntry } from '@/lib/db';
import { resolvePlayable } from './store';
import { trackKey, type Track } from './types';

function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'music';
}

async function notifyDownloadsUpdated() {
  if (typeof window === 'undefined') return;
  try {
    const list = await db.downloads.orderBy('createdAt').reverse().toArray();
    window.dispatchEvent(new CustomEvent('libretv:downloads-updated', { detail: list }));
  } catch {
    /* ignore */
  }
}

function triggerAnchorDownload(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * 下载单首音乐：
 * 1. 解析可播放音频直链；
 * 2. 写入 IndexedDB `db.downloads`（同步显示在「下载管理」与「我的 → 本地下载」）；
 * 3. 拉取音频触发浏览器保存（跨域受限时自动回退为直链下载）。
 */
export async function downloadMusicTrack(track: Track): Promise<{ ok: boolean; error?: string }> {
  const now = Date.now();
  const id = `music_${trackKey(track)}_${now}`;
  const title = `${track.name}${track.artist ? ` - ${track.artist}` : ''}`;

  const entry: DownloadTaskEntry = {
    id,
    url: track.previewUrl || '',
    title,
    format: 'MP3',
    status: 'downloading',
    savedToDisk: false,
    finished: 0,
    total: 1,
    errorNum: 0,
    createdAt: now,
    updatedAt: now,
  };

  await db.downloads.put(entry);
  await notifyDownloadsUpdated();

  try {
    const resolved = await resolvePlayable(track);
    const audioUrl = resolved.url;
    const filename = `${sanitizeFilename(title)}.mp3`;

    let saved = false;
    try {
      const res = await fetch(audioUrl);
      if (res.ok) {
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        triggerAnchorDownload(objectUrl, filename);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
        saved = true;
      }
    } catch {
      /* 跨域或直链不允许 fetch 时回退为直接触发链接下载 */
    }

    if (!saved) {
      triggerAnchorDownload(audioUrl, filename);
      saved = true;
    }

    await db.downloads.update(id, {
      url: audioUrl,
      status: 'completed',
      savedToDisk: saved,
      finished: 1,
      total: 1,
      updatedAt: Date.now(),
    });
    await notifyDownloadsUpdated();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '音频解析失败';
    await db.downloads.update(id, {
      status: 'error',
      errorNum: 1,
      updatedAt: Date.now(),
    });
    await notifyDownloadsUpdated();
    return { ok: false, error: msg };
  }
}
