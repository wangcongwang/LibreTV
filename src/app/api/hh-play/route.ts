import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { hhResolvePlayback } from '@/lib/hh-api';

export const runtime = 'nodejs';

/** HH 选集地址解析：/api/hh-play?id=xxx&nid=yyy → 302 到当前可播的 m3u8。 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const url = new URL(req.url);
  const id = (url.searchParams.get('id') || '').trim();
  const nid = (url.searchParams.get('nid') || '').trim();
  if (!id || !nid || !/^[\w-]+$/.test(id) || !/^[\w-]+$/.test(nid)) {
    return NextResponse.json({ error: '无效的选集参数' }, { status: 400 });
  }

  const target = await hhResolvePlayback(id, nid);
  if (!target) return NextResponse.json({ error: '暂无可播放线路，请到 HH影视 登录后再试' }, { status: 404 });
  return NextResponse.redirect(target, 302);
}
