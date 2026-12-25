import { randomUUID } from 'node:crypto';
import dgram from 'node:dgram';

/**
 * 极简 DLNA/UPnP AVTransport 控制：
 * - SSDP M-SEARCH 发现局域网 MediaRenderer
 * - 拉取设备描述 XML，定位 AVTransport 服务的 controlURL
 * - SOAP SetAVTransportURI / Seek / Play / Pause / Stop
 *
 * 设备只存在于进程内存中，对外只暴露随机 id；控制接口不接受用户传入的 URL，
 * 避免把 /api/cast/control 变成任意内网探测代理。
 */

export interface CastDevice {
  id: string;
  name: string;
  /** 设备描述地址（SSDP LOCATION） */
  location: string;
  /** AVTransport 控制地址 */
  controlUrl: string;
  serviceType: string;
  /** RenderingControl 控制地址（音量遥控用，部分设备没有） */
  volumeUrl?: string;
  host: string;
}

interface RegisteredDevice extends CastDevice {
  expiresAt: number;
}

const DEVICE_TTL_MS = 10 * 60 * 1000;
// Next.js dev/build 会把每个 Route Handler 打成独立 bundle，模块级变量不共享；
// 用 globalThis 保存注册表，discover 登记的设备 control 路由才能看到。
const globalStore = globalThis as unknown as {
  __libreTvCastRegistry?: Map<string, RegisteredDevice>;
};
const registry =
  globalStore.__libreTvCastRegistry ??
  (globalStore.__libreTvCastRegistry = new Map<string, RegisteredDevice>());

function pruneRegistry(): void {
  const now = Date.now();
  for (const [id, device] of registry) {
    if (device.expiresAt <= now) registry.delete(id);
  }
}

/** 把发现到的设备登记进内存表，返回带 id 的列表 */
function registerDevices(devices: Omit<CastDevice, 'id'>[]): CastDevice[] {
  pruneRegistry();
  return devices.map((device) => {
    const id = randomUUID();
    registry.set(id, { ...device, id, expiresAt: Date.now() + DEVICE_TTL_MS });
    return { ...device, id };
  });
}

export function getCastDevice(id: string): CastDevice | null {
  pruneRegistry();
  const device = registry.get(id);
  if (!device) return null;
  return {
    id: device.id,
    name: device.name,
    location: device.location,
    controlUrl: device.controlUrl,
    serviceType: device.serviceType,
    volumeUrl: device.volumeUrl,
    host: device.host,
  };
}

const M_SEARCH_TARGETS = [
  'urn:schemas-upnp-org:device:MediaRenderer:1',
  'urn:schemas-upnp-org:service:AVTransport:1',
];

function buildMSearch(st: string): string {
  return [
    'M-SEARCH * HTTP/1.1',
    'HOST: 239.255.255.250:1900',
    'MAN: "ssdp:discover"',
    'MX: 2',
    `ST: ${st}`,
    '',
    '',
  ].join('\r\n');
}

/** 从 SSDP 响应里取 LOCATION（大小写不敏感） */
function headerValue(message: string, name: string): string | null {
  const match = message.match(new RegExp(`^${name}:\\s*(.+)$`, 'im'));
  return match?.[1]?.trim() ?? null;
}

function xmlText(xml: string, tag: string): string | null {
  const match = xml.match(new RegExp(`<${tag}[^>]*>\\s*([\\s\\S]*?)\\s*<\\/${tag}>`, 'i'));
  return match?.[1]?.trim() ?? null;
}

/** 解析设备描述 XML，优先取 AVTransport:1，其次 :2 */
function parseRenderer(xml: string, location: string): Omit<CastDevice, 'id'> | null {
  const name = xmlText(xml, 'friendlyName') || '未知设备';
  const services = xml.match(/<service>[\s\S]*?<\/service>/gi) ?? [];
  let transport: { controlUrl: string; serviceType: string } | null = null;
  let volumeUrl: string | undefined;
  for (const service of services) {
    const type = xmlText(service, 'serviceType');
    const control = xmlText(service, 'controlURL');
    if (!type || !control) continue;
    let controlUrl: URL;
    try {
      controlUrl = new URL(control, location);
    } catch {
      continue;
    }
    if (controlUrl.protocol !== 'http:' && controlUrl.protocol !== 'https:') continue;
    if (!transport && /^urn:schemas-upnp-org:service:AVTransport:[12]$/i.test(type)) {
      transport = { controlUrl: controlUrl.href, serviceType: type };
    } else if (!volumeUrl && /^urn:schemas-upnp-org:service:RenderingControl:[12]$/i.test(type)) {
      volumeUrl = controlUrl.href;
    }
  }
  if (!transport) return null;
  const base = new URL(location);
  return {
    name: name.slice(0, 80),
    location,
    controlUrl: transport.controlUrl,
    serviceType: transport.serviceType,
    volumeUrl,
    host: base.hostname,
  };
}

async function describeDevice(location: string): Promise<Omit<CastDevice, 'id'> | null> {
  try {
    const res = await fetch(location, {
      headers: { Accept: 'text/xml, application/xml' },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return parseRenderer(await res.text(), location);
  } catch {
    return null;
  }
}

/** 发一次 SSDP 搜索，返回当前在线的 MediaRenderer（RAM 里可控制） */
export async function discoverDevices(timeoutMs = 2500): Promise<CastDevice[]> {
  const locations = new Set<string>();
  const socket = dgram.createSocket('udp4');

  try {
    await new Promise<void>((resolve) => socket.bind(0, '0.0.0.0', () => resolve()));
    socket.setBroadcast(true);
    socket.on('message', (msg) => {
      const text = msg.toString('utf8');
      const location = headerValue(text, 'LOCATION');
      if (location && /^https?:\/\//i.test(location)) locations.add(location);
    });
    // 同时发 MediaRenderer:1 与 AVTransport:1，兼容华为智慧屏等只响应单一 ST 的设备
    const sendAll = () => {
      for (const st of M_SEARCH_TARGETS) {
        socket.send(buildMSearch(st), 1900, '239.255.255.250', () => {});
      }
    };
    sendAll();
    const repeat = setTimeout(sendAll, 350);
    await new Promise((resolve) => setTimeout(resolve, timeoutMs));
    clearTimeout(repeat);
  } finally {
    socket.close();
  }

  const results = await Promise.allSettled([...locations].map(describeDevice));
  const seenControl = new Set<string>();
  const devices = results
    .filter((r): r is PromiseFulfilledResult<Omit<CastDevice, 'id'> | null> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((d): d is Omit<CastDevice, 'id'> => {
      if (!d || seenControl.has(d.controlUrl)) return false;
      seenControl.add(d.controlUrl);
      return true;
    });

  return registerDevices(devices);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

async function soapTo(
  target: { controlUrl: string; serviceType: string },
  action: string,
  actionBody: string
): Promise<string> {
  const device = { controlUrl: target.controlUrl, serviceType: target.serviceType };
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body>${actionBody}</s:Body></s:Envelope>`;
  const res = await fetch(device.controlUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      SOAPACTION: `"${device.serviceType}#${action}"`,
      'User-Agent': 'LibreTV/1.0 DLNA/1.0 UPnP/1.0',
      'Accept-Encoding': 'identity',
      Connection: 'close',
    },
    body: envelope,
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  if (!res.ok || /<s:Fault|<UPnPError/i.test(text)) {
    const detail =
      text.match(/<errorDescription>([\s\S]*?)<\/errorDescription>/i)?.[1]?.trim() ||
      text.match(/<faultstring>([\s\S]*?)<\/faultstring>/i)?.[1]?.trim() ||
      '';
    const code = text.match(/<errorCode>([\s\S]*?)<\/errorCode>/i)?.[1]?.trim() || '';
    // 有些电视只回一个空 500，把响应里可读的文字截一小段带出来，便于判断原因
    const snippet =
      !code && !detail
        ? text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
        : '';
    throw new Error(
      `设备拒绝 ${action} (HTTP ${res.status}${code ? `, code=${code}` : ''}${detail ? `, ${detail}` : ''}${snippet ? `, ${snippet}` : ''})`
    );
  }
  return text;
}

async function soap(device: CastDevice, action: string, actionBody: string): Promise<string> {
  return soapTo(device, action, actionBody);
}

export interface CastPlayOptions {
  url: string;
  title?: string;
  /** 从该秒数开始播放；0 表示从头 */
  position?: number;
}

/** 把当前片源推到电视；播放地址必须是电视能直接访问的公网绝对地址 */
/** 标准 DIDL-Lite 元数据；mime 为 null 时传空 CurrentURIMetaData，作为兼容兜底 */
async function setAvTransport(
  device: CastDevice,
  escapedUrl: string,
  title: string,
  mime: string | null
): Promise<void> {
  const ns = device.serviceType;
  // UPnP AVTransport 规范要求 SetAVTransportURI 必须包含 CurrentURIMetaData 参数；
  // 省略该节点会导致严格校验参数的设备直接返回 HTTP 500 / errorCode 402 (Invalid Args)。
  const metadataBody =
    mime === null
      ? '<CurrentURIMetaData></CurrentURIMetaData>'
      : `<CurrentURIMetaData>${escapeXml(
          `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:dlna="urn:schemas-dlna-org:metadata-1-0/"><item id="0" parentID="-1" restricted="1"><dc:title>${escapeXml(title)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:${mime}:*">${escapedUrl}</res></item></DIDL-Lite>`
        )}</CurrentURIMetaData>`;
  await soap(
    device,
    'SetAVTransportURI',
    `<u:SetAVTransportURI xmlns:u="${ns}"><InstanceID>0</InstanceID><CurrentURI>${escapedUrl}</CurrentURI>${metadataBody}</u:SetAVTransportURI>`
  );
}

export async function castPlay(device: CastDevice, options: CastPlayOptions): Promise<void> {
  const { url, title = 'LibreTV', position = 0 } = options;
  const ns = device.serviceType;
  // 部分电视若上一路投屏未结束会拒绝新的 SetAVTransportURI，先尽力 Stop 一次
  try {
    await soap(device, 'Stop', `<u:Stop xmlns:u="${ns}"><InstanceID>0</InstanceID></u:Stop>`);
  } catch {
    /* 设备本来处于停止/空闲状态时忽略 */
  }
  const escapedUrl = escapeXml(url);
  const lower = url.toLowerCase();
  const isHls = lower.includes('.m3u8');
  const guess = isHls
    ? 'application/vnd.apple.mpegurl'
    : lower.includes('.flv')
      ? 'video/x-flv'
      : lower.includes('.webm')
        ? 'video/webm'
        : 'video/mp4';
  const candidates = Array.from(
    new Set(
      isHls
        ? [guess, 'application/x-mpegURL', 'video/mp4', 'application/octet-stream', '*/*']
        : [guess, 'video/mp4', 'application/octet-stream', '*/*']
    )
  );
  let setOk = false;
  let lastError: unknown;
  for (const mime of candidates) {
    try {
      await setAvTransport(device, escapedUrl, title, mime);
      setOk = true;
      break;
    } catch (err) {
      lastError = err;
    }
  }
  // 兜底：部分电视拒绝完整 DIDL-Lite 时，传空的 CurrentURIMetaData 反而能成功
  if (!setOk) {
    try {
      await setAvTransport(device, escapedUrl, title, null);
      setOk = true;
    } catch (err) {
      lastError = lastError ?? err;
    }
  }
  if (!setOk) throw lastError instanceof Error ? lastError : new Error('设备拒绝 SetAVTransportURI');
  await soap(device, 'Play', `<u:Play xmlns:u="${ns}"><InstanceID>0</InstanceID><Speed>1</Speed></u:Play>`);
  // 部分设备在 Play 之前处于 STOPPED/TRANSITIONING 状态，先 Seek 会返回 402/701；
  // 放到 Play 之后并容错，避免不支持立即 Seek 的电视中断投屏
  if (position > 1) {
    const seekBody = `<u:Seek xmlns:u="${ns}"><InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>${clock(position)}</Target></u:Seek>`;
    try {
      await soap(device, 'Seek', seekBody);
    } catch {
      // 部分电视起播瞬间处于 TRANSITIONING 拒绝 Seek，延迟 1.2s 后台重试一次
      setTimeout(() => {
        void soap(device, 'Seek', seekBody).catch(() => {});
      }, 1200);
    }
  }
}

export async function castPause(device: CastDevice): Promise<void> {
  await soap(
    device,
    'Pause',
    `<u:Pause xmlns:u="${device.serviceType}"><InstanceID>0</InstanceID></u:Pause>`
  );
}

export async function castStop(device: CastDevice): Promise<void> {
  await soap(
    device,
    'Stop',
    `<u:Stop xmlns:u="${device.serviceType}"><InstanceID>0</InstanceID></u:Stop>`
  );
}

/** 继续播放（不重新 SetAVTransportURI，电视停在原进度） */
export async function castResume(device: CastDevice): Promise<void> {
  await soap(
    device,
    'Play',
    `<u:Play xmlns:u="${device.serviceType}"><InstanceID>0</InstanceID><Speed>1</Speed></u:Play>`
  );
}

/** 跳转到指定秒数 */
export async function castSeek(device: CastDevice, seconds: number): Promise<void> {
  const target = Math.max(0, Math.floor(seconds));
  const h = Math.floor(target / 3600);
  const m = Math.floor((target % 3600) / 60);
  const sec = target % 60;
  const clock = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  await soap(
    device,
    'Seek',
    `<u:Seek xmlns:u="${device.serviceType}"><InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>${clock}</Target></u:Seek>`
  );
}

/** 设置电视音量（0-100），设备没有 RenderingControl 时返回明确错误 */
export async function castSetVolume(device: CastDevice, volume: number): Promise<void> {
  if (!device.volumeUrl) throw new Error('该设备不支持音量遥控');
  const value = Math.min(100, Math.max(0, Math.round(volume)));
  const renderingType = 'urn:schemas-upnp-org:service:RenderingControl:1';
  await soapTo(
    { controlUrl: device.volumeUrl, serviceType: renderingType },
    'SetVolume',
    `<u:SetVolume xmlns:u="${renderingType}"><InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>${value}</DesiredVolume></u:SetVolume>`
  );
}

// ———————————————————— 服务端投屏保活看门 ————————————————————
// 网页投屏后手机浏览器退到后台，JS 定时器会被系统限流甚至挂起；
// 把保活放到服务端执行，电视意外停播（HLS 过期 / 代理断流）时由服务端续播。

interface CastMonitorEntry {
  device: CastDevice;
  url: string;
  fallbackUrl?: string;
  title: string;
  position: number;
  duration: number;
  positionAtMs: number;
  userPaused: boolean;
  stoppedTicks: number;
  recovering: boolean;
  timer: ReturnType<typeof setInterval>;
}

const monitorGlobal = globalThis as unknown as { __libreTvCastMonitors?: Map<string, CastMonitorEntry> };
const monitors = (monitorGlobal.__libreTvCastMonitors ??= new Map<string, CastMonitorEntry>());

function hmsToSec(value: string): number {
  const parts = value.trim().split(':').map((n) => Number.parseInt(n, 10));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return -1;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

export function stopCastMonitor(deviceId: string): void {
  const entry = monitors.get(deviceId);
  if (entry) {
    clearInterval(entry.timer);
    monitors.delete(deviceId);
  }
}

export function updateCastMonitor(
  deviceId: string,
  patch: { paused?: boolean; position?: number; url?: string }
): void {
  const entry = monitors.get(deviceId);
  if (!entry) return;
  if (patch.paused !== undefined) {
    entry.userPaused = patch.paused;
    entry.stoppedTicks = 0;
  }
  if (patch.position !== undefined) {
    entry.position = patch.position;
    entry.positionAtMs = Date.now();
  }
  if (patch.url) entry.url = patch.url;
}

export function startCastMonitor(
  device: CastDevice,
  opts: { url: string; fallbackUrl?: string; title?: string; position?: number }
): void {
  stopCastMonitor(device.id);
  const entry: CastMonitorEntry = {
    device,
    url: opts.url,
    fallbackUrl: opts.fallbackUrl,
    title: opts.title || 'LibreTV',
    position: opts.position || 0,
    duration: 0,
    positionAtMs: Date.now(),
    userPaused: false,
    stoppedTicks: 0,
    recovering: false,
    timer: setInterval(() => {
      void tickCastMonitor(entry);
    }, 12_000),
  };
  entry.timer.unref?.();
  monitors.set(device.id, entry);
}

async function tickCastMonitor(entry: CastMonitorEntry): Promise<void> {
  if (entry.recovering || entry.userPaused) return;
  if (!monitors.has(entry.device.id) || monitors.get(entry.device.id) !== entry) return;
  entry.recovering = true;
  try {
    const ns = entry.device.serviceType;
    const body = `<u:GetTransportInfo xmlns:u="${ns}"><InstanceID>0</InstanceID></u:GetTransportInfo>`;
    const infoXml = await soap(entry.device, 'GetTransportInfo', body);
    const state = (xmlText(infoXml, 'CurrentTransportState') || '').toUpperCase();
    if (state === 'PAUSED_PLAYBACK' || state === 'PAUSED') return;

    try {
      const posXml = await soap(
        entry.device,
        'GetPositionInfo',
        `<u:GetPositionInfo xmlns:u="${ns}"><InstanceID>0</InstanceID></u:GetPositionInfo>`
      );
      const rel = hmsToSec(xmlText(posXml, 'RelTime') || '');
      const dur = hmsToSec(xmlText(posXml, 'TrackDuration') || '');
      if (dur > 0) entry.duration = dur;
      if (rel >= 0) {
        entry.position = rel;
        entry.positionAtMs = Date.now();
      }
    } catch {
      // 部分设备不支持 GetPositionInfo，忽略后继续用状态判断
    }

    if (state === 'STOPPED' || state === 'NO_MEDIA_PRESENT') {
      // 自然播完不自动重播
      if (entry.duration > 60 && entry.position >= entry.duration - 15) {
        stopCastMonitor(entry.device.id);
        return;
      }
      entry.stoppedTicks++;
      if (entry.stoppedTicks < 2) return;
      entry.stoppedTicks = 0;
      // 浏览器只通过 location.origin 传了原始地址；服务端起播时 url 已更新为电视可达地址
      await castPlay(entry.device, {
        url: entry.url,
        title: entry.title,
        position: Math.max(0, Math.floor(entry.position)),
      });
      entry.positionAtMs = Date.now();
    }
  } catch {
    // 电视短暂无响应时下一轮再看；连续失败由下次播放动作恢复
  } finally {
    entry.recovering = false;
  }
}
