'use client';

import { memo, useEffect, useState } from 'react';
import { buildImageCandidates } from '@/lib/utils';
import { cacheCoverImage, getCachedCoverUrl } from '@/lib/image-cache';

interface SmartImageProps {
  /** 原始图片地址（未经代理加工，降级链由本组件按加载方式生成） */
  url?: string;
  mode: 'direct' | 'proxy' | 'custom';
  customProxy?: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  /** 候选链耗尽后回调，调用方切换占位图等兜底 UI */
  onExhausted?: () => void;
}

/**
 * 带降级链与本机缓存的封面图组件：
 * - 优先从本机 Cache Storage 命中秒开（零网络请求）；
 * - 未命中时按 buildImageCandidates 顺序加载，加载成功后异步写入本机缓存；
 * - 全部失败后触发 onExhausted 并停止渲染，由调用方展示占位图。
 */
function SmartImageInner({
  url,
  mode,
  customProxy = '',
  alt,
  className,
  loading = 'lazy',
  onExhausted,
}: SmartImageProps) {
  const candidates = buildImageCandidates(url, mode, customProxy);
  const [idx, setIdx] = useState(0);
  const [cachedUrl, setCachedUrl] = useState<string | null>(null);

  useEffect(() => {
    setIdx(0);
    setCachedUrl(null);
    if (!url) return;
    let alive = true;
    void getCachedCoverUrl(url).then((hit) => {
      if (alive && hit) setCachedUrl(hit);
    });
    return () => {
      alive = false;
    };
  }, [url, mode, customProxy]);

  useEffect(() => {
    if (!cachedUrl && idx >= candidates.length) onExhausted?.();
  }, [cachedUrl, idx, candidates.length, onExhausted]);

  const src = cachedUrl || candidates[idx];
  if (!src) {
    if (onExhausted) return null;
    // 没有兜底回调时也避免整块留白：显示统一的唱片占位图
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/icons/cover-fallback.svg" alt={alt} className={className} loading={loading} aria-hidden />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      referrerPolicy="no-referrer"
      onLoad={() => {
        if (url && !cachedUrl) void cacheCoverImage(url, src);
      }}
      onError={() => {
        if (cachedUrl) setCachedUrl(null);
        else setIdx((i) => i + 1);
      }}
    />
  );
}

export const SmartImage = memo(SmartImageInner);
