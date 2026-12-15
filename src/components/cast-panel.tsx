'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCastSession } from '@/lib/cast-session';
import { getVideoPrefetcher, getNextEpisodePrefetcher } from '@/lib/video-prefetcher';
import { cn } from '@/lib/utils';

/**
 * 投屏面板：支持 DLNA 电视、苹果 AirPlay。
 * 通过 portal 挂进 ArtPlayer 的播放器根节点，因此网页全屏/系统全屏下同样可见。
 */

export const CAST_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.42 0 8 3.58 8 8h2c0-5.52-4.48-10-10-10zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/></svg>';

type CastMode = 'dlna' | 'airplay';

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
  const getVideoRef = useRef(getVideo);
  getVideoRef.current = getVideo;

  const videoEl = open ? getVideoRef.current?.() ?? null : null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const canAirPlay = Boolean(videoEl && typeof (videoEl as any).webkitShowPlaybackTargetPicker === 'function');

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
    const startPos = action === 'play' && !live ? (getPosition?.() ?? 0) : 0;
    setError('');
    setMessage('');
    const castUrl = toAbsoluteMediaUrl(mediaUrl);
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
            ? bridge.play(device.id, castUrl, title, position)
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
          url: action === 'play' ? castUrl : undefined,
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
          <h2 className="text-[17px] font-bold text-content">投屏</h2>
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

        {/* 投屏方式切换：DLNA / 苹果 AirPlay */}
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-chip p-1 mb-3">
          {(
            [
              { id: 'dlna', label: 'DLNA 电视' },
              { id: 'airplay', label: '苹果 AirPlay' },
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
    <div className="fixed bottom-16 sm:bottom-4 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-sm z-30">
      {expanded && !activeCast.isNative && (
        <div className="mb-2 rounded-2xl border border-line bg-surface-raised/95 px-3 py-2.5 shadow-lg backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[11px] text-muted">遥控 · {fmt(currentPosition)}</p>
            <button type="button" className="text-[11px] text-muted" onClick={() => setExpanded(false)}>
              收起
            </button>
          </div>
          <div className="flex items-center justify-center gap-5">
            <button
              type="button"
              aria-label="后退10秒"
              disabled={busy}
              onClick={() => void send('seek', Math.max(0, currentPosition - 10))}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-chip text-content active:scale-95 disabled:opacity-40"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
                <path d="M11 5 5 11l6 6M19 5l-6 6 6 6" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={activeCast.paused ? '继续播放' : '暂停'}
              disabled={busy}
              onClick={() => void send(activeCast.paused ? 'resume' : 'pause')}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#8b6bff] to-[#ff6ba8] text-white shadow-[0_6px_16px_rgba(139,107,255,0.35)] active:scale-95 disabled:opacity-50"
            >
              {activeCast.paused ? (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                  <path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5Z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                  <rect x="6" y="5" width="4" height="14" rx="1.2" />
                  <rect x="14" y="5" width="4" height="14" rx="1.2" />
                </svg>
              )}
            </button>
            <button
              type="button"
              aria-label="前进10秒"
              disabled={busy}
              onClick={() => void send('seek', currentPosition + 10)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-chip text-content active:scale-95 disabled:opacity-40"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
                <path d="m13 5 6 6-6 6M5 5l6 6-6 6" />
              </svg>
            </button>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 9.5v5h3.5L13 19V5L7.5 9.5H4Z" />
              <path strokeLinecap="round" d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" />
            </svg>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="电视音量"
              className="h-1.5 flex-1 accent-[#8b6bff]"
            />
            <span className="w-7 shrink-0 text-right text-[11px] tabular-nums text-muted">{volume}</span>
          </div>
          {error && <p className="mt-1.5 text-[11px] text-danger">{error}</p>}
        </div>
      )}

      <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-raised/95 backdrop-blur px-3 py-2 shadow-lg">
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
        {!activeCast.isNative && (
          <button
            type="button"
            className="btn-ghost btn-sm shrink-0 !text-xs"
            onClick={() => setExpanded((v) => !v)}
          >
            遥控
          </button>
        )}
        <button
          type="button"
          className="btn-ghost btn-sm shrink-0 !text-xs"
          disabled={stopping}
          onClick={() => void stop()}
        >
          {stopping ? '停止中…' : '停止'}
        </button>
      </div>
    </div>
  );
}
