'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/header';
import { RecommendSection } from '@/components/douban-section';
import { DetailModal } from '@/components/detail-modal';
import { AggregatedCard, aggregateResults } from '@/components/video-card';
import { useAppStore, resolveSource, isInDisabledSubscription, isSourceDisabled } from '@/lib/store';
import { api } from '@/lib/client-api';
import type { SearchResultItem, SourceSearchOutcome } from '@/lib/types';

import { buildWatchUrl, cn, formatDisableTtl, formatTime, validateSourceUrl } from '@/lib/utils';
import { db, progressKeyOf } from '@/lib/db';
import { useToast } from '@/components/toast';
import { EmptyState } from '@/components/states';
import { Icon } from '@/components/icon';
import { SmartImage } from '@/components/smart-image';
import { SiteFooter } from '@/components/site-footer';
import { useTvMode } from '@/lib/tv-mode';
import {
  CATEGORY_OPTIONS,
  COUNTRY_OPTIONS,
  DEFAULT_HOME_FILTERS,
  GENRE_OPTIONS,
  SORT_OPTIONS,
  YEAR_OPTIONS,
  countActiveFilters,
  matchesSearchFilters,
  type HomeFilters,
} from '@/lib/home-filters';

/**
 * 首页：搜索（URL ?s= 驱动，可后退/分享）+ 豆瓣推荐。
 * 搜索状态由 React Query 管理，失败源在结果区顶部以非阻塞方式展示。
 */
/** 搜索结果分批渲染的批大小：一次挂载上千张卡片会明显掉帧 */
const RESULT_PAGE_SIZE = 60;

export default function HomePage() {
  return (
    <Suspense>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const isTv = useTvMode();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const urlQuery = searchParams.get('s') || '';
  const [filters, setFilters] = useState<HomeFilters>(DEFAULT_HOME_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters]);
  // 精确订阅所需字段（对齐 live 页的做法）：搜索流式期间逐源写健康度、
  // 打开设置抽屉/历史面板等无关 store 变化，都不应触发首页整树重渲染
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
  const [activeCarouselCover, setActiveCarouselCover] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  /** 流式搜索中已结算的源（data 就绪前用于增量渲染） */
  const [streamedOutcomes, setStreamedOutcomes] = useState<SourceSearchOutcome[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const [resumeBanner, setResumeBanner] = useState<{
    sourceKey: string;
    sourceUrl?: string;
    vodId: string;
    title: string;
    pic?: string;
    episodeIndex: number;
    position: number;
  } | null>(null);

  // 每次进入 APP 提示上次追剧进度，点击继续追剧，不点击 5 秒后自动消失
  useEffect(() => {
    let cancelled = false;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    (async () => {
      try {
        const latest = await db.history.orderBy('timestamp').reverse().first();
        if (!latest || cancelled) return;
        const prog = await db.progress.get(progressKeyOf(latest.sourceKey, latest.vodId, latest.episodeIndex));
        if (cancelled) return;
        const pos = Math.max(prog?.position ?? 0, latest.playbackPosition ?? 0);
        setResumeBanner({
          sourceKey: latest.sourceKey,
          sourceUrl: latest.sourceUrl,
          vodId: latest.vodId,
          title: latest.title,
          pic: latest.pic,
          episodeIndex: latest.episodeIndex,
          position: pos,
        });
        hideTimer = setTimeout(() => {
          if (!cancelled) setResumeBanner(null);
        }, 5000);
      } catch {
        /* 忽略 */
      }
    })();
    return () => {
      cancelled = true;
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, []);

  // 筛选面板失去焦点（点击面板外部或按 Esc）自动收起
  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (filterPanelRef.current?.contains(target)) return;
      if (target.closest('[data-filter-trigger="true"]')) return;
      setFilterOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [filterOpen]);

  // URL 驱动搜索：?s= 变化时回填输入框
  useEffect(() => {
    if (urlQuery) setInput(urlQuery);
  }, [urlQuery]);

  // 首页空闲时预热播放页路由
  useEffect(() => {
    router.prefetch('/watch');
  }, [router]);

  // 源名回显：失败/停用提示里显示友好名称而非裸 key
  const sourceName = (key: string) =>
    customAPIs.find((a) => a.key === key)?.name ??
    envSources.find((a) => a.key === key)?.name ??
    key;

  /**
   * 本次搜索「配置层面」实际参与的源：去重复、校验 URL、排除停用订阅。
   * 刻意不按 sourceHealth 过滤——健康度会在流式搜索中被 onSource 实时改写，
   * 若把它放进 queryKey / 分母，会出现 5/4 的进度、结果区被 NoSourceGuide 顶掉，
   * 甚至触发 React Query 在搜索中途 refetch。健康度只在 queryFn 发起时取一次快照。
   */
  const querySources = useMemo(() => {
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      // 所属订阅被整体停用的源同样跳过（无损：各源勾选状态保留，重新启用即恢复）
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, subscriptions]);
  // 源地址 / 订阅启停 / 勾选集合变化时缓存必须失效；健康度变化不进 key。
  const querySourceSignature = useMemo(
    () => querySources.map((s) => `${s.key}:${s.url}`).join('|'),
    [querySources]
  );
  const disabledSources = useMemo(
    () => selectedKeys.filter((key) => isSourceDisabled({ sourceHealth }, key)),
    [selectedKeys, sourceHealth]
  );
  // 来自已关闭订阅的源：勾选状态还在，但本次搜索用不到，必须明确告知
  const offSubscriptionSources = useMemo(
    () =>
      selectedKeys.filter(
        (key) => !isSourceDisabled({ sourceHealth }, key) && isInDisabledSubscription({ subscriptions }, key)
      ),
    [selectedKeys, sourceHealth, subscriptions]
  );

  const searchQuery = useQuery({
    queryKey: ['search', urlQuery, querySourceSignature, yellowFilter],
    // 与 runSearch 的截断规则保持一致：顶栏搜索 / 手动构造长链接不会绕过上限
    queryFn: ({ signal }) => {
      setStreamedOutcomes([]);
      // 健康度取「请求发起时」的快照：后续 onSource 改写不会改 queryKey，
      // 也不会让分母/空状态在搜索半途缩水。
      const sources = querySources.filter(
        (s) => !isSourceDisabled({ sourceHealth: useAppStore.getState().sourceHealth }, s.key)
      );
      if (sources.length === 0) return { list: [], failures: [] };
      return api.search(urlQuery.slice(0, 100), sources, yellowFilter, {
        signal,
        // 逐源结算即更新：结果边搜边渲染，同时滚动健康度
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
    // 5 分钟内从播放页返回时直接使用缓存，不重新搜索（服务端另有 60s 结果缓存兜底）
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
    inputRef.current?.blur();
    router.push(`/?s=${encodeURIComponent(query)}`, { scroll: false });
  };

  const isSearching = Boolean(urlQuery) && searchQuery.isFetching && !searchQuery.data;
  // 聚合数据未就绪时，用已结算源的结果增量渲染（健康源不再等坏源超时）
  const streamedList = useMemo(
    () => streamedOutcomes.flatMap((o) => o.list),
    [streamedOutcomes]
  );
  const list = useMemo(
    () => searchQuery.data?.list ?? (isSearching ? streamedList : []),
    [searchQuery.data, isSearching, streamedList]
  );
  const filteredList = useMemo(
    () => (activeFilterCount > 0 ? list.filter((item) => matchesSearchFilters(item, filters)) : list),
    [list, filters, activeFilterCount]
  );
  const failures =
    searchQuery.data?.failures ??
    streamedOutcomes
      .filter((o) => !o.ok)
      .map((o) => ({ sourceKey: o.sourceKey, error: o.error || '请求失败', timedOut: o.timedOut }));
  // 跨源同名聚合：同名影片合并为一张卡片，展开后可选择具体来源
  const groups = useMemo(() => aggregateResults(filteredList), [filteredList]);

  // 分批渲染：新一次搜索（groups 变化）时重置回首批
  const [visibleCount, setVisibleCount] = useState(RESULT_PAGE_SIZE);
  const visibleGroups = useMemo(() => groups.slice(0, visibleCount), [groups, visibleCount]);
  useEffect(() => setVisibleCount(RESULT_PAGE_SIZE), [groups]);

  return (
    <div className={cn('relative min-h-screen flex flex-col', !urlQuery && 'bg-white text-neutral-900 dark:bg-[#0b101a] dark:text-content')}>
      {/* 首页顶部毛玻璃轮播图背景：浅色模式由上毛玻璃平滑过渡到纯白，深色模式过渡到深蓝黑 */}
      {!urlQuery && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[440px] sm:h-[540px] overflow-hidden z-0"
        >
          {activeCarouselCover ? (
            <SmartImage
              url={activeCarouselCover}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt=""
              className="w-full h-full object-cover object-center scale-125 blur-2xl opacity-90 dark:opacity-95 transition-all duration-700"
              loading="eager"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-b from-sky-100 via-slate-100 to-white dark:from-slate-800 dark:via-slate-700 dark:to-[#0b101a]" />
          )}
          <div
            className="absolute inset-0 dark:hidden"
            style={{
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.62) 38%, rgba(255,255,255,0.90) 78%, #ffffff 100%)',
            }}
          />
          <div
            className="hidden dark:block absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(8,14,28,0.52) 0%, rgba(8,14,28,0.34) 38%, rgba(11,16,26,0.84) 78%, #0b101a 100%)',
            }}
          />
        </div>
      )}

      <Header
        showSearch
        transparentHome={!urlQuery}
        scrolled={scrolled}
        searchValue={input}
        onSearchChange={setInput}
        onSearchSubmit={runSearch}
        onSearchClear={() => setInput('')}
        searchInputRef={inputRef}
      />

      <main className={cn('relative z-10 flex-1 w-full mx-auto', isTv ? 'max-w-7xl px-8 py-5' : 'max-w-6xl px-3 sm:px-4 pt-2 pb-20 sm:py-5')}>

        <h1 className="sr-only">影小集 视频搜索</h1>

        {filterOpen && (
          <section className="flex justify-center mb-3">
            <div ref={filterPanelRef} className="w-full max-w-2xl rounded-2xl border border-line bg-surface-raised p-3.5 shadow-lg space-y-3 animate-fade-in">
              <FilterRow label="分类">
                {CATEGORY_OPTIONS.map((opt) => (
                  <FilterPill
                    key={opt.value || 'all'}
                    active={filters.category === opt.value}
                    onClick={() => setFilters((prev) => ({ ...prev, category: opt.value }))}
                  >
                    {opt.label}
                  </FilterPill>
                ))}
              </FilterRow>

              <FilterRow label="上映时间">
                {YEAR_OPTIONS.map((opt) => (
                  <FilterPill
                    key={opt.value || 'all'}
                    active={filters.year === opt.value}
                    onClick={() => setFilters((prev) => ({ ...prev, year: opt.value }))}
                  >
                    {opt.label}
                  </FilterPill>
                ))}
              </FilterRow>

              <FilterRow label="国家地区">
                {COUNTRY_OPTIONS.map((opt) => (
                  <FilterPill
                    key={opt.value || 'all'}
                    active={filters.country === opt.value}
                    onClick={() => setFilters((prev) => ({ ...prev, country: opt.value }))}
                  >
                    {opt.label}
                  </FilterPill>
                ))}
              </FilterRow>

              <FilterRow label="题材">
                {GENRE_OPTIONS.map((g) => (
                  <FilterPill
                    key={g || 'all'}
                    active={filters.genre === g}
                    onClick={() => setFilters((prev) => ({ ...prev, genre: g }))}
                  >
                    {g || '全部'}
                  </FilterPill>
                ))}
              </FilterRow>

              {!urlQuery && (
                <FilterRow label="排序">
                  {SORT_OPTIONS.map((opt) => (
                    <FilterPill
                      key={opt.value}
                      active={filters.sort === opt.value}
                      onClick={() => setFilters((prev) => ({ ...prev, sort: opt.value }))}
                    >
                      {opt.label}
                    </FilterPill>
                  ))}
                </FilterRow>
              )}

              <div className="flex items-center justify-between pt-1 border-t border-line/60">
                <span className="text-[11px] text-faint">
                  {activeFilterCount > 0 ? `已选 ${activeFilterCount} 项筛选条件` : '选择上映时间、国家或分类进行筛选'}
                </span>
                <div className="flex items-center gap-2">
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm !text-xs"
                      onClick={() => setFilters(DEFAULT_HOME_FILTERS)}
                    >
                      重置
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-primary btn-sm !text-xs"
                    onClick={() => setFilterOpen(false)}
                  >
                    收起
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 搜索结果 */}
        {urlQuery && (
          <section aria-label="搜索结果" className="mb-10">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm text-muted min-w-0 truncate">
                “<span className="text-content">{urlQuery}</span>”
                {isSearching ? (
                  <span className="text-faint">
                    （{streamedOutcomes.length}/{querySources.length} 源…）
                  </span>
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
                  router.push('/', { scroll: false });
                }}
              >
                返回推荐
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
                {disabledSources.length} 个源因连续超时/失败已暂停参与搜索（临时停用的到期自动恢复，
                长期停用的需在设置中手动恢复）：{disabledSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {offSubscriptionSources.length > 0 && (
              <div className="mb-3 text-xs text-faint bg-chip rounded-lg px-3 py-2">
                {offSubscriptionSources.length} 个源所属的订阅已停用，未参与本次搜索（在设置 → 数据源订阅中可重新启用）：
                {offSubscriptionSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {querySources.length === 0 ? (
              <NoSourceGuide hasSources={customAPIs.length > 0 || envSources.length > 0} />
            ) : list.length > 0 ? (
              <>
                <div className={cn('grid gap-3 items-start', isTv ? 'grid-cols-3 lg:grid-cols-4 gap-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3')}>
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
              <ResultsSkeleton />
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

        {/* 首页推荐（有搜索时隐藏） */}
        {!urlQuery && (
          <RecommendSection
            filters={filters}
            scrolled={scrolled}
            onActiveCoverChange={setActiveCarouselCover}
            onPick={(title) => {
              setInput(title);
              runSearch(title);
            }}
          />
        )}
      </main>

      {resumeBanner && !urlQuery && (
        <div className="fixed bottom-16 sm:bottom-5 left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-30 flex items-center gap-2.5 rounded-2xl border border-accent/40 bg-surface-raised/95 backdrop-blur px-3.5 py-2.5 shadow-2xl animate-fade-in">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            onClick={() => {
              const b = resumeBanner;
              setResumeBanner(null);
              router.push(
                buildWatchUrl({
                  sourceKey: b.sourceKey,
                  vodId: b.vodId,
                  index: b.episodeIndex,
                  title: b.title,
                  sourceUrl: b.sourceUrl,
                  position: b.position,
                })
              );
            }}
          >
            {resumeBanner.pic ? (
              <div className="relative w-9 h-12 rounded-lg overflow-hidden bg-chip shrink-0 border border-line/60">
                <SmartImage
                  url={resumeBanner.pic}
                  mode={imageProxyMode}
                  customProxy={customImageProxy}
                  alt={resumeBanner.title}
                  className="w-full h-full object-cover"
                  loading="eager"
                />
              </div>
            ) : (
              <span className="inline-flex items-center justify-center w-9 h-12 rounded-lg bg-accent/15 text-accent shrink-0">
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs sm:text-sm font-medium text-content">
                继续追剧：{resumeBanner.title}
              </p>
              <p className="truncate text-[11px] text-muted">
                上次看到 第 {resumeBanner.episodeIndex + 1} 集
                {resumeBanner.position > 3 ? ` · ${formatTime(resumeBanner.position)}` : ''}
              </p>
            </div>
            <span className="shrink-0 px-2.5 py-1 rounded-full bg-accent text-on-accent text-xs font-medium">
              继续观看
            </span>
          </button>
          <button
            type="button"
            aria-label="关闭提示"
            className="shrink-0 p-1 rounded-full text-faint hover:text-content hover:bg-hover transition-colors"
            onClick={() => setResumeBanner(null)}
          >
            <Icon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <SiteFooter />

      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </div>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span className="shrink-0 w-14 pt-1 text-xs font-medium text-muted">{label}</span>
      <div className="flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap">
        {children}
      </div>
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'shrink-0 px-2.5 py-1 rounded-full text-xs transition-colors',
        active ? 'bg-accent text-on-accent font-medium' : 'bg-chip text-muted hover:text-content hover:bg-hover'
      )}
    >
      {children}
    </button>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {Array.from({ length: 6 }).map((_, i) => (
        // 结构对齐真实结果卡（左侧缩略图 + 右侧文字块），避免占位与真实卡片形状不符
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
  );
}

/** 无点播源 / 未勾选点播源时的引导（替代旧版首屏静默空白） */
function NoSourceGuide({ hasSources = false }: { hasSources?: boolean }) {
  return (
    <div className="border border-dashed border-line rounded-xl p-10 text-center max-w-lg mx-auto">
      <h3 className="text-content font-medium mb-2">{hasSources ? '尚未勾选点播源' : '先添加一个点播源'}</h3>
      <p className="text-sm text-muted leading-relaxed">
        {hasSources ? (
          <>点击右上角「设置」，勾选要参与搜索的点播源后重新搜索。</>
        ) : (
          <>
            影小集 不内置任何采集站。点击「设置 → 添加 API」，填入一个
            Apple CMS 采集站地址（如 <code className="text-accent text-xs">https://example.com/api.php/provide/vod</code>），
            勾选后即可开始搜索。
          </>
        )}
      </p>
    </div>
  );
}
