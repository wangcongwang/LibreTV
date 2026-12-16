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
import { useTvMode } from '@/lib/tv-mode';
import { copyToClipboard } from '@/lib/clipboard';
import { enqueueDownload } from './download-manager';
import { Spinner } from './states';
import { useFocusTrap } from './use-focus-trap';
import { Icon } from './icon';

/**
 * 影视详情页弹窗：
 * 顶部深色预览封面（带播放按钮与进度条）+ 下方圆角内容区（标题评分、元信息、立即播放/缓存/复制操作栏、选集网格、可展开简介）。
 */
export function DetailModal({ item: initialItem, onClose, pageMode = false }: { item: SearchResultItem | null; onClose: () => void; pageMode?: boolean }) {
  const [item, setItem] = useState<SearchResultItem | null>(initialItem);
  useEffect(() => {
    setItem(initialItem);
  }, [initialItem]);
  const isTv = useTvMode();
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
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchLoading, setSwitchLoading] = useState(false);
  const [switchError, setSwitchError] = useState('');
  const [switchList, setSwitchList] = useState<SearchResultItem[]>([]);
  const switchAbortRef = useRef<AbortController | null>(null);

  // 打开详情弹窗时提前预加载 /watch 路由与播放器 chunk，消除首次点击播放的等待
  useEffect(() => {
    if (!item) return;
    router.prefetch('/watch');
    void import('@/components/player-shell');
  }, [item, router]);

  useFocusTrap(Boolean(item) && !pageMode, panelRef);

  useEffect(() => {
    setPosterFailed(false);
    setDescExpanded(false);
  }, [item?.pic, item?.vodId, store.imageProxyMode, store.customImageProxy]);

  // 弹窗打开期间锁定背景滚动
  useEffect(() => {
    if (!item || pageMode) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [item, pageMode]);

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


  useEffect(() => {
    if (!pageMode || !item) return;
    const controller = new AbortController();
    switchAbortRef.current = controller;
    setSwitchOpen(true);
    setSwitchLoading(true);
    setSwitchError('');
    setSwitchList([]);
    void (async () => {
      try {
        const st = useAppStore.getState();
        const sources = st.selectedKeys
          .map((key) => resolveSource(st, key))
          .filter((x): x is NonNullable<typeof x> => Boolean(x && x.url));
        if (sources.length === 0) {
          setSwitchList([]);
          setSwitchLoading(false);
          return;
        }
        const res = await api.search(item.name, sources, st.yellowFilter, { signal: controller.signal });
        const title = item.name.trim().toLowerCase();
        const seen = new Set<string>();
        const list: SearchResultItem[] = [];
        for (const it of res.list || []) {
          const nm = (it.name || '').trim().toLowerCase();
          const match = nm === title || nm.includes(title) || title.includes(nm);
          if (!match) continue;
          if (it.sourceKey === item.sourceKey && it.vodId === item.vodId) continue;
          const key = `${it.sourceKey}|${it.vodId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          list.push(it);
          if (list.length >= 20) break;
        }
        setSwitchList(list);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setSwitchError(err instanceof Error ? err.message : '获取其他片源失败');
        }
      } finally {
        setSwitchLoading(false);
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageMode, item?.sourceKey, item?.vodId, item?.name]);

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

  /** 换源：按片名在所有启用片源里搜索同名条目，列出可切换的其他源 */
  const openSwitch = async () => {
    if (!item) return;
    setSwitchOpen(true);
    setSwitchLoading(true);
    setSwitchError('');
    setSwitchList([]);
    switchAbortRef.current?.abort();
    const controller = new AbortController();
    switchAbortRef.current = controller;
    try {
      const st = useAppStore.getState();
      const sources = st.selectedKeys
        .map((key) => resolveSource(st, key))
        .filter((x): x is NonNullable<typeof x> => Boolean(x && x.url));
      if (sources.length === 0) {
        setSwitchList([]);
        setSwitchLoading(false);
        return;
      }
      const res = await api.search(item.name, sources, st.yellowFilter, { signal: controller.signal });
      const title = item.name.trim().toLowerCase();
      const seen = new Set<string>();
      const list: SearchResultItem[] = [];
      for (const it of res.list || []) {
        const nm = (it.name || '').trim().toLowerCase();
        const match = nm === title || nm.includes(title) || title.includes(nm);
        if (!match) continue;
        if (it.sourceKey === item.sourceKey && it.vodId === item.vodId) continue;
        const key = `${it.sourceKey}|${it.vodId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(it);
        if (list.length >= 20) break;
      }
      setSwitchList(list);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setSwitchError(err instanceof Error ? err.message : '获取其他片源失败');
      }
    } finally {
      setSwitchLoading(false);
    }
  };

  const applySwitch = (cand: SearchResultItem) => {
    setSwitchOpen(false);
    setResumeInfo(null);
    setDetail(null);
    setItem(cand);
    toast(`已切换到 ${cand.sourceName}`, 'success');
  };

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
  const metaText = [info?.year, info?.area, info?.typeName || item.typeName].filter(Boolean).join(' / ');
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

  if (!item) return null;

  const sourcePills = pageMode && (switchLoading || switchList.length > 0) ? (
    <div className="mt-4">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold text-muted">
          播放源（{switchLoading ? '加载中...' : switchList.length + 1}）
        </p>
        <span className="text-[11px] text-faint">点击切换片源</span>
      </div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        <button
          type="button"
          className="flex h-9 shrink-0 items-center rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] px-3.5 text-[12.5px] font-bold text-white shadow-sm"
        >
          {(item.sourceName || item.sourceKey)} · 当前
        </button>
        {switchList.map((cand) => (
          <button
            key={`${cand.sourceKey}|${cand.vodId}`}
            type="button"
            onClick={() => applySwitch(cand)}
            className="flex h-9 shrink-0 items-center rounded-full border border-line bg-chip px-3.5 text-[12.5px] font-medium text-content active:scale-95"
          >
            {cand.sourceName || cand.sourceKey}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <div
      className={cn(
        pageMode
          ? 'relative min-h-screen w-full overflow-x-hidden bg-transparent text-content'
          : 'fixed inset-0 z-[60] flex animate-fade-in justify-center bg-black/60',
        !pageMode && (isTv ? 'items-center' : 'items-end')
      )}
      onClick={(e) => {
        if (!pageMode && e.target === e.currentTarget) onClose();
      }}
    >
      {pageMode && (
        <header className="sticky top-0 z-30 border-b border-line/60 bg-[#EEF2FF]/85 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl dark:bg-[#0b101a]/85">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="返回"
              className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border border-line bg-surface text-content active:scale-95"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-[22px] font-bold leading-tight tracking-tight text-content">{info?.title || item.name}</h1>
              {metaText && <p className="mt-0.5 truncate text-[11px] text-faint">{metaText}</p>}
            </div>
          </div>
        </header>
      )}
      <div
        ref={panelRef}
        tabIndex={-1}
        role={pageMode ? undefined : 'dialog'}
        aria-modal={pageMode ? undefined : 'true'}
        aria-label={`${item.name} 详情`}
        className={cn(
          pageMode
            ? 'relative mx-auto flex min-h-[calc(100vh-64px)] w-full max-w-[720px] flex-col bg-transparent text-content outline-none'
            : 'relative flex max-h-[88dvh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-[24px] bg-surface text-content shadow-2xl outline-none animate-slide-up sm:mb-6 sm:max-w-[392px] sm:rounded-[24px]',
          !pageMode && isTv && 'max-h-[86dvh] max-w-[780px] rounded-[24px] sm:mb-0 sm:max-w-[780px]'
        )}
      >
        {/* 拖动条 */}
        {!pageMode && (
          <div className="flex shrink-0 justify-center pb-1 pt-2.5">
            <span className="h-1 w-9 rounded-full bg-black/15 dark:bg-white/25" />
          </div>
        )}

        <div className={cn(
          'min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(24px+env(safe-area-inset-bottom))] scrollbar-thin',
          pageMode ? 'pt-4' : 'pt-2'
        )}>
          {/* 海报 + 标题 / 来源 / 元信息 / 简介 */}
          <div className="flex gap-3">
            <div className="h-[112px] w-[84px] shrink-0 overflow-hidden rounded-[10px] bg-chip">
              {item.pic && !posterFailed ? (
                <SmartImage
                  url={item.pic}
                  mode={store.imageProxyMode}
                  customProxy={store.customImageProxy}
                  alt={item.name}
                  className="h-full w-full object-cover"
                  loading="eager"
                  onExhausted={() => setPosterFailed(true)}
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-2xl font-bold text-[#8b6bff]/50">
                  {item.name.slice(0, 1)}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="line-clamp-2 text-[17px] font-bold leading-snug text-content">
                {info?.title || item.name}
              </h2>
              <p
                className={cn(
                  'truncate text-[12px]',
                  detail && detail.episodes.length > 0
                    ? 'font-semibold text-[#f59e0b]'
                    : 'text-[#7c5cff] dark:text-[#a78bfa]'
                )}
              >
                {[
                  item.sourceName,
                  detail && detail.episodes.length > 0
                    ? `更新至${labelOf(detail.episodes.length - 1)}`
                    : remarks,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {metaText && <p className="truncate text-[12px] text-muted">{metaText}</p>}
              {info?.desc && (
                <p className="line-clamp-3 text-[12px] leading-[18px] text-faint">{info.desc}</p>
              )}
            </div>
          </div>

          {sourcePills}

          <div className="mt-4">
            {loading && (
              <div className="flex h-[120px] items-center justify-center">
                <Spinner size="lg" />
              </div>
            )}

            {!loading && error && (
              <div className="rounded-2xl bg-chip/60 px-4 py-5 text-center">
                <p className="text-[13px] text-[#ef4444]">加载失败：{error}</p>
                <button
                  type="button"
                  onClick={() => void openSwitch()}
                  className="mt-3 inline-flex h-8 items-center gap-1 rounded-full border border-line bg-surface px-4 text-[12.5px] font-medium text-content active:scale-95"
                >
                  <Icon name="refresh" className="h-3.5 w-3.5" />
                  换源
                </button>
              </div>
            )}

            {!loading && !error && detail && detail.episodes.length > 0 && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-semibold text-content">
                    选集播放（共 {detail.episodes.length}
                    {epUnit}）
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void openSwitch()}
                      className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-line bg-chip px-3 text-[12.5px] font-medium text-content active:scale-95"
                    >
                      <Icon name="refresh" className="h-3.5 w-3.5" />
                      换源
                    </button>
                    <button
                      type="button"
                      onClick={() => void play(targetEpisodeIndex, resumeInfo?.position)}
                      className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(139,107,255,0.3)] active:scale-95"
                    >
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                        <path d="M8 5.14v14l11-7-11-7z" />
                      </svg>
                      {resumeInfo ? '继续播放' : '立即播放'}
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 grid max-h-[260px] grid-cols-4 gap-2 overflow-y-auto pr-1 scrollbar-thin">
                  {detail.episodes.map((_, i) => {
                    const realIndex = reversed ? detail.episodes.length - 1 - i : i;
                    const label =
                      detail.episodes.length === 1 ? '正片' : compactEpisodeLabel(labelOf(realIndex));
                    const fontSize =
                      label.length <= 5 ? 12 : label.length <= 8 ? 10.5 : label.length <= 12 ? 9 : 8;
                    const isLast = resumeInfo?.episodeIndex === realIndex;
                    return (
                      <button
                        key={realIndex}
                        type="button"
                        onClick={() => void play(realIndex)}
                        title={isLast ? '上次观看' : undefined}
                        style={{ fontSize }}
                        className={cn(
                          'flex h-[38px] items-center justify-center rounded-lg px-1 text-center tabular-nums transition-colors active:scale-95',
                          isLast
                            ? 'bg-[#8b6bff]/12 font-semibold text-[#7c3aed] ring-1 ring-[#8b6bff]/60 dark:text-[#c7b5ff]'
                            : 'bg-chip text-content'
                        )}
                      >
                        <span className="line-clamp-2 leading-tight">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {!loading && !error && detail && detail.episodes.length === 0 && (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-chip/60 py-8">
                <p className="text-[13px] font-medium text-content">未找到播放资源</p>
                <p className="mt-1 text-[11.5px] text-faint">该视频可能暂时无法播放，请尝试其他资源</p>
                <button
                  type="button"
                  onClick={() => void openSwitch()}
                  className="mt-3 inline-flex h-8 items-center gap-1 rounded-full border border-line bg-surface px-4 text-[12.5px] font-medium text-content active:scale-95"
                >
                  <Icon name="refresh" className="h-3.5 w-3.5" />
                  换源
                </button>
              </div>
            )}
          </div>
        </div>

        {switchOpen && (
          <div
            className="absolute inset-0 z-30 flex items-end justify-center bg-black/50 sm:rounded-[24px]"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSwitchOpen(false);
            }}
          >
            <div className="max-h-[78%] w-full overflow-y-auto rounded-t-[20px] bg-surface p-4 pb-[calc(18px+env(safe-area-inset-bottom))] scrollbar-thin sm:rounded-b-[24px]">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="min-w-0 truncate text-[15px] font-bold text-content">换源 · {item.name}</h3>
                <button
                  type="button"
                  onClick={() => setSwitchOpen(false)}
                  className="shrink-0 rounded-full bg-chip px-3 py-1 text-[12px] text-muted active:scale-95"
                >
                  关闭
                </button>
              </div>
              <p className="mb-2 text-[11px] text-faint">选择其他片源播放同一部影片（已排除当前源）</p>
              {switchLoading ? (
                <div className="flex h-[120px] items-center justify-center">
                  <Spinner size="lg" />
                </div>
              ) : switchError ? (
                <p className="rounded-xl bg-chip px-3 py-4 text-center text-[12.5px] text-[#ef4444]">{switchError}</p>
              ) : switchList.length === 0 ? (
                <div className="rounded-xl bg-chip px-4 py-6 text-center text-[12.5px] text-muted">
                  没有找到其他可用片源
                </div>
              ) : (
                <ul className="space-y-2">
                  {switchList.map((cand) => (
                    <li key={`${cand.sourceKey}|${cand.vodId}`}>
                      <button
                        type="button"
                        onClick={() => applySwitch(cand)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-chip px-3 py-2.5 text-left active:scale-[0.99]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-content">{cand.sourceName}</p>
                          <p className="truncate text-[11px] text-muted">
                            {[cand.typeName, cand.year, cand.remarks].filter(Boolean).join(' · ') || '点击切换到此源'}
                          </p>
                        </div>
                        <span className="shrink-0 text-[11.5px] font-medium text-[#7c3aed] dark:text-[#c7b5ff]">切换</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
