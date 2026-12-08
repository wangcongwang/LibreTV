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
  episodes_info?: string;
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

const COUNTRY_TAG_MAP: Record<string, string> = {
  美剧: '美国',
  欧美: '美国',
  英剧: '英国',
  韩剧: '韩国',
  韩国: '韩国',
  日剧: '日本',
  日本: '日本',
  日本动画: '日本',
  港剧: '中国香港',
  国产剧: '中国大陆',
  国产动画: '中国大陆',
  华语: 'CN_HK_TW',
};

const GENRE_TAG_MAP: Record<string, string> = {
  选秀: '音乐',
  动画电影: '动画',
};

const SORT_TAG_MAP: Record<string, string> = {
  经典: 'S',
  豆瓣高分: 'S',
  最新: 'R',
};

const SKIP_GENRE_TAGS = new Set([
  '热门',
  '最新',
  '经典',
  '豆瓣高分',
  '冷门佳片',
  '华语',
  '欧美',
  '韩国',
  '日本',
  '美剧',
  '英剧',
  '韩剧',
  '日剧',
  '国产剧',
  '港剧',
  '动画',
  '动漫',
  '日本动画',
  '国产动画',
  '动画电影',
  '综艺',
  '电影',
  '电视剧',
]);

function interleaveSubjects(groups: DoubanRawSubject[][], limit: number): DoubanRawSubject[] {
  const seen = new Set<string>();
  const out: DoubanRawSubject[] = [];
  const maxLen = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < maxLen; i++) {
    for (const group of groups) {
      const item = group[i];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
      if (out.length >= limit) return out;
    }
  }
  return out;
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
  const baseSort = filters?.sort && ['T', 'R', 'S'].includes(filters.sort) ? filters.sort : 'T';
  const sort = baseSort === 'T' && SORT_TAG_MAP[tag] ? SORT_TAG_MAP[tag] : baseSort;
  const hasFilters = Boolean(country || yearRange || genre || sort !== 'T');

  const cacheKey = `douban:${type}:${tag}:${pageStart}:${pageSize}:${country}:${yearRange}:${genre}:${sort}`;
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return cached;

  let raw: DoubanRawSubject[] | undefined;

  if (hasFilters) {
    const isAnimeTag =
      tag === '日本动画' || tag === '国产动画' || tag === '动画' || tag === '动画电影' || tag === '动漫';
    const baseTag =
      tag === '动画电影'
        ? '电影'
        : isAnimeTag
          ? '动漫'
          : tag === '综艺'
            ? '综艺'
            : type === 'tv'
              ? '电视剧'
              : '电影';
    const effectiveCountry = country || COUNTRY_TAG_MAP[tag] || '';
    const effectiveGenre = genre || GENRE_TAG_MAP[tag] || (!SKIP_GENRE_TAGS.has(tag) ? tag : '');

    const buildCandidates = (c: string, yr: string): string[] => {
      const build = (t: string, g: string) => {
        const parts: string[] = [];
        if (t) parts.push(`tags=${encodeURIComponent(t)}`);
        if (c) parts.push(`countries=${encodeURIComponent(c)}`);
        if (g) parts.push(`genres=${encodeURIComponent(g)}`);
        if (yr) parts.push(`year_range=${encodeURIComponent(yr)}`);
        return parts.join('&');
      };
      if (isAnimeTag && tag !== '动画电影') {
        return [
          build('动漫', effectiveGenre),
          build('', effectiveGenre || '动画'),
          build('电视剧', effectiveGenre || '动画'),
          build('动画', effectiveGenre),
        ];
      }
      return [build(baseTag, effectiveGenre)];
    };

    const runQuery = async (yr: string): Promise<DoubanRawSubject[]> => {
      if (effectiveCountry === 'CN_HK_TW') {
        const subStart = Math.floor(pageStart / 3);
        const groups = await Promise.all([
          fetchDoubanNewSearch(buildCandidates('中国大陆', yr), subStart, sort).then((r) => r ?? []),
          fetchDoubanNewSearch(buildCandidates('中国香港', yr), subStart, sort).then((r) => r ?? []),
          fetchDoubanNewSearch(buildCandidates('中国台湾', yr), subStart, sort).then((r) => r ?? []),
        ]);
        return interleaveSubjects(groups, pageSize || 20);
      }
      return (await fetchDoubanNewSearch(buildCandidates(effectiveCountry, yr), pageStart, sort)) ?? [];
    };

    raw = await runQuery(yearRange);
    if (raw.length === 0 && pageStart === 0 && yearRange === '2025,2026') {
      raw = await runQuery('2024,2026');
    } else if (raw.length === 0 && pageStart === 0 && yearRange === '2026,2026') {
      raw = await runQuery('2025,2026');
    }

    // 兜底 1：若近一年/两年内无结果（如「经典」「访谈」等标签），放宽年份限制再查一次
    if (raw.length === 0 && pageStart === 0 && yearRange) {
      raw = await runQuery('');
    }

    // 兜底 2：若 new_search_subjects 仍返回空，回退到预设多候选或旧版 search_subjects
    if (raw.length === 0 && pageStart === 0) {
      const mapped = NEW_SEARCH_TAG_PARAMS[tag];
      if (mapped) {
        raw = (await fetchDoubanNewSearch(mapped, pageStart, sort)) ?? [];
      }
    }
    if (raw.length === 0 && pageStart === 0) {
      const fallbackTag = isAnimeTag && tag === '动画' ? '日本动画' : tag;
      const target = `${DOUBAN_API}?type=${type}&tag=${encodeURIComponent(fallbackTag)}&sort=recommend&page_limit=${pageSize}&page_start=${pageStart}`;
      const data = await fetchDoubanJson<{ subjects?: DoubanRawSubject[] }>(target);
      if (data?.subjects && data.subjects.length > 0) raw = data.subjects;
    }
    // 兜底 3：确保任何二级分类都不为空，回退到所属一级大类热门
    if (raw.length === 0 && pageStart === 0) {
      const broadTag = isAnimeTag ? '动漫' : baseTag;
      raw = (await fetchDoubanNewSearch([`tags=${encodeURIComponent(broadTag)}`], 0, sort)) ?? [];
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
    remarks: s.episodes_info?.trim() || undefined,
    isTv: type === 'tv',
  }));

  setCache(cacheKey, items, CACHE_TTL);
  return items;
}
