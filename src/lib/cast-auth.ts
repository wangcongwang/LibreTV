import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * 电视拉流专用短链接鉴权：
 * 电视 / 播放器请求 /api/proxy 或 HH 投屏列表时不会携带浏览器的 httpOnly cookie，
 * 若服务器配置了 PASSWORD，直接放裸 URL 会被 401 拦截。
 * 这里用服务端签名给「精确目标 URL + 过期时间」签发令牌，电视可免 cookie 拉流，
 * 同时不会把通用代理变成无鉴权的开放代理。
 */
const globalAuth = globalThis as unknown as { __libreTvCastSecret?: string };
const secretKey = () =>
  process.env.CAST_TOKEN_SECRET ||
  process.env.PASSWORD ||
  (globalAuth.__libreTvCastSecret ??= randomBytes(32).toString('hex'));

export const CAST_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export function hhCastTokenSubject(id: string, nid: string): string {
  return `hh-play:${id}:${nid}`;
}

function mac(subject: string, exp: number): string {
  return createHmac('sha256', secretKey()).update(`${subject}|${exp}`, 'utf8').digest('base64url');
}

export function signCastTarget(subject: string, ttlMs = CAST_TOKEN_TTL_MS): { ct: string; exp: number } {
  const exp = Date.now() + ttlMs;
  return { ct: mac(subject, exp), exp };
}

export function verifyCastToken(subject: string, ct: string | null | undefined, expRaw: string | number | null | undefined): boolean {
  if (!ct || expRaw === null || expRaw === undefined || expRaw === '') return false;
  const exp = typeof expRaw === 'number' ? expRaw : Number.parseInt(expRaw, 10);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = mac(subject, exp);
  try {
    const a = Buffer.from(ct, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyProxyCastToken(targetUrl: string, params: URLSearchParams): boolean {
  return verifyCastToken(`proxy:${targetUrl}`, params.get('ct'), params.get('exp'));
}

export function buildSignedProxyUrl(origin: string, targetUrl: string, ttlMs = CAST_TOKEN_TTL_MS): string {
  const { ct, exp } = signCastTarget(`proxy:${targetUrl}`, ttlMs);
  const base = `${origin.replace(/\/$/, '')}/api/proxy`;
  return `${base}?url=${encodeURIComponent(targetUrl)}&ct=${encodeURIComponent(ct)}&exp=${exp}`;
}

export function buildSignedHhCastUrl(origin: string, id: string, nid: string, ttlMs = CAST_TOKEN_TTL_MS): string {
  const { ct, exp } = signCastTarget(hhCastTokenSubject(id, nid), ttlMs);
  return `${origin.replace(/\/$/, '')}/api/hh-play?id=${encodeURIComponent(id)}&nid=${encodeURIComponent(nid)}&cast=1&ct=${encodeURIComponent(ct)}&exp=${exp}`;
}

/** 从反向代理头还原电视实际访问本站时使用的公网 Origin（避免拿到容器内 localhost:8080）。 */
export function publicRequestOrigin(req: Request): string {
  const url = new URL(req.url);
  const first = (v: string | null) => v?.split(',')[0]?.trim() || '';
  const host = first(req.headers.get('x-forwarded-host')) || first(req.headers.get('host')) || url.host;
  const proto = first(req.headers.get('x-forwarded-proto')) || url.protocol.replace(':', '') || 'http';
  return `${proto}://${host}`;
}
