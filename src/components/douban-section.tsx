'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore, resolveSource } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { DoubanItem, SourceConfig } from '@/lib/types';
import {
  MOVIE_TAGS,
  TV_TAGS,
  SHORT_TAGS,
  ANIME_TAGS,
  VARIETY_TAGS,
  normalizeDoubanCategories,
  type DoubanCategory,
} from '@/lib/douban-categories';
import { mergeRecommendationPages, nextRecommendationOffset, RECOMMEND_PAGE_SIZE } from '@/lib/recommendation-pages';
import { DoubanCard } from './video-card';
import { SmartImage } from './smart-image';
import { useTvMode } from '@/lib/tv-mode';
import { yearOptionToRange, type HomeFilters } from '@/lib/home-filters';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const TYPE_LABELS: Record<'movie' | 'tv' | 'short' | 'anime' | 'variety', string> = {
  movie: '电影',
  tv: '剧集',
  short: '短剧',
  anime: '动漫',
  variety: '综艺',
};

/** 首页推荐区：数据源由设置决定（豆瓣热门 / Bangumi 新番放送 / 影视热榜），二选一展示 */
export function RecommendSection({ onPick, filters }: { onPick: (title: string) => void; filters?: HomeFilters }) {
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const recommendSource = useAppStore((s) => s.recommendSource);

  if (!doubanEnabled) return null;
  if (recommendSource === 'bangumi') return <BangumiView onPick={onPick} />;
  if (recommendSource === 'hot-list') return <HotListView onPick={onPick} />;
  return <DoubanView onPick={onPick} filters={filters} />;
}

/**
 * 豆瓣推荐：
 * 1. 一级分类（电影 / 剧集 / 短剧 / 动漫 / 综艺）吸顶在 title 栏下方；
 * 2. 一级分类下方展示当前分类的热播剧轮播图，点击立即前往；
 * 3. 轮播图下方为当前分类的二级分类（向上滑动时吸顶在一级分类下方）。
 */
function DoubanView({ onPick, filters }: { onPick: (title: string) => void; filters?: HomeFilters }) {
  const isTv = useTvMode();
  const rawCategories = useAppStore((s) => s.doubanCategories);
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

  // 编辑中的空名称/空标签条目不会进入首页；填完即自动生效
  const categories = useMemo(() => normalizeDoubanCategories(rawCategories), [rawCategories]);
  const custom = categories.length > 0;
  const first = categories[0];
  const [activeId, setActiveId] = useState<string | null>(first?.id ?? null);
  const [type, setType] = useState<'movie' | 'tv' | 'short' | 'anime' | 'variety'>(first?.type ?? 'movie');
  const [tag, setTag] = useState(first?.tag ?? '热门');
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!custom && filters?.category && filters.category !== type) {
      setType(filters.category);
      setTag('热门');
    }
  }, [custom, filters?.category, type]);

  // 设置里增删/重排栏目后，保证当前选中项仍然有效（失效则回到第一个）
  useEffect(() => {
    if (!custom) {
      if (activeId !== null) setActiveId(null);
      return;
    }
    if (!categories.some((c) => c.id === activeId)) {
      const next = categories[0];
      setActiveId(next.id);
      setType(next.type);
      setTag(next.tag);
    }
  }, [custom, categories, activeId]);

  const filterCountry = filters?.country || '';
  const filterYearRange = yearOptionToRange(filters?.year || '');
  const filterGenre = filters?.genre || '';
  const filterSort = filters?.sort || 'T';
  const hasDoubanFilters = Boolean(filterCountry || filterYearRange || filterGenre || filterSort !== 'T');

  const shortSourcesKey = type === 'short' ? shortSources.map((s) => s.key).join(',') : '';

  // 当前分类热播剧轮播图数据（独立缓存，切换二级分类时不丢失）
  const carouselQuery = useQuery({
    queryKey: ['douban-carousel', type, shortSourcesKey, yellowFilter],
    queryFn: ({ signal }) => {
      if (type === 'short') return api.shortDrama(shortSources, '热门', 1, yellowFilter, signal);
      if (type === 'anime') return api.douban('tv', '日本动画', 0, 8, signal);
      if (type === 'variety') return api.douban('tv', '综艺', 0, 8, signal);
      return api.douban(type, '热门', 0, 8, signal);
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  const query = useInfiniteQuery({
    queryKey: [
      'douban-scroll',
      type,
      tag,
      RECOMMEND_PAGE_SIZE,
      shortSourcesKey,
      filterCountry,
      filterYearRange,
      filterGenre,
      filterSort,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => {
      const doubanFilters = hasDoubanFilters
        ? { country: filterCountry, yearRange: filterYearRange, genre: filterGenre, sort: filterSort }
        : undefined;
      if (type === 'short' && !hasDoubanFilters) {
        const page = Math.floor(pageParam / RECOMMEND_PAGE_SIZE) + 1;
        return api.shortDrama(shortSources, tag, page, yellowFilter, signal);
      }
      if (type === 'anime') {
        if (tag === '动画电影') return api.douban('movie', '动画', pageParam, RECOMMEND_PAGE_SIZE, signal, doubanFilters);
        const doubanTag = tag === '热门' ? '日本动画' : tag;
        return api.douban('tv', doubanTag, pageParam, RECOMMEND_PAGE_SIZE, signal, doubanFilters);
      }
      if (type === 'variety') {
        const doubanTag = tag === '热门' ? '综艺' : tag;
        return api.douban('tv', doubanTag, pageParam, RECOMMEND_PAGE_SIZE, signal, doubanFilters);
      }
      return api.douban(type === 'short' ? 'tv' : type, tag, pageParam, RECOMMEND_PAGE_SIZE, signal, doubanFilters);
    },
    getNextPageParam: (last, pages, offset) => nextRecommendationOffset(last, pages, offset),
    retry: false,
  });

  const tags =
    type === 'movie'
      ? MOVIE_TAGS
      : type === 'tv'
        ? TV_TAGS
        : type === 'short'
          ? SHORT_TAGS
          : type === 'anime'
            ? ANIME_TAGS
            : VARIETY_TAGS;
  const items = useMemo(() => mergeRecommendationPages(query.data?.pages ?? []), [query.data]);
  const carouselItems = useMemo(() => (carouselQuery.data?.items ?? []).slice(0, 8), [carouselQuery.data]);
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
    }, { rootMargin: '600px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, type, tag]);

  const switchType = (t: 'movie' | 'tv' | 'short' | 'anime' | 'variety') => {
    if (t === type) return;
    setType(t);
    setTag('热门');
  };

  const selectCategory = (c: DoubanCategory) => {
    if (c.id === activeId) return;
    setActiveId(c.id);
    setType(c.type);
    setTag(c.tag);
  };

  return (
    <section aria-label="影视推荐">
      {/* 1. 一级分类：吸顶在 title 栏下方 */}
      {!custom && (
        <div
          className={cn(
            'sticky z-30 bg-page/95 backdrop-blur border-b border-line/70',
            isTv ? 'top-16 -mx-8 px-8 py-2 mb-3' : 'top-12 sm:top-14 -mx-3 px-3 sm:-mx-4 sm:px-4 mb-3'
          )}
        >
          <div className={cn(isTv ? 'flex flex-wrap gap-2' : 'grid grid-cols-5 sm:inline-flex sm:gap-1')}>
            <TypeButton active={type === 'movie'} isTv={isTv} onClick={() => switchType('movie')}>
              电影
            </TypeButton>
            <TypeButton active={type === 'tv'} isTv={isTv} onClick={() => switchType('tv')}>
              剧集
            </TypeButton>
            <TypeButton active={type === 'short'} isTv={isTv} onClick={() => switchType('short')}>
              短剧
            </TypeButton>
            <TypeButton active={type === 'anime'} isTv={isTv} onClick={() => switchType('anime')}>
              动漫
            </TypeButton>
            <TypeButton active={type === 'variety'} isTv={isTv} onClick={() => switchType('variety')}>
              综艺
            </TypeButton>
          </div>
        </div>
      )}

      {/* 2. 当前分类热播剧轮播图：点击立即前往 */}
      <CategoryCarousel
        items={carouselItems}
        loading={carouselQuery.isLoading}
        categoryLabel={TYPE_LABELS[type]}
        isTv={isTv}
        onPick={onPick}
      />

      {/* 3. 二级分类：位于轮播图下方，向上滑动时吸顶在一级分类下方 */}
      <div
        className={cn(
          'sticky z-20 bg-page/95 backdrop-blur py-2 mb-3 border-b border-line/40',
          custom
            ? isTv
              ? 'top-16 -mx-8 px-8'
              : 'top-12 sm:top-14 -mx-3 px-3 sm:-mx-4 sm:px-4'
            : isTv
              ? 'top-[7.5rem] -mx-8 px-8'
              : 'top-[5.25rem] sm:top-[5.75rem] -mx-3 px-3 sm:-mx-4 sm:px-4'
        )}
      >
        {custom ? (
          <div className={cn('flex items-center gap-2', isTv ? 'flex-wrap' : 'overflow-x-auto no-scrollbar sm:flex-wrap')}>
            {categories.map((c) => (
              <button
                key={c.id}
                className={cn(
                  'shrink-0 rounded-full font-medium transition-colors',
                  isTv ? 'px-4 py-2 text-sm' : 'px-3 py-1.5 text-xs',
                  c.id === activeId ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
                )}
                onClick={() => selectCategory(c)}
              >
                {c.name}
              </button>
            ))}
          </div>
        ) : (
          <div className={cn('flex items-center gap-2', isTv ? 'flex-wrap' : 'overflow-x-auto no-scrollbar sm:flex-wrap')}>
            {tags.map((t) => (
              <button
                key={t}
                className={cn(
                  'shrink-0 rounded-full font-medium transition-colors',
                  isTv ? 'px-4 py-2 text-sm' : 'px-3 py-1.5 text-xs',
                  t === tag ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
                )}
                onClick={() => setTag(t)}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </div>

      {query.isError && items.length === 0 ? (
        <div className="text-center text-sm text-faint py-8">
          <p>推荐内容加载失败</p>
          <button className="btn-ghost btn-sm mt-2" onClick={() => void query.refetch()}>重试</button>
        </div>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : items.length === 0 ? (
        <p className="text-center text-sm text-faint py-8">该分类暂无推荐内容</p>
      ) : (
        <div
          data-recommendation-grid
          className={cn(
            'grid',
            isTv ? 'grid-cols-5 lg:grid-cols-6 gap-4' : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-4 sm:gap-3'
          )}
        >
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
      {items.length > 0 && (
        <div ref={loadMoreRef} data-recommendation-more className="text-center text-sm text-muted py-6">
          {query.isFetchingNextPage ? (
            <p role="status">正在加载更多推荐...</p>
          ) : query.isFetchNextPageError ? (
            <div role="status">
              <p>加载更多失败，已加载内容仍可浏览</p>
              <button className="btn-ghost btn-sm mt-2" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>重试加载更多</button>
            </div>
          ) : query.hasNextPage ? (
            <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>加载更多</button>
          ) : (
            <p role="status">已显示全部 {items.length} 部推荐</p>
          )}
        </div>
      )}
    </section>
  );
}

/** 当前分类热播剧轮播图：自动轮播、左右切换、滑动切换，点击立即前往 */
function CategoryCarousel({
  items,
  loading,
  categoryLabel,
  isTv,
  onPick,
}: {
  items: DoubanItem[];
  loading: boolean;
  categoryLabel: string;
  isTv?: boolean;
  onPick: (title: string) => void;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setIndex(0);
  }, [categoryLabel, items.length]);

  useEffect(() => {
    if (paused || items.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % items.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [paused, items.length]);

  if (loading && items.length === 0) {
    return (
      <div className="mb-3 rounded-2xl bg-chip animate-pulse h-36 sm:h-48 w-full" />
    );
  }
  if (items.length === 0) return null;

  const safeIdx = index % items.length;
  const active = items[safeIdx];

  const prev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIndex((i) => (i - 1 + items.length) % items.length);
  };
  const next = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIndex((i) => (i + 1) % items.length);
  };

  return (
    <div
      className={cn(
        'relative mb-3 rounded-2xl overflow-hidden border border-line/60 bg-surface-raised select-none cursor-pointer group',
        isTv ? 'h-56' : 'h-36 sm:h-48'
      )}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => {
        setPaused(true);
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        setPaused(false);
        const start = touchStartX.current;
        const end = e.changedTouches[0]?.clientX;
        touchStartX.current = null;
        if (start != null && end != null && Math.abs(end - start) > 36) {
          if (end < start) setIndex((i) => (i + 1) % items.length);
          else setIndex((i) => (i - 1 + items.length) % items.length);
        }
      }}
      onClick={() => onPick(active.title)}
      role="region"
      aria-label={`${categoryLabel}热播推荐轮播`}
    >
      {/* 模糊背景图 */}
      {active.cover && (
        <SmartImage
          key={active.id}
          url={active.cover}
          mode={imageProxyMode}
          customProxy={customImageProxy}
          alt=""
          className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-45 transition-opacity duration-500"
        />
      )}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/30"
      />

      {/* 主体内容：海报 + 标题 + 评分 + 立即前往 */}
      <div className="relative z-10 h-full flex items-center gap-3.5 sm:gap-5 px-4 sm:px-6 py-3">
        {active.cover && (
          <div className="h-full aspect-[2/3] rounded-xl overflow-hidden bg-chip shadow-xl shrink-0 border border-white/10">
            <SmartImage
              key={`poster-${active.id}`}
              url={active.cover}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt={active.title}
              className="w-full h-full object-cover"
              loading="eager"
            />
          </div>
        )}
        <div className="min-w-0 flex-1 flex flex-col justify-center gap-1.5 sm:gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-accent/90 text-on-accent text-[10px] sm:text-xs font-semibold">
              热播{categoryLabel}
            </span>
            {active.rating && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-black/50 text-amber-300 text-[10px] sm:text-xs font-medium">
                ★ {active.rating}
              </span>
            )}
          </div>
          <h3 className="text-base sm:text-xl font-bold text-white line-clamp-2 leading-snug">
            {active.title}
          </h3>
          <div>
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-medium backdrop-blur transition-colors">
              立即前往
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </span>
          </div>
        </div>
      </div>

      {/* 左右切换箭头（桌面/TV 悬停显示） */}
      {items.length > 1 && (
        <>
          <button
            type="button"
            onClick={prev}
            aria-label="上一张"
            className="hidden sm:flex items-center justify-center absolute left-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/45 text-white/90 hover:bg-black/75 opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="下一张"
            className="hidden sm:flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/45 text-white/90 hover:bg-black/75 opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
          <div
            className="absolute bottom-2 right-3 sm:right-5 z-20 flex items-center gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                aria-label={`切换到第 ${i + 1} 张：${it.title}`}
                onClick={() => setIndex(i)}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  i === safeIdx ? 'w-4 bg-accent' : 'w-1.5 bg-white/40 hover:bg-white/70'
                )}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Bangumi 每日放送：星期筛选，一次拉全量无分页 */
function BangumiView({ onPick }: { onPick: (title: string) => void }) {
  const [weekday, setWeekday] = useState<number | 'all'>('all');

  const query = useQuery({
    queryKey: ['bangumi-calendar'],
    queryFn: ({ signal }) => api.bangumiCalendar(signal),
  });

  let items: DoubanItem[] = [];
  if (query.data) {
    items = weekday === 'all'
      ? query.data.days.flatMap((d) => d.items)
      : (query.data.days.find((d) => d.weekday === weekday)?.items ?? []);
  }

  return (
    <section aria-label="新番放送推荐">
      <div className="sticky top-12 sm:top-14 z-30 bg-page/95 backdrop-blur -mx-3 px-3 sm:-mx-4 sm:px-4 py-2 mb-3 border-b border-line/40 flex flex-wrap gap-1.5">
        <ChipButton active={weekday === 'all'} onClick={() => setWeekday('all')}>
          全部
        </ChipButton>
        {WEEKDAYS.map((name, i) => (
          <ChipButton key={name} active={weekday === i + 1} onClick={() => setWeekday(i + 1)}>
            {name}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败，可稍后重试或在设置中关闭</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </section>
  );
}

const HOT_LISTS = [
  { id: 'douban_movie_weekly', label: '电影周榜' },
  { id: 'douban_tv_chinese', label: '国产剧周榜' },
  { id: 'douban_tv_global', label: '海外剧周榜' },
  { id: 'douban_show_chinese', label: '国内综艺' },
  { id: 'douban_show_global', label: '海外综艺' },
  { id: 'baidu_teleplay', label: '百度热播剧' },
];

/** 影视热榜（60s API）：豆瓣五个周榜 + 百度热播剧，chips 切换 */
function HotListView({ onPick }: { onPick: (title: string) => void }) {
  const [listId, setListId] = useState(HOT_LISTS[0].id);

  const query = useQuery({
    queryKey: ['hot-list', listId],
    queryFn: ({ signal }) => api.hotList(listId, signal),
  });

  const items = query.data?.items ?? [];

  return (
    <section aria-label="影视榜单推荐">
      <div className="sticky top-12 sm:top-14 z-30 bg-page/95 backdrop-blur -mx-3 px-3 sm:-mx-4 sm:px-4 py-2 mb-3 border-b border-line/40 flex flex-wrap gap-1.5">
        {HOT_LISTS.map((l) => (
          <ChipButton key={l.id} active={listId === l.id} onClick={() => setListId(l.id)}>
            {l.label}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败，可稍后重试或在设置中关闭</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </section>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
      {Array.from({ length: 16 }).map((_, i) => (
        <div key={i}>
          <div className="aspect-[2/3] rounded-lg bg-chip animate-pulse" />
          <div className="h-3 mt-2 rounded bg-chip animate-pulse" />
        </div>
      ))}
    </div>
  );
}

function ChipButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className={cn(
        'px-2.5 py-1 rounded-full text-xs transition-colors',
        active ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function TypeButton({
  active,
  isTv,
  onClick,
  children,
}: {
  active: boolean;
  isTv?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  if (isTv) {
    return (
      <button
        className={cn(
          'px-5 py-2 rounded-xl text-base font-semibold transition-colors',
          active ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
        )}
        onClick={onClick}
        aria-pressed={active}
      >
        {children}
      </button>
    );
  }
  return (
    <button
      className={cn(
        'relative py-2 sm:px-4 text-sm font-medium transition-colors text-center',
        active ? 'text-accent' : 'text-muted hover:text-content'
      )}
      onClick={onClick}
      aria-pressed={active}
    >
      {children}
      {active && <span className="absolute inset-x-3 sm:inset-x-2 bottom-0 h-0.5 rounded-full bg-accent" />}
    </button>
  );
}
