import { NextResponse } from 'next/server';

/**
 * 专辑图代理：网易云 / QQ 等图床有防盗链，直连会 403/418。
 * 仅放行白名单域名的 https 图片，避免变成通用 SSRF 转发。
 */

export const runtime = 'nodejs';

const HOSTS = [
  'music.126.net',
  '126.net',
  'qq.com',
  'kugou.com',
  'kuwo.cn',
  'hdslb.com',
  'biliapi.net',
  'joox.com',
  'qobuz.com',
  'tidal.com',
  'mzstatic.com',
  'scdn.co',
  'spotifycdn.com',
];

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get('u') || '';
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new NextResponse('bad url', { status: 400 });
  }
  if (target.protocol !== 'https:' || !HOSTS.some((h) => target.hostname === h || target.hostname.endsWith(`.${h}`))) {
    return new NextResponse('forbidden', { status: 403 });
  }
  try {
    const res = await fetch(target, {
      headers: { 'user-agent': UA, referer: 'https://music.163.com/' },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
    if (!res.ok) return new NextResponse('upstream error', { status: 502 });
    const buf = await res.arrayBuffer();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'content-type': res.headers.get('content-type') || 'image/jpeg',
        'cache-control': 'public, max-age=86400, immutable',
      },
    });
  } catch {
    return new NextResponse('fetch failed', { status: 502 });
  }
}
