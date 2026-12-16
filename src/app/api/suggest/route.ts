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
    // 豆瓣对拼音首字母/拼音（如 xyj）无联想：回退到百度联想转出中文片名候选
    if (suggestions.length === 0 && /^[a-z0-9]{2,30}$/i.test(q) && /[a-z]/i.test(q)) {
      const py = await fetchBaiduPinyinSuggest(q);
      if (py.length > 0) {
        setCache(cacheKey, py, CACHE_TTL);
        return NextResponse.json({ suggestions: py });
      }
    }
    setCache(cacheKey, suggestions, CACHE_TTL);
    return NextResponse.json({ suggestions });
  } catch {
    return NextResponse.json({ suggestions: [] });
  }
}

/** 百度联想（GBK 编码）：拼音首字母/拼音 → 中文片名候选 */
async function fetchBaiduPinyinSuggest(q: string): Promise<SearchSuggestion[]> {
  try {
    const target = `https://suggestion.baidu.com/su?wd=${encodeURIComponent(q)}&p=3&cb=`;
    const res = await fetchUpstream(target, {
      timeoutMs: 3500,
      headers: {
        'User-Agent': UA,
        Accept: '*/*',
      },
    });
    if (!res.ok) return [];
    const buf = await res.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder('gbk').decode(buf);
    } catch {
      text = Buffer.from(buf).toString('utf8');
    }
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    if (start < 0 || end <= start) return [];
    const arr = text.slice(start + 1, end);
    const titles: string[] = [];
    const re = /"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(arr)) !== null) {
      const raw = m[1];
      if (!/[一-鿿]/.test(raw)) continue;
      if (raw.length > 12) continue;
      if (/意思|什么|为什么|怎么|网站|下载/.test(raw)) continue;
      if (!titles.includes(raw)) titles.push(raw);
      if (titles.length >= 6) break;
    }
    return titles.map((title) => ({ title }));
  } catch {
    return [];
  }
}
