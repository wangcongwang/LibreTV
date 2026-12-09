import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { cmsRequestHeaders, filterAdultResults, parseSearchList } from '@/lib/cms-parser';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import type { DoubanItem, SearchResultItem, SourceConfig } from '@/lib/types';

export const runtime = 'nodejs';

interface ShortDramaBody {
  sources?: SourceConfig[];
  tag?: string;
  page?: number;
  filterAdult?: boolean;
}

const CACHE_TTL = 10 * 60 * 1000;
/** 明确的短剧分类（部分采集站会单独建「短剧大全」类目） */
const SHORT_TYPE_RE = /短剧|微短剧|爽剧|竖屏/;
/** 短剧常见的题材/标题关键词：采集站的短剧常被归到「反转爽文」「现代言情」等类目 */
const SHORT_HINT_RE = /短剧|微短剧|爽剧|竖屏|爽文|言情|逆袭|霸总|穿越|甜宠|战神|赘婿|重生|神医|千金|豪门|复仇|虐恋|闪婚/;
/** 长剧/综艺分类：没写「短剧」的这类结果一律剔除 */
const LONG_FORM_RE = /综艺|纪录片|动漫|动画|日剧|韩剧|美剧|欧美|港剧|台剧|泰剧|英剧|海外/;

/** 采集站分类列表缓存：避免每次请求都多打一次 ac=list */
const CLASS_CACHE_TTL = 30 * 60 * 1000;
const classCache = new Map<string, { at: number; ids: string[] }>();

/** 读取采集站的短剧分类 id（如「短剧大全」「反转爽文」），没有则返回空 */
async function fetchShortClassIds(base: string): Promise<string[]> {
  const cached = classCache.get(base);
  if (cached && Date.now() - cached.at < CLASS_CACHE_TTL) return cached.ids;
  try {
    const res = await fetchUpstream(`${base}?ac=list`, { timeoutMs: 4000, headers: cmsRequestHeaders() });
    if (!res.ok) return [];
    const data = (await res.json()) as { class?: Array<{ type_id?: unknown; type_name?: unknown }> };
    const classes = Array.isArray(data.class) ? data.class : [];
    const ids = classes
      .filter((c) => /短剧|微短剧|爽剧/.test(String(c.type_name || '')))
      .map((c) => String(c.type_id ?? ''))
      .filter(Boolean)
      .slice(0, 2);
    classCache.set(base, { at: Date.now(), ids });
    return ids;
  } catch {
    return [];
  }
}

/** 拉取一条 videolist 列表（按分类 t= 或关键词 wd=） */
async function fetchCmsList(url: string, source: SourceConfig): Promise<SearchResultItem[]> {
  try {
    const res = await fetchUpstream(url, { timeoutMs: 5000, headers: cmsRequestHeaders() });
    if (!res.ok) return [];
    return parseSearchList(await res.json(), source);
  } catch {
    return [];
  }
}

/**
 * 从单个 CMS 源拉取短剧条目：
 * 1. 「热门」优先走采集站自己的短剧分类（ac=list 找「短剧/爽剧」类目，再按 t= 拉列表），分类最准；
 * 2. 没有短剧分类、或按题材标签筛选时，退回关键词搜索，并删掉明显不是短剧的长剧/综艺。
 */
async function fetchCmsShortDramas(
  source: SourceConfig,
  tag: string,
  page: number
): Promise<DoubanItem[]> {
  if (!/^https?:\/\//.test(source.url || '')) return [];
  const verdict = await checkUpstreamAllowed(source.url);
  if (!verdict.ok) return [];

  const base = source.url.replace(/\/+$/, '');
  const isHot = !tag || tag === '热门';

  const toItems = (list: SearchResultItem[]): DoubanItem[] =>
    list.map((item) => ({
      id: `${source.key}:${item.vodId}`,
      title: item.name,
      cover: item.pic || '',
      remarks: item.remarks || undefined,
      isTv: true,
    }));

  if (isHot) {
    const shortIds = await fetchShortClassIds(base);
    if (shortIds.length > 0) {
      const groups = await Promise.all(
        shortIds.map((id) => fetchCmsList(`${base}?ac=videolist&t=${encodeURIComponent(id)}&pg=${page}`, source))
      );
      const list = groups.flat().filter((item) => item.name && item.pic);
      if (list.length > 0) return toItems(list.slice(0, 24));
    }
  }

  const wd = isHot ? '短剧' : tag;
  const list = await fetchCmsList(`${base}?ac=videolist&wd=${encodeURIComponent(wd)}&pg=${page}`, source);
  const chosen = list.filter((item) => {
    const hay = `${item.name} ${item.typeName || ''} ${item.remarks || ''}`;
    const isShort = SHORT_TYPE_RE.test(hay) || SHORT_HINT_RE.test(hay);
    const isLongForm = LONG_FORM_RE.test(item.typeName || '') && !/短剧/.test(item.name);
    return isShort && !isLongForm;
  });
  return toItems(chosen);
}

/**
 * 短剧推荐接口：只从已启用点播采集站并行拉取短剧（含封面、集数备注），点击后可直接播放。
 * 采集站未配置 / 没有短剧结果时返回空列表，由上层的空态引导用户去配置采集源，
 * 不再回退到豆瓣电视剧热门（那会把普通电视剧混进短剧模块）。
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

  const finalItems = items.slice(0, 48);
  if (finalItems.length > 0) setCache(cacheKey, finalItems, CACHE_TTL);
  return NextResponse.json({ items: finalItems });
}
