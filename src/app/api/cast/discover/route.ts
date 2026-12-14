import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 扫描局域网 DLNA/UPnP 渲染器。设备只登记在进程内存，控制时必须回传这里的 id。
 * 注意：dlna 依赖 node:dgram（UDP 组播），在部分云端/边缘函数环境不可用；
 * 这里改为运行时动态加载，加载失败也返回可读错误，避免整个接口直接 500。
 */
export async function POST(req: Request) {
  const denied = guardRequest(req);
  if (denied) return denied;

  try {
    const { discoverDevices } = await import('@/lib/dlna');
    const devices = await discoverDevices(2500);
    return NextResponse.json({ devices });
  } catch (err) {
    const message = err instanceof Error ? err.message : '扫描失败';
    return NextResponse.json({
      devices: [],
      error: /dgram|Cannot find module|not supported|socket/i.test(message)
        ? '当前运行环境不支持局域网投屏扫描（需要部署在手机/电视同一局域网），请改用 App 内投屏'
        : `扫描失败：${message}`,
    });
  }
}
