'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import Link from 'next/link';
import { Header } from '@/components/header';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState, LoadingState } from '@/components/states';
import { Icon } from '@/components/icon';
import { SmartImage } from '@/components/smart-image';
import {
  db,
  clearAllHistory,
  removeHistory,
  upsertHistory,
  MAX_HISTORY,
  type HistoryEntry,
} from '@/lib/db';
import { buildWatchUrl, formatRelativeTime, formatTime } from '@/lib/utils';
import { useToast } from '@/components/toast';
import { resolveSource, useAppStore } from '@/lib/store';

const VISIBLE_LIMIT = 50;

export default function HistoryPage() {
  const history = useLiveQuery(
    () => db.history.orderBy('timestamp').reverse().limit(MAX_HISTORY).toArray(),
    []
  );
  const { toast } = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const [query, setQuery] = useState('');
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const keyword = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const all = history ?? [];
    if (!keyword) return all.slice(0, VISIBLE_LIMIT);
    return all.filter((h) => h.title.toLowerCase().includes(keyword));
  }, [history, keyword]);

  const total = history?.length ?? 0;

  return (
    <div className="relative min-h-screen flex flex-col bg-white text-neutral-900">
      {/* 与首页一致的顶部磨砂渐变背景，向下过渡为纯白 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[210px] sm:h-[250px] z-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(13,21,38,0.92) 0%, rgba(19,32,60,0.65) 45%, rgba(255,255,255,0.85) 85%, #ffffff 100%)',
        }}
      />

      <Header showSearch transparentHome scrolled={scrolled} />

      <main className="relative z-10 flex-1 w-full max-w-4xl mx-auto px-3 sm:px-4 pt-3 pb-24 sm:py-6">
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-xl font-bold text-white drop-shadow-sm">观看历史</h1>
          {total > 0 && (
            <button
              type="button"
              className="px-3 py-1 rounded-full bg-white/15 text-xs font-medium text-white hover:bg-white/25 transition-colors backdrop-blur-sm"
              onClick={() => setConfirmClear(true)}
            >
              清空全部
            </button>
          )}
        </div>

        {total > 0 && (
          <div className="relative mb-4">
            <Icon
              name="search"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none"
            />
            <input
              type="text"
              className="w-full h-10 pl-9 pr-9 rounded-2xl border border-white/40 bg-white/90 backdrop-blur text-sm text-neutral-900 placeholder:text-neutral-400 shadow-sm focus:outline-none focus:border-accent"
              placeholder="搜索观看历史..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="搜索观看历史"
            />
            {query && (
              <button
                type="button"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-neutral-400 hover:text-neutral-700"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
              >
                <Icon name="close" className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {!history ? (
          <LoadingState />
        ) : total === 0 ? (
          <div className="rounded-2xl bg-white border border-neutral-200/80 shadow-sm py-14">
            <EmptyState variant="plain" title="暂无观看记录" />
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl bg-white border border-neutral-200/80 shadow-sm py-14">
            <EmptyState variant="plain" title={`没有匹配「${query.trim()}」的观看记录`} />
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
            {visible.map((item) => (
              <HistoryRow key={`${item.sourceKey}_${item.vodId}`} item={item} />
            ))}
          </div>
        )}
      </main>

      <ConfirmDialog
        open={confirmClear}
        danger
        title="清空全部观看历史？"
        message={history ? `将删除 ${history.length} 条观看记录，此操作不可撤销。` : undefined}
        confirmLabel="清空"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          void clearAllHistory().then(() => toast('观看历史已清空', 'success'));
          setConfirmClear(false);
        }}
      />
    </div>
  );
}

function HistoryRow({ item }: { item: HistoryEntry }) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const { toast } = useToast();
  const [imgFailed, setImgFailed] = useState(false);
  const source = resolveSource({ customAPIs, envSources }, item.sourceKey);

  const hasPercent =
    item.playbackPosition > 10 && item.duration > 0 && item.playbackPosition < item.duration * 0.95;
  const percent = hasPercent ? Math.round((item.playbackPosition / item.duration) * 100) : 0;

  const href = buildWatchUrl({
    sourceKey: item.sourceKey,
    vodId: item.vodId,
    index: item.episodeIndex,
    title: item.title,
    sourceUrl: source?.url,
    detail: source?.detail,
  });

  const remove = () => {
    void removeHistory(item.sourceKey, item.vodId).then(() => {
      toast('已删除该记录', 'info', {
        action: {
          label: '撤销',
          onClick: () => {
            void upsertHistory({
              sourceKey: item.sourceKey,
              sourceUrl: item.sourceUrl,
              vodId: item.vodId,
              title: item.title,
              pic: item.pic,
              episodeIndex: item.episodeIndex,
              totalEpisodes: item.totalEpisodes,
              playbackPosition: item.playbackPosition,
              duration: item.duration,
              timestamp: item.timestamp,
            }).then(() => toast('已恢复', 'success'));
          },
        },
      });
    });
  };

  return (
    <div className="relative flex items-center hover:bg-neutral-50 transition-colors">
      <Link
        href={href}
        onClick={() => {
          upsertHistory({ ...item, timestamp: Date.now() }).catch(() => {});
        }}
        className="flex-1 min-w-0 flex items-center gap-3 p-3.5 pr-12"
      >
        {item.pic && !imgFailed ? (
          <SmartImage
            url={item.pic}
            mode={imageProxyMode}
            customProxy={customImageProxy}
            alt=""
            className="w-12 h-16 object-cover rounded-lg bg-neutral-100 shrink-0"
            onExhausted={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-12 h-16 rounded-lg bg-neutral-100 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 4v16m10-16v16M7 8h10M7 12h10" />
            </svg>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-neutral-900 truncate">{item.title}</div>
          <div className="text-xs text-neutral-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            {item.totalEpisodes > 0 && <span>第 {item.episodeIndex + 1}/{item.totalEpisodes} 集</span>}
            {hasPercent && <span>· {formatTime(item.playbackPosition)}</span>}
            <span>· {formatRelativeTime(item.timestamp)}</span>
          </div>
          {hasPercent && (
            <div className="mt-2 h-1 bg-neutral-100 rounded-full overflow-hidden">
              <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
            </div>
          )}
        </div>
      </Link>
      <button
        type="button"
        className="absolute right-2.5 p-2 rounded-full text-neutral-400 hover:text-rose-500 hover:bg-neutral-100 transition-colors"
        aria-label="删除记录"
        onClick={remove}
      >
        <Icon name="close" className="w-4 h-4" />
      </button>
    </div>
  );
}
