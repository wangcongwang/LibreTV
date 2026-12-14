'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import type { SearchResultItem, VideoDetail } from '@/lib/types';
import { buildWatchUrl, cn, formatTime } from '@/lib/utils';
import { compactEpisodeLabel, episodeLabelOf, resolveEpisodeUnit } from '@/lib/episode';
import { formatRemarks } from '@/lib/remarks';
import { SmartImage } from './smart-image';
import { useAppStore, resolveSource } from '@/lib/store';
import { useToast } from './toast';
import { addSearchHistory, db, progressKeyOf } from '@/lib/db';
import { copyToClipboard } from '@/lib/clipboard';
import { enqueueDownload } from './download-manager';
import { EmptyState, ErrorState, LoadingState } from './states';
import { useFocusTrap } from './use-focus-trap';
import { Icon } from './icon';

/**
 * 影视详情页弹窗：
 * 顶部深色预览封面（带播放按钮与进度条）+ 下方圆角内容区（标题评分、元信息、立即播放/缓存/复制操作栏、选集网格、可展开简介）。
 */
export function DetailModal({ item, onClose }: { item: SearchResultItem | null; onClose: () => void }) {
  const store = useAppStore();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [detail, setDetail] = useState<VideoDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reversed, setReversed] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [resumeInfo, setResumeInfo] = useState<{ episodeIndex: number; position: number; duration: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // 打开详情弹窗时提前预加载 /watch 路由与播放器 chunk，消除首次点击播放的等待
  useEffect(() => {
    if (!item) return;
    router.prefetch('/watch');
    void import('@/components/player-shell');
  }, [item, router]);

  useFocusTrap(Boolean(item), panelRef);

  useEffect(() => {
    setPosterFailed(false);
    setDescExpanded(false);
  }, [item?.pic, item?.vodId, store.imageProxyMode, store.customImageProxy]);

  // 弹窗打开期间锁定背景滚动
  useEffect(() => {
    if (!item) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [item]);

  useEffect(() => {
    if (!item) {
      setDetail(null);
      setError('');
      setResumeInfo(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const hist = await db.history.get(`${item.sourceKey}_${item.vodId}`);
        if (!hist || cancelled) {
          if (!cancelled) setResumeInfo(null);
          return;
        }
        const prog = await db.progress.get(progressKeyOf(item.sourceKey, item.vodId, hist.episodeIndex));
        if (cancelled) return;
        const pos = Math.max(prog?.position ?? 0, hist.playbackPosition ?? 0);
        const dur = prog?.duration || hist.duration || 0;
        if (pos > 3 || hist.episodeIndex > 0) {
          setResumeInfo({ episodeIndex: hist.episodeIndex, position: pos, duration: dur });
        } else {
          setResumeInfo(null);
        }
      } catch {
        if (!cancelled) setResumeInfo(null);
      }
    })();

    const source = resolveSource(store, item.sourceKey, {
      url: item.sourceUrl,
      name: item.sourceName,
    });
    if (!source) {
      setError('点播源配置不存在（可能已被删除），请在设置中重新添加');
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    setError('');
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    api
      .detail(item.vodId, source, controller.signal)
      .then((d) => setDetail(d))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : '获取详情失败');
      })
      .finally(() => setLoading(false));
    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [item, onClose]);

  if (!item) return null;

  const episodes = detail ? (reversed ? [...detail.episodes].reverse() : detail.episodes) : [];
  const info = detail?.videoInfo;
  // 综艺按「期」，其余按「集」；期号优先用片源的更新日期
  const epNames = detail?.episodeNames ?? [];
  const epUnit = resolveEpisodeUnit(info?.typeName || item.typeName, item.name);
  const labelOf = (index: number) => episodeLabelOf(epUnit, index, epNames[index]);
  const targetEpisodeIndex = resumeInfo && detail && resumeInfo.episodeIndex < detail.episodes.length
    ? resumeInfo.episodeIndex
    : 0;

  const play = async (index: number, overridePosition?: number) => {
    if (!detail || !detail.episodes[index]) return;
    const source = resolveSource(store, item.sourceKey, {
      url: item.sourceUrl,
      name: item.sourceName,
    });
    queryClient.setQueryData(['detail', item.sourceKey, item.vodId, source?.url], detail);
    addSearchHistory(item.name).catch(() => {});

    let pos = overridePosition;
    if (pos === undefined) {
      try {
        const prog = await db.progress.get(progressKeyOf(item.sourceKey, item.vodId, index));
        if (prog && prog.position > 3) {
          pos = prog.position;
        } else if (resumeInfo && resumeInfo.episodeIndex === index && resumeInfo.position > 3) {
          pos = resumeInfo.position;
        }
      } catch {
        /* 忽略 */
      }
    }
    if (typeof pos === 'number' && pos > 3) {
      toast(`继续播放${labelOf(index)} · 上次看到 ${formatTime(pos)}`, 'info');
    }
    router.push(
      buildWatchUrl({
        sourceKey: item.sourceKey,
        vodId: item.vodId,
        index,
        title: item.name,
        sourceUrl: item.sourceUrl,
        position: pos,
      })
    );
  };

  const copyLinks = async () => {
    if (!detail || detail.episodes.length === 0) return;
    const ok = await copyToClipboard(detail.episodes.join('\n'));
    if (ok) toast('播放链接已复制', 'success');
    else toast('复制失败，请检查浏览器权限', 'error');
  };

  const handleShare = async () => {
    const shareText = `${item.name}（${item.sourceName}）`;
    try {
      if (navigator.share) {
        await navigator.share({ title: item.name, text: shareText });
        return;
      }
      const ok = await copyToClipboard(shareText);
      if (ok) toast('已复制影片名称', 'success');
    } catch {
      /* 忽略取消 */
    }
  };

  const handleCache = () => {
    if (!detail || detail.episodes.length === 0) return;
    const epUrl = detail.episodes[targetEpisodeIndex];
    if (!epUrl) return;
    enqueueDownload({
      url: epUrl,
      title: `${item.name}${detail.episodes.length > 1 ? ` ${labelOf(targetEpisodeIndex)}` : ''}`,
      format: 'MP4',
      pic: info?.cover || item.pic,
      watchUrl: buildWatchUrl({
        sourceKey: item.sourceKey,
        vodId: item.vodId,
        index: targetEpisodeIndex,
        title: item.name,
        sourceUrl: item.sourceUrl,
      }),
    });
  };

  const remarks = formatRemarks(info?.remarks || item.remarks);
  const subMeta = [info?.typeName, info?.year, info?.area, remarks].filter(Boolean).join(' / ');
  const crewMeta = [
    info?.director ? `导演：${info.director}` : '',
    info?.actor ? `主演：${info.actor}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const progressRatio =
    resumeInfo && resumeInfo.duration > 0
      ? Math.min(100, Math.max(4, (resumeInfo.position / resumeInfo.duration) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0e101c] shadow-2xl outline-none animate-slide-up sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={`${item.name} 详情`}
      >
        {/* 顶部深色导航 + 视频预览封面区 */}
        <div className="shrink-0 bg-[#0d0f1a] text-white">
          <div className="grid grid-cols-[44px_1fr_80px] items-center px-3 pb-2 pt-[max(10px,env(safe-area-inset-top))] sm:pt-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="返回"
              className="flex h-9 w-9 items-center justify-center rounded-full text-white/90 hover:bg-white/10 active:scale-95"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 className="truncate text-center text-[15px] font-semibold tracking-wide text-white">{item.name}</h2>
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="分享"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/85 hover:bg-white/10 active:scale-95"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1M15 8l-3-3m0 0-3 3m3-3v10" />
                </svg>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/85 hover:bg-white/10 active:scale-95"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* 16:9 预览封面 + 居中播放按钮 + 底部伪进度条 */}
          <div
            onClick={() => {
              if (detail && detail.episodes.length > 0) {
                void play(targetEpisodeIndex, resumeInfo?.position);
              }
            }}
            className="group relative aspect-video w-full cursor-pointer overflow-hidden bg-black"
          >
            {item.pic && !posterFailed ? (
              <SmartImage
                url={item.pic}
                mode={store.imageProxyMode}
                customProxy={store.customImageProxy}
                alt={item.name}
                className="h-full w-full object-cover opacity-80 transition-transform duration-500 group-hover:scale-[1.02]"
                loading="eager"
                onExhausted={() => setPosterFailed(true)}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-[linear-gradient(135deg,#1a1c34,#291e48)] text-3xl font-bold text-white/40">
                {item.name.slice(0, 1)}
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.25)_0%,rgba(0,0,0,0.08)_50%,rgba(0,0,0,0.72)_100%)]" />

            {/* 居中播放图标 */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/25 text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md transition-transform group-hover:scale-105">
                <svg className="ml-1 h-7 w-7" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M8 5.14v14l11-7-11-7z" />
                </svg>
              </span>
            </div>

            {/* 底部进度条与角标 */}
            <div className="pointer-events-none absolute inset-x-3 bottom-2.5 space-y-1.5">
              <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/25">
                <div
                  className="h-full rounded-full bg-white"
                  style={{ width: `${progressRatio}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10.5px] tabular-nums text-white/85">
                <span>
                  {resumeInfo && resumeInfo.position > 0
                    ? `${formatTime(resumeInfo.position)}${resumeInfo.duration > 0 ? ` / ${formatTime(resumeInfo.duration)}` : ''}`
                    : item.sourceName}
                </span>
                <span className="rounded border border-white/30 bg-black/40 px-1.5 py-[1px] text-[10px] font-medium">
                  {remarks || 'HD'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 下方白色/深色内容滚动区 */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white px-4 pb-[calc(1.5rem_+_env(safe-area-inset-bottom))] pt-4 text-neutral-900 dark:bg-[#0b101a] dark:text-content scrollbar-thin">
          {loading && <LoadingState label="正在获取剧集信息..." />}

          {!loading && error && <ErrorState message={error || '获取失败'} />}

          {!loading && !error && detail && (
            <div className="space-y-4">
              {/* 标题 + 来源/评分 */}
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h1 className="text-[20px] font-bold tracking-tight text-neutral-900 dark:text-content">
                    {item.name}
                  </h1>
                  <span className="shrink-0 text-[12px] font-medium text-[#f59e0b]">
                    ★ {item.sourceName}
                  </span>
                </div>
                {subMeta && (
                  <p className="mt-1 text-[12px] text-neutral-500 dark:text-muted">
                    {subMeta}
                  </p>
                )}
                {crewMeta && (
                  <p className="mt-0.5 line-clamp-2 text-[11.5px] text-neutral-400">
                    {crewMeta}
                  </p>
                )}
              </div>

              {/* 快捷操作栏：立即播放 / 缓存 / 复制链接 */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={episodes.length === 0}
                  onClick={() => void play(targetEpisodeIndex, resumeInfo?.position)}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] text-[13px] font-medium text-white shadow-[0_6px_16px_rgba(139,107,255,0.32)] active:scale-[0.98] disabled:opacity-45"
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d="M8 5.14v14l11-7-11-7z" />
                  </svg>
                  {resumeInfo ? `继续${compactEpisodeLabel(labelOf(targetEpisodeIndex))}` : '立即播放'}
                </button>
                <button
                  type="button"
                  disabled={episodes.length === 0}
                  onClick={handleCache}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-black/8 bg-white text-[12.5px] font-medium text-neutral-700 shadow-sm active:scale-[0.98] disabled:opacity-45 dark:border-line dark:bg-surface dark:text-content"
                >
                  <Icon name="download" className="h-3.5 w-3.5" />
                  缓存
                </button>
                <button
                  type="button"
                  disabled={episodes.length === 0}
                  onClick={() => void copyLinks()}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-black/8 bg-white text-[12.5px] font-medium text-neutral-700 shadow-sm active:scale-[0.98] disabled:opacity-45 dark:border-line dark:bg-surface dark:text-content"
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} aria-hidden>
                    <rect x="9" y="9" width="11" height="11" rx="2" />
                    <path strokeLinecap="round" d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  复制链接
                </button>
              </div>

              {/* 上次观看进度条 */}
              {resumeInfo && resumeInfo.episodeIndex < detail.episodes.length && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#8b6bff]/25 bg-[#8b6bff]/[0.06] px-3.5 py-2.5 dark:bg-[#8b6bff]/10">
                  <p className="min-w-0 text-[12px] font-medium text-neutral-800 dark:text-content">
                    上次看到：{labelOf(resumeInfo.episodeIndex)}
                    {resumeInfo.position > 3 ? ` · ${formatTime(resumeInfo.position)}` : ''}
                  </p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void play(resumeInfo.episodeIndex, 0)}
                      className="rounded-full border border-black/8 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-600 active:scale-95 dark:border-line dark:bg-surface dark:text-muted"
                    >
                      从头播放
                    </button>
                    <button
                      type="button"
                      onClick={() => void play(resumeInfo.episodeIndex, resumeInfo.position)}
                      className="rounded-full bg-[#8b6bff] px-2.5 py-1 text-[11px] font-medium text-white active:scale-95"
                    >
                      继续播放
                    </button>
                  </div>
                </div>
              )}

              {/* 选集 / 播放源 */}
              <section className="border-t border-black/[0.06] pt-3.5 dark:border-white/10">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-bold tracking-tight">
                    选集 / 播放源
                    {episodes.length > 0 && (
                      <span className="ml-1.5 text-[12px] font-normal text-neutral-400">
                        （共 {episodes.length} 集）
                      </span>
                    )}
                  </h3>
                  {episodes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setReversed((v) => !v)}
                      aria-label={reversed ? '切换为正序排列' : '切换为倒序排列'}
                      className="flex h-7 items-center gap-1 rounded-full border border-black/8 bg-white px-2.5 text-[11px] font-medium text-neutral-600 shadow-sm active:scale-95 dark:border-line dark:bg-surface dark:text-muted"
                    >
                      <Icon
                        name="arrowDown"
                        className={cn('h-3 w-3 transition-transform', reversed && 'rotate-180')}
                      />
                      {reversed ? '正序' : '倒序'}
                    </button>
                  )}
                </div>

                {episodes.length > 0 ? (
                  <div className="grid max-h-[34vh] grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6 scrollbar-thin">
                    {episodes.map((_, i) => {
                      const realIndex = reversed ? detail.episodes.length - 1 - i : i;
                      const isLastWatched = resumeInfo?.episodeIndex === realIndex;
                      return (
                        <button
                          key={realIndex}
                          type="button"
                          onClick={() => void play(realIndex)}
                          title={isLastWatched ? '上次观看' : undefined}
                          className={cn(
                            'h-9 rounded-xl px-1.5 text-center text-[12.5px] font-medium tabular-nums transition-all active:scale-95',
                            isLastWatched
                              ? 'border border-[#8b6bff] bg-[#efeaff] font-semibold text-[#7c3aed] dark:border-[#8b6bff]/60 dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]'
                              : 'border border-black/[0.06] bg-black/[0.02] text-neutral-700 hover:bg-[#efeaff]/60 dark:border-line dark:bg-white/5 dark:text-content'
                          )}
                        >
                          {detail.episodes.length === 1 ? '正片' : compactEpisodeLabel(labelOf(realIndex))}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon="alert"
                    title="未找到播放资源"
                    description="该视频可能暂时无法播放，请尝试其他视频"
                  />
                )}
              </section>

              {/* 简介 */}
              {info?.desc && (
                <section className="border-t border-black/[0.06] pt-3.5 dark:border-white/10">
                  <h3 className="mb-1.5 text-[15px] font-bold tracking-tight">简介</h3>
                  <p className={cn('text-[12.5px] leading-relaxed text-neutral-600 dark:text-muted', !descExpanded && 'line-clamp-2')}>
                    {info.desc}
                  </p>
                  {info.desc.length > 48 && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded((v) => !v)}
                      className="mt-1 text-[12px] font-medium text-[#7c3aed] dark:text-[#c7b5ff]"
                    >
                      {descExpanded ? '收起' : '展开'}
                    </button>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
