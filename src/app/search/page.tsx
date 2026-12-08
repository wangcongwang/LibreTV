'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useAppStore, resolveSource, isInDisabledSubscription, isSourceDisabled } from '@/lib/store';
import { api } from '@/lib/client-api';
import type { DoubanItem, SearchResultItem, SourceSearchOutcome } from '@/lib/types';
import { AggregatedCard } from '@/components/video-card';
import { aggregateResults } from '@/components/video-card';
import { DetailModal } from '@/components/detail-modal';
import { SmartImage } from '@/components/smart-image';
import { Icon } from '@/components/icon';
import { SearchHistoryDropdown, useSearchHistory } from '@/components/search-history';
import { EmptyState } from '@/components/states';
import { useToast } from '@/components/toast';
import { cn, formatDisableTtl, validateSourceUrl } from '@/lib/utils';

const RESULT_PAGE_SIZE = 60;

function interleaveItems(a: DoubanItem[], b: DoubanItem[], limit: number): DoubanItem[] {
  const seen = new Set<string>();
  const out: DoubanItem[] = [];
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    for (const src of [a, b]) {
      const item = src[i];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchPageContent />
    </Suspense>
  );
}

function SearchPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const urlQuery = searchParams.get('s') || '';

  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const subscriptions = useAppStore((s) => s.subscriptions);
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);

  const [input, setInput] = useState(urlQuery);
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  const [streamedOutcomes, setStreamedOutcomes] = useState<SourceSearchOutcome[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchHistory = useSearchHistory(input);

  useEffect(() => {
    setInput(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (!urlQuery) {
      inputRef.current?.focus({ preventScroll: true });
      const raf = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
      const t = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 80);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(t);
      };
    }
  }, [urlQuery]);

  const sourceName = (key: string) =>
    customAPIs.find((a) => a.key === key)?.name ??
    envSources.find((a) => a.key === key)?.name ??
    key;

  const querySources = useMemo(() => {
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, subscriptions]);

  const querySourceSignature = useMemo(
    () => querySources.map((s) => `${s.key}:${s.url}`).join('|'),
    [querySources]
  );

  const disabledSources = useMemo(
    () => selectedKeys.filter((key) => isSourceDisabled({ sourceHealth }, key)),
    [selectedKeys, sourceHealth]
  );

  // 热搜榜单（综合热搜 / 电影 / 电视剧 / 综艺 / 动漫），按热度排序
  const hotBoardsQuery = useQuery({
    queryKey: ['search-hot-boards'],
    enabled: !urlQuery,
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      const heatFilter = { yearRange: '2025,2026', sort: 'T' as const };
      const [moviesRes, tvsRes, varietyRes, animeRes] = await Promise.all([
        api.douban('movie', '热门', 0, 15, signal, heatFilter),
        api.douban('tv', '热门', 0, 15, signal, heatFilter),
        api.douban('tv', '综艺', 0, 15, signal, heatFilter),
        api.douban('tv', '动画', 0, 15, signal, heatFilter),
      ]);
      const combined = interleaveItems(moviesRes.items, tvsRes.items, 15);
      return [
        { id: 'all', title: '综合热搜', badge: 'HOT', accent: 'text-rose-500', items: combined },
        { id: 'movie', title: '电影', accent: 'text-amber-500', items: moviesRes.items.slice(0, 15) },
        { id: 'tv', title: '电视剧', accent: 'text-accent', items: tvsRes.items.slice(0, 15) },
        { id: 'variety', title: '综艺', accent: 'text-emerald-500', items: varietyRes.items.slice(0, 15) },
        { id: 'anime', title: '动漫', accent: 'text-purple-500', items: animeRes.items.slice(0, 15) },
      ];
    },
  });

  const searchQuery = useQuery({
    queryKey: ['search', urlQuery, querySourceSignature, yellowFilter],
    queryFn: ({ signal }) => {
      setStreamedOutcomes([]);
      const sources = querySources.filter(
        (s) => !isSourceDisabled({ sourceHealth: useAppStore.getState().sourceHealth }, s.key)
      );
      if (sources.length === 0) return { list: [], failures: [] };
      return api.search(urlQuery.slice(0, 100), sources, yellowFilter, {
        signal,
        onSource: (outcome) => {
          setStreamedOutcomes((prev) => [...prev, outcome]);
          for (const ev of useAppStore.getState().recordSourceHealth([outcome])) {
            toast(
              ev.permanent
                ? `「${sourceName(ev.key)}」多次失败，已停止参与搜索，可在设置中恢复`
                : `「${sourceName(ev.key)}」连续超时/失败，已停用 ${formatDisableTtl(ev.ttlMs ?? 0)}`,
              'warning'
            );
          }
        },
      });
    },
    enabled: Boolean(urlQuery) && querySources.length > 0,
    staleTime: 300_000,
  });

  const runSearch = (q: string) => {
    const query = q.trim().slice(0, 100);
    if (!query) {
      toast('请输入搜索内容', 'info');
      inputRef.current?.focus();
      return;
    }
    if (querySources.length === 0) {
      toast('请先在设置中添加并勾选点播源', 'warning');
      return;
    }
    searchHistory.close();
    searchHistory.record(query);
    inputRef.current?.blur();
    router.push(`/search?s=${encodeURIComponent(query)}`, { scroll: false });
  };

  const isSearching = Boolean(urlQuery) && searchQuery.isFetching && !searchQuery.data;
  const streamedList = useMemo(() => streamedOutcomes.flatMap((o) => o.list), [streamedOutcomes]);
  const list = useMemo(
    () => searchQuery.data?.list ?? (isSearching ? streamedList : []),
    [searchQuery.data, isSearching, streamedList]
  );
  const failures =
    searchQuery.data?.failures ??
    streamedOutcomes
      .filter((o) => !o.ok)
      .map((o) => ({ sourceKey: o.sourceKey, error: o.error || '请求失败', timedOut: o.timedOut }));
  const groups = useMemo(() => aggregateResults(list), [list]);

  const [visibleCount, setVisibleCount] = useState(RESULT_PAGE_SIZE);
  const visibleGroups = useMemo(() => groups.slice(0, visibleCount), [groups, visibleCount]);
  useEffect(() => setVisibleCount(RESULT_PAGE_SIZE), [groups]);

  return (
    <div className="min-h-screen bg-page text-content flex flex-col">
      {/* 顶部搜索栏：输入框 + 取消按钮 */}
      <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur border-b border-line">
        <div className="max-w-6xl mx-auto h-14 px-3 sm:px-4 flex items-center gap-2.5">
          <div ref={searchHistory.containerRef} className="relative flex-1 min-w-0">
            <form
              className="w-full"
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(input);
              }}
            >
              <div
                className={cn(
                  'flex items-center h-9 pl-3 pr-2 gap-2 border',
                  searchHistory.visible
                    ? 'rounded-t-xl rounded-b-none border-accent border-b-line bg-surface-raised'
                    : 'rounded-full border-line bg-chip/90 focus-within:border-accent'
                )}
              >
                <Icon name="search" className="w-4 h-4 text-faint shrink-0" />
                <input
                  ref={inputRef}
                  type="search"
                  autoFocus={!urlQuery}
                  enterKeyHint="search"
                  className="flex-1 min-w-0 py-1 bg-transparent text-sm text-content placeholder:text-faint focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
                  placeholder="搜索电影、剧集、短剧、动漫、综艺..."
                  value={input}
                  maxLength={100}
                  onChange={(e) => {
                    setInput(e.target.value);
                    searchHistory.resetActive();
                  }}
                  onFocus={searchHistory.onFocus}
                  onKeyDown={(e) => {
                    searchHistory.onKeyDown(e, (text) => {
                      setInput(text);
                      runSearch(text);
                    });
                  }}
                />
                {input && (
                  <button
                    type="button"
                    aria-label="清空"
                    className="p-1 rounded-full text-faint hover:text-content hover:bg-hover"
                    onClick={() => {
                      setInput('');
                      searchHistory.resetActive();
                      if (urlQuery) router.replace('/search', { scroll: false });
                      inputRef.current?.focus();
                    }}
                  >
                    <Icon name="close" className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </form>

            {searchHistory.visible && (
              <SearchHistoryDropdown
                id="search-page-history"
                suggestions={searchHistory.suggestions}
                matches={searchHistory.matches}
                activeIndex={searchHistory.activeIndex}
                onPick={(text) => {
                  setInput(text);
                  runSearch(text);
                }}
                onRemove={searchHistory.remove}
                onClearAll={searchHistory.clearAll}
              />
            )}
          </div>

          <button
            type="button"
            className="shrink-0 px-2 py-1 text-sm font-medium text-content hover:text-accent transition-colors"
            onClick={() => {
              if (urlQuery) {
                setInput('');
                router.replace('/search', { scroll: false });
              } else if (window.history.length > 1) {
                router.back();
              } else {
                router.push('/');
              }
            }}
          >
            取消
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 py-4">
        {!urlQuery ? (
          /* 热搜榜单：综合热搜 / 电影 / 电视剧 / 综艺 / 动漫 横向滑动卡片 */
          hotBoardsQuery.isLoading ? (
            <div className="flex gap-3 overflow-x-auto no-scrollbar">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="w-[82vw] sm:w-[320px] shrink-0 rounded-2xl border border-line bg-surface p-3.5 space-y-3"
                >
                  <div className="h-5 w-24 rounded bg-chip animate-pulse" />
                  {Array.from({ length: 6 }).map((__, i) => (
                    <div key={i} className="flex items-center gap-2.5">
                      <div className="w-12 h-16 rounded-lg bg-chip animate-pulse shrink-0" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-4 w-3/4 rounded bg-chip animate-pulse" />
                        <div className="h-3 w-1/2 rounded bg-chip animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-4">
              {(hotBoardsQuery.data ?? []).map((board) => (
                <section
                  key={board.id}
                  aria-label={board.title}
                  className="w-[82vw] sm:w-[330px] shrink-0 snap-start rounded-2xl border border-line bg-surface p-3.5 shadow-sm"
                >
                  <div className="flex items-baseline gap-1.5 mb-3">
                    <h2 className={cn('text-base font-bold', board.accent)}>{board.title}</h2>
                    {board.badge && (
                      <span className="text-[11px] font-bold tracking-wide text-rose-400">{board.badge}</span>
                    )}
                  </div>
                  <ul className="space-y-3">
                    {board.items.map((item, idx) => {
                      const rank = idx + 1;
                      const rankBadgeClass =
                        rank === 1
                          ? 'bg-rose-500 text-white'
                          : rank === 2
                            ? 'bg-orange-500 text-white'
                            : rank === 3
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-800/85 text-white';
                      return (
                        <li key={`${board.id}-${item.id}`}>
                          <button
                            type="button"
                            onClick={() => {
                              setInput(item.title);
                              runSearch(item.title);
                            }}
                            className="w-full flex items-center gap-2.5 text-left group"
                          >
                            <div className="relative w-12 h-16 rounded-lg overflow-hidden bg-chip shrink-0 border border-line/50">
                              {item.cover && (
                                <SmartImage
                                  url={item.cover}
                                  mode={imageProxyMode}
                                  customProxy={customImageProxy}
                                  alt={item.title}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  loading="lazy"
                                />
                              )}
                              <span
                                className={cn(
                                  'absolute top-0 left-0 min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-br-lg text-[11px] font-bold leading-none',
                                  rankBadgeClass
                                )}
                              >
                                {rank}
                              </span>
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-content truncate group-hover:text-accent transition-colors">
                                {item.title}
                              </p>
                              <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-500/10 text-orange-500 text-[11px] font-medium">
                                  热度榜 #{rank}
                                </span>
                                {item.remarks && (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-accent/10 text-accent text-[11px] font-medium">
                                    {item.remarks}
                                  </span>
                                )}
                                {item.rating && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[11px] font-medium">
                                    ★ 评分 {item.rating}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )
        ) : (
          /* 搜索结果列表 */
          <section aria-label="搜索结果">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm text-muted min-w-0 truncate">
                “<span className="text-content font-medium">{urlQuery}</span>”
                {isSearching ? (
                  <span className="text-faint">（{streamedOutcomes.length}/{querySources.length} 源…）</span>
                ) : (
                  searchQuery.data && (
                    <span className="text-faint">
                      （{groups.length} 部{failures.length > 0 && ` · ${failures.length} 失败`}）
                    </span>
                  )
                )}
              </h2>
              <button
                type="button"
                className="shrink-0 px-2.5 py-1 rounded-full bg-chip text-xs text-muted hover:text-content hover:bg-hover transition-colors"
                onClick={() => {
                  setInput('');
                  router.replace('/search', { scroll: false });
                }}
              >
                返回热搜
              </button>
            </div>

            {failures.length > 0 && (
              <div className="mb-3 text-xs bg-chip rounded-lg px-3 py-2 flex flex-wrap gap-x-3 gap-y-1">
                <span className="text-faint">{isSearching ? '以下源暂时无响应：' : '部分点播源请求失败：'}</span>
                {failures.map((f) => (
                  <span key={f.sourceKey} className={f.timedOut ? 'text-warning' : 'text-faint'}>
                    {f.timedOut ? '⏱' : '✗'} {sourceName(f.sourceKey)}
                    {f.timedOut ? ' 超时' : ''}
                  </span>
                ))}
              </div>
            )}

            {disabledSources.length > 0 && (
              <div className="mb-3 text-xs text-faint bg-chip rounded-lg px-3 py-2">
                {disabledSources.length} 个源因连续超时/失败已暂停参与搜索：
                {disabledSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {querySources.length === 0 ? (
              <EmptyState
                icon="search"
                title="请先添加并勾选点播源"
                description="点击底部「设置」添加点播源后即可搜索"
                className="!py-16"
              />
            ) : list.length > 0 ? (
              <>
                <div className="grid gap-3 items-start grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleGroups.map((group) => (
                    <AggregatedCard
                      key={group.key}
                      group={group}
                      sources={querySources}
                      onOpen={(item) => setDetailItem(item)}
                    />
                  ))}
                </div>
                {groups.length > visibleCount && (
                  <div className="flex justify-center mt-4">
                    <button
                      className="btn-ghost btn-sm"
                      onClick={() => setVisibleCount((v) => v + RESULT_PAGE_SIZE)}
                    >
                      加载更多（还有 {groups.length - visibleCount} 部）
                    </button>
                  </div>
                )}
              </>
            ) : isSearching ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="card flex h-28 overflow-hidden">
                    <div className="w-[105px] sm:w-[120px] shrink-0 bg-chip animate-pulse" />
                    <div className="flex-1 p-2.5 space-y-2">
                      <div className="h-4 w-3/4 rounded bg-chip animate-pulse" />
                      <div className="h-3 w-1/2 rounded bg-chip animate-pulse" />
                      <div className="h-3 w-full rounded bg-chip animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon="search"
                title="没有找到匹配的结果"
                description="请尝试其他关键词或更换点播源"
                className="!py-16"
              />
            )}
          </section>
        )}
      </main>

      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </div>
  );
}
