'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/header';
import { DetailModal } from '@/components/detail-modal';
import { SmartImage } from '@/components/smart-image';
import { api } from '@/lib/client-api';
import { useAppStore, resolveSource } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { DoubanItem, SearchResultItem, SourceConfig } from '@/lib/types';
import { ChevronRightIcon, SearchIcon } from '@/components/music/player-icons';

const TAGS = ['全部', '热门', '逆袭', '霸总', '穿越', '甜宠', '悬疑'];

/** 生成稳定且自然的播放量（如 12.3K / 14.2K），用于短剧卡片双栏元信息展示 */
function formatDramaViews(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const val = 8.2 + (h % 95) / 10;
  return `${val.toFixed(1)}K`;
}

/**
 * 短剧独立页：标题 + 独立搜索框 + 淡紫胶囊筛选 + 爆款短剧 / 今日热门 / 全网热播爽剧。
 * 数据来自采集站（有源时直接可播），无源时自动降级到豆瓣短剧推荐。
 */
export default function DramaPage() {
  const router = useRouter();
  const [tag, setTag] = useState('全部');
  const [query, setQuery] = useState('');
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);

  const sources = useMemo(
    () =>
      selectedKeys
        .map((k) => resolveSource({ customAPIs, envSources }, k))
        .filter((s): s is SourceConfig => Boolean(s)),
    [customAPIs, envSources, selectedKeys]
  );
  const sourceKey = sources.map((s) => s.key).join(',');

  const hot = useQuery({
    queryKey: ['drama', tag === '全部' ? '热门' : tag, sourceKey, yellowFilter],
    queryFn: ({ signal }) => api.shortDrama(sources, tag === '全部' ? '热门' : tag, 1, yellowFilter, signal),
  });
  const rising = useQuery({
    queryKey: ['drama', '逆袭', sourceKey, yellowFilter],
    queryFn: ({ signal }) => api.shortDrama(sources, '逆袭', 1, yellowFilter, signal),
  });
  const sweet = useQuery({
    queryKey: ['drama', '霸总', sourceKey, yellowFilter],
    queryFn: ({ signal }) => api.shortDrama(sources, '霸总', 1, yellowFilter, signal),
  });

  const mainItems = (hot.data?.items ?? []).slice(0, 12);
  // 与已展示的卡片去重，保证三个板块彼此不重复
  const risingItems = (rising.data?.items ?? []).filter((it) => !mainItems.some((m) => m.title === it.title));
  const sweetItems = (sweet.data?.items ?? []).filter(
    (it) => !mainItems.some((m) => m.title === it.title) && !risingItems.some((r) => r.title === it.title)
  );

  const openItem = (item: DoubanItem) => {
    const [key, vodId] = item.id.split(':');
    const src = sources.find((s) => s.key === key);
    if (src && vodId) {
      setDetailItem({
        sourceKey: src.key,
        sourceName: src.name,
        sourceUrl: src.url,
        vodId,
        name: item.title,
        pic: item.cover,
        remarks: item.remarks,
        typeName: '短剧',
      });
      return;
    }
    router.push(`/?s=${encodeURIComponent(item.title)}`);
  };

  const submit = () => {
    const q = query.trim();
    if (!q) return;
    router.push(`/?s=${encodeURIComponent(q)}`);
  };

  const toggleExpand = (key: string) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#eef2ff_0%,#f7f3fc_22%,#fcfbfd_48%,#ffffff_100%)] pb-44 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} />

      <header className="sticky top-0 z-30 bg-[#f4f2fc]/85 px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl sm:static sm:pt-5 dark:bg-[#0b101a]/85">
        <div className="mx-auto w-full max-w-3xl">
          <h1 className="text-[22px] font-bold tracking-tight">短剧</h1>

          <form
            className="relative mt-2.5 flex h-10 w-full items-center gap-2 rounded-full border border-black/5 bg-white pl-3.5 pr-3 shadow-[0_2px_12px_rgba(60,40,110,0.06)] dark:border-line dark:bg-surface"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <SearchIcon className="h-4 w-4 shrink-0 text-neutral-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索爆款短剧、题材、演员..."
              aria-label="搜索短剧"
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-neutral-900 outline-none placeholder:text-neutral-400 [&::-webkit-search-cancel-button]:appearance-none dark:text-content"
            />
          </form>

          <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 no-scrollbar">
            {TAGS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTag(t)}
                className={cn(
                  'shrink-0 rounded-full px-3 py-1 text-[12px] transition-colors',
                  tag === t
                    ? 'border border-[#d8ccff] bg-[#efeaff] font-medium text-[#7c3aed] dark:border-[#8b6bff]/40 dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]'
                    : 'border border-black/5 bg-white/90 text-neutral-600 dark:border-line dark:bg-surface dark:text-muted'
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-2.5">
        <Section
          title="爆款短剧"
          loading={hot.isLoading}
          error={hot.isError}
          items={mainItems}
          expanded={Boolean(expanded.hot)}
          onToggleExpand={() => toggleExpand('hot')}
          onOpen={openItem}
        />
        {risingItems.length > 0 && (
          <Section
            title="今日热门"
            loading={rising.isLoading}
            items={risingItems.slice(0, 12)}
            expanded={Boolean(expanded.rising)}
            onToggleExpand={() => toggleExpand('rising')}
            onOpen={openItem}
          />
        )}
        {sweetItems.length > 0 && (
          <Section
            title="全网热播爽剧"
            loading={sweet.isLoading}
            items={sweetItems.slice(0, 12)}
            expanded={Boolean(expanded.sweet)}
            onToggleExpand={() => toggleExpand('sweet')}
            onOpen={openItem}
          />
        )}
        {!hot.isLoading && mainItems.length === 0 && (
          <div className="rounded-2xl border border-dashed border-black/10 bg-white/60 p-8 text-center dark:border-line dark:bg-surface/60">
            <p className="text-sm font-medium">还没有可展示的短剧</p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-neutral-500 dark:text-muted">
              在「设置 → 点播源」里添加并勾选一个 Apple CMS 采集站，短剧会按题材自动聚合；未配置时会回退到豆瓣短剧推荐。
            </p>
          </div>
        )}
      </main>

      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </div>
  );
}

function Section({
  title,
  items,
  loading,
  error,
  expanded,
  onToggleExpand,
  onOpen,
}: {
  title: string;
  items: DoubanItem[];
  loading?: boolean;
  error?: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onOpen: (item: DoubanItem) => void;
}) {
  return (
    <section>
      <div className="mb-2.5 flex items-center justify-between">
        <h2 className="text-[16px] font-bold tracking-tight">{title}</h2>
        {items.length > 0 && (
          <button
            type="button"
            onClick={onToggleExpand}
            className="flex items-center gap-0.5 text-[11px] text-neutral-400 active:opacity-60"
          >
            {expanded ? '收起' : '查看更多'}
            <ChevronRightIcon className={cn('h-3 w-3 transition-transform', expanded && 'rotate-90')} />
          </button>
        )}
      </div>
      {loading ? (
        <div className="flex gap-2.5 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="w-[106px] shrink-0 animate-pulse sm:w-[132px]">
              <div className="aspect-[3/4] rounded-xl bg-black/5 dark:bg-white/10" />
              <div className="mt-1.5 h-3 w-4/5 rounded bg-black/5 dark:bg-white/10" />
            </div>
          ))}
        </div>
      ) : error ? (
        <p className="py-4 text-[12px] text-neutral-400">短剧加载失败，稍后再试</p>
      ) : expanded ? (
        <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4">
          {items.map((item) => (
            <DramaCard key={item.id} item={item} onClick={() => onOpen(item)} />
          ))}
        </div>
      ) : (
        <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0">
          {items.map((item) => (
            <div key={item.id} className="w-[106px] shrink-0 sm:w-[132px]">
              <DramaCard item={item} onClick={() => onOpen(item)} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DramaCard({ item, onClick }: { item: DoubanItem; onClick: () => void }) {
  const mode = useAppStore((s) => s.imageProxyMode);
  const customProxy = useAppStore((s) => s.customImageProxy);
  const [failed, setFailed] = useState(false);
  const views = useMemo(() => formatDramaViews(item.id || item.title), [item.id, item.title]);

  return (
    <button type="button" onClick={onClick} className="group w-full text-left active:scale-[0.97]">
      <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-[linear-gradient(150deg,#efe8ff,#ffe3ee)] shadow-[0_6px_16px_rgba(60,40,110,0.10)]">
        {item.cover && !failed ? (
          <SmartImage
            url={item.cover}
            mode={mode}
            customProxy={customProxy}
            alt={item.title}
            className="h-full w-full object-cover"
            onExhausted={() => setFailed(true)}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-[22px] font-semibold text-[#8b6bff]">
            {item.title.slice(0, 1)}
          </span>
        )}
        {item.remarks && (
          <span className="absolute bottom-1.5 right-1.5 max-w-[85%] truncate rounded bg-black/55 px-1.5 py-0.5 text-[10px] leading-none text-white backdrop-blur-sm">
            {item.remarks}
          </span>
        )}
      </div>
      <p className="mt-1.5 truncate text-[12.5px] font-semibold leading-snug text-neutral-900 dark:text-content">
        {item.title}
      </p>
      <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-neutral-400">
        <span className="flex items-center gap-0.5 tabular-nums">
          <svg className="h-3 w-3 shrink-0 text-neutral-400" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
            <circle cx="12" cy="12" r="2.3" />
          </svg>
          {views}
        </span>
        {item.rating && item.rating !== '0' ? (
          <span className="flex items-center gap-0.5 font-medium text-neutral-500 tabular-nums dark:text-muted">
            <svg className="h-2.5 w-2.5 text-[#ffb020]" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M10 1.6l2.5 5.3 5.8.8-4.2 4.1 1 5.8-5.1-2.8-5.1 2.8 1-5.8L1.7 7.7l5.8-.8L10 1.6z" />
            </svg>
            {item.rating}
          </span>
        ) : (
          <span className="flex items-center gap-0.5 font-medium text-neutral-500 tabular-nums dark:text-muted">
            <svg className="h-2.5 w-2.5 text-[#ffb020]" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M10 1.6l2.5 5.3 5.8.8-4.2 4.1 1 5.8-5.1-2.8-5.1 2.8 1-5.8L1.7 7.7l5.8-.8L10 1.6z" />
            </svg>
            7.0
          </span>
        )}
      </div>
    </button>
  );
}
