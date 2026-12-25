'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCastSession } from '@/lib/cast-session';
import { getVideoPrefetcher, getNextEpisodePrefetcher } from '@/lib/video-prefetcher';
import { cn } from '@/lib/utils';

/**
 * 投屏面板：与安卓同款（投屏方式四档 + 局域网 DLNA 设备列表）。
 * 通过 portal 挂进 ArtPlayer 的播放器根节点，因此网页全屏/系统全屏下同样可见。
 */

export const CAST_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.42 0 8 3.58 8 8h2c0-5.52-4.48-10-10-10zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/></svg>';

interface CastDevice {
  id: string;
  name: string;
  controlUrl: string;
  host: string;
}

/** Safari（iOS/macOS）的 AirPlay 与 Remote Playback（Chrome Cast）相关字段 */
interface SystemCastVideo extends HTMLVideoElement {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
  webkitEnterFullscreen?: () => void;
}

function isAppleDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod|Macintosh|Mac OS X/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator as unknown as { maxTouchPoints?: number }).maxTouchPoints! > 1);
}

interface CastPanelProps {
  open: boolean;
  onClose: () => void;
  /** ArtPlayer 的播放器根节点；全屏时 portal 到这里才能显示 */
  target: HTMLElement | null;
  /** 当前播放的直链；站内 /api/proxy 之类的相对地址不能直接投 */
  mediaUrl: string;
  title: string;
  getPosition?: () => number;
  getVideo?: () => HTMLVideoElement | null;
  /** 系统投屏（AirPlay / 系统播放器）前调用：把播放源切到电视能直连拉流的代理地址 */
  onBeforeSystemCast?: () => void;
  live?: boolean;
}

/** APK 注入的本地 DLNA 桥：由手机/电视在自己所在的局域网里扫描设备 */
interface NativeCastBridge {
  discover(): string;
  play(id: string, url: string, title: string, position: number): string;
  pause(id: string): string;
  stop(id: string): string;
  isCasting?: () => boolean;
  isUsingLocalProxy?: () => boolean;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function getNativeBridge(): NativeCastBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).LibreCast;
  return bridge && typeof bridge.discover === 'function' ? (bridge as NativeCastBridge) : null;
}

function parseBridgeResult(raw: string): { ok: boolean; error?: string; devices?: CastDevice[]; mode?: 'direct' | 'direct-http' | 'proxy' } {
  try {
    return JSON.parse(raw) as { ok: boolean; error?: string; devices?: CastDevice[]; mode?: 'direct' | 'direct-http' | 'proxy' };
  } catch {
    return { ok: false, error: '本地投屏桥返回数据异常' };
  }
}

/* eslint-enable @typescript-eslint/no-explicit-any */

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

/** 电视只能接受绝对地址：把站内代理路径 / 协议相对地址补全 */
function toAbsoluteMediaUrl(url: string): string {
  const raw = url.trim();
  if (!raw) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (typeof window === 'undefined') return raw;
  if (raw.startsWith('//')) return `${window.location.protocol}${raw}`;
  if (raw.startsWith('/')) return `${window.location.origin}${raw}`;
  return raw;
}

// 缓存最近一次扫描到的局域网设备，二次打开投屏面板时秒出列表
let cachedDevices: CastDevice[] = [];

export function CastPanel({
  open,
  onClose,
  target,
  mediaUrl,
  title,
  getPosition,
  getVideo,
  onBeforeSystemCast,
  live = false,
}: CastPanelProps) {
  const [castStrategy, setCastStrategy] = useState<'auto' | 'direct' | 'direct_cloud' | 'relay'>('auto');
  const [devices, setDevices] = useState<CastDevice[]>(cachedDevices);
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const activeCast = useCastSession((s) => s.activeCast);
  const setActiveCast = useCastSession((s) => s.setActiveCast);
  const activeId = activeCast?.deviceId ?? null;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const getVideoRef = useRef(getVideo);
  getVideoRef.current = getVideo;
  // 系统投屏能力：AirPlay（iPhone/iPad/Mac Safari）与 Remote Playback（Chrome/Edge Cast）
  const [airplaySupported, setAirplaySupported] = useState(false);
  const [airplayAvailable, setAirplayAvailable] = useState(false);
  const [remoteCastAvailable, setRemoteCastAvailable] = useState(false);
  const [systemCasting, setSystemCasting] = useState(false);
  const [appleDevice, setAppleDevice] = useState(false);

  useEffect(() => {
    setAppleDevice(isAppleDevice());
  }, []);

  // 面板打开时：给 video 打上 x-webkit-airplay 允许 AirPlay，并探测/监听系统投屏能力
  useEffect(() => {
    if (!open) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cleanup: (() => void) | null = null;
    let tries = 0;
    const bind = () => {
      const raw = getVideoRef.current?.();
      if (!raw) {
        if (tries++ < 25) timer = setTimeout(bind, 150);
        return;
      }
      const v = raw as SystemCastVideo;
      // 关键：Safari 只有允许 AirPlay 后才能弹系统设备列表
      try { v.setAttribute('x-webkit-airplay', 'allow'); } catch { /* ignore */ }
      try { v.setAttribute('playsinline', 'true'); } catch { /* ignore */ }
      try { v.setAttribute('webkit-playsinline', 'true'); } catch { /* ignore */ }
      try { v.disableRemotePlayback = false; } catch { /* ignore */ }

      const canAirPlay = typeof v.webkitShowPlaybackTargetPicker === 'function';
      // 以 API 是否存在判断是否支持 AirPlay；availability 事件只作提示（iOS Safari 对页面加载后
      // 动态插入的 <video> 可能直接派发 not-available，WebKit 已知问题，不能让按钮因此消失）
      const supported = canAirPlay || (typeof window !== 'undefined' && 'WebKitPlaybackTargetAvailabilityEvent' in window);
      setAirplaySupported(supported);
      const remote = v.remote;
      const canRemote = !!remote && typeof remote.prompt === 'function' && v.disableRemotePlayback === false;
      setRemoteCastAvailable(canRemote);
      setSystemCasting(Boolean(v.webkitCurrentPlaybackTargetIsWireless) || remote?.state === 'connected');

      const onAvailability = (e: Event) => {
        const av = (e as Event & { availability?: string }).availability;
        setAirplayAvailable(av === 'available');
      };
      const onWireless = () => {
        setSystemCasting(Boolean(v.webkitCurrentPlaybackTargetIsWireless) || remote?.state === 'connected');
      };
      const onRemoteConnect = () => setSystemCasting(true);
      const onRemoteDisconnect = () => setSystemCasting(false);
      v.addEventListener('webkitplaybacktargetavailabilitychanged', onAvailability);
      v.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
      remote?.addEventListener('connect', onRemoteConnect);
      remote?.addEventListener('disconnect', onRemoteDisconnect);
      cleanup = () => {
        v.removeEventListener('webkitplaybacktargetavailabilitychanged', onAvailability);
        v.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
        remote?.removeEventListener('connect', onRemoteConnect);
        remote?.removeEventListener('disconnect', onRemoteDisconnect);
      };
    };
    bind();
    return () => {
      if (timer) clearTimeout(timer);
      cleanup?.();
    };
  }, [open]);

  /** 用系统原生播放器打开：iPhone 系统全屏播放器自带「隔空播放」按钮，作为兜底通道 */
  const openNativePlayer = () => {
    setError('');
    setMessage('');
    const raw = getVideoRef.current?.();
    if (!raw) { setError('播放器还没准备好，请稍后再试'); return; }
    const v = raw as SystemCastVideo;
    try { v.setAttribute('x-webkit-airplay', 'allow'); } catch { /* ignore */ }
    try { v.setAttribute('webkit-playsinline', 'true'); } catch { /* ignore */ }
    // 先把播放源切成同源代理：iPhone 直连源常带 Referer/UA 防盗链，电视端自己拉流会一直“加载中”
    try { onBeforeSystemCast?.(); } catch { /* ignore */ }
    if (typeof v.webkitEnterFullscreen === 'function') {
      try {
        v.webkitEnterFullscreen();
        setMessage('已打开系统播放器，点右上角「隔空播放」图标选择电视');
        return;
      } catch { /* fallthrough */ }
    }
    if (typeof v.requestFullscreen === 'function') {
      void v.requestFullscreen()
        .then(() => setMessage('已进入全屏，请在系统播放控件里选择隔空播放'))
        .catch(() => setError('打开系统播放器失败，请用 Safari 打开本页再投屏'));
      return;
    }
    setError('当前浏览器不支持 AirPlay，请用 iPhone/iPad 上的 Safari 打开本页再投屏');
  };

  /** AirPlay：iPhone / iPad / Mac Safari 系统设备列表（Apple TV、支持 AirPlay 的电视/盒子） */
  const startAirPlay = () => {
    setError('');
    setMessage('');
    const raw = getVideoRef.current?.();
    if (!raw) { setError('播放器还没准备好，请稍后再试'); return; }
    const v = raw as SystemCastVideo;
    try { v.setAttribute('x-webkit-airplay', 'allow'); } catch { /* ignore */ }
    try { v.setAttribute('webkit-playsinline', 'true'); } catch { /* ignore */ }
    try { v.disableRemotePlayback = false; } catch { /* ignore */ }
    if (typeof v.webkitShowPlaybackTargetPicker !== 'function') {
      // 微信 / Chrome 等非 Safari 内核没有该 API：用系统全屏播放器兜底
      openNativePlayer();
      return;
    }
    // 投屏前切到同源 /api/proxy 中转：电视端只需访问本站即可拉流（m3u8 分片也会被重写为代理地址），
    // 避免电视直连三方源被防盗链/UA 校验拦下而一直显示“加载中”。同步执行，不破坏用户手势。
    try { onBeforeSystemCast?.(); } catch { /* ignore */ }
    // iOS 26 已知问题：video 处于静音状态时调用 AirPlay 选择器会静默失败，先把静音取消
    try { if (v.muted) v.muted = false; } catch { /* ignore */ }
    if (v.paused) {
      try { void v.play().catch(() => {}); } catch { /* ignore */ }
    }
    try {
      v.webkitShowPlaybackTargetPicker();
      setMessage('已打开 AirPlay 设备列表，选择电视 / Apple TV 即可');
    } catch {
      openNativePlayer();
    }
  };

  /** Chrome/Edge 的 Remote Playback（Cast 设备列表） */
  const startRemoteCast = async () => {
    setError('');
    setMessage('');
    const raw = getVideoRef.current?.();
    const remote = (raw as SystemCastVideo | undefined)?.remote;
    if (!raw || !remote || typeof remote.prompt !== 'function') {
      setError('当前浏览器不支持系统投屏设备列表（Chrome 需 HTTPS 访问且电视支持 Cast）');
      return;
    }
    try {
      try { (raw as SystemCastVideo).disableRemotePlayback = false; } catch { /* ignore */ }
      await remote.prompt();
      setMessage('已打开浏览器投屏设备列表，选择设备即可');
    } catch (err) {
      const name = (err as { name?: string } | undefined)?.name;
      if (name !== 'AbortError') setError('打开设备列表失败：' + (err instanceof Error ? err.message : '未知错误'));
    }
  };


  useEffect(() => {
    const saved = window.localStorage.getItem('yxj-cast-mode');
    if (saved === 'auto' || saved === 'direct' || saved === 'direct_cloud' || saved === 'relay') {
      setCastStrategy(saved);
    }
  }, []);

  const chooseCastStrategy = (value: 'auto' | 'direct' | 'direct_cloud' | 'relay') => {
    setCastStrategy(value);
    window.localStorage.setItem('yxj-cast-mode', value);
  };

  const scan = useCallback(async () => {
    setScanning(true);
    setError('');
    try {
      const bridge = getNativeBridge();
      let list: CastDevice[] = [];
      if (bridge) {
        // 先让出主线程一帧，确保面板弹窗与「扫描中」状态立刻绘制出来，再调同步桥接
        await new Promise((resolve) => setTimeout(resolve, 32));
        const result = parseBridgeResult(bridge.discover());
        if (!result.ok) throw new Error(result.error || '本机扫描失败');
        list = result.devices ?? [];
      } else {
        const data = await postJson<{ devices: CastDevice[] }>('/api/cast/discover', {});
        list = data.devices ?? [];
      }
      cachedDevices = list;
      setDevices(list);
      if (!list.length) {
        setError(
          isAppleDevice()
            ? '未发现 DLNA 设备。iPhone / Mac 请优先用上方「AirPlay 投屏」；也可确认电视已开启 DLNA 且与当前设备在同一 Wi-Fi。'
            : '未发现设备。请确认电视/智慧屏/盒子的 DLNA 已开启，且和当前设备在同一 Wi-Fi；也可用上方「系统投屏（Cast）」。'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError('');
    setMessage('');
    const timer = setTimeout(() => {
      void scan();
    }, 30);
    return () => clearTimeout(timer);
  }, [open, scan]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', true ? onKey : onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const control = async (device: CastDevice, action: 'play' | 'pause' | 'stop') => {
    setBusyId(device.id);
    const startPos = action === 'play' && !live ? (getPosition?.() ?? 0) : 0;
    setError('');
    setMessage('');
    const castUrl = toAbsoluteMediaUrl(mediaUrl);
    // 手机中转：交给服务端 /api/proxy 转一遍，电视只访问本机地址
    const playUrl =
      castStrategy === 'relay' && typeof window !== 'undefined'
        ? `${window.location.origin}/api/proxy?url=${encodeURIComponent(castUrl)}`
        : castUrl;
    try {
      const bridge = getNativeBridge();
      if (action === 'play' && activeCast && activeCast.deviceId !== device.id) {
        try {
          if (bridge) bridge.stop(activeCast.deviceId);
          else await postJson('/api/cast/control', { deviceId: activeCast.deviceId, action: 'stop' });
        } catch {
          /* 旧设备离线时忽略 */
        }
      }
      let castMode: 'direct' | 'direct-http' | 'proxy' | undefined;
      if (bridge) {
        // 让出一帧，确保「处理中…」状态先绘制出来再调用同步原生桥接
        await new Promise((resolve) => setTimeout(resolve, 32));
        const position = action === 'play' && !live ? (getPosition?.() ?? 0) : 0;
        const raw =
          action === 'play'
            ? bridge.play(device.id, playUrl, title, position)
            : action === 'pause'
              ? bridge.pause(device.id)
              : bridge.stop(device.id);
        const result = parseBridgeResult(raw);
        if (!result.ok) throw new Error(result.error || '本地投屏失败');
        castMode = result.mode;
      } else {
        // 策略与代理签名统一交给服务端处理：HH 由服务端拉列表，relay 由服务端签发电视可免 cookie 拉流的代理地址
        await postJson('/api/cast/control', {
          deviceId: device.id,
          action,
          url: action === 'play' ? castUrl : undefined,
          castStrategy,
          title: action === 'play' ? title : undefined,
          position: action === 'play' && !live ? (getPosition?.() ?? 0) : 0,
        });
      }
      if (action === 'play') {
        const watchPath =
          typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
        // 先写入 activeCast 再停掉本机视频与预取器，确保 video:pause 不会误触发整集后台缓存
        setActiveCast({
          deviceId: device.id,
          deviceName: device.name,
          title: title || '影小集',
          watchPath,
          isNative: Boolean(bridge),
          mode: castMode,
          startPosition: startPos,
          startedAt: Date.now(),
          paused: false,
        });
        getVideoPrefetcher().stop();
        getNextEpisodePrefetcher().stop();
        try {
          getVideoRef.current?.()?.pause();
        } catch {
          /* 忽略 */
        }
        const modeTip =
          castMode === 'proxy'
            ? '（本地中转模式，已开启后台保活）'
            : '（电视直连，切应用或熄屏完全不受影响）';
        setMessage(`已投屏到 ${device.name}${modeTip}`);
      } else if (action === 'stop') {
        setActiveCast(null);
        setMessage('已结束投屏');
      } else {
        setMessage('已暂停电视上的播放');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '投屏失败');
    } finally {
      setBusyId(null);
    }
  };

  const stopAllCast = async () => {
    if (!activeId) return;
    try {
      const bridge = getNativeBridge();
      if (bridge) {
        const result = parseBridgeResult(bridge.stop(activeId));
        if (!result.ok) throw new Error(result.error || '结束投屏失败');
      } else {
        await postJson('/api/cast/control', { deviceId: activeId, action: 'stop' });
      }
      setActiveCast(null);
      setMessage('已结束投屏');
    } catch (err) {
      setError(err instanceof Error ? err.message : '结束投屏失败');
    }
  };




  if (!open || typeof document === 'undefined') return null;

  const renderDeviceList = () => (
    <>
      <button className="btn-primary btn-sm mb-3" onClick={() => void scan()} disabled={scanning}>
        {scanning ? '扫描中…' : '重新扫描'}
      </button>
      {scanning && devices.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-[12px] text-muted">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-[#8b5cf6]/25 border-t-[#8b5cf6]" />
          正在扫描局域网 DLNA 设备...
        </div>
      ) : devices.length === 0 ? (
        <div className="rounded-xl bg-chip px-4 py-6 text-center text-[12.5px] text-muted">
          未发现局域网 DLNA 电视设备
          <p className="mt-1 text-[10.5px] text-faint">确认电视已开启投屏、手机与电脑在同一 Wi-Fi</p>
        </div>
      ) : (
      <ul className="space-y-2">
        {devices.map((device) => (
          <li
            key={device.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-line bg-chip px-3 py-2"
          >
            <div className="min-w-0">
              <p className="truncate text-sm text-content">{device.name}</p>
              <p className="truncate text-[11px] text-muted">{device.host}</p>
            </div>
            <div className="flex shrink-0 gap-1">
              {activeId === device.id && (
                <button
                  className="btn-ghost btn-sm"
                  disabled={busyId === device.id}
                  onClick={() => void control(device, 'pause')}
                >
                  暂停
                </button>
              )}
              <button
                className="btn-primary btn-sm"
                disabled={busyId === device.id}
                onClick={() => void control(device, activeId === device.id ? 'stop' : 'play')}
              >
                {busyId === device.id ? '处理中…' : activeId === device.id ? '停止' : '投屏'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      )}
    </>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="max-h-[85dvh] w-full max-w-[430px] overflow-y-auto rounded-t-[24px] border border-line bg-surface p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-2xl sm:mb-6 sm:max-w-[392px] sm:rounded-[24px]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="投屏到设备"
      >
        <div className="mb-1 flex justify-center">
          <span className="h-1 w-9 rounded-full bg-black/15 dark:bg-white/25" />
        </div>
        <div className="mb-3 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-[17px] font-bold text-content">投屏到电视</h2>
            <p className="text-[11.5px] text-muted">需连接同一 Wi-Fi · 与电视处于同一局域网</p>
          </div>
          <button
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 active:scale-95"
            onClick={onClose}
            aria-label="关闭"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
              <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {/* 投屏方式：与安卓一致，自动 / 强制直连 / 直连+云端 / 手机中转 */}
        <div className="mb-3 rounded-xl border border-line bg-chip/60 p-3">
          <div className="mb-2 text-[12px] font-semibold text-content">投屏方式</div>
          <div className="grid grid-cols-4 gap-1.5">
            {([
              ['auto', '自动'],
              ['direct', '强制直连'],
              ['direct_cloud', '直连+云端'],
              ['relay', '手机中转'],
            ] as const).map(([value, label]) => {
              const selected = castStrategy === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => chooseCastStrategy(value)}
                  className={cn(
                    'rounded-[9px] border px-1 py-2 text-[11px] transition-colors',
                    selected
                      ? 'border-[#8b5cf6]/55 bg-[#8b5cf6]/15 font-semibold text-[#7c3aed] dark:text-[#c7b5ff]'
                      : 'border-transparent bg-surface/70 font-medium text-content'
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {activeCast && (
            <p className="mt-2 text-[10px] text-faint">切换后需停止当前投屏，再重新投一次才会生效</p>
          )}
        </div>

        {message && <p className="mb-3 text-xs text-success">{message}</p>}
        {error && <p className="mb-3 text-xs text-danger">{error}</p>}

        {/* 系统投屏：苹果设备 AirPlay / Chrome Cast（不依赖服务器局域网扫描） */}
        {(appleDevice || airplaySupported || remoteCastAvailable || systemCasting) && (
          <div className="mb-3 rounded-xl border border-line bg-chip/60 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12px] font-semibold text-content">
                {appleDevice ? 'AirPlay 投屏（iPhone / iPad / Mac 推荐）' : '系统投屏（Cast）'}
              </span>
              {systemCasting && <span className="text-[10.5px] font-medium text-success">投屏中</span>}
            </div>
            <div className="flex flex-col gap-1.5">
              {airplaySupported ? (
                <>
                  <button
                    type="button"
                    onClick={startAirPlay}
                    className="w-full rounded-[10px] bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] px-3 py-2.5 text-[12.5px] font-semibold text-white active:scale-[0.98]"
                  >
                    AirPlay 选择设备（Apple TV / 支持 AirPlay 的电视）
                  </button>
                  {!airplayAvailable && !systemCasting && (
                    <p className="text-[10.5px] leading-relaxed text-faint">
                      没搜到电视时：确认电视已开启「隔空播放 / AirPlay」且与手机在同一 Wi-Fi；也可以点下方「用系统播放器打开」，在系统播放控件里点隔空播放图标。
                    </p>
                  )}
                </>
              ) : appleDevice ? (
                <p className="rounded-[10px] border border-dashed border-line px-2.5 py-2 text-[11px] text-muted">
                  当前浏览器（如 iPhone 微信 / Chrome）未提供 AirPlay 设备选择，请用 Safari 打开本页；
                  或点下方「用系统播放器打开」后在系统播放器里选择隔空播放。
                </p>
              ) : null}
              {appleDevice && (
                <button
                  type="button"
                  onClick={openNativePlayer}
                  className="w-full rounded-[10px] border border-line bg-surface px-3 py-2 text-[12px] font-medium text-content active:scale-[0.98]"
                >
                  用系统播放器打开（可选 AirPlay）
                </button>
              )}
              {remoteCastAvailable && (
                <button
                  type="button"
                  onClick={() => void startRemoteCast()}
                  className="w-full rounded-[10px] border border-line bg-surface px-3 py-2 text-[12px] font-medium text-content active:scale-[0.98]"
                >
                  浏览器设备投屏（Chrome Cast）
                </button>
              )}
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
              手机和电视连同一个 Wi-Fi。苹果手机/电脑用 AirPlay 最稳；若电视不支持 AirPlay，可在电视安装支持 DLNA / AirPlay 的接收端，再使用下方 DLNA 列表。
            </p>
          </div>
        )}

        {renderDeviceList()}



        {activeCast && (
          <div className="mb-3 rounded-xl border border-[#8b6bff]/25 bg-[#8b6bff]/10 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[#7c3aed] dark:text-[#c7b5ff]">
                  正在投屏：{activeCast.deviceName}
                </p>
                <p className="truncate text-[11px] text-muted">
                  {activeCast.title} · {activeCast.mode === 'proxy' ? '本地中转保活' : '电视直连'}
                </p>
              </div>
              <button
                type="button"
                className="shrink-0 rounded-full bg-[#ef4444]/15 px-2.5 py-1 text-[11px] font-medium text-[#ef4444] active:scale-95"
                onClick={() => void stopAllCast()}
              >
                停止
              </button>
            </div>
            {!activeCast.isNative && (
              <div className="mt-2.5 flex items-center justify-center gap-4 border-t border-black/5 pt-2.5 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    const base = activeCast.startPosition ?? 0;
                    const elapsed = activeCast.paused || !activeCast.startedAt ? 0 : Math.max(0, (Date.now() - activeCast.startedAt) / 1000);
                    const targetPos = Math.max(0, base + elapsed - 10);
                    void postJson('/api/cast/control', { deviceId: activeCast.deviceId, action: 'seek', position: targetPos })
                      .then(() => setActiveCast({ ...activeCast, startPosition: targetPos, startedAt: Date.now() }))
                      .catch(() => undefined);
                  }}
                  className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-content shadow-sm active:scale-95"
                >
                  -10s
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextPaused = !activeCast.paused;
                    const base = activeCast.startPosition ?? 0;
                    const elapsed = activeCast.paused || !activeCast.startedAt ? 0 : Math.max(0, (Date.now() - activeCast.startedAt) / 1000);
                    const pos = base + elapsed;
                    void postJson('/api/cast/control', { deviceId: activeCast.deviceId, action: nextPaused ? 'pause' : 'resume' })
                      .then(() => setActiveCast({ ...activeCast, startPosition: pos, startedAt: Date.now(), paused: nextPaused }))
                      .catch(() => undefined);
                  }}
                  className="rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] px-4 py-1 text-[11.5px] font-semibold text-white shadow-sm active:scale-95"
                >
                  {activeCast.paused ? '继续播放' : '暂停电视'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const base = activeCast.startPosition ?? 0;
                    const elapsed = activeCast.paused || !activeCast.startedAt ? 0 : Math.max(0, (Date.now() - activeCast.startedAt) / 1000);
                    const targetPos = base + elapsed + 10;
                    void postJson('/api/cast/control', { deviceId: activeCast.deviceId, action: 'seek', position: targetPos })
                      .then(() => setActiveCast({ ...activeCast, startPosition: targetPos, startedAt: Date.now() }))
                      .catch(() => undefined);
                  }}
                  className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-content shadow-sm active:scale-95"
                >
                  +10s
                </button>
              </div>
            )}
          </div>
        )}

        {activeId && (
          <button className="btn-ghost btn-sm mt-4 w-full" onClick={() => void stopAllCast()}>
            结束投屏
          </button>
        )}
      </div>
    </div>,
    target ?? document.body
  );
}

/** 全局悬浮投屏状态条：点击可返回正在投屏的视频；展开可直接遥控（播放/暂停、±15s、音量） */
export function GlobalCastBanner() {
  const activeCast = useCastSession((s) => s.activeCast);
  const setActiveCast = useCastSession((s) => s.setActiveCast);
  const [stopping, setStopping] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [volume, setVolume] = useState(50);
  const [error, setError] = useState('');
  const [, forceTick] = useState(0);

  // 切回前台时同步原生保活服务状态，若已在通知栏/锁屏停止投屏则自动清理状态条
  useEffect(() => {
    if (!activeCast?.isNative) return;
    const syncNativeCast = () => {
      const bridge = getNativeBridge();
      if (bridge && typeof bridge.isCasting === 'function' && !bridge.isCasting()) {
        setActiveCast(null);
      }
    };
    window.addEventListener('focus', syncNativeCast);
    document.addEventListener('visibilitychange', syncNativeCast);
    return () => {
      window.removeEventListener('focus', syncNativeCast);
      document.removeEventListener('visibilitychange', syncNativeCast);
    };
  }, [activeCast?.isNative, setActiveCast]);

  // 展开遥控时按秒刷新本地推算的进度
  useEffect(() => {
    if (!expanded || !activeCast || activeCast.paused) return;
    const timer = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [expanded, activeCast]);

  // 音量滑杆渐停后下发
  useEffect(() => {
    if (!expanded || !activeCast || activeCast.isNative) return;
    const timer = setTimeout(() => {
      void postJson('/api/cast/control', {
        deviceId: activeCast.deviceId,
        action: 'volume',
        volume,
      }).catch(() => undefined);
    }, 350);
    return () => clearTimeout(timer);
  }, [volume, expanded, activeCast]);

  if (!activeCast) return null;

  const currentPosition = (() => {
    const base = activeCast.startPosition ?? 0;
    if (activeCast.paused || !activeCast.startedAt) return base;
    return base + Math.max(0, (Date.now() - activeCast.startedAt) / 1000);
  })();

  const fmt = (sec: number) => {
    const total = Math.max(0, Math.floor(sec));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  };

  const stop = async () => {
    setStopping(true);
    try {
      const bridge = getNativeBridge();
      if (bridge) {
        bridge.stop(activeCast.deviceId);
      } else {
        await postJson('/api/cast/control', { deviceId: activeCast.deviceId, action: 'stop' });
      }
    } catch {
      /* 设备离线时仍清理前端状态 */
    } finally {
      setActiveCast(null);
      setStopping(false);
    }
  };

  const send = async (action: 'pause' | 'resume' | 'seek', position?: number) => {
    setBusy(true);
    setError('');
    try {
      await postJson('/api/cast/control', {
        deviceId: activeCast.deviceId,
        action,
        position,
      });
      if (action === 'pause') {
        setActiveCast({ ...activeCast, startPosition: currentPosition, startedAt: Date.now(), paused: true });
      } else if (action === 'resume') {
        setActiveCast({ ...activeCast, startPosition: currentPosition, startedAt: Date.now(), paused: false });
      } else if (typeof position === 'number') {
        setActiveCast({ ...activeCast, startPosition: position, startedAt: Date.now(), paused: activeCast.paused });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '遥控失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Link
      href={activeCast.watchPath || '/'}
      aria-label={`正在投屏：${activeCast.title}，点击回到视频`}
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+78px)] right-3 z-30 flex h-12 w-12 items-center justify-center rounded-full border border-[#8b5cf6]/30 bg-white text-[#8b5cf6] shadow-[0_8px_20px_rgba(60,40,110,0.22)] active:scale-95 dark:bg-[#141c29] dark:text-[#c7b5ff]"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
        <path d="M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.42 0 8 3.58 8 8h2c0-5.52-4.48-10-10-10zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z" />
      </svg>
      <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#141c29]" aria-hidden />
    </Link>
  );
}
