import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';

export const runtime = 'nodejs';

interface DoubanSuggestItem {
  title?: string;
  sub_title?: string;
  year?: string;
  type?: string;
}

export interface SearchSuggestion {
  title: string;
  year?: string;
  type?: string;
}

const CACHE_TTL = 5 * 60 * 1000;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/** 搜索联想接口：调用豆瓣 subject_suggest 实时返回匹配片名，带 5 分钟缓存 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 50);
  if (!q) return NextResponse.json({ suggestions: [] });

  const cacheKey = `suggest:${q.toLowerCase()}`;
  const cached = getCache<SearchSuggestion[]>(cacheKey);
  if (cached) return NextResponse.json({ suggestions: cached });

  try {
    const target = `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`;
    const res = await fetchUpstream(target, {
      timeoutMs: 3500,
      headers: {
        'User-Agent': UA,
        Referer: 'https://movie.douban.com/',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return NextResponse.json({ suggestions: [] });
    const raw = (await res.json()) as DoubanSuggestItem[];
    const seen = new Set<string>();
    const suggestions: SearchSuggestion[] = [];
    for (const item of Array.isArray(raw) ? raw : []) {
      const title = (item.title || '').trim();
      if (!title) continue;
      const key = title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const typeLabel =
        item.type === 'movie'
          ? '电影'
          : item.type === 'tv'
            ? '剧集'
            : undefined;
      suggestions.push({
        title,
        year: item.year || undefined,
        type: typeLabel,
      });
      if (suggestions.length >= 8) break;
    }
    setCache(cacheKey, suggestions, CACHE_TTL);
    return NextResponse.json({ suggestions });
  } catch {
    return NextResponse.json({ suggestions: [] });
  }
}
