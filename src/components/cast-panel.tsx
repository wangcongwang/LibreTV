'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCastSession } from '@/lib/cast-session';
import { getVideoPrefetcher, getNextEpisodePrefetcher } from '@/lib/video-prefetcher';
import { cn } from '@/lib/utils';

/**
 * 投屏面板：支持 DLNA 电视、苹果 AirPlay、华为投屏。
 * 通过 portal 挂进 ArtPlayer 的播放器根节点，因此网页全屏/系统全屏下同样可见。
 */

export const CAST_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.42 0 8 3.58 8 8h2c0-5.52-4.48-10-10-10zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/></svg>';

type CastMode = 'dlna' | 'airplay' | 'huawei';

interface CastDevice {
  id: string;
  name: string;
  controlUrl: string;
  host: string;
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
  isHuaweiDevice?: () => boolean;
  isIgnoringBatteryOptimizations?: () => boolean;
  requestIgnoreBatteryOptimizations?: () => void;
  openStartupManager?: () => void;
  hasOverlayPermission?: () => boolean;
  requestOverlayPermission?: () => void;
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

function detectInitialMode(): CastMode {
  if (typeof navigator === 'undefined') return 'dlna';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod|Macintosh/i.test(ua) && /Safari/i.test(ua) && !/Chrome|CriOS|Edg/i.test(ua)) {
    return 'airplay';
  }
  if (/HUAWEI|HarmonyOS|HMSCore|HONOR/i.test(ua)) {
    return 'huawei';
  }
  return 'dlna';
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
  live = false,
}: CastPanelProps) {
  const [mode, setMode] = useState<CastMode>('dlna');
  const [devices, setDevices] = useState<CastDevice[]>(cachedDevices);
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const activeCast = useCastSession((s) => s.activeCast);
  const setActiveCast = useCastSession((s) => s.setActiveCast);
  const activeId = activeCast?.deviceId ?? null;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [nativeStatus, setNativeStatus] = useState<{ battery: boolean | null; overlay: boolean | null }>({
    battery: null,
    overlay: null,
  });
  const getVideoRef = useRef(getVideo);
  getVideoRef.current = getVideo;

  const refreshNativeStatus = useCallback(() => {
    const bridge = getNativeBridge();
    if (!bridge) return;
    setNativeStatus({
      battery: typeof bridge.isIgnoringBatteryOptimizations === 'function' ? Boolean(bridge.isIgnoringBatteryOptimizations()) : null,
      overlay: typeof bridge.hasOverlayPermission === 'function' ? Boolean(bridge.hasOverlayPermission()) : null,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    refreshNativeStatus();
    window.addEventListener('focus', refreshNativeStatus);
    return () => window.removeEventListener('focus', refreshNativeStatus);
  }, [open, refreshNativeStatus]);

  const videoEl = open ? getVideoRef.current?.() ?? null : null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const canAirPlay = Boolean(videoEl && typeof (videoEl as any).webkitShowPlaybackTargetPicker === 'function');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const canRemotePlayback = Boolean(videoEl && (videoEl as any).remote && typeof (videoEl as any).remote.prompt === 'function');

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
        setError('未发现设备。请确认电视/智慧屏/盒子的 DLNA 已开启，且和当前设备在同一 Wi-Fi。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setMode(detectInitialMode());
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
    setError('');
    setMessage('');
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
            ? bridge.play(device.id, mediaUrl, title, position)
            : action === 'pause'
              ? bridge.pause(device.id)
              : bridge.stop(device.id);
        const result = parseBridgeResult(raw);
        if (!result.ok) throw new Error(result.error || '本地投屏失败');
        castMode = result.mode;
      } else {
        await postJson('/api/cast/control', {
          deviceId: device.id,
          action,
          url: action === 'play' ? mediaUrl : undefined,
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

  const triggerAirPlay = () => {
    setError('');
    setMessage('');
    const video = getVideoRef.current?.();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const picker = (video as any)?.webkitShowPlaybackTargetPicker;
    if (typeof picker === 'function') {
      try {
        picker.call(video);
        setMessage('已唤起苹果 AirPlay 设备选择器');
      } catch (err) {
        setError(err instanceof Error ? err.message : '唤起 AirPlay 失败');
      }
    } else {
      setError('当前浏览器不支持直接唤起 AirPlay，请使用 iPhone/iPad 的 Safari 浏览器或系统「屏幕镜像」。');
    }
  };

  const triggerRemotePlayback = async () => {
    setError('');
    setMessage('');
    const video = getVideoRef.current?.();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const remote = (video as any)?.remote;
    if (remote && typeof remote.prompt === 'function') {
      try {
        await remote.prompt();
        setMessage('已唤起系统/浏览器投屏选择器');
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg && !/abort|cancel/i.test(msg)) setError(msg);
      }
    } else {
      setError('当前环境不支持浏览器无线投屏弹窗，请使用下方 DLNA 扫描或下拉控制中心「无线投屏」。');
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const renderDeviceList = () => (
    <>
      <button className="btn-primary btn-sm mb-3" onClick={() => void scan()} disabled={scanning}>
        {scanning ? '扫描中…' : '重新扫描'}
      </button>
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
    </>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="投屏到设备"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-content">选择投屏方式</h2>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
            关闭
          </button>
        </div>

        {/* 投屏方式切换：DLNA / 苹果 AirPlay / 华为投屏 */}
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-chip p-1 mb-3">
          {(
            [
              { id: 'dlna', label: 'DLNA 电视' },
              { id: 'airplay', label: '苹果 AirPlay' },
              { id: 'huawei', label: '华为投屏' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setError('');
                setMessage('');
              }}
              className={cn(
                'rounded-md py-1.5 text-xs font-medium transition-colors',
                mode === tab.id ? 'bg-accent text-on-accent shadow-sm' : 'text-muted hover:text-content'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {message && <p className="mb-3 text-xs text-success">{message}</p>}
        {error && <p className="mb-3 text-xs text-danger">{error}</p>}

        {mode === 'dlna' && (
          <>
            <p className="mb-3 text-xs text-muted">
              电视/盒子需开启 DLNA（UPnP），并与当前手机处于同一 Wi-Fi。
            </p>
            {renderDeviceList()}
          </>
        )}

        {mode === 'airplay' && (
          <div className="space-y-3">
            <p className="text-xs text-muted leading-relaxed">
              适用于 iPhone、iPad、Mac 及支持 AirPlay 2 的智能电视（海信、TCL、索尼、Apple TV 等）。
            </p>
            <button
              type="button"
              className="btn-primary w-full justify-center"
              onClick={triggerAirPlay}
            >
              {canAirPlay ? '打开 AirPlay 设备列表' : '尝试唤起 AirPlay'}
            </button>
            {!canAirPlay && (
              <div className="rounded-lg border border-line bg-chip p-3 text-xs text-muted space-y-1.5">
                <p className="font-medium text-content">iPhone / iPad 使用方式：</p>
                <p>1. 使用手机自带 <b>Safari 浏览器</b> 打开本页，点击上方按钮即可直接 AirPlay 投屏（支持息屏后台）。</p>
                <p>2. 或从屏幕右上角下滑打开「控制中心 → 屏幕镜像」，选择电视镜像投屏。</p>
                <p>3. 也可切换到「DLNA 电视」直接搜索局域网电视投屏。</p>
              </div>
            )}
          </div>
        )}

        {mode === 'huawei' && (
          <div className="space-y-3">
            <p className="text-xs text-muted leading-relaxed">
              适用于华为 / 荣耀（HarmonyOS）手机投屏到华为智慧屏、机顶盒或智能电视：
            </p>
            {getNativeBridge() && (
              <div className="rounded-lg border border-accent/30 bg-accent/5 p-3 text-xs space-y-2">
                <p className="font-medium text-content">鸿蒙/华为后台保活防断流（推荐全部开启）</p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">
                    1. 电池优化白名单
                    {nativeStatus.battery !== null && (
                      <span className={cn('ml-1.5 text-[10px] px-1.5 py-0.5 rounded', nativeStatus.battery ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning')}>
                        {nativeStatus.battery ? '已放行' : '未放行'}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost btn-sm !text-[11px]"
                    onClick={() => getNativeBridge()?.requestIgnoreBatteryOptimizations?.()}
                  >
                    {nativeStatus.battery ? '已开启' : '去放行'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">
                    2. 悬浮窗保活权限
                    {nativeStatus.overlay !== null && (
                      <span className={cn('ml-1.5 text-[10px] px-1.5 py-0.5 rounded', nativeStatus.overlay ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning')}>
                        {nativeStatus.overlay ? '已授权' : '未授权'}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost btn-sm !text-[11px]"
                    onClick={() => getNativeBridge()?.requestOverlayPermission?.()}
                  >
                    {nativeStatus.overlay ? '已开启' : '去授权'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">3. 应用详情（开启通知权限；多任务下滑卡片加锁）</span>
                  <button
                    type="button"
                    className="btn-primary btn-sm !text-[11px]"
                    onClick={() => getNativeBridge()?.openStartupManager?.()}
                  >
                    去设置
                  </button>
                </div>
                <p className="text-[11px] text-faint leading-relaxed">
                  鸿蒙 5/6/7 无“耗电管理”菜单：请从底部上滑进入多任务，下滑「影小集」（及卓易通）卡片加锁，并在「设置 → 电池」关闭省电模式；如通过卓易通运行，请在「卓易通 → 我的 → 应用管理 → 影小集」开启允许通知。
                </p>
              </div>
            )}
            <div className="rounded-lg border border-line bg-chip p-3 text-xs text-muted space-y-1.5">
              <p className="font-medium text-content">方式一：无线投屏（系统级 Cast+ / Miracast）</p>
              <p>从手机屏幕右上角下滑打开「控制中心 → 无线投屏」，选择华为智慧屏或电视即可镜像/投屏。</p>
              {canRemotePlayback && (
                <button
                  type="button"
                  className="btn-ghost btn-sm mt-1"
                  onClick={() => void triggerRemotePlayback()}
                >
                  唤起浏览器无线投屏
                </button>
              )}
            </div>
            <div>
              <p className="text-xs font-medium text-content mb-2">方式二：华为智慧屏 / 电视 DLNA 直投（支持后台保活）</p>
              {renderDeviceList()}
            </div>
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

/** 全局悬浮投屏状态条：点击可返回正在投屏的视频，右侧可一键停止 */
export function GlobalCastBanner() {
  const activeCast = useCastSession((s) => s.activeCast);
  const setActiveCast = useCastSession((s) => s.setActiveCast);
  const [stopping, setStopping] = useState(false);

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

  if (!activeCast) return null;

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

  return (
    <div className="fixed bottom-16 sm:bottom-4 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-sm z-30 flex items-center gap-2.5 rounded-xl border border-line bg-surface-raised/95 backdrop-blur px-3 py-2 shadow-lg">
      <Link href={activeCast.watchPath || '/'} className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="inline-block w-2 h-2 rounded-full bg-accent animate-pulse shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-content">正在投屏：{activeCast.title}</p>
          <p className="truncate text-[10px] text-muted">
            {activeCast.deviceName}
            {activeCast.mode === 'proxy' ? ' · 后台中转保活中' : ' · 电视直连（熄屏不影响）'}
          </p>
        </div>
      </Link>
      <button
        type="button"
        className="btn-ghost btn-sm shrink-0 !text-xs"
        disabled={stopping}
        onClick={() => void stop()}
      >
        {stopping ? '停止中…' : '停止'}
      </button>
    </div>
  );
}
