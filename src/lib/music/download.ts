'use client';

import { db, type DownloadTaskEntry } from '@/lib/db';
import { buildServerDownloadUrl } from '@/lib/server-download';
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

  // 已下载过就不再重复下载（安卓端同规则），直接复用下载管理里的记录
  try {
    const existing = await db.downloads.toArray();
    if (existing.some((item) => item.title === title && item.status === 'completed')) {
      return { ok: true };
    }
  } catch {
    /* 读库失败时照常下载 */
  }

  const entry: DownloadTaskEntry = {
    id,
    url: '',
    title,
    format: 'MP3',
    status: 'downloading',
    savedToDisk: false,
    unit: 'byte',
    finished: 0,
    total: 0,
    errorNum: 0,
    createdAt: now,
    updatedAt: now,
  };

  await db.downloads.put(entry);
  await notifyDownloadsUpdated();

  try {
    // 下载强制拿完整音源，避免 30 秒试听直链被当成完整歌曲保存
    const resolved = await resolvePlayable(track, { allowPreview: false });
    const audioUrl = resolved.url;
    const audioExt = /\.(mp3|m4a|aac|flac|wav|ogg)(?:$|[?#])/i.exec(audioUrl)?.[1]?.toLowerCase() ?? 'mp3';
    const filename = `${sanitizeFilename(title)}.${audioExt}`;

    // 走服务端中转后再读流：同源 fetch 不会跨域被挡，也能拿到 content-length 算真实进度
    const relayUrl = buildServerDownloadUrl(audioUrl, filename);
    let finished = 0;
    let total = 0;
    let saved = false;

    try {
      const res = await fetch(relayUrl);
      if (!res.ok || !res.body) throw new Error(`中转返回 ${res.status}`);
      total = Number(res.headers.get('content-length') || 0);
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let lastPush = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          finished += value.byteLength;
        }
        const tick = Date.now();
        if (tick - lastPush > 350) {
          lastPush = tick;
          await db.downloads.update(id, { finished, total, updatedAt: tick });
          await notifyDownloadsUpdated();
        }
      }
      if (!finished) throw new Error('音频内容为空');
      const blob = new Blob(chunks as BlobPart[], { type: 'audio/mpeg' });
      const objectUrl = URL.createObjectURL(blob);
      triggerAnchorDownload(objectUrl, filename);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
      saved = true;
    } catch {
      /* 中转整段失败时退回直链下载，进度改为未知总量 */
      triggerAnchorDownload(relayUrl, filename);
      saved = true;
    }

    await db.downloads.update(id, {
      url: audioUrl,
      status: 'completed',
      savedToDisk: saved,
      finished: finished || total,
      total: total || finished,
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
