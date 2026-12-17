import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import { fetchUpstream } from '@/lib/fetch-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 代理拉取 MusicFree 插件订阅（plugins.json），避免浏览器直连第三方受 CORS 限制。
 * 只解析 { plugins: [{ name, url, version }] }，返回清洗后的插件列表。
 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const target = (new URL(req.url).searchParams.get('url') || '').trim();
  if (!/^https?:\/\//.test(target)) {
    return NextResponse.json({ error: '无效的音频订阅地址' }, { status: 400 });
  }
  const verdict = await checkUpstreamAllowed(target);
  if (!verdict.ok) {
    return NextResponse.json({ error: verdict.reason }, { status: 403 });
  }
  try {
    const res = await fetchUpstream(target, {
      timeoutMs: 9000,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return NextResponse.json({ error: `订阅地址返回 HTTP ${res.status}` }, { status: 502 });
    }
    const text = await res.text();
    let raw: unknown;
    try {
      raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      return NextResponse.json({ error: '订阅内容不是合法 JSON' }, { status: 400 });
    }
    const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    const arr = obj && Array.isArray(obj.plugins) ? obj.plugins : null;
    if (!arr) {
      return NextResponse.json({ error: '订阅内容格式不正确（缺少 plugins 数组）' }, { status: 400 });
    }
    const plugins: { name: string; url: string; version: string }[] = [];
    for (const el of arr) {
      if (!el || typeof el !== 'object' || Array.isArray(el)) continue;
      const p = el as Record<string, unknown>;
      const name = typeof p.name === 'string' ? p.name.trim() : '';
      const url = typeof p.url === 'string' ? p.url.trim() : '';
      const version = typeof p.version === 'string' ? p.version.trim() : '';
      if (!name || !url || !/^https?:\/\//.test(url)) continue;
      plugins.push({ name, url, version: version || '0.0.0' });
    }
    return NextResponse.json({ plugins });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '音频订阅拉取失败' },
      { status: 502 }
    );
  }
}
