'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
// 播放器（artplayer + hls.js）按需加载：拆出独立 chunk，不占首屏 First Load JS
const PlayerShell = dynamic(() => import('@/components/player-shell').then((m) => m.PlayerShell), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-black">
      <Spinner size="lg" />
    </div>
  ),
});
import { EmptyState, LoadingState, Spinner } from '@/components/states';
import { SwitchSourceModal } from '@/components/switch-source';
import { SkipMarkPanel } from '@/components/skip-mark-panel';
import { CastPanel } from '@/components/cast-panel';
import { SmartImage } from '@/components/smart-image';
import { useCastSession } from '@/lib/cast-session';
import { buildVideoShareUrl, shareWithFallback } from '@/lib/share';
import {
  endingTailSeconds,
  skipMarkKey,
  validateSegment,
  withEndingTail,
  type SkipSegment,
} from '@/lib/skip-marks';
import type { PlayerSkipApi } from '@/components/player-shell';
import { useToast } from '@/components/toast';
import { enqueueDownload } from '@/components/download-manager';
import { Icon } from '@/components/icon';
import { useAuth } from '@/components/auth';
import { resolveSource, useAppStore } from '@/lib/store';
import { qualityKey } from '@/lib/quality';
import {
  clearProgress,
  progressKeyOf,
  saveProgress,
  updateHistoryProgress,
  upsertHistory,
  db,
} from '@/lib/db';
import { cn, formatTime } from '@/lib/utils';
import {
  compactEpisodeLabel,
  episodeLabelOf,
  resolveEpisodeUnit,
} from '@/lib/episode';

const SHORT_TYPE_RE = /短剧|爽剧|竖屏|微短剧|短片|反转|战神|霸总|甜宠|古风短剧|都市短剧|赘婿/i;
const VIDEO_FAV_KEY = 'yxj_video_favorites';

function cleanDesc(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readFavoriteSet(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(VIDEO_FAV_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeFavoriteSet(set: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(VIDEO_FAV_KEY, JSON.stringify([...set]));
  } catch {
    /* 忽略配额错误 */
  }
}

/**
 * 播放页（唯一入口，替代旧版 watch.html → player.html 跳转链）。
 * 状态全部由 URL 驱动：/watch?source=xx&id=..&index=..&title=..
 * 对齐 Android WatchScreen：影视详情页（02） + 短剧沉浸式播放（04，含清屏）。
 */
export default function WatchPage() {
  return (
    <Suspense>
      <WatchContent />
    </Suspense>
  );
}

function WatchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const store = useAppStore();
  const { verified } = useAuth();
  const { toast } = useToast();
  const activeCast = useCastSession((s) => s.activeCast);
  const setActiveCast = useCastSession((s) => s.setActiveCast);

  const sourceKey = searchParams.get('source') || '';
  const vodId = searchParams.get('id') || '';
  const directUrl = searchParams.get('url') || '';
  const titleParam = searchParams.get('title') || '';
  const typeNameParam = searchParams.get('typeName') || '';
  const portraitParam = searchParams.get('portrait') === '1';
  const indexParam = parseInt(searchParams.get('index') || '0', 10) || 0;

  const [reversed, setReversed] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [skipPanelOpen, setSkipPanelOpen] = useState(false);
  const [castOpen, setCastOpen] = useState(false);

  // 正在投屏时，播放键直接遥控电视，不再让手机本地出声
  const toggleCastPlayback = async () => {
    if (!activeCast) return;
    const elapsed = activeCast.paused || !activeCast.startedAt ? 0 : Math.max(0, (Date.now() - activeCast.startedAt) / 1000);
    const position = (activeCast.startPosition ?? 0) + elapsed;
    try {
      await fetch('/api/cast/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: activeCast.deviceId, action: activeCast.paused ? 'resume' : 'pause' }),
      });
      setActiveCast({ ...activeCast, startPosition: position, startedAt: Date.now(), paused: !activeCast.paused });
    } catch {
      /* 设备离线时保持原状态 */
    }
  };
  const togglePlay = () => {
    if (activeCast) void toggleCastPlayback();
    else playerApiRef.current?.toggle();
  };
  const [episodeSheetOpen, setEpisodeSheetOpen] = useState(false);
  const [cleanScreen, setCleanScreen] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);

  const playerApiRef = useRef<PlayerSkipApi | null>(null);
  const playerFrameRef = useRef<HTMLDivElement | null>(null);
  const [sheetMaxHeight, setSheetMaxHeight] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!skipPanelOpen) return;
    const measure = () => {
      if (window.matchMedia('(min-width: 1024px)').matches) {
        setSheetMaxHeight(undefined);
        return;
      }
      const box = playerFrameRef.current?.getBoundingClientRect();
      if (!box) {
        setSheetMaxHeight(undefined);
        return;
      }
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const room = viewport - box.bottom - 12;
      setSheetMaxHeight(Math.round(Math.max(160, Math.min(viewport * 0.6, room))));
    };
    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [skipPanelOpen]);

  const source = resolveSource(store, sourceKey, {
    url: searchParams.get('sourceUrl') || undefined,
    detail: searchParams.get('detail') || undefined,
  });

  // 详情查询：无 id（纯直连链接分享）时跳过
  const detailQuery = useQuery({
    queryKey: ['detail', sourceKey, vodId, source?.url],
    queryFn: ({ signal }) => api.detail(vodId, source!, signal),
    enabled: Boolean(source && vodId && verified),
    staleTime: 5 * 60_000,
  });

  const videoInfo = detailQuery.data?.videoInfo;
  const episodes = useMemo(() => detailQuery.data?.episodes ?? [], [detailQuery.data]);
  const videoTitle = titleParam || videoInfo?.title || '未知视频';
  const effectiveTypeName = videoInfo?.typeName || typeNameParam;
  const isShortDrama = portraitParam || SHORT_TYPE_RE.test(`${effectiveTypeName} ${videoTitle}`);

  // 收藏状态同步
  const favId = `${sourceKey}_${vodId || videoTitle}`;
  useEffect(() => {
    setIsBookmarked(readFavoriteSet().has(favId));
  }, [favId]);

  const toggleBookmark = useCallback(() => {
    const set = readFavoriteSet();
    if (set.has(favId)) {
      set.delete(favId);
      setIsBookmarked(false);
      toast('已取消收藏');
    } else {
      set.add(favId);
      setIsBookmarked(true);
      toast('已添加到收藏', 'success');
    }
    writeFavoriteSet(set);
  }, [favId, toast]);

  // 综艺按「期」、其余按「集」
  const epNames = useMemo(() => detailQuery.data?.episodeNames ?? [], [detailQuery.data]);
  const epUnit = resolveEpisodeUnit(effectiveTypeName, videoTitle);
  const labelOf = useCallback(
    (index: number) => episodeLabelOf(epUnit, index, epNames[index]),
    [epUnit, epNames]
  );

  // 当前播放地址
  const currentUrl = useMemo(() => {
    if (episodes.length > 0) {
      const idx = Math.min(Math.max(indexParam, 0), episodes.length - 1);
      return episodes[idx] || directUrl;
    }
    return directUrl;
  }, [episodes, indexParam, directUrl]);

  const currentIndex = useMemo(() => {
    if (episodes.length > 0) return Math.min(Math.max(indexParam, 0), episodes.length - 1);
    return indexParam;
  }, [episodes, indexParam]);

  // 跳过片段按剧名记忆
  const skipMarkFallback = `${sourceKey}:${vodId || currentUrl}`;
  const markKey = useMemo(
    () => skipMarkKey(videoTitle, skipMarkFallback),
    [videoTitle, skipMarkFallback]
  );
  const skipMark = store.skipMarks[markKey];
  const markedCount = skipMark?.segments.length ?? 0;

  const [pendingStart, setPendingStart] = useState<number | null>(null);
  useEffect(() => setPendingStart(null), [sourceKey, vodId, currentIndex]);

  const goEpisode = useCallback(
    (index: number) => {
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('index', String(index));
      sp.set('url', episodes[index] || directUrl);
      sp.delete('position');
      router.replace(`/watch?${sp.toString()}`, { scroll: false });
    },
    [router, searchParams, episodes, directUrl]
  );

  // 进度恢复优先级：URL position > IndexedDB 剧集进度 > 观看历史进度
  const getRestorePosition = useCallback(async () => {
    if (searchParams.has('position')) {
      return parseInt(searchParams.get('position') || '0', 10) || 0;
    }
    if (!vodId) return 0;
    const entry = await db.progress.get(progressKeyOf(sourceKey, vodId, currentIndex));
    if (entry?.position && entry.position > 3) return entry.position;
    const hist = await db.history.get(`${sourceKey}_${vodId}`);
    if (hist && hist.episodeIndex === currentIndex && hist.playbackPosition > 3) {
      return hist.playbackPosition;
    }
    return 0;
  }, [searchParams, sourceKey, vodId, currentIndex]);

  // 写入观看历史
  useEffect(() => {
    if (!verified || !sourceKey || !currentUrl) return;
    const timer = setTimeout(() => {
      upsertHistory({
        sourceKey,
        sourceUrl: source?.url,
        vodId: vodId || currentUrl,
        title: videoTitle,
        pic: videoInfo?.cover,
        episodeIndex: currentIndex,
        totalEpisodes: episodes.length,
        typeName: effectiveTypeName,
        episodeName: epNames[currentIndex],
        playbackPosition: 0,
        duration: 0,
        timestamp: Date.now(),
      }).catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verified, sourceKey, vodId, currentIndex, videoTitle, currentUrl]);

  const handleProgress = useCallback(
    (position: number, duration: number) => {
      if (vodId) {
        saveProgress(sourceKey, vodId, currentIndex, position, duration).catch(() => {});
        updateHistoryProgress(sourceKey, vodId || currentUrl, position, duration).catch(() => {});
      }
    },
    [sourceKey, vodId, currentIndex, currentUrl]
  );

  const autoNextTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (autoNextTimer.current) clearTimeout(autoNextTimer.current);
  }, []);

  const handleEnded = useCallback(() => {
    if (vodId) clearProgress(sourceKey, vodId, currentIndex).catch(() => {});
    if (store.autoplayNext && currentIndex < episodes.length - 1) {
      autoNextTimer.current = setTimeout(() => goEpisode(currentIndex + 1), 800);
    }
  }, [store.autoplayNext, currentIndex, episodes.length, goEpisode, sourceKey, vodId]);

  const handleRecordSegment = useCallback(
    (raw: SkipSegment) => {
      const duration = playerApiRef.current?.getDuration() ?? 0;
      const existing = useAppStore.getState().skipMarks[markKey]?.segments ?? [];
      const segment = withEndingTail(raw, duration);
      const error = validateSegment(segment, duration, existing);
      if (error) {
        toast(error, 'error');
        return;
      }
      useAppStore.getState().setSkipMark(markKey, [...existing, segment]);
      const label =
        segment.type === 'opening' ? '片头结束' : segment.type === 'ending' ? '片尾开始' : '中段片段';
      const tail = endingTailSeconds(segment);
      const hint =
        segment.type === 'middle'
          ? useAppStore.getState().autoSkipSegments
            ? '，命中时将自动跳过'
            : '，命中时显示跳过按钮'
          : segment.type === 'ending' && tail !== null
            ? `，最后 ${formatTime(tail)} 会被跳过（各集按本集时长倒算起点）`
            : '';
      toast(`已记录${label}${hint}`, 'success');
    },
    [markKey, toast]
  );

  // Alt+←/→ 集数切换快捷键
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        e.preventDefault();
        goEpisode(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && currentIndex < episodes.length - 1) {
        e.preventDefault();
        goEpisode(currentIndex + 1);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [currentIndex, episodes.length, goEpisode]);

  // 分享直达链接
  const handleShare = useCallback(async () => {
    const shareUrl = buildVideoShareUrl({
      title: videoTitle,
      sourceKey,
      sourceUrl: source?.url,
      vodId: vodId || undefined,
      index: currentIndex,
      url: currentUrl || undefined,
      pic: videoInfo?.cover || searchParams.get('pic') || undefined,
      typeName: effectiveTypeName || undefined,
      portrait: isShortDrama,
    });
    const epLabel = episodes.length > 1 ? ` ${labelOf(currentIndex)}` : '';
    const res = await shareWithFallback(
      videoTitle,
      `推荐观看《${videoTitle}》${epLabel}，点击直达影小集播放：`,
      shareUrl
    );
    if (res === 'copied') toast('分享链接已复制，打开即可直达播放', 'success');
    else if (res === 'failed') toast('复制失败，请手动复制浏览器地址', 'error');
  }, [
    videoTitle,
    sourceKey,
    source?.url,
    vodId,
    currentIndex,
    currentUrl,
    videoInfo?.cover,
    searchParams,
    effectiveTypeName,
    isShortDrama,
    episodes.length,
    labelOf,
    toast,
  ]);

  const handleDownloadCurrent = useCallback(() => {
    if (!currentUrl) {
      toast('当前集数无可用地址', 'error');
      return;
    }
    enqueueDownload({
      url: currentUrl,
      title: `${videoTitle}${episodes.length > 1 ? ` ${labelOf(currentIndex)}` : ''}`,
      format: 'MP4',
      pic: videoInfo?.cover,
      watchUrl: `/watch?${searchParams.toString()}`,
    });
    toast('已加入缓存队列', 'success');
  }, [currentUrl, videoTitle, episodes.length, labelOf, currentIndex, videoInfo?.cover, searchParams, toast]);

  const handleDownloadAll = useCallback(() => {
    if (episodes.length === 0) return;
    episodes.forEach((epUrl, idx) => {
      if (!epUrl) return;
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('index', String(idx));
      sp.set('url', epUrl);
      enqueueDownload({
        url: epUrl,
        title: `${videoTitle} ${labelOf(idx)}`,
        format: 'MP4',
        pic: videoInfo?.cover,
        watchUrl: `/watch?${sp.toString()}`,
      });
    });
    toast(`已将全部 ${episodes.length} ${epUnit}加入缓存队列`, 'success');
  }, [episodes, searchParams, videoTitle, labelOf, videoInfo?.cover, epUnit, toast]);

  // 相关推荐（仅标准影视详情页请求）
  const isTvRec = /剧|动漫|综艺|anime|tv/i.test(effectiveTypeName) || episodes.length > 1;
  const recQuery = useQuery({
    queryKey: ['watch-rec', isTvRec ? 'tv' : 'movie'],
    queryFn: ({ signal }) => api.douban(isTvRec ? 'tv' : 'movie', '热门', 0, 12, signal),
    enabled: Boolean(verified && !isShortDrama),
    staleTime: 10 * 60_000,
  });

  const orderedEpisodes = reversed
    ? [...episodes].map((_, i) => episodes.length - 1 - i)
    : episodes.map((_, i) => i);

  const goBack = useCallback(() => {
    if (window.history.length > 1) router.back();
    else router.push('/');
  }, [router]);

  if (!verified) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-faint text-sm">等待访问验证...</p>
      </div>
    );
  }

  if (!source && !directUrl) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="text-center max-w-md">
          <h1 className="text-content font-medium mb-2">点播源不存在</h1>
          <p className="text-sm text-muted mb-4">
            该视频来自点播源「{sourceKey}」，但它可能已被删除。请在设置中重新添加后重试。
          </p>
          <Link href="/" className="btn-primary">返回首页</Link>
        </div>
      </div>
    );
  }

  const playerNode = currentUrl ? (
    <PlayerShell
      url={currentUrl}
      title={videoTitle}
      nowPlaying={{
        title: episodes.length > 1 ? `${videoTitle} ${labelOf(currentIndex)}` : videoTitle,
        artist: source?.name ?? '影小集',
        album: source?.name ?? '影小集',
        artwork: videoInfo?.cover
          ? `/api/proxy?url=${encodeURIComponent(videoInfo.cover)}`
          : undefined,
      }}
      adFilter={store.adFilter}
      autoplayNext={store.autoplayNext}
      skipMark={skipMark}
      autoSkipSegments={store.autoSkipSegments}
      volumeBoost={store.volumeBoost}
      miniProgressBar={store.miniProgressBar}
      pendingStart={pendingStart}
      onPendingStart={setPendingStart}
      onPlayerApi={(apiObj) => {
        playerApiRef.current = apiObj;
      }}
      onPlayStateChange={setIsPlaying}
      onRecordSegment={handleRecordSegment}
      episodeKey={`${sourceKey}:${vodId}:${currentIndex}`}
      nextUrl={currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] : undefined}
      nextEpisodeKey={currentIndex + 1 < episodes.length ? `${sourceKey}:${vodId}:${currentIndex + 1}` : undefined}
      getRestorePosition={getRestorePosition}
      onTimeUpdate={handleProgress}
      onPause={handleProgress}
      onEnded={handleEnded}
      hasPrevEpisode={currentIndex > 0}
      hasNextEpisode={episodes.length > 0 && currentIndex < episodes.length - 1}
      onPrevEpisode={() => goEpisode(currentIndex - 1)}
      onNextEpisode={() => goEpisode(currentIndex + 1)}
      onQuality={(height) => {
        if (!sourceKey || !vodId) return;
        useAppStore.getState().setQuality({
          [qualityKey(sourceKey, vodId)]: { height, from: 'play', timestamp: Date.now() },
        });
      }}
    />
  ) : (
    <div className="w-full h-full flex items-center justify-center bg-black">
      {detailQuery.isLoading ? (
        <Spinner size="lg" />
      ) : (
        <p className="text-white/60 text-sm">
          {detailQuery.isError ? '视频加载失败，请尝试其他资源' : '无可用播放地址'}
        </p>
      )}
    </div>
  );

  // =========================================================================
  // 04 短剧 · 沉浸式播放（含清屏模式）
  // =========================================================================
  if (isShortDrama) {
    const descText = cleanDesc(videoInfo?.desc) || '精彩剧情持续高能，点击右下选集快速追更';
    return (
      <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-black text-white">
        <div className="relative flex-1 w-full h-full">
          {playerNode}

          {/* 清屏状态下仅保留右下角「退出清屏」悬浮胶囊 */}
          {cleanScreen ? (
            <button
              type="button"
              onClick={() => setCleanScreen(false)}
              className="absolute bottom-[max(24px,env(safe-area-inset-bottom))] right-4 z-30 flex items-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-3.5 py-2 text-[12px] font-medium text-white backdrop-blur-md active:scale-95"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              退出清屏
            </button>
          ) : (
            <>
              {/* 顶部渐变信息栏 */}
              <div className="pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/80 via-black/35 to-transparent px-3 pb-8 pt-[max(12px,env(safe-area-inset-top))]">
                <div className="pointer-events-auto flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="返回"
                    onClick={goBack}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm active:scale-90"
                  >
                    <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-white">
                      {videoTitle}
                      {episodes.length > 0 ? ` · ${labelOf(currentIndex)}` : ''}
                    </p>
                    <p className="text-[11px] text-white/70">
                      {currentIndex + 1}/{Math.max(1, episodes.length)}{epUnit}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="分享短剧"
                    onClick={() => void handleShare()}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm active:scale-90"
                  >
                    <ShareSvg className="h-[18px] w-[18px]" />
                  </button>
                </div>
              </div>

              {/* 右侧竖向快捷栏 */}
              <div className="absolute bottom-28 right-3 z-20 flex flex-col items-center gap-4">
                <ShortDramaAction
                  label="清屏"
                  onClick={() => setCleanScreen(true)}
                  icon={
                    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a16.8 16.8 0 0 1-3.2 4.3M6.6 6.6C4.2 8.2 2.5 11.1 2 12c0 0 3.5 7 10 7 1.7 0 3.3-.4 4.7-1.1" />
                    </svg>
                  }
                />
                <ShortDramaAction
                  label="分享"
                  onClick={() => void handleShare()}
                  icon={<ShareSvg className="h-6 w-6" />}
                />
                <ShortDramaAction
                  label={activeCast ? '遥控' : '投屏'}
                  active={Boolean(activeCast)}
                  onClick={() => setCastOpen(true)}
                  icon={<CastSvg className="h-6 w-6" />}
                />
                <ShortDramaAction
                  label="换源"
                  onClick={() => setSwitchOpen(true)}
                  icon={<SwapSvg className="h-6 w-6" />}
                />
                <ShortDramaAction
                  label="缓存"
                  onClick={handleDownloadCurrent}
                  icon={<Icon name="download" className="h-6 w-6" />}
                />
              </div>

              {/* 左下角剧集信息 */}
              <div className="pointer-events-none absolute bottom-24 left-3.5 right-20 z-20 space-y-1.5">
                <p className="text-[15px] font-bold text-white drop-shadow">@{videoTitle} 剧组</p>
                <p className="line-clamp-2 text-[12.5px] leading-relaxed text-white/85 drop-shadow">
                  {descText}
                </p>
                <p className="flex items-center gap-1.5 truncate text-[12px] text-white/75">
                  <span>♪</span>
                  <span className="truncate">
                    原声 - {videoTitle} {episodes.length > 0 ? labelOf(currentIndex) : ''} 配乐
                  </span>
                </p>
              </div>

              {/* 底部选集 & 自动续播栏 */}
              <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3.5 pb-[max(14px,env(safe-area-inset-bottom))] pt-8">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setEpisodeSheetOpen(true)}
                    className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[12.5px] font-medium text-white backdrop-blur-md active:scale-95"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                      <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h10" />
                    </svg>
                    <span>
                      选集 ({currentIndex + 1}/{Math.max(1, episodes.length)}{epUnit})
                    </span>
                    <span className="text-[10px] opacity-80">▾</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-white/85">
                      <span>自动续播</span>
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-[#ff6ba8]"
                        checked={store.autoplayNext}
                        onChange={(e) => store.updateSettings({ autoplayNext: e.target.checked })}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={episodes.length === 0 || currentIndex >= episodes.length - 1}
                      onClick={() => goEpisode(currentIndex + 1)}
                      className="rounded-full bg-white/18 px-3 py-1.5 text-[12px] font-medium text-white backdrop-blur-md active:scale-95 disabled:opacity-35"
                    >
                      下一集 &gt;
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* 短剧选集底部抽屉 */}
        {episodeSheetOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end bg-black/55 backdrop-blur-xs"
            onClick={() => setEpisodeSheetOpen(false)}
          >
            <div
              className="w-full max-h-[70dvh] rounded-t-3xl bg-[#151722] p-4 pb-[max(16px,env(safe-area-inset-bottom))] text-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold">
                  选集（{episodes.length}{epUnit}）
                </h2>
                <div className="flex items-center gap-2">
                  {episodes.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setReversed((v) => !v)}
                        className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] text-white/90"
                      >
                        {reversed ? '正序' : '倒序'}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadAll}
                        className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] text-white/90"
                      >
                        缓存全集
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    aria-label="关闭"
                    onClick={() => setEpisodeSheetOpen(false)}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/80"
                  >
                    ✕
                  </button>
                </div>
              </div>
              {episodes.length === 0 ? (
                <p className="py-10 text-center text-xs text-white/50">暂无选集</p>
              ) : (
                <div className="grid max-h-[50dvh] grid-cols-4 gap-2 overflow-y-auto pr-1">
                  {orderedEpisodes.map((realIndex) => (
                    <EpisodeButton
                      key={realIndex}
                      index={realIndex}
                      label={compactEpisodeLabel(labelOf(realIndex))}
                      active={realIndex === currentIndex}
                      darkSheet
                      onClick={() => {
                        goEpisode(realIndex);
                        setEpisodeSheetOpen(false);
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {switchOpen && (
          <SwitchSourceModal
            currentTitle={videoTitle}
            currentSourceKey={sourceKey}
            currentVodId={vodId}
            currentIndex={currentIndex}
            onClose={() => setSwitchOpen(false)}
          />
        )}
        <CastPanel
          open={castOpen}
          onClose={() => setCastOpen(false)}
          target={null}
          mediaUrl={currentUrl}
          title={videoTitle}
          getPosition={() => playerApiRef.current?.getCurrentTime() ?? 0}
        />
      </div>
    );
  }

  // =========================================================================
  // 02 影视详情页 + 播放器
  // =========================================================================
  const metaLine = [effectiveTypeName, videoInfo?.year, videoInfo?.area].filter(Boolean).join(' · ') || source?.name || '在线点播';
  const peopleLine = [
    videoInfo?.director ? `导演：${videoInfo.director}` : '',
    videoInfo?.actor ? `主演：${videoInfo.actor}` : '',
  ].filter(Boolean).join(' | ');
  const fullDesc = cleanDesc(videoInfo?.desc) || '暂无剧情简介';

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f3ff] text-neutral-900 dark:bg-[#0b101a] dark:text-content">
      {/* 顶部深色导航栏 */}
      <header className="sticky top-0 z-30 bg-[#0d0e14] pt-[env(safe-area-inset-top)] text-white">
        <div className="mx-auto grid h-[50px] max-w-7xl grid-cols-[44px_1fr_84px] items-center px-2.5">
          <button
            type="button"
            onClick={goBack}
            aria-label="返回"
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:scale-90"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="min-w-0 truncate text-center text-[16px] font-semibold text-white">{videoTitle}</h1>
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              aria-label="分享"
              onClick={() => void handleShare()}
              className="flex h-9 w-9 items-center justify-center rounded-full text-white active:scale-90"
            >
              <ShareSvg className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label={isBookmarked ? '取消收藏' : '收藏'}
              onClick={toggleBookmark}
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded-full active:scale-90',
                isBookmarked ? 'text-[#ff6ba8]' : 'text-white'
              )}
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill={isBookmarked ? 'currentColor' : 'none'}
                stroke="currentColor"
                strokeWidth={1.9}
                aria-hidden
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* 深色播放器区域 */}
      <div className="bg-[#0d0e14] sm:pb-4">
        <div className="mx-auto max-w-7xl sm:px-4">
          <div
            ref={playerFrameRef}
            className="aspect-video w-full overflow-hidden bg-black sm:rounded-2xl sm:shadow-[0_14px_36px_rgba(36,24,80,0.35)]"
          >
            {playerNode}
          </div>
        </div>
      </div>

      {/* 下方圆角详情面板 */}
      <main className="relative z-10 mt-0 flex-1 rounded-t-[20px] bg-white px-4 pb-24 pt-5 shadow-[0_-8px_24px_rgba(20,16,45,0.08)] dark:bg-[#0f1524] sm:mt-0 sm:rounded-none sm:bg-transparent sm:shadow-none">
        <div className="mx-auto max-w-7xl lg:grid lg:grid-cols-[1fr_330px] lg:gap-6">
          <div className="space-y-5">
            {/* 片名 + 评分/备注 + 演职信息 */}
            <section className="space-y-1.5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-[21px] font-bold tracking-tight text-neutral-900 dark:text-content">
                  {videoTitle}
                </h2>
                {videoInfo?.remarks && (
                  <span className="shrink-0 pt-1 text-[13.5px] font-semibold text-amber-500">
                    ★ {videoInfo.remarks}
                  </span>
                )}
              </div>
              <p className="text-[12.5px] text-neutral-500 dark:text-muted">{metaLine}</p>
              {peopleLine && (
                <p className="line-clamp-2 text-[12.5px] text-neutral-500 dark:text-muted">{peopleLine}</p>
              )}
            </section>

            {/* 4 个核心操作胶囊 */}
            <section className="grid grid-cols-[1.35fr_1fr_1fr_1fr] gap-2 sm:flex sm:flex-wrap sm:gap-2.5">
              <button
                type="button"
                onClick={togglePlay}
                className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] px-3 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(139,107,255,0.3)] active:scale-95 sm:px-5"
              >
                <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  {(activeCast ? !activeCast.paused : isPlaying) ? (
                    <path d="M7 5h4v14H7V5Zm6 0h4v14h-4V5Z" />
                  ) : (
                    <path d="M8 5v14l11-7-11-7Z" />
                  )}
                </svg>
                <span className="truncate">{activeCast ? (activeCast.paused ? '继续投屏' : '暂停投屏') : isPlaying ? '暂停播放' : '立即播放'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadCurrent}
                className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-black/8 bg-neutral-100/80 px-3 text-[13px] font-medium text-neutral-800 active:scale-95 dark:border-line dark:bg-surface dark:text-content sm:px-4"
              >
                <Icon name="download" className="h-4 w-4 shrink-0" />
                <span>缓存</span>
              </button>

              <button
                type="button"
                onClick={() => setCastOpen(true)}
                className={cn(
                  'flex h-10 items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] font-medium active:scale-95 sm:px-4',
                  activeCast
                    ? 'border-[#8b6bff]/40 bg-[#efeaff] text-[#7c3aed] dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]'
                    : 'border-black/8 bg-neutral-100/80 text-neutral-800 dark:border-line dark:bg-surface dark:text-content'
                )}
              >
                <CastSvg className="h-4 w-4 shrink-0" />
                <span>{activeCast ? '遥控' : '投屏'}</span>
              </button>

              <button
                type="button"
                onClick={() => setSwitchOpen(true)}
                className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-black/8 bg-neutral-100/80 px-3 text-[13px] font-medium text-neutral-800 active:scale-95 dark:border-line dark:bg-surface dark:text-content sm:px-4"
              >
                <SwapSvg className="h-4 w-4 shrink-0" />
                <span>换源</span>
              </button>
            </section>

            {/* 手机端：选集 / 播放源 */}
            <div className="lg:hidden">
              <EpisodePanel
                episodes={episodes}
                epUnit={epUnit}
                currentIndex={currentIndex}
                orderedEpisodes={orderedEpisodes}
                reversed={reversed}
                onToggleReverse={() => setReversed((v) => !v)}
                labelOf={labelOf}
                onSelect={goEpisode}
                isLoading={detailQuery.isLoading}
                isError={detailQuery.isError}
                markedCount={markedCount}
                skipPanelOpen={skipPanelOpen}
                skipDisabled={skipMark?.enabled === false}
                onToggleSkipPanel={() => setSkipPanelOpen((v) => !v)}
                autoplayNext={store.autoplayNext}
                onToggleAutoplay={(v) => store.updateSettings({ autoplayNext: v })}
                onDownloadAll={handleDownloadAll}
              />
            </div>

            <SkipMarkPanel
              open={skipPanelOpen}
              onClose={() => setSkipPanelOpen(false)}
              markKey={markKey}
              pendingStart={pendingStart}
              onPendingStart={setPendingStart}
              mobileMaxHeight={sheetMaxHeight}
              getPlayerClock={() => {
                const apiObj = playerApiRef.current;
                if (!apiObj) return null;
                return {
                  currentTime: apiObj.getCurrentTime(),
                  duration: apiObj.getDuration(),
                  seek: (s) => apiObj.seek(s),
                  pause: () => apiObj.pause(),
                  isPaused: () => apiObj.isPaused(),
                };
              }}
            />

            {/* 简介 */}
            <section className="space-y-1.5">
              <h3 className="text-[15px] font-bold text-neutral-900 dark:text-content">简介</h3>
              <p className={cn('text-[13px] leading-relaxed text-neutral-600 dark:text-muted', !descExpanded && 'line-clamp-2')}>
                {fullDesc}
              </p>
              {fullDesc.length > 48 && (
                <button
                  type="button"
                  onClick={() => setDescExpanded((v) => !v)}
                  className="text-[12.5px] font-medium text-[#7c5cff]"
                >
                  {descExpanded ? '收起' : '展开'}
                </button>
              )}
            </section>

            {/* 相关推荐 */}
            {recQuery.data && recQuery.data.items.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-[15px] font-bold text-neutral-900 dark:text-content">相关推荐</h3>
                <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:px-0">
                  {recQuery.data.items.slice(0, 10).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => router.push(`/search?s=${encodeURIComponent(item.title)}`)}
                      className="w-[126px] shrink-0 text-left transition-transform active:scale-95"
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-neutral-200 dark:bg-surface">
                        <SmartImage
                          url={item.cover}
                          mode={store.imageProxyMode}
                          customProxy={store.customImageProxy}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                        {item.rating && (
                          <span className="absolute bottom-1 right-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                            {item.rating}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 truncate text-[12.5px] font-medium text-neutral-800 dark:text-content">
                        {item.title}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* 桌面端右侧选集栏 */}
          <aside className="hidden lg:block">
            <div className="sticky top-20 rounded-2xl border border-black/[0.05] bg-white p-4 shadow-[0_6px_20px_rgba(60,40,110,0.06)] dark:border-line dark:bg-surface dark:shadow-none">
              <EpisodePanel
                episodes={episodes}
                epUnit={epUnit}
                currentIndex={currentIndex}
                orderedEpisodes={orderedEpisodes}
                reversed={reversed}
                onToggleReverse={() => setReversed((v) => !v)}
                labelOf={labelOf}
                onSelect={goEpisode}
                isLoading={detailQuery.isLoading}
                isError={detailQuery.isError}
                markedCount={markedCount}
                skipPanelOpen={skipPanelOpen}
                skipDisabled={skipMark?.enabled === false}
                onToggleSkipPanel={() => setSkipPanelOpen((v) => !v)}
                autoplayNext={store.autoplayNext}
                onToggleAutoplay={(v) => store.updateSettings({ autoplayNext: v })}
                onDownloadAll={handleDownloadAll}
              />
              <p className="mt-3 text-[10px] leading-relaxed text-faint">
                快捷键：空格 播放/暂停 · ←/→ 快退/快进 5s · ↑/↓ 音量 · F 全屏 · Alt+←/→ 切换集数
              </p>
            </div>
          </aside>
        </div>
      </main>

      {switchOpen && (
        <SwitchSourceModal
          currentTitle={videoTitle}
          currentSourceKey={sourceKey}
          currentVodId={vodId}
          currentIndex={currentIndex}
          onClose={() => setSwitchOpen(false)}
        />
      )}
      <CastPanel
        open={castOpen}
        onClose={() => setCastOpen(false)}
        target={null}
        mediaUrl={currentUrl}
        title={videoTitle}
        getPosition={() => playerApiRef.current?.getCurrentTime() ?? 0}
      />
    </div>
  );
}

function EpisodePanel({
  episodes,
  epUnit,
  currentIndex,
  orderedEpisodes,
  reversed,
  onToggleReverse,
  labelOf,
  onSelect,
  isLoading,
  isError,
  markedCount,
  skipPanelOpen,
  skipDisabled,
  onToggleSkipPanel,
  autoplayNext,
  onToggleAutoplay,
  onDownloadAll,
}: {
  episodes: string[];
  epUnit: string;
  currentIndex: number;
  orderedEpisodes: number[];
  reversed: boolean;
  onToggleReverse: () => void;
  labelOf: (index: number) => string;
  onSelect: (index: number) => void;
  isLoading: boolean;
  isError: boolean;
  markedCount: number;
  skipPanelOpen: boolean;
  skipDisabled: boolean;
  onToggleSkipPanel: () => void;
  autoplayNext: boolean;
  onToggleAutoplay: (v: boolean) => void;
  onDownloadAll: () => void;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-bold tracking-tight text-neutral-900 dark:text-content">
          选集 / 播放源{episodes.length > 0 && `（${episodes.length}${epUnit}）`}
        </h3>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSkipPanel}
            className={cn(
              'flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors active:scale-95',
              skipPanelOpen
                ? 'border-[#d8ccff] bg-[#efeaff] text-[#7c3aed] dark:border-[#8b6bff]/40 dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]'
                : 'border-black/8 bg-white text-neutral-600 dark:border-line dark:bg-white/5 dark:text-muted'
            )}
          >
            跳过片头尾{markedCount > 0 ? ` (${markedCount})` : ''}
            {markedCount > 0 && skipDisabled && (
              <span className="ml-1 inline-block size-1.5 rounded-full bg-faint" aria-label="本剧跳过已关闭" />
            )}
          </button>
          {episodes.length > 1 && (
            <button
              type="button"
              onClick={onToggleReverse}
              className="flex h-7 items-center gap-1 rounded-full border border-black/8 bg-white px-2.5 text-[11px] font-medium text-neutral-600 active:scale-95 dark:border-line dark:bg-white/5 dark:text-muted"
            >
              <Icon
                name="arrowDown"
                className={cn('h-3 w-3 transition-transform', reversed && 'rotate-180')}
              />
              {reversed ? '正序' : '倒序'}
            </button>
          )}
        </div>
      </div>

      {episodes.length === 0 ? (
        isLoading ? (
          <LoadingState />
        ) : (
          <EmptyState variant="plain" title={isError ? '获取剧集失败' : '暂无剧集信息'} />
        )
      ) : episodes.length === 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <EpisodeButton
            index={0}
            label={compactEpisodeLabel(labelOf(0)) || '正片'}
            active={currentIndex === 0}
            onClick={() => onSelect(0)}
          />
          <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-neutral-500 dark:text-muted">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-[#8b6bff]"
              checked={autoplayNext}
              onChange={(e) => onToggleAutoplay(e.target.checked)}
            />
            自动连播
          </label>
        </div>
      ) : (
        <>
          <div className="grid max-h-[34vh] grid-cols-5 gap-1.5 overflow-y-auto pr-1 scrollbar-thin sm:grid-cols-6 lg:max-h-[48vh] lg:grid-cols-4">
            {orderedEpisodes.map((realIndex) => (
              <EpisodeButton
                key={realIndex}
                index={realIndex}
                label={compactEpisodeLabel(labelOf(realIndex))}
                active={realIndex === currentIndex}
                onClick={() => onSelect(realIndex)}
              />
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={onDownloadAll}
              className="flex h-7 items-center gap-1 rounded-full border border-black/8 bg-neutral-100/80 px-3 text-[11.5px] font-medium text-neutral-700 active:scale-95 dark:border-line dark:bg-white/5 dark:text-content"
            >
              <Icon name="download" className="h-3.5 w-3.5" />
              缓存全集
            </button>
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-neutral-500 dark:text-muted">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-[#8b6bff]"
                checked={autoplayNext}
                onChange={(e) => onToggleAutoplay(e.target.checked)}
              />
              自动连播
            </label>
          </div>
        </>
      )}
    </section>
  );
}

/** 集数按钮：激活时自动滚动进可视区（长剧列表） */
function EpisodeButton({
  index,
  label,
  active,
  darkSheet = false,
  onClick,
}: {
  index: number;
  label?: string;
  active: boolean;
  darkSheet?: boolean;
  onClick: () => void;
}) {
  const text = label ?? String(index + 1);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'h-9 rounded-xl px-2 text-[12.5px] font-medium tabular-nums transition-all active:scale-95',
        active
          ? 'bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] font-semibold text-white shadow-[0_4px_12px_rgba(139,107,255,0.32)]'
          : darkSheet
            ? 'border border-white/10 bg-white/8 text-white/85 hover:bg-white/15'
            : 'border border-black/[0.05] bg-black/[0.03] text-neutral-700 hover:bg-[#efeaff] hover:text-[#7c3aed] dark:border-line dark:bg-white/5 dark:text-content'
      )}
      onClick={onClick}
    >
      <span className={cn(text.length > 8 && 'text-[10.5px]')}>{text}</span>
    </button>
  );
}

function ShortDramaAction({
  icon,
  label,
  active = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1 active:scale-90"
    >
      <span
        className={cn(
          'flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md',
          active ? 'bg-gradient-to-br from-[#8b6bff] to-[#ff6ba8] text-white' : 'bg-black/45 text-white'
        )}
      >
        {icon}
      </span>
      <span className="text-[11px] font-medium text-white/90 drop-shadow">{label}</span>
    </button>
  );
}

function ShareSvg({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
      <path d="M16 6l-4-4-4 4" />
      <path d="M12 2v13" />
    </svg>
  );
}

function CastSvg({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
      <line x1="2" y1="20" x2="2.01" y2="20" />
    </svg>
  );
}

function SwapSvg({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 7h11l-3-3M20 17H9l3 3" />
    </svg>
  );
}
