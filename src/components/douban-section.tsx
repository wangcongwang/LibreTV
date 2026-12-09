'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore, resolveSource } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { DoubanItem, SourceConfig } from '@/lib/types';
import {
  HOME_TAGS,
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
import { ColorfulLoader } from './states';
import { useTvMode } from '@/lib/tv-mode';
import { yearOptionToRange, type HomeFilters } from '@/lib/home-filters';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const TYPE_LABELS: Record<'home' | 'movie' | 'tv' | 'short' | 'anime' | 'variety', string> = {
  home: '综合热播',
  movie: '电影',
  tv: '剧集',
  short: '短剧',
  anime: '动漫',
  variety: '综艺',
};

function interleaveDoubanItems(a: DoubanItem[], b: DoubanItem[], limit?: number): DoubanItem[] {
  const seen = new Set<string>();
  const out: DoubanItem[] = [];
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    for (const src of [a, b]) {
      const item = src[i];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
      if (limit && out.length >= limit) return out;
    }
  }
  return out;
}

function shuffleDoubanItems(list: DoubanItem[]): DoubanItem[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 首页推荐区：数据源由设置决定（豆瓣热门 / Bangumi 新番放送 / 影视热榜），二选一展示 */
export function RecommendSection({
  onPick,
  filters,
  onActiveCoverChange,
  scrolled = false,
}: {
  onPick: (title: string) => void;
  filters?: HomeFilters;
  onActiveCoverChange?: (coverUrl: string | null) => void;
  scrolled?: boolean;
}) {
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const recommendSource = useAppStore((s) => s.recommendSource);

  if (!doubanEnabled) return null;
  if (recommendSource === 'bangumi') return <BangumiView onPick={onPick} />;
  if (recommendSource === 'hot-list') return <HotListView onPick={onPick} />;
  return <DoubanView onPick={onPick} filters={filters} onActiveCoverChange={onActiveCoverChange} scrolled={scrolled} />;
}

/**
 * 豆瓣推荐：
 * 1. 一级分类（首页 / 电影 / 剧集 / 短剧 / 动漫 / 综艺）吸顶在 title 栏下方；
 * 2. 一级分类下方展示当前分类的热播剧轮播图；
 * 3. 轮播图下方为当前分类的二级分类（无背景，随页面一起滚动）。
 */
function DoubanView({
  onPick,
  filters,
  onActiveCoverChange,
  scrolled = false,
}: {
  onPick: (title: string) => void;
  filters?: HomeFilters;
  onActiveCoverChange?: (coverUrl: string | null) => void;
  scrolled?: boolean;
}) {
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
  const [type, setType] = useState<'home' | 'movie' | 'tv' | 'short' | 'anime' | 'variety'>(first?.type ?? 'home');
  const [tag, setTag] = useState(first?.tag ?? '热门');
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const pullStartY = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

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

  // 近一年：2025,2026；动漫与综艺不区分国家（按热度随机轮播、按热度排序列表）；
  // 其余分类「热门」默认中国大陆/中国香港/中国台湾，非「热门」不区分国家；筛选面板可显式覆盖
  const isGlobalCategory = type === 'anime' || type === 'variety';
  const filterYearRange = yearOptionToRange(filters?.year || '') || '2025,2026';
  const filterGenre = filters?.genre || '';
  const filterSort = filters?.sort || 'T';
  const carouselCountry = filters?.country || (isGlobalCategory ? '' : 'CN_HK_TW');
  const listCountry = filters?.country || (!isGlobalCategory && tag === '热门' ? 'CN_HK_TW' : '');
  const hasExplicitFilter = Boolean(filters?.country || filters?.year || filters?.genre || (filters?.sort && filters.sort !== 'T'));

  const shortSourcesKey = type === 'short' ? shortSources.map((s) => s.key).join(',') : '';

  // 当前分类热播轮播图数据（近一年两岸三地热门，拉取更大池并随机打乱，避免与下方推荐列表顺序重复）
  const carouselQuery = useQuery({
    queryKey: ['douban-carousel', type, shortSourcesKey, yellowFilter, carouselCountry, filterYearRange, filterGenre, filterSort],
    queryFn: async ({ signal }) => {
      const doubanFilters = { country: carouselCountry, yearRange: filterYearRange, genre: filterGenre, sort: filterSort };
      let pool: DoubanItem[] = [];
      if (type === 'home') {
        // 首页轮播：只要近三个月上映的中国电影/电视剧，按热度（豆瓣评分人数排序的「热门」榜）
        // 取前 10。上游没有精确上映日期字段，用「今年 + 中国大陆/香港/台湾 + 热门榜」锁定新片，
        // 再按评分从高到低排序，避免混进经典老片。
        const now = new Date();
        // 注意：豆瓣的 yearRange 必须写成区间（"2025,2026"）才生效，单个年份会被忽略并退回全量老片
        const recentFilters = {
          country: 'CN_HK_TW',
          yearRange: `${now.getFullYear() - 1},${now.getFullYear()}`,
          genre: '',
          sort: 'T',
        };
        // 用「华语」「国产剧」两个标签把非中国地区作品挡在外面（「热门」标签会混进海外片）
        const [movies, tvs] = await Promise.all([
          api.douban('movie', '华语', 0, 30, signal, recentFilters),
          api.douban('tv', '国产剧', 0, 30, signal, recentFilters),
        ]);
        const merged = interleaveDoubanItems(movies.items, tvs.items);
        // 豆瓣的 yearRange 对老片并不严格，subject id 是自增的：
        // 3600 万以上基本是近两年新建条目，用它把《武林外传》这类经典老剧挡掉。
        const fresh = merged.filter((item) => Number(item.id) >= 36_000_000);
        const pool2 = fresh.length >= 6 ? fresh : merged;
        const rated = pool2
          .filter((item) => Number(item.rating) > 0)
          .sort((a, b) => Number(b.rating) - Number(a.rating));
        return { items: (rated.length ? rated : pool2).slice(0, 10) };
      }
      if (type === 'short' && !hasExplicitFilter) {
        const res = await api.shortDrama(shortSources, '热门', 1, yellowFilter, signal);
        pool = res.items;
      } else if (type === 'anime') {
        const res = await api.douban('tv', '动画', 0, 16, signal, doubanFilters);
        pool = res.items;
      } else if (type === 'variety') {
        const res = await api.douban('tv', '综艺', 0, 16, signal, doubanFilters);
        pool = res.items;
      } else {
        const res = await api.douban(type === 'short' ? 'tv' : type, '热门', 0, 16, signal, doubanFilters);
        pool = res.items;
      }
      return { items: shuffleDoubanItems(pool).slice(0, 8) };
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
      listCountry,
      filterYearRange,
      filterGenre,
      filterSort,
    ],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const doubanFilters = { country: listCountry, yearRange: filterYearRange, genre: filterGenre, sort: filterSort };
      if (type === 'home') {
        const subSize = Math.ceil(RECOMMEND_PAGE_SIZE / 2);
        const subStart = Math.floor(pageParam / 2);
        const [movies, tvs] = await Promise.all([
          api.douban('movie', tag, subStart, subSize, signal, doubanFilters),
          api.douban('tv', tag, subStart, subSize, signal, doubanFilters),
        ]);
        return { items: interleaveDoubanItems(movies.items, tvs.items, RECOMMEND_PAGE_SIZE) };
      }
      if (type === 'short' && !hasExplicitFilter) {
        const page = Math.floor(pageParam / RECOMMEND_PAGE_SIZE) + 1;
        return api.shortDrama(shortSources, tag, page, yellowFilter, signal);
      }
      if (type === 'anime') {
        if (tag === '动画电影') return api.douban('movie', '动画', pageParam, RECOMMEND_PAGE_SIZE, signal, doubanFilters);
        const doubanTag = tag === '热门' ? '动画' : tag;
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
    type === 'home'
      ? HOME_TAGS
      : type === 'movie'
        ? MOVIE_TAGS
        : type === 'tv'
          ? TV_TAGS
          : type === 'short'
            ? SHORT_TAGS
            : type === 'anime'
              ? ANIME_TAGS
              : VARIETY_TAGS;
  const items = useMemo(() => mergeRecommendationPages(query.data?.pages ?? []), [query.data]);
  const carouselItems = useMemo(() => (carouselQuery.data?.items ?? []).slice(0, 10), [carouselQuery.data]);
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

  const switchType = (t: 'home' | 'movie' | 'tv' | 'short' | 'anime' | 'variety') => {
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

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 0 && !refreshing) {
      pullStartY.current = e.touches[0]?.clientY ?? null;
    } else {
      pullStartY.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (pullStartY.current == null || refreshing) return;
    const dy = (e.touches[0]?.clientY ?? 0) - pullStartY.current;
    if (dy > 0 && window.scrollY <= 0) {
      setPullDistance(Math.min(84, dy * 0.45));
    } else if (pullDistance > 0) {
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (pullStartY.current == null) return;
    pullStartY.current = null;
    if (pullDistance >= 52 && !refreshing) {
      setRefreshing(true);
      setPullDistance(56);
      try {
        await Promise.all([carouselQuery.refetch(), query.refetch()]);
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  };

  return (
    <section
      aria-label="影视推荐"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
    >
      {(pullDistance > 8 || refreshing) && (
        <div
          className="flex items-center justify-center overflow-hidden transition-all duration-150"
          style={{ height: `${refreshing ? 52 : pullDistance}px` }}
        >
          <ColorfulLoader
            size="sm"
            label={refreshing ? '正在刷新推荐...' : pullDistance >= 52 ? '松手刷新' : '下拉刷新'}
          />
        </div>
      )}
      {/* 1. 一级分类：轮播图滑到分类栏底部后，出现与 title 相同的背景并无缝融合（top 留 1px 叠合消除高分屏缝隙） */}
      {!custom && (
        <div
          className={cn(
            'sticky z-30 transition-colors duration-200',
            scrolled ? 'bg-white/95 dark:bg-[#0d1526]/95 backdrop-blur-md' : 'bg-transparent',
            isTv
              ? 'top-[63px] -mx-8 px-8 py-2 mb-3'
              : 'top-[47px] sm:top-[55px] pt-[1px] -mx-3 px-3 sm:-mx-4 sm:px-4 pb-2 mb-2.5'
          )}
        >
          <div className={cn(isTv ? 'flex flex-wrap gap-2 items-baseline' : 'grid grid-cols-6 items-baseline sm:inline-flex sm:gap-2')}>
            <TypeButton active={type === 'home'} isTv={isTv} onClick={() => switchType('home')}>
              首页
            </TypeButton>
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

      {/* 2. 当前分类热播剧轮播图 */}
      <CategoryCarousel
        items={carouselItems}
        loading={carouselQuery.isLoading}
        categoryLabel={TYPE_LABELS[type]}
        isTv={isTv}
        onPick={onPick}
        onActiveCoverChange={onActiveCoverChange}
      />

      {/* 3. 二级分类：首页、动漫、综艺不展示二级分类；其余分类无背景色，随页面一起滚动 */}
      {(custom || (type !== 'home' && type !== 'anime' && type !== 'variety')) && (
        <div className="py-1.5 mb-3">
          {custom ? (
            <div className={cn('flex items-center gap-2', isTv ? 'flex-wrap' : 'overflow-x-auto no-scrollbar sm:flex-wrap')}>
              {categories.map((c) => (
                <button
                  key={c.id}
                  className={cn(
                    'shrink-0 rounded-full font-medium transition-colors',
                    isTv ? 'px-4 py-2 text-sm' : 'px-3 py-1.5 text-xs',
                    c.id === activeId ? 'bg-accent text-on-accent' : 'text-muted hover:text-content'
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
                    t === tag ? 'bg-accent text-on-accent' : 'text-muted hover:text-content'
                  )}
                  onClick={() => setTag(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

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
        <div ref={loadMoreRef} data-recommendation-more className="flex justify-center text-sm text-muted py-6">
          {query.isFetchingNextPage ? (
            <ColorfulLoader size="md" label="正在加载更多推荐..." />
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

/** 将豆瓣缩略封面升级为高清大图，避免横幅轮播放大发糊 */
function toHighResCover(url?: string): string | undefined {
  if (!url) return url;
  return url.replace(
    /\/view\/photo\/(?:s_ratio_poster|m_ratio_poster|s|m)\/public\//i,
    '/view/photo/l/public/'
  );
}

/** 当前分类热播剧轮播图：圆角矩形、2:1 宽高比（高度为宽度的一半）、高清满幅裁切 */
function CategoryCarousel({
  items,
  loading,
  categoryLabel,
  onPick,
  onActiveCoverChange,
}: {
  items: DoubanItem[];
  loading: boolean;
  categoryLabel: string;
  isTv?: boolean;
  onPick: (title: string) => void;
  onActiveCoverChange?: (coverUrl: string | null) => void;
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

  const safeIdx = items.length > 0 ? index % items.length : 0;
  const active = items[safeIdx];
  const highResCover = active ? toHighResCover(active.cover) : undefined;

  useEffect(() => {
    onActiveCoverChange?.(highResCover ?? null);
  }, [highResCover, onActiveCoverChange]);

  if (loading && items.length === 0) {
    return <div className="mb-3 w-full aspect-[2/1] rounded-2xl bg-black/15 animate-pulse" />;
  }
  if (items.length === 0 || !active) return null;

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
      className="relative mb-3 w-full aspect-[2/1] rounded-2xl overflow-hidden border border-white/20 bg-slate-950 select-none cursor-pointer group shadow-lg"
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
      {/* 高清主海报：完整填满圆角矩形，偏中上部裁切保留人物与主视觉 */}
      {highResCover && (
        <SmartImage
          key={`poster-${active.id}`}
          url={highResCover}
          mode={imageProxyMode}
          customProxy={customImageProxy}
          alt={active.title}
          className="absolute inset-0 w-full h-full object-cover object-[50%_22%] transition-transform duration-700 group-hover:scale-[1.03]"
          loading="eager"
        />
      )}
      {/* 预加载下一张，避免自动轮播切换瞬间露出黑色底 */}
      {items.length > 1 &&
        (() => {
          const nextItem = items[(safeIdx + 1) % items.length];
          const nextCover = nextItem ? toHighResCover(nextItem.cover) : undefined;
          if (!nextCover || nextCover === highResCover) return null;
          return (
            <SmartImage
              key={`preload-${nextItem.id}`}
              url={nextCover}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt=""
              className="absolute inset-0 w-full h-full object-cover object-[50%_22%] opacity-0 pointer-events-none"
              loading="eager"
            />
          );
        })()}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent"
      />

      {/* 底部信息叠加层：剧集名称 + 星级评分紧随其后（无蓝色标签与立即前往按钮） */}
      <div className="relative z-10 h-full flex flex-col justify-end p-4 sm:p-5 md:p-6">
        <div className="flex items-baseline gap-2.5 flex-wrap pr-12">
          <h3 className="text-xl sm:text-2xl md:text-3xl font-bold text-white line-clamp-1 leading-tight drop-shadow">
            {active.title}
          </h3>
          {active.rating && (
            <span className="shrink-0 inline-flex items-center gap-0.5 text-amber-300 text-sm sm:text-base font-semibold drop-shadow">
              ★ {active.rating}
            </span>
          )}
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
  return (
    <button
      className={cn(
        'transition-all duration-150 text-center bg-transparent border-0',
        isTv ? 'px-4 py-1.5' : 'py-1.5 sm:px-3',
        active
          ? isTv
            ? 'text-xl font-bold text-neutral-900 dark:text-white'
            : 'text-lg sm:text-xl font-bold text-neutral-900 dark:text-white'
          : isTv
            ? 'text-base font-medium text-neutral-900/60 hover:text-neutral-900 dark:text-white/70 dark:hover:text-white'
            : 'text-sm sm:text-base font-medium text-neutral-900/60 hover:text-neutral-900 dark:text-white/70 dark:hover:text-white'
      )}
      onClick={onClick}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
