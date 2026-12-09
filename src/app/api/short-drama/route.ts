import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { cmsRequestHeaders, filterAdultResults, parseSearchList } from '@/lib/cms-parser';
import { fetchDoubanRecommend } from '@/lib/douban';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import type { DoubanItem, SourceConfig } from '@/lib/types';

export const runtime = 'nodejs';

interface ShortDramaBody {
  sources?: SourceConfig[];
  tag?: string;
  page?: number;
  filterAdult?: boolean;
}

const CACHE_TTL = 10 * 60 * 1000;
const SHORT_TYPE_RE = /短剧|微短剧|爽剧|竖屏/;

/** 从单个 CMS 源拉取短剧条目：优先按标签或「短剧」搜索并筛选短剧分类 */
async function fetchCmsShortDramas(
  source: SourceConfig,
  tag: string,
  page: number
): Promise<DoubanItem[]> {
  if (!/^https?:\/\//.test(source.url || '')) return [];
  const verdict = await checkUpstreamAllowed(source.url);
  if (!verdict.ok) return [];

  const base = source.url.replace(/\/+$/, '');
  const wd = tag && tag !== '热门' ? tag : '短剧';
  const api = `${base}?ac=videolist&wd=${encodeURIComponent(wd)}&pg=${page}`;
  try {
    const res = await fetchUpstream(api, {
      timeoutMs: 5000,
      headers: cmsRequestHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = parseSearchList(data, source);
    // 优先保留分类明确包含短剧/微短剧/爽剧的结果；若该源未单独分类则保留全部命中结果
    const typed = list.filter((item) => SHORT_TYPE_RE.test(item.typeName || ''));
    const chosen = typed.length > 0 ? typed : list;
    return chosen.map((item) => ({
      id: `${source.key}:${item.vodId}`,
      title: item.name,
      cover: item.pic || '',
      remarks: item.remarks || undefined,
      isTv: true,
    }));
  } catch {
    return [];
  }
}

/**
 * 首页短剧推荐接口：
 * - 优先从已启用点播采集站并行拉取最新短剧（含封面、集数备注），点击后可直接播放；
 * - 若采集站未配置或结果为空，自动降级到豆瓣「短剧」推荐列表。
 */
export async function POST(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  let body: ShortDramaBody = {};
  try {
    body = (await req.json()) as ShortDramaBody;
  } catch {
    /* 允许空 body */
  }

  const tag = (body.tag || '热门').trim().slice(0, 20);
  const page = Math.max(1, Math.min(20, Number(body.page) || 1));
  const filterAdult = body.filterAdult !== false;
  const sources = Array.isArray(body.sources) ? body.sources.slice(0, 5) : [];

  const cacheKey = `short-drama:${tag}:${page}:${filterAdult ? 1 : 0}:${sources.map((s) => s.url).sort().join('|')}`;
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return NextResponse.json({ items: cached });

  const settled = await Promise.all(sources.map((s) => fetchCmsShortDramas(s, tag, page)));
  const seen = new Set<string>();
  let items = settled
    .flat()
    .filter((item) => {
      const key = item.title.trim().toLowerCase();
      if (!key || seen.has(key) || !item.cover) return false;
      seen.add(key);
      return true;
    });

  if (filterAdult) {
    items = filterAdultResults(
      items.map((it) => ({ ...it, typeName: it.title })),
      true
    ).map(({ typeName: _t, ...rest }) => rest);
  }

  // 若采集站无结果或未配置，兜底走豆瓣对应题材推荐，确保短剧每个二级分类都有内容
  if (items.length === 0) {
    const shortGenreMap: Record<string, string> = {
      逆袭: '剧情',
      霸总: '爱情',
      穿越: '古装',
      甜宠: '爱情',
      古装: '古装',
      都市: '爱情',
      悬疑: '悬疑',
      战神: '动作',
      重生: '奇幻',
    };
    try {
      const genre = tag !== '热门' ? shortGenreMap[tag] || '' : '';
      items = await fetchDoubanRecommend('tv', '热门', (page - 1) * 24, 24, {
        genre,
        yearRange: '2025,2026',
        sort: 'T',
      });
    } catch {
      items = [];
    }
  }

  const finalItems = items.slice(0, 48);
  if (finalItems.length > 0) setCache(cacheKey, finalItems, CACHE_TTL);
  return NextResponse.json({ items: finalItems });
}
