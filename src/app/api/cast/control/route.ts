import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { castPause, castPlay, castStop, getCastDevice } from '@/lib/dlna';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface CastControlBody {
  deviceId?: string;
  action?: 'play' | 'pause' | 'stop';
  url?: string;
  title?: string;
  position?: number;
}

export async function POST(req: Request) {
  const denied = guardRequest(req);
  if (denied) return denied;

  let body: CastControlBody;
  try {
    body = (await req.json()) as CastControlBody;
  } catch {
    return jsonError('请求格式错误', 400);
  }

  if (!body.deviceId) return jsonError('缺少设备 id', 400);
  const device = getCastDevice(body.deviceId);
  if (!device) return jsonError('设备已离线，请重新扫描', 410);

  try {
    switch (body.action) {
      case 'play': {
        if (!body.url || !/^https?:\/\//i.test(body.url)) {
          return jsonError('当前地址不是直链，无法投屏；请换用可直接访问的片源', 400);
        }
        const position = Number.isFinite(body.position) ? Math.max(0, Number(body.position)) : 0;
        await castPlay(device, { url: body.url, title: body.title, position });
        break;
      }
      case 'pause':
        await castPause(device);
        break;
      case 'stop':
        await castStop(device);
        break;
      default:
        return jsonError('不支持的操作', 400);
    }
    return NextResponse.json({ success: true, device: device.name });
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : '投屏失败', 502);
  }
}
