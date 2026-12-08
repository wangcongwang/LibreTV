'use client';

import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Header } from '@/components/header';
import { Icon } from '@/components/icon';
import { DOWNLOADS_UPDATED_EVENT } from '@/components/download-manager';
import { db, type DownloadTaskEntry } from '@/lib/db';

const statusLabel: Record<DownloadTaskEntry['status'], string> = {
  waiting: '排队中',
  downloading: '下载中',
  paused: '已暂停',
  completed: '已完成',
  error: '失败',
};

function dispatchDownloadAction(
  action: 'pauseResume' | 'cancel' | 'resave' | 'redownload',
  entry: DownloadTaskEntry
) {
  window.dispatchEvent(new CustomEvent('libretv:dl-action', { detail: { action, entry } }));
}

export default function DownloadsPage() {
  const liveTasks = useLiveQuery(() => db.downloads.orderBy('createdAt').reverse().toArray(), []);
  const [tasks, setTasks] = useState<DownloadTaskEntry[]>([]);
  const [scrolled, setScrolled] = useState(false);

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

  const entryLabel = (t: DownloadTaskEntry) =>
    t.status === 'completed' && t.savedToDisk === false ? '已生成，待保存' : statusLabel[t.status];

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
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-bold text-white drop-shadow-sm">下载管理</h1>
          {tasks.length > 0 && (
            <span className="text-xs text-white/80">{tasks.length} 个任务</span>
          )}
        </div>

        {tasks.length === 0 ? (
          <div className="rounded-2xl bg-white border border-neutral-200/80 shadow-sm py-14 text-center">
            <p className="text-sm text-neutral-500">暂无下载任务</p>
            <p className="text-xs text-neutral-400 mt-1">在播放页点击「下载本集」即可开始下载</p>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
            {tasks.map((t) => {
              const pct = t.total > 0 ? Math.min(100, Math.round((t.finished / t.total) * 100)) : 0;
              return (
                <div key={t.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-neutral-900 truncate">{t.title}</p>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {t.format.toUpperCase()} · {entryLabel(t)}
                        {t.status === 'downloading' && t.total > 0 ? ` · ${t.finished}/${t.total} 分片` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {t.status === 'downloading' && (
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-full bg-neutral-100 hover:bg-neutral-200 text-xs font-medium text-neutral-700 transition-colors"
                          onClick={() => dispatchDownloadAction('pauseResume', t)}
                        >
                          暂停
                        </button>
                      )}
                      {(t.status === 'paused' || t.status === 'waiting' || t.status === 'error') && (
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-full bg-accent/15 hover:bg-accent/25 text-xs font-medium text-accent transition-colors"
                          onClick={() => dispatchDownloadAction('pauseResume', t)}
                        >
                          继续
                        </button>
                      )}
                      {t.status === 'completed' && t.savedToDisk === false && (
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-full bg-accent/15 hover:bg-accent/25 text-xs font-medium text-accent transition-colors"
                          onClick={() => dispatchDownloadAction('redownload', t)}
                        >
                          重新下载
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="删除下载任务"
                        className="p-1.5 rounded-full text-neutral-400 hover:text-rose-500 hover:bg-neutral-100 transition-colors"
                        onClick={() => dispatchDownloadAction('cancel', t)}
                      >
                        <Icon name="close" className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {(t.status === 'downloading' || t.status === 'paused' || t.status === 'completed') && t.total > 0 && (
                    <div className="h-1.5 rounded-full bg-neutral-100 overflow-hidden">
                      <div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
