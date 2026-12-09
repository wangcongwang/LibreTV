import { NextResponse } from 'next/server';

/**
 * 音乐接口代理（服务端）：
 * 1. 主音源：GD 音乐台（https://music-api.gdstudio.xyz/api.php），提供搜索 / 取流 / 封面 / 歌词；
 * 2. 兜底音源：Apple iTunes Search（免 key 的公开接口），只提供 30s 试听片段与 600px 封面。
 *
 * 为什么走服务端：
 * - 浏览器直连第三方接口受 CORS 限制，且会把第三方频率限制直接暴露给每个用户；
 * - 服务端可做短时缓存，并在主音源整站不可用时自动降级到试听，避免页面空白。
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPSTREAM = 'https://music-api.gdstudio.xyz/api.php';
const ITUNES = 'https://itunes.apple.com';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const SOURCES = new Set(['netease', 'joox', 'bilibili', 'tencent', 'kuwo', 'qobuz', 'tidal']);
const QUALITIES = new Set(['128', '192', '320', '740', '999']);

type CacheItem = { at: number; data: unknown };
const cache = new Map<string, CacheItem>();
const TTL_SEARCH = 10 * 60 * 1000;
const TTL_PIC = 12 * 60 * 60 * 1000;
const TTL_URL = 5 * 60 * 1000;
const MAX_CACHE = 600;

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

async function getJson(url: string, timeout = 8_000): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json' },
    signal: AbortSignal.timeout(timeout),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`上游返回 ${res.status}`);
  return res.json();
}

/**
 * 主音源熔断：GD 音乐台整站挂掉时（如 521），首个请求失败后 10 分钟内直接跳过，
 * 否则每次点播都要把 7 个音源逐个超时等待，播放会卡上半分钟。
 */
const GD_COOLDOWN = 10 * 60 * 1000;
let gdDownUntil = 0;

function gdReady(): boolean {
  return Date.now() > gdDownUntil;
}

async function gd(params: Record<string, string>, timeout = 3_500): Promise<unknown> {
  if (!gdReady()) throw new Error('主音源暂不可用');
  const url = new URL(UPSTREAM);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  try {
    return await getJson(url.toString(), timeout);
  } catch (err) {
    gdDownUntil = Date.now() + GD_COOLDOWN;
    throw err;
  }
}

interface RawTrack {
  id?: string | number;
  name?: string;
  artist?: string | string[];
  album?: string;
  pic_id?: string | number;
  lyric_id?: string | number;
  source?: string;
  duration?: number;
}

function normalizeGdTrack(raw: RawTrack, fallbackSource: string) {
  const artist = Array.isArray(raw.artist) ? raw.artist.filter(Boolean).join(' / ') : String(raw.artist ?? '');
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    artist,
    album: String(raw.album ?? ''),
    picId: String(raw.pic_id ?? ''),
    lyricId: String(raw.lyric_id ?? raw.id ?? ''),
    source: (raw.source || fallbackSource) as string,
    duration: typeof raw.duration === 'number' ? raw.duration : undefined,
  };
}

interface ItunesTrack {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
}

function normalizeItunesTrack(raw: ItunesTrack) {
  if (!raw.trackId || !raw.trackName) return null;
  return {
    id: `itunes-${raw.trackId}`,
    name: raw.trackName,
    artist: raw.artistName || '',
    album: raw.collectionName || '',
    picId: '',
    lyricId: '',
    source: 'itunes' as const,
    duration: raw.trackTimeMillis ? Math.round(raw.trackTimeMillis / 1000) : undefined,
    cover: raw.artworkUrl100 ? raw.artworkUrl100.replace('100x100', '600x600') : '',
    previewUrl: raw.previewUrl || '',
    preview: true,
  };
}

async function iTunesSearch(name: string, count: number): Promise<ReturnType<typeof normalizeItunesTrack>[]> {
  const attempts = ['cn', 'us', ''];
  for (const country of attempts) {
    try {
      const url = new URL(`${ITUNES}/search`);
      url.searchParams.set('term', name);
      url.searchParams.set('media', 'music');
      url.searchParams.set('entity', 'song');
      url.searchParams.set('limit', String(count));
      if (country) url.searchParams.set('country', country);
      const data = (await getJson(url.toString())) as { results?: ItunesTrack[] };
      const list = (data.results ?? []).map(normalizeItunesTrack).filter((t): t is NonNullable<typeof t> => Boolean(t));
      if (list.length) return list;
    } catch {
      /* 换下一个国家区 */
    }
  }
  return [];
}

/** 第三方歌词兜底：上游没有歌词时尝试 LRCLIB（免费、无需密钥） */
async function lrclibLyric(name?: string, artist?: string): Promise<string | null> {
  if (!name) return null;
  // iTunes 里的歌名常带「(Live)」「- Single」等后缀，歌手也可能对不上，
  // 这里逐级放宽：歌名+歌手 → 纯歌名 → 全文搜索，命中带时间轴的歌词就返回
  const clean = (value: string) =>
    value
      .replace(/[（(【\[].*?[)）】\]]/g, ' ')
      .replace(/\s*-\s*(Single|EP|Live|Remaster(ed)?)\s*$/i, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const trackName = clean(name);
  const attempts: Record<string, string>[] = [];
  if (artist && clean(artist)) attempts.push({ track_name: trackName, artist_name: clean(artist) });
  attempts.push({ track_name: trackName });
  attempts.push({ q: `${trackName} ${clean(artist || '')}`.trim() });

  for (const params of attempts) {
    try {
      const url = new URL('https://lrclib.net/api/search');
      for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
      const data = (await getJson(url.toString(), 5_000)) as { syncedLyrics?: string | null }[];
      const hit = Array.isArray(data) ? data.find((item) => item.syncedLyrics) : null;
      if (hit?.syncedLyrics) return hit.syncedLyrics;
    } catch {
      /* 换下一种查法 */
    }
  }
  return null;
}

async function itunesLookup(trackId: string): Promise<ItunesTrack | null> {
  const key = `itunes:lookup:${trackId}`;
  const cached = readCache(key, TTL_PIC) as ItunesTrack | null;
  if (cached) return cached;
  try {
    const data = (await getJson(`${ITUNES}/lookup?id=${encodeURIComponent(trackId)}`)) as { results?: ItunesTrack[] };
    const hit = data.results?.[0] ?? null;
    if (hit) writeCache(key, hit);
    return hit;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const type = params.get('type') || 'search';
  const source = params.get('source') || 'netease';

  try {
    if (type === 'search') {
      const name = (params.get('name') || '').trim();
      if (!name) return NextResponse.json({ ok: false, error: '缺少搜索关键字' }, { status: 400 });
      const count = Math.min(Math.max(Number(params.get('count')) || 24, 1), 50);
      const key = `search:${source}:${name}:${count}`;
      const cached = readCache(key, TTL_SEARCH) as unknown[] | null;
      if (cached && cached.length) return NextResponse.json({ ok: true, list: cached });

      // 主音源：按源顺序自动换源，并把关键字逐步放宽（"深夜 emo" -> "深夜"）
      const keywords = [
        name,
        name.split(/[\s，,、·]+/).filter(Boolean).sort((a, b) => b.length - a.length)[0],
      ].filter((k, i, arr): k is string => Boolean(k) && arr.indexOf(k) === i);
      const order = [source, ...Array.from(SOURCES).filter((s) => s !== source)];
      let list: ReturnType<typeof normalizeGdTrack>[] = [];
      let usedSource = source;
      for (const kw of keywords) {
        for (const s of order) {
          if (!SOURCES.has(s)) continue;
          try {
            const raw = await gd({ types: 'search', source: s, name: kw, count: String(count), pages: '1' }, 5_000);
            const got = Array.isArray(raw)
              ? raw.map((item) => normalizeGdTrack(item as RawTrack, s)).filter((t) => t.id && t.name)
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
      if (list.length) {
        writeCache(`search:${usedSource}:${name}:${count}`, list);
        return NextResponse.json({ ok: true, list, source: usedSource, trial: false });
      }

      // 兜底：iTunes 30s 试听
      const trial = await iTunesSearch(name, count);
      if (trial.length) {
        writeCache(key, trial);
        return NextResponse.json({ ok: true, list: trial, source: 'itunes', trial: true });
      }
      return NextResponse.json({ ok: false, error: '音乐接口暂时不可用，请稍后再试' }, { status: 503 });
    }

    if (type === 'url') {
      const id = (params.get('id') || '').trim();
      const br = params.get('br') || '320';
      if (!id) return NextResponse.json({ ok: false, error: '缺少曲目 ID' }, { status: 400 });
      if (id.startsWith('itunes-')) {
        const hit = await itunesLookup(id.slice('itunes-'.length));
        if (hit?.previewUrl) return NextResponse.json({ ok: true, url: hit.previewUrl, br: 128, trial: true });
        return NextResponse.json({ ok: false, error: '该曲目暂无试听片段' });
      }
      if (!SOURCES.has(source)) return NextResponse.json({ ok: false, error: '不支持的音乐源' }, { status: 400 });
      if (!QUALITIES.has(br)) return NextResponse.json({ ok: false, error: '不支持的音质' }, { status: 400 });

      const key = `url:${source}:${id}:${br}`;
      const cached = readCache(key, TTL_URL) as { url?: string } | null;
      if (cached) return NextResponse.json({ ok: true, ...cached });
      const raw = (await gd({ types: 'url', source, id, br })) as { url?: string; br?: number; size?: number };
      const data = { url: raw?.url || '', br: raw?.br ?? Number(br), size: raw?.size };
      writeCache(key, data);
      if (!data.url) return NextResponse.json({ ok: false, error: '该曲目暂无可用音源' });
      return NextResponse.json({ ok: true, ...data });
    }

    if (type === 'pic') {
      const id = (params.get('id') || '').trim();
      if (!id) return NextResponse.json({ ok: false, error: '缺少图片 ID' }, { status: 400 });
      if (id.startsWith('itunes-')) {
        const hit = await itunesLookup(id.slice('itunes-'.length));
        return NextResponse.json({ ok: true, url: hit?.artworkUrl100?.replace('100x100', '600x600') || '' });
      }
      const size = params.get('size') === '500' ? '500' : '300';
      const key = `pic:${source}:${id}:${size}`;
      const cached = readCache(key, TTL_PIC) as { url?: string } | null;
      if (cached) return NextResponse.json({ ok: true, ...cached });
      const raw = (await gd({ types: 'pic', source, id, size })) as { url?: string };
      const data = { url: raw?.url || '' };
      writeCache(key, data);
      return NextResponse.json({ ok: true, ...data });
    }

    if (type === 'lyric') {
      const id = (params.get('id') || '').trim();
      if (!id) return NextResponse.json({ ok: false, error: '缺少歌词 ID' }, { status: 400 });
      if (id.startsWith('itunes-')) {
        const lyric = (await lrclibLyric(params.get('name') || undefined, params.get('artist') || undefined)) || '';
        return NextResponse.json({ ok: true, lyric, tlyric: '', thirdParty: true });
      }
      const key = `lyric:${source}:${id}`;
      const cached = readCache(key, TTL_PIC) as object | null;
      if (cached) return NextResponse.json({ ok: true, ...cached });
      const raw = (await gd({ types: 'lyric', source, id })) as { lyric?: string; tlyric?: string };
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
