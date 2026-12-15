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

  // 首页「动漫综艺」横版卡片：单独拉动画 + 综艺，按热度交替合并
  const animeQuery = useQuery({
    queryKey: ['home-anime-variety', filterYearRange],
    enabled: type === 'home',
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const base = { country: '', yearRange: filterYearRange, genre: '', sort: 'T' };
      const [anime, variety] = await Promise.all([
        api.douban('tv', '动画', 0, 12, signal, base),
        api.douban('tv', '综艺', 0, 12, signal, base),
      ]);
      return { items: interleaveDoubanItems(anime.items, variety.items, 20) };
    },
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

  // 首页与安卓一致：一次拉满 200 条（热门推荐 100 + 热播精选 100）
  useEffect(() => {
    if (type !== 'home') return;
    if ((query.data?.pages.length ?? 0) >= 4) return;
    if (!hasNextPage || isFetching || isFetchNextPageError) return;
    void fetchNextPage({ cancelRefetch: false });
  }, [type, query.data?.pages.length, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);

  useEffect(() => {
    const target = loadMoreRef.current;
    if (type === 'home' || !target || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
    }, { rootMargin: '600px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, type, tag]);

  const switchType = (t: 'home' | 'movie' | 'tv' | 'short' | 'anime' | 'variety') => {
    if (t !== type) {
      setType(t);
      setTag('热门');
    }
    // 切分类后回到顶部，避免停在上一分类的滚动位置看到空白
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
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
            scrolled ? 'bg-white dark:bg-[#0d1526]/90 dark:backdrop-blur-md' : 'bg-transparent',
            isTv
              ? 'top-[63px] -mx-8 px-8 py-2 mb-3'
              : 'top-[52px] sm:top-[55px] pt-[1px] -mx-3.5 px-3.5 sm:-mx-4 sm:px-4 py-1 mb-1'
          )}
        >
          <div className={cn(isTv ? 'flex flex-wrap gap-2 items-baseline' : 'flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden')}>
            <TypeButton active={type === 'home'} isTv={isTv} onClick={() => switchType('home')}>
              推荐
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
                    c.id === activeId
                      ? 'bg-[#8b6bff] text-white shadow-[0_4px_12px_rgba(139,107,255,0.32)]'
                      : 'bg-white/70 text-neutral-600 hover:text-neutral-900 dark:bg-white/10 dark:text-white/70'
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
                    t === tag
                      ? 'bg-[#8b6bff] text-white shadow-[0_4px_12px_rgba(139,107,255,0.32)]'
                      : 'bg-white/70 text-neutral-600 hover:text-neutral-900 dark:bg-white/10 dark:text-white/70'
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

      {type === 'home' && !custom ? (
        <HomeFeed
          items={items}
          animeItems={animeQuery.data?.items ?? []}
          loading={query.isLoading}
          onPick={onPick}
        />
      ) : (
        <>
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
                isTv ? 'grid-cols-5 lg:grid-cols-6 gap-4' : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-x-2.5 gap-y-3.5 sm:gap-3'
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
        </>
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

/** 当前分类热播剧轮播图：横向吸附滑动，右侧露出下一张的一角（对应设计稿的 peek 效果） */
function CategoryCarousel({
  items,
  loading,
  categoryLabel,
  onPick,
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
  const railRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const prevIndexRef = useRef(0);

  const step = () => {
    const rail = railRef.current;
    const first = rail?.children[0] as HTMLElement | undefined;
    const second = rail?.children[1] as HTMLElement | undefined;
    if (!first) return 0;
    // 用相邻两卡的偏移差算步长，宽度/间距变化时都不会漂移
    return second ? second.offsetLeft - first.offsetLeft : first.offsetWidth;
  };

  const scrollToIndex = (i: number, smooth = true) => {
    const rail = railRef.current;
    const s = step();
    if (!rail || !s) return;
    // 首尾各放一张克隆卡，真实第 0 张位于索引 1，保证左右都能露出相邻卡边缘
    const target = items.length > 1 ? i + 1 : i;
    if (!smooth) {
      // 初始定位时临时关闭 snap，避免浏览器把刚设好的偏移又吸回第一张
      const prevSnap = rail.style.scrollSnapType;
      rail.style.scrollSnapType = 'none';
      rail.scrollLeft = target * s;
      requestAnimationFrame(() => {
        rail.style.scrollSnapType = prevSnap;
      });
      return;
    }
    rail.scrollTo({ left: target * s, behavior: 'smooth' });
  };

  useEffect(() => {
    setIndex(0);
    // 等布局与图片尺寸稳定后再定位到真实第 1 张（左侧露出上一张克隆卡边缘）
    const timer = window.setTimeout(() => scrollToIndex(0, false), 160);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryLabel, items.length]);

  useEffect(() => {
    if (paused || items.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % items.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [paused, items.length]);

  useEffect(() => {
    const rail = railRef.current;
    const s = step();
    // 最后一张 → 第一张：先滑到尾部克隆卡，再瞬移回真实第一张，避免整条倒滑
    if (rail && s && items.length > 1 && index === 0 && prevIndexRef.current === items.length - 1) {
      rail.scrollTo({ left: (items.length + 1) * s, behavior: 'smooth' });
      const timer = window.setTimeout(() => {
        rail.scrollTo({ left: s, behavior: 'auto' });
      }, 380);
      prevIndexRef.current = index;
      return () => window.clearTimeout(timer);
    }
    scrollToIndex(index);
    prevIndexRef.current = index;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  if (loading && items.length === 0) {
    return <div className="mb-4 w-full aspect-[1.85/1] rounded-[18px] bg-black/10 animate-pulse" />;
  }
  if (items.length === 0) return null;

  return (
    <div className="relative mb-4 select-none">
      {items.length > 1 && (
        <>
          {/* 左右两侧各露出一截相邻轮播图边缘 */}
          <div className="pointer-events-none absolute bottom-1 left-1 top-0 z-0 w-[18px] overflow-hidden rounded-l-[14px] bg-slate-900/90 opacity-90">
            <SmartImage
              url={toHighResCover(items[(index - 1 + items.length) % items.length].cover)}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt=""
              className="h-full w-full object-cover"
              loading="eager"
            />
            <div className="absolute inset-0 bg-black/25" aria-hidden />
          </div>
          <div className="pointer-events-none absolute bottom-1 right-1 top-0 z-0 w-[18px] overflow-hidden rounded-r-[14px] bg-slate-900/90 opacity-90">
            <SmartImage
              url={toHighResCover(items[(index + 1) % items.length].cover)}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt=""
              className="h-full w-full object-cover"
              loading="eager"
            />
            <div className="absolute inset-0 bg-black/25" aria-hidden />
          </div>
        </>
      )}
      <div
        ref={railRef}
        className="relative z-10 flex snap-x snap-mandatory scroll-pl-7 scroll-pr-7 gap-[10px] overflow-x-auto px-7 pb-1 no-scrollbar"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={(e) => {
          setPaused(true);
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={() => {
          setPaused(false);
          touchStartX.current = null;
        }}
        onScroll={() => {
          const rail = railRef.current;
          const s = step();
          if (!rail || !s) return;
          const raw = Math.round(rail.scrollLeft / s);
          if (items.length > 1) {
            // 滑到克隆卡后无动画跳回真实卡，形成无限循环
            if (raw === 0) {
              rail.scrollTo({ left: items.length * s, behavior: 'auto' });
              setIndex(items.length - 1);
              return;
            }
            if (raw === items.length + 1) {
              rail.scrollTo({ left: s, behavior: 'auto' });
              setIndex(0);
              return;
            }
            const near = raw - 1;
            if (near !== index && near >= 0 && near < items.length) setIndex(near);
            return;
          }
          if (raw !== index && raw >= 0 && raw < items.length) setIndex(raw);
        }}
      >
        {(items.length > 1 ? [items[items.length - 1], ...items, items[0]] : items).map((item, i) => {
          const realIndex = items.length > 1 ? (i === 0 ? items.length - 1 : i === items.length + 1 ? 0 : i - 1) : i;
          const cover = toHighResCover(item.cover);
          return (
            <div
              key={`${item.id}-${i}`}
              role="button"
              tabIndex={0}
              onClick={() => onPick(item.title)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onPick(item.title);
                }
              }}
              className="relative aspect-[1.85/1] w-[calc(100%-56px)] shrink-0 snap-start cursor-pointer overflow-hidden rounded-[18px] bg-slate-900 shadow-[0_12px_28px_rgba(52,32,90,0.18)]"
            >
              {cover && (
                <SmartImage
                  url={cover}
                  mode={imageProxyMode}
                  customProxy={customImageProxy}
                  alt={item.title}
                  className="absolute inset-0 h-full w-full object-cover object-[50%_24%]"
                  loading={realIndex === 0 ? 'eager' : 'lazy'}
                />
              )}
              <div
                aria-hidden
                className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0)_45%,rgba(0,0,0,0.85)_100%)]"
              />
              <div
                aria-hidden
                className="absolute inset-0 bg-[linear-gradient(90deg,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.30)_52%,rgba(0,0,0,0)_100%)]"
              />
              <div className="absolute inset-x-0 bottom-0 p-4 pr-16">
                <div className="flex items-baseline gap-2">
                  <h3 className="line-clamp-1 text-[19px] font-bold leading-tight text-white drop-shadow">
                    {item.title}
                  </h3>
                  {item.rating && item.rating !== '0' && (
                    <span className="shrink-0 text-[13px] font-semibold text-[#ffc94d]">★ {item.rating}</span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {items.length > 1 && (
        <div className="absolute bottom-[14px] right-[26px] z-10 flex items-center gap-1.5 sm:right-4">
          {items.slice(0, 8).map((it, i) => (
            <button
              key={it.id}
              type="button"
              aria-label={`切换到第 ${i + 1} 张：${it.title}`}
              onClick={(e) => {
                e.stopPropagation();
                setIndex(i);
              }}
              className={cn(
                'h-1.5 rounded-full transition-all',
                i === index % 8 ? 'w-4 bg-[#5b6cf9]' : 'w-1.5 bg-white/45'
              )}
            />
          ))}
        </div>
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

/** 首页推荐：热门推荐 / 动漫综艺 / 热播精选 三行横向卡片（对应设计稿的首页布局） */
function HomeFeed({
  items,
  animeItems,
  loading,
  onPick,
}: {
  items: DoubanItem[];
  animeItems: DoubanItem[];
  loading: boolean;
  onPick: (title: string) => void;
}) {
  // 与安卓一致：三个区块默认展开为大网格，点“收起”切成横滑行
  const [expanded, setExpanded] = useState({ hot: true, anime: true, picks: true });
  const toggle = (key: 'hot' | 'anime' | 'picks') =>
    setExpanded((v) => ({ ...v, [key]: !v[key] }));

  if (loading && items.length === 0) {
    return (
      <div className="space-y-6">
        {[0, 1].map((row) => (
          <div key={row} className="space-y-3">
            <div className="h-4 w-20 rounded bg-black/10 dark:bg-white/10" />
            <div className="grid grid-cols-3 gap-x-2.5 gap-y-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="aspect-[3/4] rounded-xl bg-black/5 dark:bg-white/10 animate-pulse" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const hot = items.slice(0, 100);
  const picks = items.slice(100, 200);
  if (hot.length === 0) return <p className="py-8 text-center text-sm text-faint">该分类暂无推荐内容</p>;

  return (
    <div className="space-y-5">
      <FeedRow title="热门推荐" expanded={expanded.hot} onToggle={() => toggle('hot')}>
        {expanded.hot ? (
          <PosterGrid items={hot} onPick={onPick} />
        ) : (
          <PosterRail items={hot} onPick={onPick} />
        )}
      </FeedRow>

      {animeItems.length > 0 && (
        <FeedRow title="动漫综艺" expanded={expanded.anime} onToggle={() => toggle('anime')}>
          {expanded.anime ? (
            <LandscapeGrid items={animeItems} onPick={onPick} />
          ) : (
            <LandscapeRail items={animeItems} onPick={onPick} />
          )}
        </FeedRow>
      )}

      {picks.length > 0 && (
        <FeedRow title="热播精选" expanded={expanded.picks} onToggle={() => toggle('picks')}>
          {expanded.picks ? (
            <PosterGrid items={picks} onPick={onPick} />
          ) : (
            <PosterRail items={picks} onPick={onPick} />
          )}
        </FeedRow>
      )}
    </div>
  );
}

/** 三列海报网格：与安卓 ThreeColPosterGrid 一致（3 列、列距 10、行距 12） */
function PosterGrid({ items, onPick }: { items: DoubanItem[]; onPick: (t: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-x-2.5 gap-y-3 px-0.5">
      {items.map((item) => (
        <PosterTile key={item.id} item={item} onClick={() => onPick(item.title)} />
      ))}
    </div>
  );
}

/** 横滑海报行：收起态，与安卓 HorizontalPosterRow 一致 */
function PosterRail({ items, onPick }: { items: DoubanItem[]; onPick: (t: string) => void }) {
  return (
    <div className="-mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((item) => (
        <div key={item.id} className="w-[108px] shrink-0">
          <PosterTile item={item} onClick={() => onPick(item.title)} />
        </div>
      ))}
    </div>
  );
}

/** 两列横版网格：与安卓 TwoColLandscapeGrid 一致 */
function LandscapeGrid({ items, onPick }: { items: DoubanItem[]; onPick: (t: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {items.map((item) => (
        <LandscapeTile key={item.id} item={item} onClick={() => onPick(item.title)} />
      ))}
    </div>
  );
}

/** 横滑横版行：收起态，与安卓 HorizontalLandscapeRow 一致 */
function LandscapeRail({ items, onPick }: { items: DoubanItem[]; onPick: (t: string) => void }) {
  return (
    <div className="-mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((item) => (
        <div key={item.id} className="w-[164px] shrink-0">
          <LandscapeTile item={item} onClick={() => onPick(item.title)} />
        </div>
      ))}
    </div>
  );
}

function FeedRow({
  title,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="flex items-center justify-between px-3.5 py-2">
        <h2 className="text-[16px] font-semibold tracking-tight text-neutral-900 dark:text-white">{title}</h2>
        <button
          type="button"
          onClick={onToggle}
          className="px-1 py-1 text-[12px] text-neutral-400 active:opacity-60"
        >
          {expanded ? '收起' : '查看更多 >'}
        </button>
      </div>
      {children}
    </section>
  );
}

/** 竖版海报卡：封面 + 右下角评分（无图时显示片名兜底） */
function PosterTile({ item, onClick }: { item: DoubanItem; onClick: () => void }) {
  const mode = useAppStore((s) => s.imageProxyMode);
  const customProxy = useAppStore((s) => s.customImageProxy);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={item.title}
      title={item.title}
      className="group w-full text-left active:scale-[0.97]"
    >
      <div className="relative aspect-[3/4] overflow-hidden rounded-[12px] bg-[linear-gradient(150deg,#efe8ff,#ffe3ee)] shadow-[0_6px_16px_rgba(60,40,110,0.10)]">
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
          <span className="flex h-full w-full items-center justify-center p-2 text-center text-[13px] font-semibold text-[#7c5cff]">
            {item.title}
          </span>
        )}
        {item.rating && item.rating !== '0' && (
          <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#ffc94d] backdrop-blur-sm">
            ★ {item.rating}
          </span>
        )}
      </div>
      {/* 片名单独一行：海报里的字太小，统一在卡片下方展示，避免看不清 */}
      <span className="mt-1.5 block truncate px-0.5 text-left text-[12px] font-medium leading-tight text-neutral-800 dark:text-white/85">
        {item.title}
      </span>
    </button>
  );
}

/** 横版综艺/动漫卡：16:10 + 底部居中白色胶囊标题 */
function LandscapeTile({ item, onClick }: { item: DoubanItem; onClick: () => void }) {
  const mode = useAppStore((s) => s.imageProxyMode);
  const customProxy = useAppStore((s) => s.customImageProxy);
  return (
    <button type="button" onClick={onClick} className="group w-full text-left active:scale-[0.98]">
      <div className="relative aspect-[16/10] overflow-hidden rounded-[14px] bg-slate-900 shadow-[0_6px_18px_rgba(60,40,110,0.14)]">
        {item.cover && (
          <SmartImage
            url={item.cover}
            mode={mode}
            customProxy={customProxy}
            alt={item.title}
            className="h-full w-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0)_42%,rgba(0,0,0,0.62)_100%)]" />
        <span className="absolute bottom-2 left-2.5 right-2.5 truncate text-[12px] font-medium leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.5)]">
          {item.title}
        </span>
      </div>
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
        'relative shrink-0 text-center transition-all active:scale-95',
        isTv ? 'rounded-full px-4 py-1.5' : 'rounded-full px-3.5 py-[7px] text-[12.5px]',
        active
          ? isTv
            ? 'bg-[linear-gradient(135deg,#8b6bff,#ff6ba8)] text-lg font-semibold text-white'
            : 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] font-semibold text-white'
          : isTv
            ? 'bg-white/80 text-base font-normal text-neutral-900/70 dark:bg-white/10 dark:text-white/70'
            : 'border border-[#e6e8ee] bg-white font-normal text-neutral-900 dark:border-white/10 dark:bg-[#16202e] dark:text-content'
      )}
      onClick={onClick}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
