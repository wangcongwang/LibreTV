import { NextResponse } from 'next/server';
import { Readable } from 'node:stream';
import crypto from 'node:crypto';
import { guardRequest } from '@/lib/api-guard';
import { isBlockedByDNS, isValidProxyUrl } from '@/lib/ssrf';
import { hhResolvePlayback } from '@/lib/hh-api';

/**
 * 服务器中转下载：/api/download?url=<m3u8|mp4|ts>&title=<文件名>&format=MP4
 *
 * 为什么需要它：浏览器的分片断点下载依赖 Cache Storage，只在安全上下文
 * （HTTPS / localhost）存在。站点跑在 http://IP:端口 时 caches 为 undefined，
 * 客户端下载链路直接不可用。这里由服务器拉流、按 HLS 清单顺序拼接后
 * 以 attachment 流式返回，浏览器 / 安卓 DownloadManager 用自己的下载器落盘。
 *
 * 支持：主清单选最高码率、AES-128 解密、EXT-X-MAP 初始化段、BYTERANGE。
 * 不支持的：需要特殊 DRM 的清单（会原样失败）。
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UA =
  process.env.USER_AGENT ||
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const SEGMENT_TIMEOUT_MS = 25_000;
const MAX_SEGMENTS = 6000;

interface Segment {
  uri: string;
  key?: { uri: string; iv?: Buffer };
  map?: string;
  range?: { length: number; offset: number };
  seq: number;
}

function resolveUri(base: string, uri: string): string {
  return new URL(uri.trim(), base).toString();
}

function parseAttrs(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  const body = line.slice(line.indexOf(':') + 1);
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    out[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return out;
}

async function fetchText(url: string, referer?: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, referer: referer || new URL(url).origin + '/' },
    signal: AbortSignal.timeout(SEGMENT_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`清单拉取失败 ${res.status}`);
  return res.text();
}

/** 主清单时挑选带宽最高的变体 */
async function resolveMediaPlaylist(url: string, text: string, referer?: string): Promise<{ url: string; text: string }> {
  if (!text.includes('#EXT-X-STREAM-INF')) return { url, text };
  const lines = text.split(/\r?\n/);
  let best: { bandwidth: number; uri: string } | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
    const attrs = parseAttrs(lines[i]);
    const bandwidth = Number(attrs.BANDWIDTH || attrs['AVERAGE-BANDWIDTH'] || 0);
    const next = lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
    if (!next) continue;
    if (!best || bandwidth > best.bandwidth) best = { bandwidth, uri: next };
  }
  if (!best) throw new Error('清单中没有可用清晰度');
  const variantUrl = resolveUri(url, best.uri);
  return { url: variantUrl, text: await fetchText(variantUrl, referer) };
}

function parseMediaPlaylist(baseUrl: string, text: string): { segments: Segment[]; fmp4: boolean } {
  const segments: Segment[] = [];
  let key: Segment['key'];
  let map: string | undefined;
  let range: Segment['range'];
  let lastEnd = 0;
  let seq = 0;
  let fmp4 = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-KEY:')) {
      const attrs = parseAttrs(line);
      if (!attrs.METHOD || attrs.METHOD === 'NONE') {
        key = undefined;
      } else if (attrs.METHOD === 'AES-128' && attrs.URI) {
        key = {
          uri: resolveUri(baseUrl, attrs.URI),
          iv: attrs.IV ? Buffer.from(attrs.IV.replace(/^0x/i, ''), 'hex') : undefined,
        };
      }
      continue;
    }
    if (line.startsWith('#EXT-X-MAP:')) {
      const attrs = parseAttrs(line);
      if (attrs.URI) {
        map = resolveUri(baseUrl, attrs.URI);
        fmp4 = true;
      }
      continue;
    }
    if (line.startsWith('#EXT-X-BYTERANGE:')) {
      const [len, off] = line.slice('#EXT-X-BYTERANGE:'.length).split('@');
      const length = Number(len);
      const offset = off ? Number(off) : lastEnd;
      if (Number.isFinite(length)) range = { length, offset: Number.isFinite(offset) ? offset : 0 };
      continue;
    }
    if (line.startsWith('#')) continue;
    if (segments.length >= MAX_SEGMENTS) break;
    segments.push({
      uri: resolveUri(baseUrl, line),
      key,
      map: segments.length === 0 ? map : undefined,
      range,
      seq,
    });
    lastEnd = range ? range.offset + range.length : 0;
    range = undefined;
    seq += 1;
  }
  return { segments, fmp4 };
}

async function fetchBuffer(url: string, range?: { length: number; offset: number }, attempt = 0, referer?: string): Promise<Buffer> {
  try {
    const res = await fetch(url, {
      headers: {
        'user-agent': UA,
        referer: referer || new URL(url).origin + '/',
        ...(range ? { range: `bytes=${range.offset}-${range.offset + range.length - 1}` } : {}),
      },
      signal: AbortSignal.timeout(SEGMENT_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`分片 ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  } catch (err) {
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      return fetchBuffer(url, range, attempt + 1, referer);
    }
    throw err;
  }
}

const keyCache = new Map<string, Buffer>();

async function getKey(uri: string, referer?: string): Promise<Buffer> {
  const hit = keyCache.get(uri);
  if (hit) return hit;
  const buf = await fetchBuffer(uri, undefined, 0, referer);
  keyCache.set(uri, buf);
  return buf;
}

function decrypt(buf: Buffer, key: Buffer, iv?: Buffer, seq = 0): Buffer {
  try {
    const ivBuf = iv ?? Buffer.concat([Buffer.alloc(12), (() => {
      const b = Buffer.alloc(4);
      b.writeUInt32BE(seq >>> 0);
      return b;
    })()]);
    const decipher = crypto.createDecipheriv('aes-128-cbc', key, ivBuf);
    return Buffer.concat([decipher.update(buf), decipher.final()]);
  } catch {
    return buf;
  }
}

const SEGMENT_CONCURRENCY = 4;

async function* produceSegments(segments: Segment[], referer?: string): AsyncGenerator<Buffer> {
  if (segments[0]?.map) yield await fetchBuffer(segments[0].map, undefined, 0, referer);

  // 预取：维持 4 个分片在途、按顺序吐给响应流。
  // 纯串行时每片一个 RTT，长剧集下载看起来像卡住；并发后吞吐取决于带宽。
  const fetchOne = async (seg: Segment): Promise<Buffer> => {
    let buf = await fetchBuffer(seg.uri, seg.range, 0, referer);
    if (seg.key) {
      const keyBuf = await getKey(seg.key.uri, referer);
      buf = decrypt(buf, keyBuf, seg.key.iv, seg.seq);
    }
    return buf;
  };

  const pending = new Map<number, Promise<Buffer>>();
  let launched = 0;
  const fill = () => {
    while (launched < segments.length && pending.size < SEGMENT_CONCURRENCY) {
      const index = launched++;
      const task = fetchOne(segments[index]);
      // 先挂一个空 catch，避免后面某个任务先失败时触发 unhandledRejection
      task.catch(() => {});
      pending.set(index, task);
    }
  };

  fill();
  for (let i = 0; i < segments.length; i++) {
    const task = pending.get(i);
    if (!task) {
      fill();
      yield await fetchOne(segments[i]);
      continue;
    }
    pending.delete(i);
    const buf = await task;
    fill();
    yield buf;
  }
}

function sanitizeName(input: string | null): string {
  const name = (input || 'video').replace(/[\\/:*?"<>|\r\n]/g, '_').trim();
  return (name || 'video').slice(0, 120);
}

function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function GET(req: Request) {
  const denied = guardRequest(req);
  if (denied) return denied;

  const params = new URL(req.url).searchParams;
  let target = params.get('url') || '';
  let mediaReferer: string | undefined;
  // HH 影视选集是 /api/hh-play?id=&nid= 占位地址，下载前在服务端换成带签名的真实 m3u8
  // 其 CDN 校验 Referer 必须是 https://m.hhduc.com/，否则 m3u8 与分片都会 403
  if (target.startsWith('/api/hh-play')) {
    const hop = new URL(target, 'http://localhost');
    const id = hop.searchParams.get('id') || '';
    const nid = hop.searchParams.get('nid') || '';
    const resolved = id && nid ? await hhResolvePlayback(id, nid) : null;
    if (!resolved) {
      return NextResponse.json({ error: 'HH 影视暂无可下载线路' }, { status: 502 });
    }
    target = resolved;
    mediaReferer = 'https://m.hhduc.com/';
  }
  if (!target || !isValidProxyUrl(target)) {
    return NextResponse.json({ error: '无效的下载地址' }, { status: 400 });
  }
  if (await isBlockedByDNS(target)) {
    return NextResponse.json({ error: '目标地址被拒绝' }, { status: 403 });
  }

  const title = sanitizeName(params.get('title'));

  try {
    const head = await fetch(target, {
      headers: { 'user-agent': UA, referer: mediaReferer || new URL(target).origin + '/' },
      signal: AbortSignal.timeout(SEGMENT_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!head.ok) {
      return NextResponse.json({ error: `源站返回 ${head.status}` }, { status: 502 });
    }

    const type = head.headers.get('content-type') || '';
    const isPlaylist =
      type.includes('mpegurl') || type.includes('m3u8') || target.toLowerCase().split(/[?#]/, 1)[0].endsWith('.m3u8');

    if (!isPlaylist) {
      const knownExt = /\.(mp3|m4a|aac|flac|wav|ogg|mp4|m4v|ts|flv|mkv|webm)$/i.exec(title)?.[1]?.toLowerCase();
      const urlExt = /\.(mp3|m4a|aac|flac|wav|ogg|mp4|m4v|ts|flv|mkv|webm)$/i.exec(target.split(/[?#]/, 1)[0])?.[1]?.toLowerCase();
      const lowerType = type.toLowerCase();
      const isAudio = lowerType.startsWith('audio/') || knownExt !== undefined && /^(mp3|m4a|aac|flac|wav|ogg)$/.test(knownExt);
      const ext = urlExt || knownExt || (isAudio
        ? (lowerType.includes('mp4') || lowerType.includes('m4a') ? 'm4a' : 'mp3')
        : 'mp4');
      const baseTitle = title.replace(/\.(mp3|m4a|aac|flac|wav|ogg|mp4|m4v|ts|flv|mkv|webm)$/i, '');
      const body = head.body;
      if (!body) return NextResponse.json({ error: '源站无响应体' }, { status: 502 });
      // 源站给了长度就透传：前端据此显示百分比，否则只能报已下载体积
      const length = head.headers.get('content-length');
      return new Response(body, {
        headers: {
          'content-type': type || 'application/octet-stream',
          'content-disposition': contentDisposition(`${baseTitle}.${ext}`),
          'cache-control': 'no-store',
          'x-accel-buffering': 'no',
          ...(length ? { 'content-length': length } : {}),
        },
      });
    }

    const master = await head.text();
    const media = await resolveMediaPlaylist(target, master, mediaReferer);
    const { segments, fmp4 } = parseMediaPlaylist(media.url, media.text);
    if (!segments.length) {
      return NextResponse.json({ error: '清单中没有可下载分片' }, { status: 502 });
    }
    const ext = fmp4 ? 'mp4' : 'ts';
    const stream = Readable.toWeb(Readable.from(produceSegments(segments, mediaReferer))) as ReadableStream<Uint8Array>;
    return new Response(stream, {
      headers: {
        'content-type': fmp4 ? 'video/mp4' : 'video/mp2t',
        'content-disposition': contentDisposition(`${title}.${ext}`),
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '下载失败';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
