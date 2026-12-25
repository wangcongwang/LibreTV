import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { buildSignedHhCastUrl, buildSignedProxyUrl, publicRequestOrigin } from '@/lib/cast-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface CastControlBody {
  deviceId?: string;
  action?: 'play' | 'pause' | 'resume' | 'seek' | 'volume' | 'stop';
  url?: string;
  title?: string;
  position?: number;
  volume?: number;
  /** 网页端投屏方式：auto / direct / direct_cloud / relay（服务端按策略决定直连还是本站代理） */
  castStrategy?: string;
}

/** 从页面传来的 /api/hh-play 绝对地址提取 id/nid（HH 不能直接让电视跨公网跟随 302） */
function parseLocalHhPlay(raw: string): { id: string; nid: string } | null {
  try {
    const u = new URL(raw);
    if (!u.pathname.endsWith('/api/hh-play')) return null;
    const id = (u.searchParams.get('id') || '').trim();
    const nid = (u.searchParams.get('nid') || '').trim();
    if (!id || !nid || !/^[\w-]+$/.test(id) || !/^[\w-]+$/.test(nid)) return null;
    return { id, nid };
  } catch {
    return null;
  }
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
        const origin = publicRequestOrigin(req);
        const strategy = body.castStrategy || 'auto';
        const hh = parseLocalHhPlay(body.url);

        let playUrl = body.url;
        let fallbackUrl: string | undefined;
        if (hh) {
          // HH 固定由服务端解析+拉列表，避免电视拿到绑定服务器公网 IP 的 whip 地址后 403
          playUrl = buildSignedHhCastUrl(origin, hh.id, hh.nid);
        } else if (strategy === 'relay') {
          playUrl = buildSignedProxyUrl(origin, body.url);
        } else {
          fallbackUrl = buildSignedProxyUrl(origin, body.url);
        }

        try {
          await dlna.castPlay(device, { url: playUrl, title: body.title, position });
        } catch (firstErr) {
          if (!fallbackUrl) throw firstErr;
          // 电视直接拒绝直连 URI 时回退到本站代理流
          playUrl = fallbackUrl;
          fallbackUrl = undefined;
          await dlna.castPlay(device, { url: playUrl, title: body.title, position });
        }
        // 服务端保活：浏览器退到后台定时器挂起后，电视意外停播仍由服务端续播
        dlna.startCastMonitor(device, {
          url: playUrl,
          fallbackUrl,
          title: body.title,
          position,
        });
        break;
      }
      case 'pause':
        await dlna.castPause(device);
        dlna.updateCastMonitor(device.id, { paused: true });
        break;
      case 'resume':
        await dlna.castResume(device);
        dlna.updateCastMonitor(device.id, { paused: false });
        break;
      case 'seek': {
        const position = Number(body.position);
        if (!Number.isFinite(position) || position < 0) return jsonError('缺少跳转位置', 400);
        await dlna.castSeek(device, position);
        dlna.updateCastMonitor(device.id, { position });
        break;
      }
      case 'volume': {
        const volume = Number(body.volume);
        if (!Number.isFinite(volume)) return jsonError('缺少音量值', 400);
        await dlna.castSetVolume(device, volume);
        break;
      }
      case 'stop':
        dlna.stopCastMonitor(device.id);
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
