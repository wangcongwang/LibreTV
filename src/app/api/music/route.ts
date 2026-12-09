import { NextResponse } from 'next/server';

/**
 * GD 音乐台 API 代理（https://music-api.gdstudio.xyz/api.php）。
 *
 * 为什么走服务端代理：
 * 1. 浏览器直连第三方接口会受 CORS 与 http/https 混合内容限制；
 * 2. 服务端可做短时缓存，规避上游「5 分钟 50 次」的频率限制；
 * 3. 统一校验 source / br / 参数，避免把代理暴露成任意 URL 转发。
 *
 * 该项目仅供学习，接口来源请注明「GD 音乐台(music.gdstudio.xyz)」。
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPSTREAM = 'https://music-api.gdstudio.xyz/api.php';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const SOURCES = new Set(['netease', 'joox', 'bilibili', 'tencent', 'kuwo', 'tidal', 'qobuz']);
const QUALITIES = new Set(['128', '192', '320', '740', '999']);

type CacheItem = { at: number; data: unknown };
const cache = new Map<string, CacheItem>();
const TTL_SEARCH = 10 * 60 * 1000;
const TTL_PIC = 12 * 60 * 60 * 1000;
const TTL_URL = 5 * 60 * 1000;
const MAX_CACHE = 500;

function readCache(key: string, ttl: number): unknown | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > ttl) {
    cache.delete(key);
    return null;
  }
  return hit.data;
}

function writeCache(key: string, data: unknown) {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), data });
}

async function upstream(params: Record<string, string>, timeout = 12_000): Promise<unknown> {
  const url = new URL(UPSTREAM);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json' },
    signal: AbortSignal.timeout(timeout),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`上游返回 ${res.status}`);
  return res.json();
}

interface RawTrack {
  id?: string | number;
  name?: string;
  artist?: string | string[];
  album?: string;
  pic_id?: string | number;
  lyric_id?: string | number;
  source?: string;
}

function normalizeTrack(raw: RawTrack, fallbackSource: string) {
  const artist = Array.isArray(raw.artist) ? raw.artist.filter(Boolean).join(' / ') : String(raw.artist ?? '');
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    artist,
    album: String(raw.album ?? ''),
    picId: String(raw.pic_id ?? ''),
    lyricId: String(raw.lyric_id ?? raw.id ?? ''),
    source: (raw.source || fallbackSource) as string,
  };
}

/** 第三方歌词兜底：上游没有歌词时尝试 LRCLIB（免费、无需密钥） */
async function lrclibLyric(name?: string, artist?: string): Promise<string | null> {
  if (!name) return null;
  try {
    const url = new URL('https://lrclib.net/api/search');
    url.searchParams.set('track_name', name);
    if (artist) url.searchParams.set('artist_name', artist);
    const res = await fetch(url, {
      headers: { 'user-agent': 'LibreTV/2.x (+https://github.com/wangcongwang/LibreTV)' },
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const list = (await res.json()) as { syncedLyrics?: string | null }[];
    const hit = Array.isArray(list) ? list.find((item) => item.syncedLyrics) : null;
    return hit?.syncedLyrics ?? null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const type = params.get('type') || 'search';
  const source = params.get('source') || 'netease';
  if (!SOURCES.has(source)) {
    return NextResponse.json({ ok: false, error: '不支持的音乐源' }, { status: 400 });
  }

  try {
    if (type === 'search') {
      const name = (params.get('name') || '').trim();
      if (!name) return NextResponse.json({ ok: false, error: '缺少搜索关键字' }, { status: 400 });
      const count = Math.min(Math.max(Number(params.get('count')) || 30, 1), 50);
      const page = Math.max(Number(params.get('page')) || 1, 1);
      const key = `search:${source}:${name}:${count}:${page}`;
      const cached = readCache(key, TTL_SEARCH) as unknown[] | null;
      if (cached && cached.length) return NextResponse.json({ ok: true, list: cached });

      // 上游（GD 音乐台）经常整站 503，单一音乐源挂掉就整页空白。
      // 这里按源顺序自动切换，并把关键字逐步放宽（"深夜 emo" -> "深夜"）。
      const keywords = [name, name.split(/[\s，,、]+/).filter(Boolean).sort((a, b) => b.length - a.length)[0]].filter(
        (k, i, arr): k is string => Boolean(k) && arr.indexOf(k) === i
      );
      const order = [source, ...Array.from(SOURCES).filter((s) => s !== source)];
      let list: ReturnType<typeof normalizeTrack>[] = [];
      let usedSource = source;
      for (const kw of keywords) {
        for (const s of order) {
          try {
            const raw = await upstream(
              { types: 'search', source: s, name: kw, count: String(count), pages: String(page) },
              6_000
            );
            const got = Array.isArray(raw)
              ? raw.map((item) => normalizeTrack(item as RawTrack, s)).filter((t) => t.id && t.name)
              : [];
            if (got.length) {
              list = got;
              usedSource = s;
              break;
            }
          } catch {
            /* 换下一个源 */
          }
        }
        if (list.length) break;
      }
      if (!list.length) {
        return NextResponse.json({ ok: false, error: '音乐接口暂时不可用，请稍后再试' }, { status: 503 });
      }
      writeCache(`search:${usedSource}:${name}:${count}:${page}`, list);
      return NextResponse.json({ ok: true, list, source: usedSource });
    }

    if (type === 'url') {
      const id = (params.get('id') || '').trim();
      const br = params.get('br') || '320';
      if (!id) return NextResponse.json({ ok: false, error: '缺少曲目 ID' }, { status: 400 });
      if (!QUALITIES.has(br)) return NextResponse.json({ ok: false, error: '不支持的音质' }, { status: 400 });
      const key = `url:${source}:${id}:${br}`;
      const cached = readCache(key, TTL_URL) as { url?: string } | null;
      if (cached) return NextResponse.json({ ok: true, ...cached });
      const raw = (await upstream({ types: 'url', source, id, br })) as {
        url?: string;
        br?: number;
        size?: number;
      };
      const data = { url: raw?.url || '', br: raw?.br ?? Number(br), size: raw?.size };
      writeCache(key, data);
      if (!data.url) return NextResponse.json({ ok: false, error: '该曲目暂无可用音源' });
      return NextResponse.json({ ok: true, ...data });
    }

    if (type === 'pic') {
      const id = (params.get('id') || '').trim();
      const size = params.get('size') === '500' ? '500' : '300';
      if (!id) return NextResponse.json({ ok: false, error: '缺少图片 ID' }, { status: 400 });
      const key = `pic:${source}:${id}:${size}`;
      const cached = readCache(key, TTL_PIC) as { url?: string } | null;
      if (cached) return NextResponse.json({ ok: true, ...cached });
      const raw = (await upstream({ types: 'pic', source, id, size })) as { url?: string };
      const data = { url: raw?.url || '' };
      writeCache(key, data);
      return NextResponse.json({ ok: true, ...data });
    }

    if (type === 'lyric') {
      const id = (params.get('id') || '').trim();
      if (!id) return NextResponse.json({ ok: false, error: '缺少歌词 ID' }, { status: 400 });
      const key = `lyric:${source}:${id}`;
      const cached = readCache(key, TTL_PIC);
      if (cached) return NextResponse.json({ ok: true, ...(cached as object) });
      const raw = (await upstream({ types: 'lyric', source, id })) as { lyric?: string; tlyric?: string };
      let lyric = raw?.lyric || '';
      const tlyric = raw?.tlyric || '';
      if (!lyric.trim()) {
        lyric = (await lrclibLyric(params.get('name') || undefined, params.get('artist') || undefined)) || '';
      }
      const data = { lyric, tlyric, thirdParty: !raw?.lyric && Boolean(lyric) };
      writeCache(key, data);
      return NextResponse.json({ ok: true, ...data });
    }

    return NextResponse.json({ ok: false, error: '未知的 type' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : '请求失败';
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
