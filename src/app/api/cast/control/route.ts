import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface CastControlBody {
  deviceId?: string;
  action?: 'play' | 'pause' | 'resume' | 'seek' | 'volume' | 'stop';
  url?: string;
  title?: string;
  position?: number;
  volume?: number;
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

  // 运行时动态加载：云端/边缘函数没有 node:dgram 时也能返回可读错误而不是 500
  let dlna: typeof import('@/lib/dlna');
  try {
    dlna = await import('@/lib/dlna');
  } catch {
    return jsonError('当前运行环境不支持投屏（需部署在电视同一局域网），请改用 App 内投屏', 501);
  }

  const device = dlna.getCastDevice(body.deviceId);
  if (!device) return jsonError('设备已离线，请重新扫描', 410);

  try {
    switch (body.action) {
      case 'play': {
        if (!body.url || !/^https?:\/\//i.test(body.url)) {
          return jsonError('当前地址不是直链，无法投屏；请换用可直接访问的片源', 400);
        }
        const position = Number.isFinite(body.position) ? Math.max(0, Number(body.position)) : 0;
        await dlna.castPlay(device, { url: body.url, title: body.title, position });
        break;
      }
      case 'pause':
        await dlna.castPause(device);
        break;
      case 'resume':
        await dlna.castResume(device);
        break;
      case 'seek': {
        const position = Number(body.position);
        if (!Number.isFinite(position) || position < 0) return jsonError('缺少跳转位置', 400);
        await dlna.castSeek(device, position);
        break;
      }
      case 'volume': {
        const volume = Number(body.volume);
        if (!Number.isFinite(volume)) return jsonError('缺少音量值', 400);
        await dlna.castSetVolume(device, volume);
        break;
      }
      case 'stop':
        await dlna.castStop(device);
        break;
      default:
        return jsonError('不支持的操作', 400);
    }
    return NextResponse.json({ success: true, device: device.name });
  } catch (err) {
    const message = err instanceof Error ? err.message : '投屏失败';
    // 设备拒绝时把设备返回的 HTTP 状态保留在文案里，前端直接展示，便于判断是格式不兼容还是地址不可达
    return jsonError(message, 502);
  }
}
