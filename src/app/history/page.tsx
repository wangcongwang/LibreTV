'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState, LoadingState } from '@/components/states';
import { SmartImage } from '@/components/smart-image';
import { CoverArt } from '@/components/music/cover-art';
import { HeartIcon, PlayIcon, SearchIcon } from '@/components/music/player-icons';
import {
  db,
  clearAllHistory,
  removeHistory,
  upsertHistory,
  MAX_HISTORY,
  type HistoryEntry,
} from '@/lib/db';
import { useMusicPlayer } from '@/lib/music/store';
import { favoriteKey, formatDuration, trackKey, type Track } from '@/lib/music/types';
import { buildWatchUrl, cn, formatRelativeTime, formatTime } from '@/lib/utils';
import { useToast } from '@/components/toast';
import { resolveSource, useAppStore } from '@/lib/store';

type HistoryCategory = 'all' | 'video' | 'music' | 'drama';

type UnifiedItem =
  | {
      kind: 'video' | 'drama';
      uid: string;
      title: string;
      timestamp: number;
      entry: HistoryEntry;
    }
  | {
      kind: 'music';
      uid: string;
      title: string;
      timestamp: number;
      track: Track;
    };

const VISIBLE_LIMIT = 80;
const BAR_HEIGHTS = [42, 68, 92, 54, 78, 36, 62, 86, 48, 72, 95, 64];

function classifyHistoryKind(entry: HistoryEntry): 'video' | 'drama' {
  if (entry.totalEpisodes >= 20 || /短剧|赘婿|神医|千金|霸总|逆袭|重生|战神/.test(entry.title)) {
    return 'drama';
  }
  return 'video';
}

function getDayGroup(ts: number): '今天' | '昨天' | '更早' {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  if (ts >= startOfToday) return '今天';
  if (ts >= startOfYesterday) return '昨天';
  return '更早';
}

export default function HistoryPage() {
  const router = useRouter();
  const history = useLiveQuery(
    () => db.history.orderBy('timestamp').reverse().limit(MAX_HISTORY).toArray(),
    []
  );
  const recentMusic = useMusicPlayer((s) => s.recent);
  const favorites = useMusicPlayer((s) => s.favorites);
  const playMusic = useMusicPlayer((s) => s.play);
  const removeRecentMusic = useMusicPlayer((s) => s.removeRecent);
  const clearRecentMusic = useMusicPlayer((s) => s.clearRecent);

  const { toast } = useToast();
  const [tab, setTab] = useState<HistoryCategory>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [manageMode, setManageMode] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) requestAnimationFrame(() => searchRef.current?.focus());
  }, [searchOpen]);

  // 合并影视/短剧与最近播放音乐为统一历史列表
  const allItems = useMemo<UnifiedItem[]>(() => {
    const now = Date.now();
    const videoItems: UnifiedItem[] = (history ?? []).map((entry) => ({
      kind: classifyHistoryKind(entry),
      uid: `v:${entry.sourceKey}_${entry.vodId}`,
      title: entry.title,
      timestamp: entry.timestamp,
      entry,
    }));
    const musicItems: UnifiedItem[] = recentMusic.map((track, idx) => ({
      kind: 'music',
      uid: `m:${trackKey(track)}_${idx}`,
      title: track.name,
      // recentMusic 默认按最近播放倒序存放，用微调时间戳保持稳定顺序并归入今天分组
      timestamp: now - idx * 60_000,
      track,
    }));
    return [...videoItems, ...musicItems].sort((a, b) => b.timestamp - a.timestamp);
  }, [history, recentMusic]);

  const counts = useMemo(() => {
    let video = 0;
    let music = 0;
    let drama = 0;
    for (const item of allItems) {
      if (item.kind === 'video') video += 1;
      else if (item.kind === 'music') music += 1;
      else drama += 1;
    }
    return { all: allItems.length, video, music, drama };
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return allItems
      .filter((item) => (tab === 'all' ? true : item.kind === tab))
      .filter((item) => {
        if (!kw) return true;
        if (item.kind === 'music') {
          return (
            item.title.toLowerCase().includes(kw) ||
            item.track.artist.toLowerCase().includes(kw)
          );
        }
        return item.title.toLowerCase().includes(kw);
      })
      .slice(0, VISIBLE_LIMIT);
  }, [allItems, tab, query]);

  const grouped = useMemo(() => {
    const groups: Record<'今天' | '昨天' | '更早', UnifiedItem[]> = {
      今天: [],
      昨天: [],
      更早: [],
    };
    for (const item of filteredItems) {
      groups[getDayGroup(item.timestamp)].push(item);
    }
    return (['今天', '昨天', '更早'] as const)
      .map((label) => ({ label, items: groups[label] }))
      .filter((g) => g.items.length > 0);
  }, [filteredItems]);

  // 统计今日播放分钟数（根据今日记录已播时长与音乐时长估算）
  const stats = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let todaySeconds = 0;
    let totalSeconds = 0;
    for (const item of allItems) {
      const sec =
        item.kind === 'music'
          ? item.track.duration || 210
          : item.entry.playbackPosition > 0
            ? item.entry.playbackPosition
            : Math.min(item.entry.duration || 0, 1200);
      totalSeconds += sec;
      if (item.timestamp >= startOfToday) todaySeconds += sec;
    }
    const todayMinutes = Math.max(allItems.length > 0 ? 1 : 0, Math.round(todaySeconds / 60));
    const totalMinutes = Math.round(totalSeconds / 60);
    // 进度条目标按 180 分钟封顶展示
    const progressPercent = todayMinutes > 0 ? Math.min(92, Math.max(12, Math.round((todayMinutes / 180) * 100))) : 0;
    return { todayMinutes, totalMinutes, progressPercent };
  }, [allItems]);

  const selectedIds = Object.keys(selected).filter((k) => selected[k]);

  const toggleSelect = (uid: string) => {
    setSelected((prev) => ({ ...prev, [uid]: !prev[uid] }));
  };

  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    const toDelete = allItems.filter((it) => selected[it.uid]);
    for (const item of toDelete) {
      if (item.kind === 'music') {
        removeRecentMusic(item.track);
      } else {
        await removeHistory(item.entry.sourceKey, item.entry.vodId);
      }
    }
    setSelected({});
    setManageMode(false);
    toast(`已删除 ${toDelete.length} 条记录`, 'success');
  };

  const handleClearAll = async () => {
    await clearAllHistory();
    clearRecentMusic();
    setSelected({});
    setManageMode(false);
    toast('播放历史已清空', 'success');
    setConfirmClear(false);
  };

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#eef2ff_0%,#f7f3fc_26%,#fcfbfd_54%,#ffffff_100%)] pb-32 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} />

      {/* 吸顶顶栏：返回 + 观看历史 + 搜索 / 清空 / 管理 */}
      <header className="sticky top-0 z-30 bg-[#eef2ff]/90 px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl sm:pt-5 dark:bg-[#0b101a]/90">
        <div className="mx-auto w-full max-w-3xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => router.back()}
                aria-label="返回"
                className="-ml-1.5 flex h-8 w-8 items-center justify-center rounded-full text-neutral-800 active:scale-95 dark:text-white"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <h1 className="text-[20px] font-bold tracking-tight">观看历史</h1>
            </div>

            <div className="flex items-center gap-3 text-[13px] text-neutral-700 dark:text-neutral-200">
              <button
                type="button"
                aria-label="搜索历史"
                onClick={() => setSearchOpen((v) => !v)}
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-95',
                  searchOpen && 'bg-[#7c5cff]/12 text-[#7c5cff]'
                )}
              >
                <SearchIcon className="h-[18px] w-[18px]" />
              </button>
              {counts.all > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="flex items-center gap-1 text-[13px] font-medium active:opacity-60"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
                    </svg>
                    清空
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManageMode((v) => !v);
                      setSelected({});
                    }}
                    className={cn(
                      'text-[13px] font-medium active:opacity-60',
                      manageMode && 'text-[#7c5cff]'
                    )}
                  >
                    {manageMode ? '完成' : '管理'}
                  </button>
                </>
              )}
            </div>
          </div>

          {searchOpen && (
            <div className="mt-2.5 flex h-9 items-center gap-2 rounded-full border border-black/5 bg-white px-3 shadow-sm dark:border-line dark:bg-surface">
              <SearchIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索观看或听歌记录..."
                aria-label="搜索观看或听歌记录"
                className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-neutral-400 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="text-xs text-neutral-400"
                >
                  清除
                </button>
              )}
            </div>
          )}

          {/* 分类筛选胶囊：全部 / 视频 / 音乐 / 短剧 */}
          <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 no-scrollbar">
            {(
              [
                { id: 'all', label: `全部 (${counts.all})`, icon: null },
                { id: 'video', label: `视频 (${counts.video})`, icon: 'video' },
                { id: 'music', label: `音乐 (${counts.music})`, icon: 'music' },
                { id: 'drama', label: `短剧 (${counts.drama})`, icon: 'drama' },
              ] as const
            ).map((pill) => {
              const active = tab === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTab(pill.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-all active:scale-95',
                    active
                      ? 'bg-[linear-gradient(90deg,#7c5cff_0%,#5b6cf9_100%)] text-white shadow-[0_6px_16px_rgba(124,92,255,0.28)]'
                      : 'border border-black/5 bg-white/90 text-neutral-700 shadow-sm dark:border-line dark:bg-surface dark:text-muted'
                  )}
                >
                  {pill.icon === 'video' && (
                    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h8A2.5 2.5 0 0 1 17 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 4 17.5v-11Zm14.5 2.7 3.2-2.1A.8.8 0 0 1 23 7.8v8.4a.8.8 0 0 1-1.3.7l-3.2-2.1V9.2Z" />
                    </svg>
                  )}
                  {pill.icon === 'music' && (
                    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <path d="M19 3v11.5a3.5 3.5 0 1 1-2-3.16V7h-7v9.5a3.5 3.5 0 1 1-2-3.16V5.5A1.5 1.5 0 0 1 9.5 4h8A1.5 1.5 0 0 1 19 3Z" />
                    </svg>
                  )}
                  {pill.icon === 'drama' && (
                    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13Zm4.5 3v7l6.5-3.5-6.5-3.5Z" />
                    </svg>
                  )}
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-5 px-4 pt-2">
        {/* 今日播放统计卡片 + 迷你柱状图 + 查看数据报告 */}
        <section className="flex items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/90 px-4 py-3 shadow-[0_6px_22px_rgba(70,50,130,0.06)] backdrop-blur-md dark:border-line dark:bg-surface">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-neutral-800 dark:text-content">
              <svg className="h-4 w-4 shrink-0 text-neutral-500" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm1 10.4 3.2 1.9a1 1 0 1 1-1 1.7l-3.7-2.2A1 1 0 0 1 11 13V7.5a1 1 0 0 1 2 0v4.9Z" />
              </svg>
              <span className="truncate">
                今日播放 {stats.todayMinutes} 分钟 · 累计记录 {counts.all} 条
              </span>
            </div>
            <div className="relative mt-2.5 h-1.5 w-full rounded-full bg-black/[0.06] dark:bg-white/10">
              <div
                className="relative h-full rounded-full bg-[linear-gradient(90deg,#5b6cf9_0%,#a43cf4_100%)] transition-all duration-500"
                style={{ width: `${stats.progressPercent}%` }}
              >
                {stats.progressPercent > 0 && (
                  <span className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-white bg-[#a43cf4] shadow-[0_0_8px_rgba(164,60,244,0.65)]" />
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="flex shrink-0 flex-col items-end gap-1 active:opacity-70"
          >
            <span className="flex h-6 items-end gap-[2.5px]" aria-hidden>
              {BAR_HEIGHTS.map((h, idx) => (
                <span
                  key={idx}
                  className="w-[3px] rounded-full bg-[linear-gradient(180deg,#7c5cff_0%,#c4b5fd_100%)]"
                  style={{ height: `${Math.max(25, Math.round((h / 100) * 22))}px` }}
                />
              ))}
            </span>
            <span className="flex items-center gap-0.5 text-[10.5px] font-medium text-neutral-500 dark:text-muted">
              查看数据报告
              <svg className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </span>
          </button>
        </section>

        {!history ? (
          <LoadingState />
        ) : grouped.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-black/10 bg-white/70 py-14 dark:border-line dark:bg-surface/60">
            <EmptyState variant="plain" title={query ? `没有找到「${query}」` : '暂无观看/播放记录'} />
          </div>
        ) : (
          <div className="space-y-5">
            {grouped.map((group) => (
              <section key={group.label}>
                <h2 className="mb-2 text-[14px] font-bold tracking-tight text-neutral-900 dark:text-content">
                  {group.label}
                </h2>
                <div className="divide-y divide-black/[0.04] rounded-2xl bg-white/85 px-3 shadow-[0_4px_18px_rgba(60,40,110,0.05)] dark:divide-white/10 dark:bg-surface">
                  {group.items.map((item) => (
                    <UnifiedHistoryRow
                      key={item.uid}
                      item={item}
                      manageMode={manageMode}
                      checked={Boolean(selected[item.uid])}
                      isFav={item.kind === 'music' ? favorites.includes(favoriteKey(item.track)) : false}
                      onToggleCheck={() => toggleSelect(item.uid)}
                      onPlayMusic={(track) => playMusic(track, recentMusic)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* 管理模式底部批量删除条 */}
      {manageMode && (
        <div className="fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-40 px-4 sm:bottom-5">
          <div className="mx-auto flex max-w-3xl items-center justify-between rounded-2xl border border-black/5 bg-white/95 px-4 py-2.5 shadow-[0_10px_28px_rgba(40,25,80,0.16)] backdrop-blur-xl dark:border-line dark:bg-surface">
            <button
              type="button"
              onClick={() => {
                const allSelected = selectedIds.length === filteredItems.length && filteredItems.length > 0;
                if (allSelected) {
                  setSelected({});
                } else {
                  const next: Record<string, boolean> = {};
                  for (const it of filteredItems) next[it.uid] = true;
                  setSelected(next);
                }
              }}
              className="text-[13px] font-medium text-neutral-700 dark:text-content"
            >
              {selectedIds.length === filteredItems.length && filteredItems.length > 0 ? '取消全选' : '全选当前'}
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => void handleBatchDelete()}
              className="rounded-full bg-[#e5484d] px-4 py-1.5 text-[12.5px] font-medium text-white disabled:opacity-40"
            >
              删除所选 ({selectedIds.length})
            </button>
          </div>
        </div>
      )}

      {/* 清空确认弹层 */}
      <ConfirmDialog
        open={confirmClear}
        danger
        title="清空全部观看历史？"
        message={`将删除 ${counts.all} 条观看与听歌记录，此操作不可撤销。`}
        confirmLabel="清空"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void handleClearAll()}
      />

      {/* 数据报告弹层 */}
      {reportOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] sm:items-center"
          onClick={() => setReportOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="播放数据报告"
            className="w-full max-w-md rounded-3xl bg-white p-5 shadow-[0_20px_50px_rgba(30,20,60,0.28)] dark:bg-surface"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold">播放数据报告</h3>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="text-xs text-neutral-400"
              >
                关闭
              </button>
            </div>
            <p className="mt-1 text-[12px] text-neutral-400">
              今日播放 {stats.todayMinutes} 分钟 · 累计记录 {counts.all} 条（约 {stats.totalMinutes} 分钟）
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {[
                { label: '视频', count: counts.video, cls: 'bg-[#eff6ff] text-[#2563eb] dark:bg-blue-500/15 dark:text-blue-300' },
                { label: '音乐', count: counts.music, cls: 'bg-[#f5f3ff] text-[#7c3aed] dark:bg-purple-500/15 dark:text-purple-300' },
                { label: '短剧', count: counts.drama, cls: 'bg-[#fffbeb] text-[#d97706] dark:bg-amber-500/15 dark:text-amber-300' },
              ].map((stat) => (
                <div key={stat.label} className={cn('rounded-2xl p-3 text-center', stat.cls)}>
                  <p className="text-[18px] font-bold tabular-nums">{stat.count}</p>
                  <p className="mt-0.5 text-[11px] font-medium opacity-80">{stat.label}记录</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UnifiedHistoryRow({
  item,
  manageMode,
  checked,
  isFav,
  onToggleCheck,
  onPlayMusic,
}: {
  item: UnifiedItem;
  manageMode: boolean;
  checked: boolean;
  isFav: boolean;
  onToggleCheck: () => void;
  onPlayMusic: (track: Track) => void;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const [imgFailed, setImgFailed] = useState(false);

  if (item.kind === 'music') {
    const track = item.track;
    return (
      <div className="flex items-center gap-3 py-3">
        {manageMode && (
          <button
            type="button"
            onClick={onToggleCheck}
            aria-label="选择"
            className={cn(
              'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
              checked ? 'border-[#7c5cff] bg-[#7c5cff] text-white' : 'border-neutral-300 dark:border-white/30'
            )}
          >
            {checked && (
              <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => (manageMode ? onToggleCheck() : onPlayMusic(track))}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="relative h-[54px] w-[54px] shrink-0 overflow-hidden rounded-xl bg-[#1a1230] shadow-sm">
            {track.cover && !imgFailed ? (
              <SmartImage
                url={track.cover}
                mode="direct"
                alt={track.name}
                className="h-full w-full object-cover"
                onExhausted={() => setImgFailed(true)}
              />
            ) : (
              <CoverArt seed={track.album || track.name} className="h-full w-full" />
            )}
            <span className="absolute left-1 top-1 rounded bg-[linear-gradient(90deg,#7c5cff,#ec4899)] px-1 py-[1px] text-[9px] font-medium leading-tight text-white">
              音乐
            </span>
            <span className="absolute bottom-1 right-1 flex items-end gap-[1.5px]" aria-hidden>
              <span className="h-1.5 w-[2px] rounded-full bg-white/90" />
              <span className="h-2.5 w-[2px] rounded-full bg-white/90" />
              <span className="h-2 w-[2px] rounded-full bg-white/90" />
            </span>
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-semibold text-neutral-900 dark:text-content">
              {track.name}
            </span>
            <span className="mt-0.5 block truncate text-[11.5px] text-neutral-400">
              {track.artist}
              {track.album ? ` · ${track.album}` : ''} · 刚才
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex flex-col items-end">
            <span className="text-[11px] tabular-nums text-neutral-400">
              {formatDuration(track.duration)}
            </span>
            {isFav && <HeartIcon className="mt-0.5 h-3 w-3 text-neutral-400" filled />}
          </div>
          {!manageMode && (
            <button
              type="button"
              aria-label={`播放 ${track.name}`}
              onClick={() => onPlayMusic(track)}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.06] text-neutral-800 active:scale-95 dark:bg-white/10 dark:text-white"
            >
              <PlayIcon className="ml-0.5 h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  const entry = item.entry;
  const isDrama = item.kind === 'drama';
  const source = resolveSource({ customAPIs, envSources }, entry.sourceKey);
  const href = buildWatchUrl({
    sourceKey: entry.sourceKey,
    vodId: entry.vodId,
    index: entry.episodeIndex,
    title: entry.title,
    sourceUrl: source?.url ?? entry.sourceUrl,
    detail: source?.detail,
  });

  const finished = entry.duration > 0 && entry.playbackPosition >= entry.duration * 0.95;
  const percent =
    entry.duration > 0
      ? Math.min(100, Math.max(4, Math.round((entry.playbackPosition / entry.duration) * 100)))
      : entry.totalEpisodes > 0
        ? Math.min(100, Math.max(8, Math.round(((entry.episodeIndex + 1) / entry.totalEpisodes) * 100)))
        : 0;
  const displayTitle =
    entry.totalEpisodes > 1 ? `${entry.title} · 第${entry.episodeIndex + 1}集` : entry.title;
  const durationMinutes = entry.duration > 0 ? Math.max(1, Math.round(entry.duration / 60)) : 0;

  return (
    <div className="flex items-center gap-3 py-3">
      {manageMode && (
        <button
          type="button"
          onClick={onToggleCheck}
          aria-label="选择"
          className={cn(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
            checked ? 'border-[#7c5cff] bg-[#7c5cff] text-white' : 'border-neutral-300 dark:border-white/30'
          )}
        >
          {checked && (
            <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
        </button>
      )}

      <Link
        href={href}
        onClick={(e) => {
          if (manageMode) {
            e.preventDefault();
            onToggleCheck();
            return;
          }
          upsertHistory({ ...entry, timestamp: Date.now() }).catch(() => {});
        }}
        className="flex min-w-0 flex-1 items-center gap-3"
      >
        <span className="relative h-[54px] w-[54px] shrink-0 overflow-hidden rounded-xl bg-[linear-gradient(150deg,#efe8ff,#ffe3ee)] shadow-sm">
          {entry.pic && !imgFailed ? (
            <SmartImage
              url={entry.pic}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt={entry.title}
              className="h-full w-full object-cover"
              onExhausted={() => setImgFailed(true)}
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-[18px] font-semibold text-[#8b6bff]">
              {entry.title.slice(0, 1)}
            </span>
          )}
          <span
            className={cn(
              'absolute left-1 top-1 rounded px-1 py-[1px] text-[9px] font-medium leading-tight text-white',
              isDrama ? 'bg-[#f59e0b]' : 'bg-[#3b82f6]'
            )}
          >
            {isDrama ? '短剧' : '视频'}
          </span>
          {percent > 0 && (
            <span className="absolute inset-x-0 bottom-0 h-[3px] bg-black/30">
              <span
                className="block h-full bg-gradient-to-r from-[#5b6cf9] to-[#ff6ba8]"
                style={{ width: `${percent}%` }}
              />
            </span>
          )}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-semibold text-neutral-900 dark:text-content">
            {displayTitle}
          </span>
          <span className="mt-0.5 block truncate text-[11.5px] text-neutral-400">
            {finished ? '看完' : entry.playbackPosition > 0 ? `看到 ${formatTime(entry.playbackPosition)}` : '已观看'}
            {' · '}
            {formatRelativeTime(entry.timestamp)}
            {isDrama
              ? ` | ${entry.totalEpisodes > 0 ? `${entry.totalEpisodes}集全 · ` : ''}已看${entry.episodeIndex + 1}集`
              : entry.totalEpisodes > 1
                ? ' | 剧集'
                : ' | 电影'}
          </span>
        </span>
      </Link>

      <div className="flex shrink-0 items-center gap-2.5">
        <div className="flex flex-col items-end">
          {isDrama && entry.totalEpisodes > 0 ? (
            <>
              <span className="text-[11px] tabular-nums text-neutral-400">
                第{entry.episodeIndex + 1}/{entry.totalEpisodes}集
              </span>
              <span className="mt-1 h-[3px] w-11 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/15">
                <span
                  className="block h-full rounded-full bg-[linear-gradient(90deg,#5b6cf9,#a43cf4)]"
                  style={{ width: `${percent}%` }}
                />
              </span>
            </>
          ) : durationMinutes > 0 ? (
            <span className="text-[11px] tabular-nums text-neutral-400">{durationMinutes}分钟</span>
          ) : null}
        </div>
        {!manageMode && (
          <Link
            href={href}
            aria-label={`继续观看 ${entry.title}`}
            onClick={() => {
              upsertHistory({ ...entry, timestamp: Date.now() }).catch(() => {});
            }}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.06] text-neutral-800 active:scale-95 dark:bg-white/10 dark:text-white"
          >
            <PlayIcon className="ml-0.5 h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </div>
  );
}
