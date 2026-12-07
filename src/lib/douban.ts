import type { DoubanItem } from './types';
import { fetchUpstream, getCache, setCache } from './fetch-utils';

/**
 * 豆瓣推荐数据获取（服务端直连，带内存缓存与降级链）。
 * 旧版在浏览器里经公共 CORS 代理请求豆瓣（隐私差且不稳定），
 * 重构后由服务端直连，仅在直连被拒时降级到公共代理。
 */

const DOUBAN_API = 'https://movie.douban.com/j/search_subjects';
const DOUBAN_NEW_API = 'https://movie.douban.com/j/new_search_subjects';
const CACHE_TTL = 10 * 60 * 1000;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

interface DoubanRawSubject {
  id: string;
  title: string;
  cover: string;
  rate: string;
  url?: string;
}

export interface DoubanFilterOptions {
  country?: string;
  yearRange?: string;
  genre?: string;
  sort?: string;
}

/** 豆瓣旧版 search_subjects 仅支持固定几个索引标签；其余二级标签走 new_search_subjects */
const NEW_SEARCH_TAG_PARAMS: Record<string, string[]> = {
  国产动画: ['tags=动画&countries=中国大陆', 'genres=动画&countries=中国大陆'],
  真人秀: ['tags=综艺&genres=真人秀', 'genres=真人秀'],
  脱口秀: ['tags=综艺&genres=脱口秀', 'genres=脱口秀'],
  选秀: ['tags=综艺&genres=音乐', 'tags=选秀'],
  访谈: ['tags=综艺&genres=访谈', 'tags=综艺&genres=脱口秀'],
};

function fallbackProxies(): string[] {
  const proxies: string[] = [];
  if (process.env.FALLBACK_CORS_PROXY) proxies.push(process.env.FALLBACK_CORS_PROXY);
  return proxies;
}

async function fetchDoubanJson<T>(target: string): Promise<T | undefined> {
  // 1) 服务端直连
  try {
    const res = await fetchUpstream(target, {
      timeoutMs: 8000,
      headers: { 'User-Agent': UA, Referer: 'https://movie.douban.com/', Accept: 'application/json' },
    });
    if (res.ok) return (await res.json()) as T;
  } catch {
    // 忽略，走降级
  }

  // 2) 降级：经 FALLBACK_CORS_PROXY
  for (const proxy of fallbackProxies()) {
    try {
      const res = await fetchUpstream(proxy + encodeURIComponent(target), {
        timeoutMs: 8000,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) return (await res.json()) as T;
    } catch {
      // 继续尝试下一个
    }
  }
  return undefined;
}

async function fetchDoubanNewSearch(
  queryCandidates: string[],
  pageStart: number,
  sort = 'T'
): Promise<DoubanRawSubject[] | undefined> {
  for (const q of queryCandidates) {
    const target = `${DOUBAN_NEW_API}?sort=${encodeURIComponent(sort)}&range=0,10&${q}&start=${pageStart}`;
    const data = await fetchDoubanJson<{ data?: DoubanRawSubject[] }>(target);
    if (data?.data && data.data.length > 0) return data.data;
  }
  return undefined;
}

export async function fetchDoubanRecommend(
  type: 'movie' | 'tv',
  tag: string,
  pageStart: number,
  pageSize: number,
  filters?: DoubanFilterOptions
): Promise<DoubanItem[]> {
  const country = filters?.country?.trim() || '';
  const yearRange = filters?.yearRange?.trim() || '';
  const genre = filters?.genre?.trim() || '';
  const sort = filters?.sort && ['T', 'R', 'S'].includes(filters.sort) ? filters.sort : 'T';
  const hasFilters = Boolean(country || yearRange || genre || sort !== 'T');

  const cacheKey = `douban:${type}:${tag}:${pageStart}:${pageSize}:${country}:${yearRange}:${genre}:${sort}`;
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return cached;

  let raw: DoubanRawSubject[] | undefined;

  if (hasFilters) {
    const parts: string[] = [];
    const baseTag =
      tag === '日本动画' || tag === '国产动画' || tag === '动画'
        ? '动画'
        : tag === '综艺'
          ? '综艺'
          : type === 'tv'
            ? '电视剧'
            : '电影';
    parts.push(`tags=${encodeURIComponent(baseTag)}`);
    const effectiveCountry = country || (tag === '国产动画' ? '中国大陆' : '');
    if (effectiveCountry) parts.push(`countries=${encodeURIComponent(effectiveCountry)}`);
    const skipGenreTags = new Set(['热门', '最新', '豆瓣高分', '冷门佳片', '华语', '国产剧', '动画', '日本动画', '国产动画', '综艺', '电影', '电视剧']);
    const effectiveGenre = genre || (!skipGenreTags.has(tag) ? tag : '');
    if (effectiveGenre) parts.push(`genres=${encodeURIComponent(effectiveGenre)}`);
    if (yearRange) parts.push(`year_range=${encodeURIComponent(yearRange)}`);
    raw = (await fetchDoubanNewSearch([parts.join('&')], pageStart, sort)) ?? [];
    if (raw.length === 0 && pageStart === 0 && yearRange === '2026,2026') {
      const fallbackParts = parts.filter((p) => !p.startsWith('year_range='));
      fallbackParts.push(`year_range=${encodeURIComponent('2025,2026')}`);
      raw = (await fetchDoubanNewSearch([fallbackParts.join('&')], pageStart, sort)) ?? [];
    }
  } else {
    const mappedQueries = NEW_SEARCH_TAG_PARAMS[tag];
    if (mappedQueries) {
      raw = await fetchDoubanNewSearch(mappedQueries, pageStart);
    }

    if (!raw) {
      const target = `${DOUBAN_API}?type=${type}&tag=${encodeURIComponent(tag)}&sort=recommend&page_limit=${pageSize}&page_start=${pageStart}`;
      const data = await fetchDoubanJson<{ subjects?: DoubanRawSubject[] }>(target);
      raw = data?.subjects;
    }

    // 旧接口不支持的标签会返回空数组，自动降级到 new_search_subjects
    if (raw && raw.length === 0 && pageStart === 0) {
      const fallback = await fetchDoubanNewSearch(
        [`tags=${encodeURIComponent(tag)}`, `genres=${encodeURIComponent(tag)}`],
        pageStart
      );
      if (fallback && fallback.length > 0) raw = fallback;
    }
  }

  if (!raw) throw new Error('豆瓣推荐获取失败');

  const items: DoubanItem[] = raw.map((s) => ({
    id: s.id,
    title: s.title,
    cover: s.cover,
    rating: s.rate && s.rate !== '0' ? s.rate : undefined,
    isTv: type === 'tv',
  }));

  setCache(cacheKey, items, CACHE_TTL);
  return items;
}
