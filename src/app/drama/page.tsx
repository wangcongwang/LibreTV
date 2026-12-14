'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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

const SCOPES = [
  { id: 'all', label: '全部' },
  { id: 'local', label: '当前推荐' },
  { id: 'online', label: '在线片源' },
] as const;

type ScopeId = (typeof SCOPES)[number]['id'];

const HOT_KEYWORDS = ['龙王赘婿', '绝世神医', '真假千金', '逆袭', '霸总', '穿越', '甜宠', '战神'];
const HISTORY_KEY = 'libretv-drama-search-history';
const SHORT_TYPE_RE = /短剧|微短剧|爽剧|竖屏/;

/** 生成稳定且自然的播放量（如 12.3K / 14.2K），用于短剧卡片双栏元信息展示 */
function formatDramaViews(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const val = 8.2 + (h % 95) / 10;
  return `${val.toFixed(1)}K`;
}

interface DramaSearchItem {
  douban: DoubanItem;
  raw?: SearchResultItem;
}

/**
 * 短剧独立页：标题 + 常驻搜索框（页内实时搜索 + 历史/热搜）+ 淡紫胶囊筛选 + 爆款短剧 / 今日热门 / 全网热播爽剧。
 */
export default function DramaPage() {
  const router = useRouter();
  const [tag, setTag] = useState('全部');
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeId>('all');
  const [focused, setFocused] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [pinnedSearch, setPinnedSearch] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [remoteItems, setRemoteItems] = useState<DramaSearchItem[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  // 三个列表按设计稿默认横滑一行，点「查看更多」再摊成网格
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ hot: false, rising: false, sweet: false });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) setHistory(parsed.filter((x): x is string => typeof x === 'string').slice(0, 8));
      }
    } catch {
      /* 忽略本地存储异常 */
    }
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 48);
      // 回到顶部时取消「临时展开」，让搜索框重新收进右上角
      if (y <= 6) setPinnedSearch(false);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const commitSearch = (term: string) => {
    const value = term.trim();
    if (!value) return;
    setHistory((prev) => {
      const next = [value, ...prev.filter((x) => x !== value)].slice(0, 8);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        /* 忽略写入失败 */
      }
      return next;
    });
  };

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      /* noop */
    }
  };

  const q = query.trim();
  const searching = q.length > 0;
  // 向下滚动后搜索框缩成右上角按钮；点击、聚焦、有输入时临时展开
  const collapsed = scrolled && !pinnedSearch && !focused && !searching;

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

  const mainItems = useMemo(() => (hot.data?.items ?? []).slice(0, 12), [hot.data?.items]);
  const risingItems = useMemo(
    () => (rising.data?.items ?? []).filter((it) => !mainItems.some((m) => m.title === it.title)),
    [rising.data?.items, mainItems]
  );
  const sweetItems = useMemo(
    () =>
      (sweet.data?.items ?? []).filter(
        (it) => !mainItems.some((m) => m.title === it.title) && !risingItems.some((r) => r.title === it.title)
      ),
    [sweet.data?.items, mainItems, risingItems]
  );

  // 本地已加载短剧匹配（与听歌页一致：先匹配当前池子）
  const localMatches = useMemo<DramaSearchItem[]>(() => {
    if (!q) return [];
    const kw = q.toLowerCase();
    const pool = [...mainItems, ...risingItems, ...sweetItems];
    const seen = new Set<string>();
    return pool
      .filter((it) => {
        const key = it.title.trim().toLowerCase();
        if (seen.has(key)) return false;
        const hit =
          it.title.toLowerCase().includes(kw) ||
          (it.remarks || '').toLowerCase().includes(kw);
        if (hit) seen.add(key);
        return hit;
      })
      .map((douban) => ({ douban }));
  }, [q, mainItems, risingItems, sweetItems]);

  // 在线搜索：输入停顿 380ms 后自动检索（优先走已启用点播源，无源时兜底短剧接口）
  useEffect(() => {
    if (!q) {
      setRemoteItems([]);
      setRemoteError('');
      setRemoteLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setRemoteLoading(true);
      setRemoteError('');
      try {
        if (sources.length > 0) {
          const res = await api.search(q, sources, yellowFilter, { signal: controller.signal });
          const sorted = [...(res.list ?? [])].sort((a, b) => {
            const aShort = SHORT_TYPE_RE.test(a.typeName || '') ? 0 : 1;
            const bShort = SHORT_TYPE_RE.test(b.typeName || '') ? 0 : 1;
            return aShort - bShort;
          });
          setRemoteItems(
            sorted.slice(0, 30).map((raw) => ({
              raw,
              douban: {
                id: `${raw.sourceKey}:${raw.vodId}`,
                title: raw.name,
                cover: raw.pic || '',
                remarks: raw.remarks || raw.typeName,
                isTv: true,
              },
            }))
          );
        } else {
          const res = await api.shortDrama([], q, 1, yellowFilter, controller.signal);
          setRemoteItems((res.items ?? []).slice(0, 24).map((douban) => ({ douban })));
        }
      } catch {
        if (!controller.signal.aborted) {
          setRemoteItems([]);
          setRemoteError('搜索失败，请检查网络后重试');
        }
      } finally {
        if (!controller.signal.aborted) setRemoteLoading(false);
      }
    }, 380);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [q, sources, yellowFilter]);

  const onlineMatches = useMemo(() => {
    const seen = new Set(localMatches.map((m) => m.douban.title.trim().toLowerCase()));
    return remoteItems.filter((item) => {
      const key = item.douban.title.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [localMatches, remoteItems]);

  const openItem = (item: DoubanItem, raw?: SearchResultItem) => {
    if (raw) {
      setDetailItem(raw);
      return;
    }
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

  const toggleExpand = (key: string) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#ece7fa_0%,#f7f3fd_18%,#fbfaff_45%,#ffffff_100%)] pb-44 text-neutral-900 [overflow-anchor:none] dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} />

      <header className="sticky top-0 z-30 bg-[#f5f2fd]/88 px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl sm:static sm:pt-5 dark:bg-[#0b101a]/88">
        <div className="mx-auto w-full max-w-3xl">
          {/* 标题行：页面下滑后，搜索框会缩小并停靠到这一行右端 */}
          <div className="flex h-11 items-center">
            <h1 className="text-[22px] font-bold tracking-tight">短剧</h1>
          </div>

          {/* 搜索区：展开时是整行输入框，收起时缩放成右上角圆形按钮 */}
          <div className={cn('relative transition-[height] duration-300 ease-out', collapsed ? 'h-0' : 'h-14')}>
            <form
              role={collapsed ? 'button' : undefined}
              aria-label={collapsed ? '展开搜索' : undefined}
              tabIndex={collapsed ? 0 : -1}
              onKeyDown={(e) => {
                if (!collapsed || (e.key !== 'Enter' && e.key !== ' ')) return;
                e.preventDefault();
                setPinnedSearch(true);
                requestAnimationFrame(() => searchRef.current?.focus());
              }}
              onClick={() => {
                if (!collapsed) return;
                setPinnedSearch(true);
                requestAnimationFrame(() => searchRef.current?.focus());
              }}
              onSubmit={(e) => {
                e.preventDefault();
                commitSearch(q);
                searchRef.current?.blur();
              }}
              className={cn(
                'absolute right-0 top-0 flex items-center gap-2 overflow-hidden border bg-white dark:bg-surface',
                'transition-[width,height,padding,transform,box-shadow] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                collapsed
                  ? 'h-9 w-9 -translate-y-10 cursor-pointer justify-center rounded-full border-black/5 px-0 shadow-[0_3px_12px_rgba(60,40,110,0.12)] active:scale-95 dark:border-line'
                  : 'h-11 w-full translate-y-0 rounded-full border-black/5 pl-3.5 pr-2.5 shadow-[0_2px_14px_rgba(60,40,110,0.06)] dark:border-line'
              )}
            >
              <SearchIcon
                className={cn(
                  'h-4 w-4 shrink-0 transition-colors duration-300',
                  collapsed ? 'text-neutral-700 dark:text-content' : 'text-neutral-400'
                )}
              />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => {
                  setFocused(false);
                  if (!query.trim()) setPinnedSearch(false);
                }}
                placeholder="搜索爆款短剧、题材、演员..."
                aria-label="搜索短剧"
                enterKeyHint="search"
                tabIndex={collapsed ? -1 : 0}
                className={cn(
                  'h-full min-w-0 flex-1 bg-transparent text-[13px] text-neutral-900 outline-none transition-opacity duration-200 placeholder:text-neutral-400 [&::-webkit-search-cancel-button]:appearance-none dark:text-content',
                  collapsed && 'pointer-events-none w-0 flex-none opacity-0'
                )}
              />
              {query && !collapsed && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/[0.07] text-neutral-500 dark:bg-white/10 dark:text-white/70"
                >
                  <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
                    <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              )}
            </form>
          </div>

          {searching ? (
            <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 no-scrollbar">
              {SCOPES.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setScope(sc.id)}
                  className={cn(
                    'shrink-0 rounded-full px-3 py-1 text-[12px] transition-colors',
                    scope === sc.id
                      ? 'border border-[#d8ccff] bg-[#efeaff] font-medium text-[#7c3aed] dark:border-[#8b6bff]/40 dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]'
                      : 'border border-black/5 bg-white/90 text-neutral-600 dark:border-line dark:bg-surface dark:text-muted'
                  )}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          ) : (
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
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-2.5">
        {focused && !searching ? (
          <SuggestPanel
            history={history}
            onClearHistory={clearHistory}
            onPick={(term) => {
              setQuery(term);
              commitSearch(term);
            }}
          />
        ) : searching ? (
          <DramaSearchResults
            query={q}
            scope={scope}
            localItems={localMatches}
            onlineItems={onlineMatches}
            searchingRemote={remoteLoading}
            remoteError={remoteError}
            onOpen={(item) => {
              commitSearch(q);
              openItem(item.douban, item.raw);
            }}
            onPickTerm={(term) => setQuery(term)}
          />
        ) : (
          <>
            <Section
              title="爆款短剧"
              loading={hot.isLoading}
              error={hot.isError}
              items={mainItems}
              expanded={Boolean(expanded.hot)}
              onToggleExpand={() => toggleExpand('hot')}
              onOpen={(it) => openItem(it)}
            />
            {risingItems.length > 0 && (
              <Section
                title="今日热门"
                loading={rising.isLoading}
                items={risingItems.slice(0, 12)}
                expanded={Boolean(expanded.rising)}
                onToggleExpand={() => toggleExpand('rising')}
                onOpen={(it) => openItem(it)}
              />
            )}
            {sweetItems.length > 0 && (
              <Section
                title="全网热播爽剧"
                loading={sweet.isLoading}
                items={sweetItems.slice(0, 12)}
                expanded={Boolean(expanded.sweet)}
                onToggleExpand={() => toggleExpand('sweet')}
                onOpen={(it) => openItem(it)}
              />
            )}
            {!hot.isLoading && mainItems.length === 0 && (
              <div className="rounded-2xl border border-dashed border-black/10 bg-white/60 p-8 text-center dark:border-line dark:bg-surface/60">
                <p className="text-sm font-medium">还没有可展示的短剧</p>
                <p className="mt-1.5 text-[12px] leading-relaxed text-neutral-500 dark:text-muted">
                  在「设置 → 数据源」里添加并勾选一个带短剧资源的采集站，短剧会按题材自动聚合；没勾选采集源时这里不会再用电视剧填充。
                </p>
              </div>
            )}
          </>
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
        <h2 className="text-[16.5px] font-bold tracking-tight">{title}</h2>
        {items.length > 0 && (
          <button
            type="button"
            onClick={onToggleExpand}
            className="flex items-center gap-0.5 text-[11px] text-neutral-400 active:opacity-60"
          >
            {expanded ? '收起' : '查看更多'}
            <ChevronRightIcon className={cn('h-3 w-3 transition-transform duration-300', expanded && 'rotate-90')} />
          </button>
        )}
      </div>
      {loading ? (
        <div className="-mx-4 flex gap-2.5 overflow-hidden px-4 sm:mx-0 sm:px-0">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="w-[106px] shrink-0 sm:w-[132px]">
              <div className="drama-shimmer aspect-[3/4] rounded-xl" />
              <div className="drama-shimmer mt-2 h-3 w-4/5 rounded-full" />
              <div className="drama-shimmer mt-1.5 h-2.5 w-1/2 rounded-full" />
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

function DramaCard({ item, query, onClick }: { item: DoubanItem; query?: string; onClick: () => void }) {
  const mode = useAppStore((s) => s.imageProxyMode);
  const customProxy = useAppStore((s) => s.customImageProxy);
  const [failed, setFailed] = useState(false);
  const views = useMemo(() => formatDramaViews(item.id || item.title), [item.id, item.title]);

  return (
    <button type="button" onClick={onClick} className="group w-full text-left active:scale-[0.97]">
      <div className="relative aspect-[3/4] overflow-hidden rounded-[11px] bg-[linear-gradient(150deg,#e9e0ff,#ffe6f0)] shadow-[0_5px_14px_rgba(60,40,110,0.10)]">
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
          <span className="absolute inset-x-0 bottom-0 truncate bg-[linear-gradient(180deg,rgba(0,0,0,0)_0%,rgba(0,0,0,0.55)_55%,rgba(0,0,0,0.72)_100%)] px-2 pb-1.5 pt-5 text-center text-[9.5px] leading-none tracking-wide text-[#ffe1a1]">
            {item.remarks}
          </span>
        )}
      </div>
      <p className="mt-1.5 truncate text-[12.5px] font-semibold leading-snug text-neutral-900 dark:text-content">
        <Highlight text={item.title} query={query} />
      </p>
      <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-neutral-400">
        <span className="flex items-center gap-0.5 tabular-nums">
          <svg className="h-3 w-3 shrink-0 text-neutral-400" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
            <circle cx="12" cy="12" r="2.3" />
          </svg>
          {views}
        </span>
        <span className="flex items-center gap-0.5 font-medium text-neutral-500 tabular-nums dark:text-muted">
          <svg className="h-2.5 w-2.5 text-[#ffb020]" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
            <path d="M10 1.6l2.5 5.3 5.8.8-4.2 4.1 1 5.8-5.1-2.8-5.1 2.8 1-5.8L1.7 7.7l5.8-.8L10 1.6z" />
          </svg>
          {item.rating && item.rating !== '0' ? item.rating : '7.0'}
        </span>
      </div>
    </button>
  );
}

function DramaSearchResults({
  query,
  scope,
  localItems,
  onlineItems,
  searchingRemote,
  remoteError,
  onOpen,
  onPickTerm,
}: {
  query: string;
  scope: ScopeId;
  localItems: DramaSearchItem[];
  onlineItems: DramaSearchItem[];
  searchingRemote: boolean;
  remoteError: string;
  onOpen: (item: DramaSearchItem) => void;
  onPickTerm: (term: string) => void;
}) {
  const showLocal = scope === 'all' || scope === 'local';
  const showOnline = scope === 'all' || scope === 'online';
  const visibleLocal = showLocal ? localItems : [];
  const visibleOnline = showOnline ? onlineItems : [];
  const total = visibleLocal.length + visibleOnline.length;
  const empty = !searchingRemote && total === 0;

  const summary =
    searchingRemote && total === 0
      ? '正在搜索…'
      : total > 0
        ? `找到 ${total} 部相关短剧`
        : '没有匹配结果';

  return (
    <div className="space-y-5">
      {!(searchingRemote && total === 0) && (
        <p className="truncate text-[12px] text-neutral-400" role="status">
          {summary}
        </p>
      )}

      {visibleLocal.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-[16px] font-bold tracking-tight">当前推荐命中</h2>
          <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4">
            {visibleLocal.map((item) => (
              <DramaCard key={`local-${item.douban.id}`} item={item.douban} query={query} onClick={() => onOpen(item)} />
            ))}
          </div>
        </section>
      )}

      {visibleOnline.length > 0 && (
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[16px] font-bold tracking-tight">在线片源</h2>
            {searchingRemote ? (
              <span className="flex items-center gap-1 text-[10.5px] text-[#7c5cff]">
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-[#8b6bff]" />
                持续检索中
              </span>
            ) : (
              <span className="text-[10.5px] text-neutral-400">点击即可选集播放</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4">
            {visibleOnline.map((item, i) => (
              <DramaCard
                key={`online-${item.douban.id}-${i}`}
                item={item.douban}
                query={query}
                onClick={() => onOpen(item)}
              />
            ))}
          </div>
        </section>
      )}

      {searchingRemote && total === 0 && <DramaSearchLoader />}

      {remoteError && !searchingRemote && total === 0 && (
        <div className="rounded-2xl border border-black/5 bg-white/70 p-5 text-center dark:border-line dark:bg-surface/70">
          <p className="text-[12.5px] font-medium text-neutral-600 dark:text-muted">{remoteError}</p>
          <p className="mt-1 text-[11px] text-neutral-400">换个关键词试试，或稍后再搜</p>
        </div>
      )}

      {empty && (
        <div className="rounded-2xl border border-dashed border-black/10 bg-white/60 p-6 text-center dark:border-line dark:bg-surface/60">
          <p className="text-[13px] font-medium">没有找到「{query}」</p>
          <p className="mt-1 text-[11.5px] text-neutral-400">试试剧名、题材，或从热门搜索里挑一个</p>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {HOT_KEYWORDS.slice(0, 4).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onPickTerm(k)}
                className="rounded-full bg-[#efeaff] px-2.5 py-1 text-[11px] text-[#7c3aed] dark:bg-[#8b6bff]/20 dark:text-[#c7b5ff]"
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 搜索中的加载态：雷达扫描 + 环形脉冲 + 流光骨架屏 */
function DramaSearchLoader() {
  return (
    <div className="animate-fade-in">
      <div className="relative mb-5 overflow-hidden rounded-2xl border border-[#e7ddff]/80 bg-white/70 px-4 py-5 backdrop-blur-md dark:border-line dark:bg-surface/70">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_130%_at_50%_0%,rgba(139,107,255,0.16),transparent_62%)]" />
        <div className="relative flex flex-col items-center gap-3">
          <div className="relative flex h-[74px] w-[74px] items-center justify-center">
            <span className="absolute inset-0 rounded-full border border-[#cbb8ff]/60" />
            <span className="drama-ring absolute inset-0 rounded-full border border-[#8b6bff]/45" />
            <span className="drama-ring absolute inset-0 rounded-full border border-[#38bdf8]/40" style={{ animationDelay: '1.2s' }} />
            <span className="drama-sweep absolute inset-[3px] rounded-full" />
            <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-[0_4px_14px_rgba(124,92,255,0.28)] dark:bg-surface">
              <SearchIcon className="h-4 w-4 text-[#7c5cff]" />
            </span>
          </div>
          <div className="flex items-end gap-2">
            <span className="text-[12.5px] font-medium text-[#7c5cff]">正在全网检索</span>
            <span className="flex h-3 items-end gap-[3px]" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className="drama-wave h-3 w-[3px] rounded-full bg-[linear-gradient(180deg,#a78bfa,#38bdf8)]"
                  style={{ animationDelay: `${i * 0.12}s` }}
                />
              ))}
            </span>
          </div>
          <p className="max-w-[250px] text-center text-[11px] leading-relaxed text-neutral-400">
            正在比对当前推荐与在线片源，通常只需几秒
          </p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i}>
            <div className="drama-shimmer aspect-[3/4] rounded-xl" style={{ animationDelay: `${i * 90}ms` }} />
            <div className="drama-shimmer mt-2 h-3 w-4/5 rounded-full" style={{ animationDelay: `${i * 90 + 40}ms` }} />
            <div className="drama-shimmer mt-1.5 h-2.5 w-1/2 rounded-full" style={{ animationDelay: `${i * 90 + 80}ms` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 搜索框聚焦且未输入时的引导面板：历史 + 热门 */
function SuggestPanel({
  history,
  onClearHistory,
  onPick,
}: {
  history: string[];
  onClearHistory: () => void;
  onPick: (term: string) => void;
}) {
  return (
    <div className="space-y-5" onMouseDown={(e) => e.preventDefault()}>
      {history.length > 0 && (
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[16px] font-bold tracking-tight">搜索历史</h2>
            <button type="button" onClick={onClearHistory} className="text-[11px] text-neutral-400 active:opacity-60">
              清空
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {history.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onPick(h)}
                className="max-w-full truncate rounded-full border border-black/5 bg-white px-3 py-1 text-[12px] text-neutral-600 shadow-sm active:scale-95 dark:border-line dark:bg-surface dark:text-muted"
              >
                {h}
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-2.5 text-[16px] font-bold tracking-tight">热门搜索</h2>
        <div className="flex flex-wrap gap-2">
          {HOT_KEYWORDS.map((k, i) => (
            <button
              key={k}
              type="button"
              onClick={() => onPick(k)}
              className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[12px] text-neutral-600 shadow-sm active:scale-95 dark:bg-surface dark:text-muted"
            >
              <span className={cn('text-[10px] font-semibold', i < 3 ? 'text-[#ff5f8f]' : 'text-[#a99ad6]')}>{i + 1}</span>
              {k}
            </button>
          ))}
        </div>
      </section>

      <p className="px-1 text-[11px] leading-relaxed text-neutral-400">
        支持剧名、题材与关键词；当前推荐优先命中，已配置点播源时自动在线检索。
      </p>
    </div>
  );
}

/** 命中关键词高亮 */
function Highlight({ text, query }: { text: string; query?: string }) {
  const q = (query || '').trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className="text-[#8b6bff]">{text.slice(idx, idx + q.length)}</span>
      {text.slice(idx + q.length)}
    </>
  );
}
