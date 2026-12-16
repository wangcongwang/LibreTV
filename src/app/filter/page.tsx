'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore, resolveSource } from '@/lib/store';
import { cn } from '@/lib/utils';
import { useTvMode } from '@/lib/tv-mode';
import type { SourceConfig } from '@/lib/types';
import { DoubanCard } from '@/components/video-card';
import { Icon } from '@/components/icon';
import { ColorfulLoader } from '@/components/states';
import { mergeRecommendationPages, nextRecommendationOffset, RECOMMEND_PAGE_SIZE } from '@/lib/recommendation-pages';
import { yearOptionToRange, type FilterSort } from '@/lib/home-filters';

type FilterTab = 'tv' | 'movie' | 'variety' | 'anime' | 'documentary' | 'short';

const CATEGORY_TABS: { id: FilterTab; label: string }[] = [
  { id: 'tv', label: '电视剧' },
  { id: 'movie', label: '电影' },
  { id: 'variety', label: '综艺' },
  { id: 'anime', label: '动漫' },
  { id: 'documentary', label: '纪录片' },
  { id: 'short', label: '短剧' },
];

const SORT_ITEMS: { id: FilterSort; label: string }[] = [
  { id: 'T', label: '最热' },
  { id: 'R', label: '最新上架' },
  { id: 'S', label: '高分好评' },
];

const GENRE_ITEMS = [
  { id: '', label: '全部' },
  { id: '爱情', label: '爱情' },
  { id: '都市', label: '都市' },
  { id: '青春', label: '青春' },
  { id: '奇幻', label: '奇幻' },
  { id: '武侠', label: '武侠' },
  { id: '古装', label: '古装' },
  { id: '喜剧', label: '喜剧' },
  { id: '动作', label: '动作' },
  { id: '科幻', label: '科幻' },
  { id: '悬疑', label: '悬疑' },
  { id: '犯罪', label: '犯罪' },
  { id: '惊悚', label: '惊悚' },
];

const COUNTRY_ITEMS = [
  { id: '', label: '地区' },
  { id: '中国大陆', label: '内地' },
  { id: '中国香港', label: '中国香港' },
  { id: '中国台湾', label: '中国台湾' },
  { id: '美国', label: '美国' },
  { id: '日本', label: '日本' },
  { id: '韩国', label: '韩国' },
  { id: '泰国', label: '泰国' },
  { id: '英国', label: '英国' },
];

const YEAR_ITEMS = [
  { id: '', label: '年份' },
  { id: '2026', label: '2026' },
  { id: '2025', label: '2025' },
  { id: '2024', label: '2024' },
  { id: '2023', label: '2023' },
  { id: '2020-2022', label: '2020-2022' },
  { id: '2010-2019', label: '2010年代' },
  { id: 'earlier', label: '更早' },
];

export default function FilterPage() {
  const isTv = useTvMode();
  const router = useRouter();
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const shortSources = useMemo(
    () =>
      selectedKeys
        .map((k) => resolveSource({ customAPIs, envSources }, k))
        .filter((s): s is SourceConfig => Boolean(s)),
    [customAPIs, envSources, selectedKeys]
  );

  const [category, setCategory] = useState<FilterTab>('tv');
  const [sort, setSort] = useState<FilterSort>('T');
  const [genre, setGenre] = useState('');
  const [country, setCountry] = useState('');
  const [year, setYear] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const yearRange = yearOptionToRange(year);
  const shortSourcesKey = category === 'short' ? shortSources.map((s) => s.key).join(',') : '';

  const query = useInfiniteQuery({
    queryKey: ['filter-page', category, sort, genre, country, yearRange, shortSourcesKey, yellowFilter],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      if (category === 'short') {
        const page = Math.floor(pageParam / RECOMMEND_PAGE_SIZE) + 1;
        return api.shortDrama(shortSources, genre || '热门', page, yellowFilter, signal);
      }
      const mediaType: 'movie' | 'tv' = category === 'movie' ? 'movie' : 'tv';
      const baseTag =
        category === 'variety'
          ? '综艺'
          : category === 'anime'
            ? '动画'
            : category === 'documentary'
              ? '纪录片'
              : '热门';
      return api.douban(mediaType, baseTag, pageParam, RECOMMEND_PAGE_SIZE, signal, {
        country,
        yearRange,
        genre,
        sort,
      });
    },
    getNextPageParam: (last, pages, offset) => nextRecommendationOffset(last, pages, offset),
    retry: false,
  });

  const items = useMemo(() => mergeRecommendationPages(query.data?.pages ?? []), [query.data]);
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
    }, { rootMargin: '600px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);

  return (
    <div className="min-h-screen bg-transparent text-content flex flex-col dark:bg-none dark:bg-[#0b101a]">
      {/* 顶部栏：返回 + 筛选标题 + 搜索入口 */}
      <header className="sticky top-0 z-40 bg-white/70 backdrop-blur-xl dark:bg-[#0b101a]/80 border-b border-line/60">
        <div className="max-w-6xl mx-auto h-[52px] sm:h-14 px-3 sm:px-4 flex items-center justify-between">
          <button
            type="button"
            aria-label="返回"
            className="p-2 -ml-2 rounded-full text-content hover:bg-hover transition-colors"
            onClick={() => {
              if (window.history.length > 1) router.back();
              else router.push('/');
            }}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-base font-semibold text-content">筛选</h1>
          <button
            type="button"
            aria-label="搜索"
            className="p-2 -mr-2 rounded-full text-content hover:bg-hover transition-colors"
            onClick={() => router.push('/search')}
          >
            <Icon name="search" className="w-5 h-5" />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 py-3">
        {/* 多行横向筛选胶囊栏 */}
        <section className="space-y-2.5 mb-3">
          {/* 第一行：分类始终展示 */}
          <FilterRow
            items={CATEGORY_TABS}
            value={category}
            onChange={(v) => setCategory(v as FilterTab)}
          />

          {!collapsed && (
            <>
              {category !== 'short' && (
                <FilterRow
                  items={SORT_ITEMS}
                  value={sort}
                  onChange={(v) => setSort(v as FilterSort)}
                />
              )}
              <FilterRow
                items={GENRE_ITEMS.map((g) => ({ id: g.id, label: g.id === '' ? '类型' : g.label }))}
                value={genre}
                onChange={setGenre}
              />
              {category !== 'short' && (
                <>
                  <FilterRow
                    items={COUNTRY_ITEMS}
                    value={country}
                    onChange={setCountry}
                  />
                  <FilterRow
                    items={YEAR_ITEMS}
                    value={year}
                    onChange={setYear}
                  />
                </>
              )}
            </>
          )}

          <div className="flex justify-center pt-0.5">
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs text-muted hover:text-content transition-colors"
            >
              <span>{collapsed ? '展开筛选' : '收起'}</span>
              <svg
                className={cn('w-3.5 h-3.5 transition-transform', !collapsed && 'rotate-180')}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          </div>
        </section>

        {/* 筛选结果网格：手机端 3 列，对齐参考图 */}
        {query.isError && items.length === 0 ? (
          <div className="text-center text-sm text-faint py-12">
            <p>加载失败</p>
            <button className="btn-ghost btn-sm mt-2" onClick={() => void query.refetch()}>重试</button>
          </div>
        ) : query.isLoading ? (
          <div className={cn('grid gap-2.5 sm:gap-3', isTv ? 'grid-cols-[repeat(auto-fill,minmax(130px,1fr))]' : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8')}>
            {Array.from({ length: 18 }).map((_, i) => (
              <div key={i}>
                <div className="aspect-[2/3] rounded-lg bg-chip animate-pulse" />
                <div className="h-3 mt-2 rounded bg-chip animate-pulse" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="text-center text-sm text-faint py-12">暂无符合条件的影片，请调整筛选条件</p>
        ) : (
          <div className={cn('grid gap-2.5 sm:gap-3', isTv ? 'grid-cols-[repeat(auto-fill,minmax(130px,1fr))]' : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8')}>
            {items.map((item) => (
              <DoubanCard
                key={item.id}
                item={item}
                onClick={() => router.push(`/search?s=${encodeURIComponent(item.title)}`)}
              />
            ))}
          </div>
        )}

        {items.length > 0 && (
          <div ref={loadMoreRef} className="flex justify-center text-sm text-muted py-6">
            {query.isFetchingNextPage ? (
              <ColorfulLoader size="md" label="正在加载更多..." />
            ) : query.hasNextPage ? (
              <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
                加载更多
              </button>
            ) : (
              <p role="status">已显示全部 {items.length} 部影片</p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function FilterRow({
  items,
  value,
  onChange,
}: {
  items: { id: string; label: string }[];
  value: string;
  onChange: (val: string) => void;
}) {
  const isTv = useTvMode();
  return (
    <div className={cn('flex items-center gap-1.5', isTv ? 'flex-wrap' : 'overflow-x-auto no-scrollbar sm:flex-wrap')}>
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id || item.label}
            type="button"
            onClick={() => onChange(item.id)}
            className={cn(
              'shrink-0 px-3 py-1 rounded-full text-xs sm:text-sm transition-colors',
              active
                ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] text-white font-semibold'
                : 'text-content/80 hover:text-content hover:bg-hover'
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
