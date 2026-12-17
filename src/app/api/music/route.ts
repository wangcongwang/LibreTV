import { NextResponse } from 'next/server';
import type { Track } from '@/lib/music/types';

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

/** 网易云官方外链兜底：GD 音乐台抽风时，带网易云 ID 的曲目仍能直连取流 */
/** 试听片段体积下限：小于该体积的 mp3 视为 VIP 试听，拒绝使用并继续换源 */
const MIN_FULL_AUDIO_BYTES = 320_000;

async function audioHeadBytes(url: string): Promise<number> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: { 'user-agent': UA, accept: '*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(6_000),
      cache: 'no-store',
    });
    const len = Number(res.headers.get('content-length') ?? 0);
    return Number.isFinite(len) ? len : 0;
  } catch {
    return 0;
  }
}

async function neteaseOuterUrl(id: string): Promise<string> {
  if (!/^\d+$/.test(id)) return '';
  try {
    const res = await fetch(`https://music.163.com/song/media/outer/url?id=${id}.mp3`, {
      headers: { 'user-agent': UA, accept: '*/*' },
      redirect: 'manual',
      signal: AbortSignal.timeout(6_000),
      cache: 'no-store',
    });
    const loc = res.headers.get('location') || '';
    // 无版权/会员曲目会被重定向到 music.163.com/404，这种链接不能算取流成功
    if (!loc.startsWith('http') || loc.includes('music.163.com/404') || !loc.includes('.mp3')) return '';
    // VIP 曲目外链只给一小段试听：HEAD 体积过小就拒绝，继续换酷我/其他源
    const headSize = await audioHeadBytes(loc);
    if (headSize > 0 && headSize < MIN_FULL_AUDIO_BYTES) return '';
    return loc;
  } catch {
    return '';
  }
}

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

const NE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

interface NeTrack {
  id?: number;
  name?: string;
  duration?: number;
  artists?: { name?: string }[];
  album?: { name?: string; picId?: number | string };
}

/**
 * 网易云公开搜索兜底。
 * GD 音乐台整站抽风时，之前只能退到 iTunes 的 30 秒试听，用户听到的全是"试听"；
 * 这里直接走网易云自家搜索接口拿正片曲目（带完整 ID），播放再由 outer 外链兜底，能整首放完。
 */
async function neteaseSearch(name: string, count: number) {
  try {
    const url = new URL('https://music.163.com/api/search/get');
    url.searchParams.set('s', name);
    url.searchParams.set('type', '1');
    url.searchParams.set('limit', String(count));
    url.searchParams.set('offset', '0');
    const res = await fetch(url.toString(), {
      headers: { 'user-agent': NE_UA, referer: 'https://music.163.com/', accept: 'application/json' },
      signal: AbortSignal.timeout(7_000),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { result?: { songs?: NeTrack[] } };
    const songs = data.result?.songs ?? [];
    const clean = (v: string) => v.replace(/\s+/g, '').toLowerCase();
    const q = clean(name);
    // 网易云搜索会把翻唱排在前面：先按「歌手命中 / 歌名完全一致」重排，再保留原始相关度顺序
    const scored = songs
      .filter((song) => song.id && song.name)
      .map((song, index) => {
        const title = clean(String(song.name ?? ''));
        const artists = clean((song.artists ?? []).map((a) => a.name ?? '').join(' '));
        let score = 0;
        if (artists.includes(q)) score += 3;
        if (title === q) score += 3;
        else if (title.startsWith(q) || q.startsWith(title)) score += 1;
        // 翻唱 / 伴奏 / 各种「版」在网易云搜索里权重过高，用户搜原曲时先压一压
        if (/cover|原唱|翻唱|翻自|女声|男声|伴奏|钢琴|dj|remix|片段/i.test(`${title}${artists}`)) score -= 2;
        return { song, score, index };
      })
      .sort((a, b) => b.score - a.score || a.index - b.index);
    return scored
      .map((item) => item.song)
      .filter((song) => song.id && song.name)
      .map((song) => ({
        id: String(song.id),
        name: String(song.name),
        artist: (song.artists ?? []).map((a) => a.name).filter(Boolean).join(' / '),
        album: song.album?.name ?? '',
        picId: song.album?.picId ? String(song.album.picId) : '',
        lyricId: String(song.id),
        source: 'netease' as const,
        duration: song.duration ? Math.round(song.duration / 1000) : undefined,
        cover: `/api/cover?sid=${song.id}&name=${encodeURIComponent(String(song.name ?? ''))}&artist=${encodeURIComponent((song.artists ?? []).map((a) => a.name).filter(Boolean).join(' / '))}`,
      }));
  } catch {
    return [];
  }
}

/** 酷我公开检索 + 直链：完全独立于 GD 的第二路音源，主音源和网易云外链都失效时兜底 */
async function kuwoSearch(name: string, count: number) {
  try {
    const url = new URL('http://search.kuwo.cn/r.s');
    url.searchParams.set('all', name);
    url.searchParams.set('ft', 'music');
    url.searchParams.set('itemset', 'web_2013');
    url.searchParams.set('client', 'kt');
    url.searchParams.set('pn', '0');
    url.searchParams.set('rn', String(count));
    url.searchParams.set('rformat', 'json');
    url.searchParams.set('encoding', 'utf8');
    url.searchParams.set('vipver', '1');
    url.searchParams.set('show_copyright_off', '1');
    const res = await fetch(url.toString(), {
      headers: { 'user-agent': UA, referer: 'http://www.kuwo.cn/', accept: '*/*' },
      signal: AbortSignal.timeout(7_000),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const text = await res.text();
    // 酷我返回的是单引号「JSON」，而且对象没有正规闭合，JSON.parse 用不了：
    // 先定位每个 DC_TARGETID，再往前开窗取歌名/歌手/时长
    const ids: { rid: string; at: number }[] = [];
    const idRe = /'DC_TARGETID':'(\d+)'/g;
    for (let m = idRe.exec(text); m; m = idRe.exec(text)) ids.push({ rid: m[1], at: m.index });
    const pick = (block: string, key: string) => {
      const all = [...block.matchAll(new RegExp(`'${key}':'([^']*)'`, 'g'))];
      const hit = all.length ? all[all.length - 1][1] : '';
      return hit
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/\\\\u0026/g, ' / ')
        .replace(/\\u0026/g, ' / ')
        .trim();
    };
    return ids
      .map(({ rid, at }) => {
        const block = text.slice(Math.max(0, at - 1600), at + 60);
        const songName = pick(block, 'NAME') || pick(block, 'SONGNAME');
        if (!rid || !songName) return null;
        return {
          id: `kuwo:${rid}`,
          name: songName,
          artist: pick(block, 'ARTIST'),
          album: pick(block, 'ALBUM'),
          picId: '',
          lyricId: '',
          source: 'kuwo' as const,
          duration: Number(pick(block, 'DURATION')) || undefined,
          cover: '',
        };
      })
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
  } catch {
    return [];
  }
}

async function kuwoUrl(rid: string): Promise<string> {
  if (!/^\d+$/.test(rid)) return '';
  try {
    const res = await fetch(
      `http://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_${rid}`,
      { headers: { 'user-agent': UA, accept: '*/*' }, signal: AbortSignal.timeout(7_000), cache: 'no-store' }
    );
    if (!res.ok) return '';
    const text = (await res.text()).trim();
    if (!/^https?:\/\//.test(text)) return '';
    return text.replace(/^http:/, 'https:');
  } catch {
    return '';
  }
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

/** 网易云按歌名+歌手反查真实曲目 ID 后取歌词（本地/下载曲目本地 ID 无法直接查歌词时兜底）。 */
async function neteaseLyricByName(name: string, artist: string): Promise<string | null> {
  const trackName = name.trim();
  if (!trackName) return null;
  const artistName = artist.trim();
  const hasArtist = artistName.length > 0 && artistName !== '本地音乐';
  const clean = (value: string) => value.toLowerCase().replace(/[\s\-–—_·•，。、【】（）()《》]+/g, '').trim();
  const targetName = clean(trackName);
  const targetArtist = clean(artistName);
  const queries = [hasArtist ? `${trackName} ${artistName}` : trackName, trackName];
  for (const query of queries) {
    const list = await neteaseSearch(query, 8);
    if (!list.length) continue;
    const best = list
      .filter((c) => {
        const cn = clean(c.name);
        return cn.length > 0 && (cn === targetName || cn.includes(targetName) || targetName.includes(cn));
      })
      .map((c) => {
        const cn = clean(c.name);
        const ca = clean(c.artist);
        let score = 0;
        if (cn === targetName) score += 4;
        if (hasArtist && ca && (ca.includes(targetArtist) || targetArtist.includes(ca))) score += 3;
        if (/cover|原唱|翻唱|翻自|女声|男声|伴奏|钢琴|dj|remix|片段/i.test(`${cn}${ca}`)) score -= 2;
        return { c, score };
      })
      .sort((a, b) => b.score - a.score)[0]?.c;
    if (!best) continue;
    // 优先网易云镜像歌词接口
    for (const host of ['https://api.2leo.top', 'https://api.neteasemusic.davidblackcn.online']) {
      try {
        const data = (await getJson(`${host}/lyric?id=${encodeURIComponent(best.id)}`, 5_000)) as { lrc?: { lyric?: string } };
        const lyric = data?.lrc?.lyric || '';
        if (lyric.trim()) return lyric;
      } catch {
        /* 换下一个镜像 */
      }
    }
    if (gdReady()) {
      try {
        const raw = (await gd({ types: 'lyric', source: 'netease', id: best.id })) as { lyric?: string };
        if (raw?.lyric && raw.lyric.trim()) return raw.lyric;
      } catch {
        /* 忽略，继续下一次尝试 */
      }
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

const NE_API_HOSTS = ['https://api.2leo.top', 'https://api.neteasemusic.davidblackcn.online'];
const TTL_ARTIST = 30 * 60 * 1000;

function artistMatchKey(value: string): string {
  return value.toLowerCase().replace(/[\s\-–—_·•，。、【】（）()《》&/,、]+/g, '').trim();
}

interface NeArtistSongsData {
  artistId: string;
  name: string;
  avatar: string;
  list: Track[];
}

type NeSongRaw = {
  id?: number | string;
  name?: string;
  ar?: { name?: string }[];
  al?: { name?: string; picUrl?: string };
  dt?: number;
};

/** 网易 /artist/songs 单页限制 50 条且返回结果需要校验歌手归属，否则镜像偶发串数据会把别人的歌当成该歌手。 */
const ARTIST_PAGE_SIZE = 50;
const ARTIST_MAX_PAGES = 12;

function songBelongsToArtist(so: NeSongRaw, acceptedKeys: Set<string>): boolean {
  const ar = so.ar ?? [];
  for (const a of ar) {
    const k = artistMatchKey(String(a?.name ?? ''));
    if (k && acceptedKeys.has(k)) return true;
  }
  return false;
}

async function neteaseArtistSongs(name: string): Promise<NeArtistSongsData | null> {
  const key = `artist:${artistMatchKey(name)}`;
  const cached = readCache(key, TTL_ARTIST) as NeArtistSongsData | null;
  if (cached) return cached;
  const target = artistMatchKey(name);
  for (const host of NE_API_HOSTS) {
    try {
      const search = (await getJson(
        `${host}/cloudsearch?keywords=${encodeURIComponent(name)}&limit=5&type=100`,
        8_000,
      )) as {
        result?: {
          artists?: {
            id?: number | string;
            name?: string;
            alias?: string[];
            img1v1Url?: string;
            picUrl?: string;
            musicSize?: number;
          }[];
        };
      };
      const artists = search.result?.artists ?? [];
      let best: (typeof artists)[number] | null = null;
      let bestScore = -1;
      for (const a of artists) {
        if (!a?.id || !a?.name) continue;
        const cn = artistMatchKey(a.name);
        let score = cn === target ? 100 : cn.includes(target) || target.includes(cn) ? 65 : 0;
        for (const alias of a.alias ?? []) {
          const ak = artistMatchKey(String(alias));
          if (ak && (ak === target || target.includes(ak) || ak.includes(target))) score = Math.max(score, 85);
        }
        if (score <= 0) continue;
        score += Math.min(20, Math.floor((a.musicSize ?? 0) / 50));
        if (score > bestScore) {
          bestScore = score;
          best = a;
        }
      }
      if (!best) continue;
      const artistId = String(best.id);
      const acceptedKeys = new Set<string>();
      acceptedKeys.add(target);
      acceptedKeys.add(artistMatchKey(String(best.name ?? '')));
      for (const alias of best.alias ?? []) {
        const ak = artistMatchKey(String(alias));
        if (ak) acceptedKeys.add(ak);
      }

      const fetchPage = async (offset: number): Promise<NeSongRaw[]> => {
        try {
          const raw = (await getJson(
            `${host}/artist/songs?id=${encodeURIComponent(artistId)}&limit=${ARTIST_PAGE_SIZE}&offset=${offset}&_t=${Date.now()}${offset}`,
            12_000,
          )) as { songs?: NeSongRaw[]; more?: boolean; total?: number };
          return (raw.songs ?? []).filter((so) => so && so.id && so.name && songBelongsToArtist(so, acceptedKeys));
        } catch {
          return [];
        }
      };

      const firstRaw = (await getJson(
        `${host}/artist/songs?id=${encodeURIComponent(artistId)}&limit=${ARTIST_PAGE_SIZE}&offset=0&_t=${Date.now()}`,
        12_000,
      )) as { songs?: NeSongRaw[]; more?: boolean; total?: number };
      const firstPage = (firstRaw.songs ?? []).filter((so) => so && so.id && so.name && songBelongsToArtist(so, acceptedKeys));
      if (!firstPage.length) continue;

      const totalNum = typeof firstRaw.total === 'number' ? firstRaw.total : 0;
      let pageCount = ARTIST_MAX_PAGES;
      if (totalNum > 0) pageCount = Math.min(ARTIST_MAX_PAGES, Math.ceil(Math.min(totalNum, 600) / ARTIST_PAGE_SIZE));
      else if (firstRaw.more === false) pageCount = 1;

      const restOffsets: number[] = [];
      for (let page = 1; page < pageCount; page++) restOffsets.push(page * ARTIST_PAGE_SIZE);
      const restPages = await Promise.all(restOffsets.map((offset) => fetchPage(offset)));
      const allPages: NeSongRaw[][] = [firstPage, ...restPages];

      const list: Track[] = [];
      const seen = new Set<string>();
      for (const songs of allPages) {
        for (const so of songs) {
          const id = String(so.id ?? '');
          const title = String(so.name ?? '');
          if (!id || !title || seen.has(id)) continue;
          seen.add(id);
          const artist = (so.ar ?? []).map((a) => a.name ?? '').filter(Boolean).join(' / ');
          const album = so.al?.name ?? '';
          const rawPic = String(so.al?.picUrl ?? '');
          const cover = rawPic.replace(/^http:\/\//, 'https://');
          const dt = Number(so.dt ?? 0);
          list.push({
            id,
            name: title,
            artist,
            album,
            source: 'netease',
            lyricId: id,
            duration: dt > 0 ? Math.round(dt / 1000) : undefined,
            cover: cover.startsWith('http') ? cover : undefined,
          });
          if (list.length >= 600) break;
        }
        if (list.length >= 600) break;
      }
      if (list.length) {
        const rawAvatar = String(best.img1v1Url || best.picUrl || '');
        const data: NeArtistSongsData = {
          artistId,
          name: String(best.name ?? name),
          avatar: rawAvatar.replace(/^http:\/\//, 'https://'),
          list,
        };
        writeCache(key, data);
        return data;
      }
    } catch {
      /* 换下一个镜像 */
    }
  }
  return null;
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const type = params.get('type') || 'search';
  const source = params.get('source') || 'netease';

  try {
    if (type === 'artist') {
      const name = (params.get('name') || '').trim();
      if (!name) return NextResponse.json({ ok: false, error: '缺少歌手名称' }, { status: 400 });
      const data = await neteaseArtistSongs(name);
      if (!data) return NextResponse.json({ ok: false, error: '暂未找到该歌手的完整曲目' });
      return NextResponse.json({
        ok: true,
        artistId: data.artistId,
        name: data.name,
        avatar: data.avatar,
        list: data.list,
      });
    }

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

      // 次级兜底：网易云自家搜索（整首可播，不是试听）
      const native = await neteaseSearch(name, count);
      if (native.length) {
        writeCache(`search:netease-native:${name}:${count}`, native);
        return NextResponse.json({ ok: true, list: native, source: 'netease', trial: false });
      }

      // 第三路：酷我（独立接口，曲库和网易云互补）
      const kuwo = await kuwoSearch(name, count);
      if (kuwo.length) {
        writeCache(`search:kuwo-native:${name}:${count}`, kuwo);
        return NextResponse.json({ ok: true, list: kuwo, source: 'kuwo', trial: false });
      }

      // 最后兜底：iTunes 30s 试听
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
      // 酷我自有 ID（kuwo:1234567）直接走酷我直链接口，不依赖 GD
      if (id.startsWith('kuwo:')) {
        const direct = await kuwoUrl(id.slice('kuwo:'.length));
        if (direct) return NextResponse.json({ ok: true, url: direct, br: 320 });
        return NextResponse.json({ ok: false, error: '该曲目暂无可用音源' });
      }
      if (!SOURCES.has(source)) return NextResponse.json({ ok: false, error: '不支持的音乐源' }, { status: 400 });
      if (!QUALITIES.has(br)) return NextResponse.json({ ok: false, error: '不支持的音质' }, { status: 400 });

      const key = `url:${source}:${id}:${br}`;
      const cached = readCache(key, TTL_URL) as { url?: string } | null;
      if (cached) return NextResponse.json({ ok: true, ...cached });
      let raw: { url?: string; br?: number; size?: number } = {};
      try {
        raw = (await gd({ types: 'url', source, id, br })) as { url?: string; br?: number; size?: number };
      } catch {
        raw = {};
      }
      // 主音源挂了也别放弃：网易云自家外链对带 ID 的曲目通常是通的
      if (!raw?.url && source === 'netease') {
        const outer = await neteaseOuterUrl(id);
        if (outer) raw = { url: outer, br: 128 };
      }
      // 主音源返回的若是 VIP 试听片段（体积过小），同样视为不可用，继续走换源兜底
      if (raw?.url && !raw.url.startsWith('/')) {
        const rawSize = await audioHeadBytes(raw.url);
        if (rawSize > 0 && rawSize < MIN_FULL_AUDIO_BYTES) raw = {};
      }
      const data = { url: raw?.url || '', br: raw?.br ?? Number(br), size: raw?.size };
      writeCache(key, data);
      if (!data.url) {
        // 换源兜底：这首歌在这个平台没版权（会员/下架），按歌名去酷我再找一次
        const qName = (params.get('name') || '').trim();
        const qArtist = (params.get('artist') || '').trim();
        if (qName) {
          const alt = await kuwoSearch(`${qName} ${qArtist}`.trim(), 5);
          for (const item of alt.slice(0, 3)) {
            const direct = await kuwoUrl(item.id.slice('kuwo:'.length));
            if (direct) {
              // 酷我 antiserver 对 VIP 曲目也只给十几秒试听，体积过小同样拒绝
              const directSize = await audioHeadBytes(direct);
              if (directSize === 0 || directSize >= MIN_FULL_AUDIO_BYTES) {
                return NextResponse.json({ ok: true, url: direct, br: 320, via: 'kuwo' });
              }
            }
          }
        }
        return NextResponse.json({ ok: false, error: '该曲目暂无可用音源' });
      }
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
      const rawId = (params.get('id') || '').trim();
      const rawSource = (params.get('source') || 'netease').trim();
      const source = rawSource === 'meting' ? 'netease' : rawSource;
      const name = (params.get('name') || '').trim();
      const artist = (params.get('artist') || '').trim();
      const isLocalId = !rawId || rawId.startsWith('music_') || rawId.startsWith('local_') ||
        rawId.startsWith('dl_') || source === 'local';
      const id = isLocalId ? '' : rawId;
      if (!id && !name) return NextResponse.json({ ok: false, error: '缺少歌词 ID' }, { status: 400 });
      const key = id ? `lyric:${source}:${id}` : `lyric:name:${name}:${artist}`;
      const cached = readCache(key, TTL_PIC) as object | null;
      if (cached) return NextResponse.json({ ok: true, ...cached });
      let lyric = '';
      let tlyric = '';
      let thirdParty = false;
      if (id && source !== 'itunes') {
        try {
          const raw = (await gd({ types: 'lyric', source, id })) as { lyric?: string; tlyric?: string };
          lyric = raw?.lyric || '';
          tlyric = raw?.tlyric || '';
        } catch {
          /* 主音源失败继续按名反查 */
        }
      }
      if (!lyric.trim() && name) {
        // 本地已下载歌曲 / 本地任务 ID / iTunes 试听曲目：按歌名+歌手反查网易云真实曲目 ID
        const byName = await neteaseLyricByName(name, artist);
        if (byName) {
          lyric = byName;
          thirdParty = true;
        }
      }
      if (!lyric.trim() && name) {
        const lrclib = await lrclibLyric(name || undefined, artist || undefined);
        if (lrclib) {
          lyric = lrclib;
          thirdParty = true;
        }
      }
      const data = { lyric, tlyric, thirdParty };
      if (lyric.trim() || !name) writeCache(key, data);
      return NextResponse.json({ ok: true, ...data });
    }

    return NextResponse.json({ ok: false, error: '未知的 type' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : '请求失败';
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
