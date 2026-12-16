'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { DOWNLOADS_UPDATED_EVENT } from '@/components/download-manager';
import { db, type DownloadTaskEntry } from '@/lib/db';
import { TRACKS } from '@/lib/music/catalog';
import { useMusicPlayer } from '@/lib/music/store';
import { trackKey, type Track } from '@/lib/music/types';
import { CoverArt } from '@/components/music/cover-art';
import { SmartImage } from '@/components/smart-image';
import { TrackActionSheet } from '@/components/music/track-action-sheet';
import { resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl, cn, formatBytes } from '@/lib/utils';
import {
  compactEpisodeLabel,
  resolveEpisodeUnit,
  seriesTitleOf,
  varietyLabelInTitle,
} from '@/lib/episode';

type CategoryKey = 'all' | 'video' | 'music' | 'drama';

function classifyTask(t: DownloadTaskEntry): Exclude<CategoryKey, 'all'> {
  if (t.format === 'MP3' || t.id.startsWith('music_')) return 'music';
  if (/短剧|赘婿|神医|战神|重生|逆袭|霸总|闪婚|甜宠|第\d+[-~～]\d+集/.test(t.title)) {
    return 'drama';
  }
  return 'video';
}

function dispatchDownloadAction(
  action: 'pauseResume' | 'cancel' | 'resave' | 'redownload',
  entry: DownloadTaskEntry
) {
  window.dispatchEvent(new CustomEvent('libretv:dl-action', { detail: { action, entry } }));
}

function parseMusicTitle(rawTitle: string): { name: string; artist: string } {
  const idx = rawTitle.lastIndexOf(' - ');
  if (idx > 0) {
    return {
      name: rawTitle.slice(0, idx).trim(),
      artist: rawTitle.slice(idx + 3).trim(),
    };
  }
  return { name: rawTitle, artist: '本地音乐' };
}

export default function DownloadsPage() {
  const router = useRouter();
  const liveTasks = useLiveQuery(() => db.downloads.orderBy('createdAt').reverse().toArray(), []);
  const historyList = useLiveQuery(() => db.history.toArray(), []);
  const [tasks, setTasks] = useState<DownloadTaskEntry[]>([]);
  const [category, setCategory] = useState<CategoryKey>('all');
  const [managing, setManaging] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [playingVideo, setPlayingVideo] = useState<{ title: string; url: string } | null>(null);
  const [videoError, setVideoError] = useState('');
  const [scrolled, setScrolled] = useState(false);

  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);

  const playMusic = useMusicPlayer((s) => s.play);
  const toggleMusic = useMusicPlayer((s) => s.toggle);
  const currentMusic = useMusicPlayer((s) => s.current);
  const musicPlaying = useMusicPlayer((s) => s.playing);
  const favoriteTracks = useMusicPlayer((s) => s.favoriteTracks);
  const recentTracks = useMusicPlayer((s) => s.recent);

  const handlePlayVideo = (t: DownloadTaskEntry, watchUrl?: string) => {
    if (watchUrl) {
      router.push(watchUrl);
      return;
    }
    if (t.url) {
      setVideoError('');
      setPlayingVideo({ title: t.title, url: t.url });
    }
  };

  useEffect(() => {
    if (liveTasks) setTasks(liveTasks);
  }, [liveTasks]);

  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<DownloadTaskEntry[]>).detail;
      if (Array.isArray(detail)) setTasks(detail);
    };
    window.addEventListener(DOWNLOADS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(DOWNLOADS_UPDATED_EVENT, onUpdated);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const grouped = useMemo(() => {
    const video: DownloadTaskEntry[] = [];
    const music: DownloadTaskEntry[] = [];
    const drama: DownloadTaskEntry[] = [];
    for (const t of tasks) {
      const cat = classifyTask(t);
      if (cat === 'music') music.push(t);
      else if (cat === 'drama') drama.push(t);
      else video.push(t);
    }
    return { video, music, drama };
  }, [tasks]);

  const resolveTrackForTask = (t: DownloadTaskEntry): Track => {
    const { name, artist } = parseMusicTitle(t.title);
    const pool = [...favoriteTracks, ...recentTracks, ...TRACKS];
    const matched = pool.find(
      (item) => item.name === name && (!artist || artist === '本地音乐' || item.artist === artist)
    );
    if (matched) return matched;
    return {
      source: 'netease',
      id: t.id,
      name,
      artist,
      album: '',
      duration: 0,
      previewUrl: t.url || undefined,
    };
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const visibleTasks = useMemo(() => {
    if (category === 'video') return grouped.video;
    if (category === 'music') return grouped.music;
    if (category === 'drama') return grouped.drama;
    return tasks;
  }, [category, grouped, tasks]);

  const deleteFolder = async (folder: DownloadFolder) => {
    for (const item of folder.items) {
      dispatchDownloadAction('cancel', item);
      await db.downloads.delete(item.id);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    const toDelete = tasks.filter((t) => selectedIds.includes(t.id));
    for (const item of toDelete) {
      dispatchDownloadAction('cancel', item);
      await db.downloads.delete(item.id);
    }
    setSelectedIds([]);
    setManaging(false);
  };

  const pills: { id: CategoryKey; label: string; count: number; icon?: 'video' | 'music' | 'drama' }[] = [
    { id: 'all', label: '全部', count: tasks.length },
    { id: 'video', label: '视频', count: grouped.video.length, icon: 'video' },
    { id: 'music', label: '音乐', count: grouped.music.length, icon: 'music' },
    { id: 'drama', label: '短剧', count: grouped.drama.length, icon: 'drama' },
  ];

  const renderTaskRow = (t: DownloadTaskEntry) => {
            const cat = classifyTask(t);
            const pct = t.total > 0
              ? Math.min(100, Math.round((t.finished / t.total) * 100))
              : (t.status === 'completed' ? 100 : 0);
            const byBytes = t.unit === 'byte';
            const sizeKnown = t.total > 0;
            const originalBytes = t.totalBytes && t.totalBytes > 0 ? t.totalBytes : (byBytes ? t.total : 0);
            const doneBytes = t.finishedBytes && t.finishedBytes > 0 ? t.finishedBytes : (byBytes ? t.finished : 0);
            const track = cat === 'music' ? resolveTrackForTask(t) : null;
            const matchedHistory =
              cat !== 'music'
                ? historyList?.find(
                    (h) =>
                      t.title === h.title ||
                      t.title.startsWith(`${h.title} `) ||
                      t.title.startsWith(`${h.title}·`)
                  )
                : undefined;
            const videoPic = cat !== 'music' ? t.pic || matchedHistory?.pic : undefined;
            const videoWatchUrl =
              cat !== 'music'
                ? t.watchUrl ||
                  (matchedHistory
                    ? buildWatchUrl({
                        sourceKey: matchedHistory.sourceKey,
                        vodId: matchedHistory.vodId,
                        index: matchedHistory.episodeIndex,
                        title: matchedHistory.title,
                        sourceUrl:
                          resolveSource({ customAPIs, envSources }, matchedHistory.sourceKey)?.url ??
                          matchedHistory.sourceUrl,
                        detail: resolveSource({ customAPIs, envSources }, matchedHistory.sourceKey)?.detail,
                      })
                    : undefined)
                : undefined;
            const selected = selectedIds.includes(t.id);
            // 文件夹里只显示本集相对名（第12集 / 第20261212期），剧名交给文件夹标题
            const series = seriesTitleOf(t.title);
            const tail = t.title.slice(series.length).trim();
            const displayTitle = cat === 'music' ? t.title : tail || t.title;
            const canPlayVideo = cat !== 'music' && Boolean(videoWatchUrl || t.url);

            return (
              <div
                key={t.id}
                onClick={
                  managing
                    ? () => toggleSelect(t.id)
                    : canPlayVideo
                      ? () => handlePlayVideo(t, videoWatchUrl)
                      : undefined
                }
                className={cn(
                  'flex items-center gap-3 rounded-2xl bg-white/95 p-2.5 shadow-[0_2px_12px_rgba(40,30,80,0.04)] transition-colors dark:bg-surface',
                  (managing || canPlayVideo) && 'cursor-pointer active:scale-[0.99]',
                  managing && selected && 'ring-1 ring-[#8b5cf6]'
                )}
              >
                {managing && (
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                      selected
                        ? 'border-[#8b5cf6] bg-[#8b5cf6] text-white'
                        : 'border-neutral-300 bg-white dark:border-white/25 dark:bg-transparent'
                    )}
                  >
                    {selected && (
                      <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                )}

                {/* 封面图 + 左上角类型角标 */}
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-neutral-100 dark:bg-white/10">
                  {track?.cover ? (
                    <SmartImage url={track.cover} mode="direct" alt={t.title} className="h-full w-full object-cover" />
                  ) : videoPic ? (
                    <SmartImage
                      url={videoPic}
                      mode={imageProxyMode}
                      customProxy={customImageProxy}
                      alt={t.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <CoverArt
                      seed={track ? track.album || track.name : t.title}
                      className="h-full w-full"
                    />
                  )}
                  <span
                    className={cn(
                      'absolute left-0 top-0 rounded-br-lg px-1.5 py-[1px] text-[9px] font-medium text-white',
                      cat === 'music'
                        ? 'bg-[#6366f1]'
                        : cat === 'drama'
                          ? 'bg-[#f97316]'
                          : 'bg-[#8b5cf6]'
                    )}
                  >
                    {cat === 'music' ? '音乐' : cat === 'drama' ? '短剧' : '视频'}
                  </span>
                </div>

                {/* 中间信息 */}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-neutral-900 dark:text-content">
                    {track ? track.name : displayTitle}
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] text-neutral-400">
                    {track ? `${track.artist} · ${t.format.toUpperCase()}` : t.format.toUpperCase()}
                    {` · ${originalBytes > 0 ? `原视频 ${formatBytes(originalBytes)}` : '原视频大小统计中'}`}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5">
                    {t.status === 'completed' ? (
                      <span className="rounded bg-black/[0.05] px-1.5 py-[1px] text-[10px] text-neutral-500 dark:bg-white/10 dark:text-muted">
                        {t.savedToDisk === false ? '待保存' : '已下载'} · 进度 100%
                      </span>
                    ) : t.status === 'error' ? (
                      <span className="text-[11px] font-medium text-rose-500">下载失败 · 进度 {pct}%</span>
                    ) : t.status === 'waiting_wifi' ? (
                      <span className="text-[11px] font-medium text-amber-500">等待 WLAN · 连上 Wi-Fi 后自动继续 · 进度 {pct}%</span>
                    ) : (
                      <span className="text-[11px] font-medium text-[#6366f1] dark:text-[#a5b4fc]">
                        {t.status === 'paused' ? '已暂停' : t.status === 'waiting' ? '排队中' : '正在下载'} · 进度 {pct}%
                        {t.status === 'downloading' && doneBytes > 0
                          ? ` · 已下 ${formatBytes(doneBytes)}${originalBytes > 0 ? ` / ${formatBytes(originalBytes)}` : ''}`
                          : ''}
                      </span>
                    )}
                  </div>
                </div>

                {/* 右侧操作按钮 */}
                {!managing && (
                  <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {t.status === 'downloading' ? (
                      <button
                        type="button"
                        aria-label="暂停下载"
                        onClick={() => dispatchDownloadAction('pauseResume', t)}
                        className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#6366f1]/40 text-[#6366f1] active:scale-95"
                      >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                          <rect x="7" y="6" width="3.5" height="12" rx="1" />
                          <rect x="13.5" y="6" width="3.5" height="12" rx="1" />
                        </svg>
                      </button>
                    ) : t.status === 'paused' || t.status === 'waiting' || t.status === 'error' ? (
                      <button
                        type="button"
                        aria-label="继续下载"
                        onClick={() => dispatchDownloadAction('pauseResume', t)}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[#6366f1]/12 text-[#6366f1] active:scale-95"
                      >
                        <svg className="ml-0.5 h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                          <path d="M8 5.5v13l11-6.5-11-6.5z" />
                        </svg>
                      </button>
                    ) : (
                      <>
                        {track ? (
                          (() => {
                            const isThisPlaying = Boolean(
                              currentMusic && trackKey(currentMusic) === trackKey(track) && musicPlaying
                            );
                            const isThisCurrent = Boolean(
                              currentMusic && trackKey(currentMusic) === trackKey(track)
                            );
                            return (
                              <button
                                type="button"
                                aria-label={isThisPlaying ? '暂停音乐' : '播放音乐'}
                                onClick={() => (isThisCurrent ? toggleMusic() : playMusic(track))}
                                className={cn(
                                  'flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-95',
                                  isThisPlaying
                                    ? 'bg-[#8b5cf6] text-white shadow-sm'
                                    : 'bg-black/[0.04] text-neutral-700 dark:bg-white/10 dark:text-content'
                                )}
                              >
                                {isThisPlaying ? (
                                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                                    <rect x="7" y="6" width="3.5" height="12" rx="1" />
                                    <rect x="13.5" y="6" width="3.5" height="12" rx="1" />
                                  </svg>
                                ) : (
                                  <svg className="ml-0.5 h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                                    <path d="M8 5.5v13l11-6.5-11-6.5z" />
                                  </svg>
                                )}
                              </button>
                            );
                          })()
                        ) : (
                          <>
                            {canPlayVideo && (
                              <button
                                type="button"
                                aria-label={`播放 ${t.title}`}
                                onClick={() => handlePlayVideo(t, videoWatchUrl)}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#8b5cf6]/12 text-[#7c3aed] transition-colors active:scale-95 dark:bg-[#8b5cf6]/20 dark:text-[#c4b5fd]"
                              >
                                <svg className="ml-0.5 h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                                  <path d="M8 5.5v13l11-6.5-11-6.5z" />
                                </svg>
                              </button>
                            )}
                            {t.savedToDisk === false ? (
                              <button
                                type="button"
                                onClick={() => dispatchDownloadAction('redownload', t)}
                                className="rounded-full bg-[#8b5cf6]/12 px-2.5 py-1 text-[11px] font-medium text-[#7c3aed] active:scale-95"
                              >
                                保存
                              </button>
                            ) : (
                              <button
                                type="button"
                                aria-label="再次下载保存"
                                onClick={() => dispatchDownloadAction('redownload', t)}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.04] text-neutral-600 transition-colors active:scale-95 dark:bg-white/10 dark:text-content"
                              >
                                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 10l5 5 5-5M12 15V3" />
                                </svg>
                              </button>
                            )}
                          </>
                        )}

                        {track ? (
                          <button
                            type="button"
                            aria-label="更多操作"
                            onClick={() => setActionTrack(track)}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 active:bg-black/5"
                          >
                            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                              <circle cx="5" cy="12" r="1.8" />
                              <circle cx="12" cy="12" r="1.8" />
                              <circle cx="19" cy="12" r="1.8" />
                            </svg>
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label="删除任务"
                            onClick={() => dispatchDownloadAction('cancel', t)}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 hover:text-rose-500 active:bg-black/5"
                          >
                            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
                              <path strokeLinecap="round" d="M6 7h12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-7 0v11a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V7" />
                            </svg>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
  };

  const renderSection = (
    title: string,
    catKey: Exclude<CategoryKey, 'all'>,
    items: DownloadTaskEntry[],
    limit?: number
  ) => {
    if (items.length === 0) return null;
    const shown = limit ? items.slice(0, limit) : items;
    return (
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-[15px] font-bold tracking-tight text-neutral-900 dark:text-content">
            {title} ({items.length})
          </h2>
          {limit && items.length > limit && (
            <button
              type="button"
              onClick={() => setCategory(catKey)}
              className="flex items-center gap-0.5 text-[12px] text-neutral-400 active:opacity-60"
            >
              <span>查看全部</span>
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          )}
        </div>
        <div className="space-y-2.5">
          {catKey === 'music'
            ? shown.map((t) => <Fragment key={t.id}>{renderTaskRow(t)}</Fragment>)
            : buildDownloadFolders(shown).map((folder) => (
                <DownloadFolderCard
                  key={folder.key}
                  folder={folder}
                  onDeleteAll={() => void deleteFolder(folder)}
                  renderRow={renderTaskRow}
                />
              ))}
        </div>
      </section>
    );
  };

  return (
    <div className="min-h-screen bg-transparent pb-28 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} transparentHome scrolled={scrolled} />

      {/* 吸顶顶栏：本地下载 + 管理 */}
      <header className="sticky top-0 z-30 bg-transparent px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] sm:top-14 sm:pt-5">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between">
          <h1 className="text-[24px] font-bold tracking-tight text-neutral-900 dark:text-content">本地下载</h1>

          <button
            type="button"
            aria-label={managing ? '完成管理' : '管理下载'}
            onClick={() => {
              setManaging((v) => !v);
              setSelectedIds([]);
            }}
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-95',
              managing
                ? 'bg-[#7c5cff]/12 text-[#7c5cff] dark:bg-[#a48bff]/15 dark:text-[#a48bff]'
                : 'text-neutral-700 dark:text-neutral-200'
            )}
          >
            {managing ? (
              <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5 4 20z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6.5L17.5 10.5" />
              </svg>
            )}
          </button>
        </div>

        {/* 4 个分类筛选胶囊 */}
        <div className="mx-auto mt-4 flex w-full max-w-3xl gap-2 overflow-x-auto no-scrollbar">
          {pills.map((p) => {
            const active = category === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setCategory(p.id)}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] transition-all active:scale-95',
                  active
                    ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] font-medium text-white shadow-[0_6px_16px_rgba(139,107,255,0.28)]'
                    : 'bg-black/[0.045] text-neutral-700 dark:bg-white/10 dark:text-content'
                )}
              >
                {p.icon === 'video' && (
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <rect x="3" y="6" width="13" height="12" rx="2.5" />
                    <path d="M17 10l4-2.5v9L17 14v-4z" />
                  </svg>
                )}
                {p.icon === 'music' && (
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d="M12 3v10.55A4 4 0 1 0 14 17V7h5V3h-7z" />
                  </svg>
                )}
                {p.icon === 'drama' && (
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <rect x="3" y="5" width="18" height="14" rx="2.5" />
                    <path d="M10 9.5v5l5-2.5-5-2.5z" fill={active ? '#7c3aed' : '#ffffff'} />
                  </svg>
                )}
                <span>
                  {p.label} ({p.count})
                </span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-5 px-4 pt-3">
        {visibleTasks.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-black/10 bg-white/80 px-6 py-16 text-center dark:border-line dark:bg-surface/70">
            <p className="text-[14px] font-medium text-neutral-700 dark:text-content">暂无下载内容</p>
            <p className="mt-1.5 text-[12px] text-neutral-400">
              在听歌或播放页点击下载，内容会按视频、短剧、音乐分类显示在这里
            </p>
          </div>
        ) : category === 'all' ? (
          <>
            {renderSection('视频', 'video', grouped.video, 3)}
            {renderSection('短剧', 'drama', grouped.drama, 3)}
            {renderSection('音乐', 'music', grouped.music, 5)}
          </>
        ) : category === 'video' ? (
          renderSection('视频', 'video', grouped.video)
        ) : category === 'drama' ? (
          renderSection('短剧', 'drama', grouped.drama)
        ) : (
          renderSection('音乐', 'music', grouped.music)
        )}
      </main>

      {/* 管理模式底部操作栏 */}
      {managing && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-black/5 bg-white/95 px-4 py-3 pb-[calc(62px+env(safe-area-inset-bottom)+12px)] sm:pb-3 backdrop-blur-xl dark:border-line dark:bg-surface/95">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <button
              type="button"
              onClick={() =>
                setSelectedIds((prev) =>
                  prev.length === visibleTasks.length ? [] : visibleTasks.map((t) => t.id)
                )
              }
              className="rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] px-4 py-1.5 text-[13px] font-medium text-white shadow-sm active:scale-95"
            >
              {selectedIds.length === visibleTasks.length && visibleTasks.length > 0 ? '取消全选' : '全选'}
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => void handleBatchDelete()}
              className="rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] px-5 py-2 text-[13px] font-medium text-white shadow-sm disabled:opacity-40"
            >
              删除所选 ({selectedIds.length})
            </button>
          </div>
        </div>
      )}

      <TrackActionSheet track={actionTrack} onClose={() => setActionTrack(null)} />

      {playingVideo && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPlayingVideo(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={playingVideo.title}
            className="w-full max-w-2xl overflow-hidden rounded-2xl bg-[#0e131f] text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <p className="truncate text-[14px] font-medium">{playingVideo.title}</p>
              <button
                type="button"
                aria-label="关闭播放"
                onClick={() => setPlayingVideo(null)}
                className="rounded-full px-2.5 py-1 text-xs text-white/70 hover:bg-white/10 hover:text-white"
              >
                关闭
              </button>
            </div>
            <div className="relative aspect-video bg-black">
              <video
                controls
                autoPlay
                playsInline
                src={playingVideo.url}
                onError={() => setVideoError('当前浏览器暂不支持直接播放该视频流，请通过观看历史或详情页继续观看')}
                className="h-full w-full"
              />
              {videoError && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/75 p-6 text-center text-xs text-white/80">
                  {videoError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface DownloadFolder {
  key: string;
  title: string;
  unit: '集' | '期';
  items: DownloadTaskEntry[];
  newest: number;
}

/** 同一部剧的多集合并成一个文件夹：优先按 watchUrl 的 source+id，其次按剧名 */
function buildDownloadFolders(items: DownloadTaskEntry[]): DownloadFolder[] {
  const map = new Map<string, DownloadTaskEntry[]>();
  for (const t of items) {
    let key = '';
    if (t.watchUrl) {
      try {
        const u = new URL(t.watchUrl, 'https://local.invalid');
        const source = u.searchParams.get('source');
        const id = u.searchParams.get('id');
        if (source && id) key = `w:${source}:${id}`;
      } catch {
        /* 忽略非法 watchUrl */
      }
    }
    if (!key) key = `t:${seriesTitleOf(t.title)}`;
    const list = map.get(key) ?? [];
    list.push(t);
    map.set(key, list);
  }
  return [...map.entries()]
    .map(([key, list]) => {
      const title = seriesTitleOf(list[0].title);
      const unit: '集' | '期' = list.some((t) => varietyLabelInTitle(t.title))
        ? '期'
        : resolveEpisodeUnit(undefined, title);
      const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt);
      return { key, title, unit, items: sorted, newest: Math.max(...list.map((t) => t.createdAt)) };
    })
    .sort((a, b) => b.newest - a.newest);
}

/** 剧集文件夹卡片：默认折叠，点开看本剧各集 */
function DownloadFolderCard({
  folder,
  renderRow,
  onDeleteAll,
}: {
  folder: DownloadFolder;
  renderRow: (t: DownloadTaskEntry) => React.ReactNode;
  onDeleteAll: () => void;
}) {
  const [open, setOpen] = useState(folder.items.length === 1);
  const done = folder.items.filter((t) => t.status === 'completed').length;
  const running = folder.items.filter((t) => t.status === 'downloading').length;
  const waiting = folder.items.filter((t) => t.status === 'waiting').length;
  const paused = folder.items.filter((t) => t.status === 'paused' || t.status === 'error').length;
  const cover = folder.items.find((t) => t.pic)?.pic;

  const labelOf = (t: DownloadTaskEntry) => {
    const variety = varietyLabelInTitle(t.title);
    if (variety) return compactEpisodeLabel(variety);
    const series = seriesTitleOf(t.title);
    const tail = t.title.slice(series.length).trim();
    return tail || t.title;
  };

  return (
    <div className="overflow-hidden rounded-2xl bg-white/95 shadow-[0_2px_12px_rgba(40,30,80,0.04)] dark:bg-surface">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 p-2.5 text-left active:opacity-80"
      >
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-neutral-100 dark:bg-white/10">
          {cover ? (
            <SmartImage url={cover} mode="direct" alt={folder.title} className="h-full w-full object-cover" />
          ) : (
            <CoverArt seed={folder.title} className="h-full w-full" />
          )}
          <span className="absolute bottom-0 right-0 rounded-tl-lg bg-black/60 px-1.5 py-[1px] text-[9px] font-medium text-white">
            {folder.items.length}
            {folder.unit}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-neutral-900 dark:text-content">{folder.title}</p>
          <p className="mt-0.5 truncate text-[11.5px] text-neutral-400">
            共 {folder.items.length} {folder.unit}
            {done > 0 && ` · 已下载 ${done}`}
            {running > 0 && ` · 下载中 ${running}`}
            {waiting > 0 && ` · 等待下载 ${waiting}`}
            {paused > 0 && ` · 暂停 ${paused}`}
          </p>
        </div>
        <svg
          className={cn('h-4 w-4 shrink-0 text-neutral-400 transition-transform', open && 'rotate-90')}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </button>
      {open && (
        <div className="space-y-2 border-t border-black/[0.04] p-2.5 dark:border-white/10">
          {folder.items.map((t) => (
            <Fragment key={t.id}>{renderRow(t)}</Fragment>
          ))}
          <div className="flex items-center justify-between pt-0.5">
            <span className="text-[11px] text-neutral-400">
              {labelOf(folder.items[0])} — {labelOf(folder.items[folder.items.length - 1])}
            </span>
            <button
              type="button"
              onClick={onDeleteAll}
              className="text-[11.5px] font-medium text-rose-500 active:opacity-70"
            >
              删除整部（{folder.items.length} {folder.unit}）
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
