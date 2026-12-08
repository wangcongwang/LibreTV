'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { Track } from '@/lib/music/types';
import { MusicNoteIcon } from './icons';

/**
 * 专辑图：先按 pic_id 换真实地址（带会话缓存），图片本身再走 /api/music/cover 代理绕防盗链。
 * 列表里只在进入视口后才请求，避免一次搜索打满上游频率限制。
 */
const urlCache = new Map<string, string>();

/** 上游有「5 分钟 50 次」限制：封面请求排队，最多 3 并发、间隔 180ms，避免一次搜索把配额打满 */
let running = 0;
const waiters: (() => void)[] = [];
async function withLimit<T>(task: () => Promise<T>): Promise<T> {
  if (running >= 3) await new Promise<void>((resolve) => waiters.push(resolve));
  running += 1;
  try {
    const result = await task();
    await new Promise((r) => setTimeout(r, 180));
    return result;
  } finally {
    running -= 1;
    waiters.shift()?.();
  }
}

async function fetchPicUrl(source: string, picId: string): Promise<string> {
  const res = await fetch(`/api/music?type=pic&source=${source}&id=${encodeURIComponent(picId)}&size=500`);
  const data = (await res.json()) as { ok?: boolean; url?: string };
  return data?.ok && data.url ? data.url : '';
}

export function useCoverUrl(track?: Pick<Track, 'source' | 'picId'> | null, enabled = true): string | undefined {
  const key = track?.picId ? `${track.source}:${track.picId}` : '';
  const [url, setUrl] = useState<string | undefined>(() => (key ? urlCache.get(key) : undefined));

  useEffect(() => {
    if (!key || !enabled) return;
    const hit = urlCache.get(key);
    if (hit) {
      setUrl(hit);
      return;
    }
    let alive = true;
    void (async () => {
      try {
        let found = await withLimit(() => fetchPicUrl(track!.source, track!.picId));
        // 命中限流时退避重试一次
        if (!found) {
          await new Promise((r) => setTimeout(r, 1200));
          found = await withLimit(() => fetchPicUrl(track!.source, track!.picId));
        }
        if (!alive || !found) return;
        urlCache.set(key, found);
        setUrl(found);
      } catch {
        /* 忽略，保留占位图 */
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, enabled, track]);

  return url;
}

export function proxiedCover(url?: string): string | undefined {
  return url ? `/api/music/cover?u=${encodeURIComponent(url)}` : undefined;
}

export function Cover({
  track,
  className,
  lazy = true,
  alt,
}: {
  track?: Pick<Track, 'source' | 'picId' | 'name'> | null;
  className?: string;
  lazy?: boolean;
  alt?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(!lazy);
  const [failed, setFailed] = useState(false);
  const url = useCoverUrl(track, visible);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  useEffect(() => {
    if (visible || !lazy) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '40px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [lazy, visible]);

  const src = failed ? undefined : proxiedCover(url);

  return (
    <div ref={ref} className={cn('relative overflow-hidden bg-chip', className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt ?? track?.name ?? ''}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#2ee8b5]/25 via-[#8b60ff]/25 to-[#f04a85]/25">
          <MusicNoteIcon className="h-1/2 w-1/2 text-white/70" />
        </div>
      )}
    </div>
  );
}
