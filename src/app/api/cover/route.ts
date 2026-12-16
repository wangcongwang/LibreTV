import { NextResponse } from 'next/server';

/**
 * 封面图跳转接口。
 *
 * 曲库里的歌只存了歌名/歌手/专辑（外加部分 picId），没有可直接放进 <img> 的封面地址；
 * 网易云的图片链接必须先用 pic_id 换一次，搜索结果里的 pic_id 又得先搜一遍。
 * 这里把「按 picId 取图」和「按歌名+歌手取图」都收在服务端，命中后 302 到 CDN 原图，
 * 浏览器后续直接走 CDN 缓存，不再经过我们。
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPSTREAM = 'https://music-api.gdstudio.xyz/api.php';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const FALLBACK = '/icons/cover-fallback.svg';

type CacheItem = { at: number; url: string };
const cache = new Map<string, CacheItem>();
const TTL = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE = 4000;
/** 上游 GD 整站故障时熔断 10 分钟，后续直接走 Apple 兜底，避免每张图都等超时 */
let gdDownUntil = 0;

function read(key: string): string | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL) {
    cache.delete(key);
    return null;
  }
  return hit.url;
}

function write(key: string, url: string) {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), url });
}

async function gd(params: Record<string, string>): Promise<unknown> {
  if (Date.now() < gdDownUntil) throw new Error('上游熔断中');
  const url = new URL(UPSTREAM);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  try {
    const res = await fetch(url.toString(), {
      headers: { 'user-agent': UA, accept: 'application/json' },
      signal: AbortSignal.timeout(4_000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`上游返回 ${res.status}`);
    const text = await res.text();
    if (!text.trim().startsWith('[') && !text.trim().startsWith('{')) throw new Error('上游返回非 JSON');
    return JSON.parse(text);
  } catch (err) {
    gdDownUntil = Date.now() + 10 * 60 * 1000;
    throw err;
  }
}

async function picUrl(picId: string): Promise<string> {
  const raw = (await gd({ types: 'pic', source: 'netease', id: picId, size: '300' })) as { url?: string };
  return raw?.url || '';
}

/** 按歌名 + 歌手搜一次 pic_id（歌手对上优先，其次同名曲） */
async function searchPicId(name: string, artist: string): Promise<string> {
  const clean = (v: string) => v.replace(/\s+/g, '').toLowerCase();
  const queries = [`${name} ${artist}`.trim(), name, artist].filter(Boolean);
  for (const q of queries) {
    try {
      const raw = (await gd({ types: 'search', source: 'netease', name: q, count: '10' })) as {
        name?: unknown;
        artist?: unknown;
        pic_id?: string | number;
      }[];
      if (!Array.isArray(raw)) continue;
      const list = raw.filter((t) => t?.pic_id);
      if (!list.length) continue;
      const text = (v: unknown) => [].concat(v as never).filter(Boolean).join(' / ');
      const exact = list.find((t) => clean(text(t.name)) === clean(name));
      const sameArtist = list.find((t) => clean(text(t.artist)).includes(clean(artist || '')));
      const pick = exact || sameArtist || list[0];
      if (pick?.pic_id) return String(pick.pic_id);
    } catch {
      /* 换下一个关键词 */
    }
  }
  return '';
}

/** 网易云拿不到图时用 Apple 的专辑图兜底（iTunes 搜索结果必带 600x600 封面） */
async function itunesArt(name: string, artist: string): Promise<string> {
  const term = `${name} ${artist}`.trim();
  if (!term) return '';
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', term);
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', '8');
    const res = await fetch(url.toString(), {
      headers: { 'user-agent': UA, accept: 'application/json' },
      signal: AbortSignal.timeout(4_000),
      cache: 'no-store',
    });
    if (!res.ok) return '';
    const data = (await res.json()) as { results?: { trackName?: string; artworkUrl100?: string }[] };
    const list = (data.results || []).filter((r) => r.artworkUrl100);
    if (!list.length) return '';
    const clean = (v: string) => v.replace(/\s+/g, '').toLowerCase();
    const exact = list.find((r) => clean(r.trackName || '') === clean(name));
    const art = (exact || list[0]).artworkUrl100!;
    return art.replace('100x100', '600x600');
  } catch {
    return '';
  }
}

/** 按歌曲 ID 取专辑图：网易云公开详情接口直接给 CDN 原图，不依赖 GD */
async function neteaseSongPic(songId: string): Promise<string> {
  if (!/^\d+$/.test(songId)) return '';
  try {
    const res = await fetch(`https://music.163.com/api/song/detail?ids=%5B${songId}%5D`, {
      headers: { 'user-agent': UA, referer: 'https://music.163.com/', accept: 'application/json' },
      signal: AbortSignal.timeout(6_000),
      cache: 'no-store',
    });
    if (!res.ok) return '';
    const data = (await res.json()) as { songs?: { album?: { picUrl?: string } }[] };
    return data.songs?.[0]?.album?.picUrl || '';
  } catch {
    return '';
  }
}

const NE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/**
 * 网易云公开搜索兜底：GD 音乐台整站不可用时（503 等），按「歌名 + 歌手」搜一首最匹配的，
 * 再查歌曲详情拿专辑原图。曲库里的 picId 封面（/api/cover?id=…）因此也能出图，不再全部退成占位图。
 */
async function neteaseSearchPicUrl(name: string, artist: string): Promise<string> {
  const nm = name.trim();
  if (!nm) return '';
  const clean = (v: string) => v.replace(/\s+/g, '').toLowerCase();
  const queries = [`${nm} ${artist}`.trim(), nm].filter((q, i, arr) => q && arr.indexOf(q) === i);
  for (const q of queries) {
    try {
      const url = new URL('https://music.163.com/api/search/get');
      url.searchParams.set('s', q);
      url.searchParams.set('type', '1');
      url.searchParams.set('limit', '10');
      url.searchParams.set('offset', '0');
      const res = await fetch(url.toString(), {
        headers: { 'user-agent': NE_UA, referer: 'https://music.163.com/', accept: 'application/json' },
        signal: AbortSignal.timeout(6_000),
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        result?: { songs?: { id?: number; name?: string; artists?: { name?: string }[] }[] };
      };
      const songs = (data.result?.songs || []).filter((s) => s?.id && s?.name);
      if (!songs.length) continue;
      const scored = songs
        .map((song, index) => {
          const title = clean(String(song.name || ''));
          const singers = clean((song.artists || []).map((a) => a.name || '').join(' '));
          let score = 0;
          if (title === clean(nm)) score += 3;
          else if (title.includes(clean(nm)) || clean(nm).includes(title)) score += 1;
          if (artist && singers.includes(clean(artist))) score += 3;
          if (/cover|原唱|翻唱|翻自|伴奏|钢琴|dj|remix|片段/i.test(`${title}${singers}`)) score -= 2;
          return { song, index, score };
        })
        .sort((a, b) => b.score - a.score || a.index - b.index);
      const pic = await neteaseSongPic(String(scored[0].song.id));
      if (pic) return pic;
    } catch {
      /* 换下一个关键词 */
    }
  }
  return '';
}

/** 302 到外链图片地址；本站占位图用相对 Location，避免生产环境拼出 http://localhost 的跳转地址 */
function redirectTo(url: string) {
  if (!/^https?:\/\//i.test(url)) {
    return new NextResponse(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
  }
  return NextResponse.redirect(url, {
    status: 302,
    headers: { 'cache-control': 'public, max-age=604800, stale-while-revalidate=86400' },
  });
}

function fallbackRedirect() {
  return redirectTo(FALLBACK);
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = (params.get('id') || '').trim();
  const sid = (params.get('sid') || '').trim();
  const name = (params.get('name') || '').trim();
  const artist = (params.get('artist') || '').trim();
  const key = sid ? `sid:${sid}` : id ? `id:${id}` : name ? `q:${name}:${artist}` : '';

  if (!key) return fallbackRedirect();

  const hit = read(key);
  if (hit) return redirectTo(hit);

  try {
    if (sid) {
      let url = await neteaseSongPic(sid);
      if (!url) url = await neteaseSearchPicUrl(name, artist);
      if (!url) url = await itunesArt(name, artist);
      if (!url) return fallbackRedirect();
      write(key, url);
      return redirectTo(url);
    }
    let picId = id;
    if (!picId) picId = await searchPicId(name, artist);
    let url = '';
    if (picId) {
      try {
        url = await picUrl(picId);
      } catch {
        url = '';
      }
    }
    // GD 音乐台挂掉时 picId 换不到图：用网易云搜索按「歌名 + 歌手」兜底，再换 Apple 专辑图，避免全部露占位图
    if (!url) url = await neteaseSearchPicUrl(name, artist);
    if (!url) url = await itunesArt(name, artist);
    if (!url) return fallbackRedirect();
    write(key, url);
    // 顺手把 picId 也写进缓存，后续同一首歌不用再搜
    if (picId && picId !== id) write(`id:${picId}`, url);
    return redirectTo(url);
  } catch {
    try {
      const art = (await neteaseSearchPicUrl(name, artist)) || (await itunesArt(name, artist));
      if (art) {
        write(key, art);
        return redirectTo(art);
      }
    } catch {
      /* 忽略 */
    }
    return fallbackRedirect();
  }
}
