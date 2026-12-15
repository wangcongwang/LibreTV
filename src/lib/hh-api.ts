import { createHash, randomUUID } from 'node:crypto';
import type { SearchResultItem, SourceConfig, VideoDetail } from './types';

/**
 * HH 影视签名接口适配（与安卓 DirectApi.hh* 对齐）。
 * 站点不是 AppleCMS：/api/mw-movie/anonymous/*，请求头需带
 * sign = sha1(md5(排序参数&key=...&t=...))、t、client-type、deviceId。
 */
const HH_BASE = 'https://m.hhduc.com/api/mw-movie';
const HH_KEY = 'cb808529bae6b6be45ecfab29a4889bc';
const HH_DEVICE = randomUUID();
const HH_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

export function isHhSource(source: Pick<SourceConfig, 'key' | 'url'>): boolean {
  return source.key === 'hhduc' || /hhduc\.com/i.test(source.url || '');
}

function sign(params: Record<string, string>, t: number): string {
  const joined = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== '')
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  const raw = joined ? `${joined}&key=${HH_KEY}&t=${t}` : `key=${HH_KEY}&t=${t}`;
  const md5 = createHash('md5').update(raw, 'utf8').digest('hex');
  return createHash('sha1').update(md5, 'utf8').digest('hex');
}

async function hhGet(path: string, params: Record<string, string>, timeoutMs = 12000): Promise<Record<string, unknown> | null> {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== ''));
  const t = Date.now();
  const query = Object.entries(clean)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  const url = `${HH_BASE}${path}${query ? `?${query}` : ''}`;
  try {
    const res = await fetch(url, {
      headers: {
        'client-type': '3',
        sign: sign(clean, t),
        t: String(t),
        deviceId: HH_DEVICE,
        Referer: 'https://m.hhduc.com/',
        'User-Agent': HH_UA,
        Accept: 'application/json, text/plain, */*',
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function str(obj: Record<string, unknown> | null | undefined, key: string): string {
  const v = obj?.[key];
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

function num(obj: Record<string, unknown> | null | undefined, key: string): number {
  const v = obj?.[key];
  return typeof v === 'number' ? v : Number.parseInt(String(v ?? ''), 10) || 0;
}

export async function hhSearch(source: SourceConfig, keyword: string): Promise<SearchResultItem[]> {
  const root = await hhGet(
    '/anonymous/video/searchByWordPageable',
    { keyword, pageNum: '1', pageSize: '20' },
    8000
  );
  if (num(root, 'code') !== 200) return [];
  const data = root?.data as Record<string, unknown> | undefined;
  const list = Array.isArray(data?.list) ? (data.list as Record<string, unknown>[]) : [];
  const out: SearchResultItem[] = [];
  for (const obj of list) {
    const vodId = str(obj, 'vodId');
    const name = str(obj, 'vodName');
    if (!vodId || !name) continue;
    out.push({
      sourceKey: source.key,
      sourceName: source.name,
      vodId,
      name,
      pic: str(obj, 'vodPic') || undefined,
      typeName: str(obj, 'vodClass') || undefined,
      year: str(obj, 'vodYear') || undefined,
      area: str(obj, 'vodArea') || undefined,
      remarks: str(obj, 'vodRemarks') || undefined,
      sourceUrl: source.url,
    });
  }
  return out;
}

export async function hhDetail(id: string, source: SourceConfig): Promise<VideoDetail> {
  const root = await hhGet('/anonymous/video/detail', { id }, 15000);
  if (num(root, 'code') !== 200) throw new Error(str(root, 'msg') || '影片不存在或已下架');
  const data = root?.data as Record<string, unknown> | undefined;
  if (!data) throw new Error('影片不存在或已下架');

  const rawEpisodes = Array.isArray(data.episodeList) ? (data.episodeList as Record<string, unknown>[]) : [];
  const episodes: string[] = [];
  const episodeNames: string[] = [];
  for (const ep of rawEpisodes) {
    const direct = str(ep, 'playUrl');
    const name = str(ep, 'name') || str(ep, 'title') || str(ep, 'episodeName');
    if (/^https?:\/\//.test(direct)) {
      episodes.push(direct);
    } else {
      const nid = str(ep, 'nid');
      if (!nid) continue;
      episodes.push(`/api/hh-play?id=${encodeURIComponent(id)}&nid=${encodeURIComponent(nid)}`);
    }
    episodeNames.push(name);
  }
  if (episodes.length === 0) throw new Error('未找到播放资源');

  return {
    episodes,
    episodeNames: episodeNames.some(Boolean) ? episodeNames : undefined,
    videoInfo: {
      title: str(data, 'vodName') || undefined,
      cover: str(data, 'vodPic') || undefined,
      desc: str(data, 'vodContent') || undefined,
      typeName: str(data, 'typeName') || str(data, 'vodClass') || undefined,
      year: str(data, 'vodYear') || undefined,
      area: str(data, 'vodArea') || undefined,
      director: str(data, 'vodDirector') || undefined,
      actor: str(data, 'vodActor') || undefined,
      remarks: str(data, 'vodRemarks') || undefined,
      sourceKey: source.key,
      sourceName: source.name,
      sourceUrl: source.url,
    },
  };
}

/** hh://id/nid → 当前账号可播的最高清晰度直链；没有免登录线路时退回第一条。 */
export async function hhResolvePlayback(id: string, nid: string): Promise<string | null> {
  const root = await hhGet('/anonymous/v2/video/episode/url', { id, nid, clientType: '3' }, 15000);
  if (num(root, 'code') !== 200) return null;
  const data = root?.data as Record<string, unknown> | undefined;
  const list = Array.isArray(data?.list) ? (data.list as Record<string, unknown>[]) : [];
  const plays = list
    .map((obj) => ({
      url: str(obj, 'url'),
      needLogin: obj.needLogin === true,
      resolution: num(obj, 'resolution'),
    }))
    .filter((p) => /^https?:\/\//.test(p.url));
  const free = plays.filter((p) => !p.needLogin);
  const best = (free.length ? free : plays).sort((a, b) => b.resolution - a.resolution)[0];
  return best?.url ?? null;
}
