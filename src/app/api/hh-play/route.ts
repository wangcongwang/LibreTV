import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { hhResolvePlayback } from '@/lib/hh-api';
import { buildSignedProxyUrl, hhCastTokenSubject, publicRequestOrigin, verifyCastToken } from '@/lib/cast-auth';
import { fetchTvM3u8Playlist } from '@/lib/proxy-handlers';

export const runtime = 'nodejs';

/**
 * HH 选集地址解析：
 * - 默认：302 到当前可播的 m3u8（浏览器/本机播放器跟随跳转）。
 * - cast=1：由服务端解析并用服务端 IP 拉取列表、把分片重写为本站带签名代理地址后返回 200 列表。
 *   HH 的 m3u8 URL 含 `whip=<解析时公网 IP>`，直接 302 给电视会换 IP 403；服务端中转后电视只访问本站。
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const isCast = url.searchParams.get('cast') === '1';

  if (isCast) {
    const id0 = (url.searchParams.get('id') || '').trim();
    const nid0 = (url.searchParams.get('nid') || '').trim();
    const tokenOk = verifyCastToken(hhCastTokenSubject(id0, nid0), url.searchParams.get('ct'), url.searchParams.get('exp'));
    if (!tokenOk) {
      const guarded = guardRequest(req);
      if (guarded) return guarded;
    }
  } else {
    const guarded = guardRequest(req);
    if (guarded) return guarded;
  }

  const id = (url.searchParams.get('id') || '').trim();
  const nid = (url.searchParams.get('nid') || '').trim();
  if (!id || !nid || !/^[\w-]+$/.test(id) || !/^[\w-]+$/.test(nid)) {
    return NextResponse.json({ error: '无效的选集参数' }, { status: 400 });
  }

  const target = await hhResolvePlayback(id, nid);
  if (!target) return NextResponse.json({ error: '暂无可播放线路，请到 HH影视 登录后再试' }, { status: 404 });
  if (isCast) {
    // 非 m3u8 的 MP4 直链同样含 whip（绑定解析机公网 IP），统一交给本站带签名代理流转发
    if (!target.toLowerCase().includes('.m3u8')) {
      return NextResponse.redirect(buildSignedProxyUrl(publicRequestOrigin(req), target), 302);
    }
    return fetchTvM3u8Playlist(req, target);
  }
  return NextResponse.redirect(target, 302);
}
