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
        const res = await fetch(`/api/music?type=pic&source=${track!.source}&id=${encodeURIComponent(track!.picId)}&size=500`);
        const data = (await res.json()) as { ok?: boolean; url?: string };
        if (!alive || !data?.ok || !data.url) return;
        urlCache.set(key, data.url);
        setUrl(data.url);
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
  const url = useCoverUrl(track, visible);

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
      { rootMargin: '120px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [lazy, visible]);

  const src = proxiedCover(url);

  return (
    <div ref={ref} className={cn('relative overflow-hidden bg-chip', className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt ?? track?.name ?? ''} className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#2ee8b5]/25 via-[#8b60ff]/25 to-[#f04a85]/25">
          <MusicNoteIcon className="h-1/2 w-1/2 text-white/70" />
        </div>
      )}
    </div>
  );
}
