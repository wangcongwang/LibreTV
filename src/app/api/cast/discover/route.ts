import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { discoverDevices } from '@/lib/dlna';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 扫描局域网 DLNA/UPnP 渲染器。设备只登记在进程内存，控制时必须回传这里的 id */
export async function POST(req: Request) {
  const denied = guardRequest(req);
  if (denied) return denied;

  try {
    const devices = await discoverDevices(2500);
    return NextResponse.json({ devices });
  } catch (err) {
    return NextResponse.json({
      devices: [],
      error: err instanceof Error ? err.message : '扫描失败',
    });
  }
}
