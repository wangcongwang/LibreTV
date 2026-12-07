'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCastSession } from '@/lib/cast-session';

/**
 * 投屏面板（仅保留 DLNA）。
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
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function getNativeBridge(): NativeCastBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).LibreCast;
  return bridge && typeof bridge.discover === 'function' ? (bridge as NativeCastBridge) : null;
}

function parseBridgeResult(raw: string): { ok: boolean; error?: string; devices?: CastDevice[] } {
  try {
    return JSON.parse(raw) as { ok: boolean; error?: string; devices?: CastDevice[] };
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
        setError('未发现设备。请确认电视/盒子的 DLNA 已开启，且和当前设备在同一 Wi-Fi。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    // 打开面板后立即展示弹窗（若已有缓存先直接显示），异步触发一次刷新扫描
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
    document.addEventListener('keydown', onKey, true);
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
      if (bridge) {
        const position = action === 'play' && !live ? (getPosition?.() ?? 0) : 0;
        const raw =
          action === 'play'
            ? bridge.play(device.id, mediaUrl, title, position)
            : action === 'pause'
              ? bridge.pause(device.id)
              : bridge.stop(device.id);
        const result = parseBridgeResult(raw);
        if (!result.ok) throw new Error(result.error || '本地投屏失败');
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
        try {
          getVideoRef.current?.()?.pause();
        } catch {
          /* 忽略 */
        }
        const watchPath =
          typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
        setActiveCast({
          deviceId: device.id,
          deviceName: device.name,
          title: title || 'LibreTV',
          watchPath,
          isNative: Boolean(bridge),
        });
        setMessage(`已投屏到 ${device.name}`);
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

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="投屏到设备"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-content">投屏到设备 (DLNA)</h2>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
            关闭
          </button>
        </div>

        {message && <p className="mb-3 text-xs text-success">{message}</p>}
        {error && <p className="mb-3 text-xs text-danger">{error}</p>}

        <p className="mb-3 text-xs text-muted">
          电视/盒子需开启 DLNA（UPnP），并与当前手机处于同一 Wi-Fi。
        </p>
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
          <p className="truncate text-[10px] text-muted">{activeCast.deviceName} · 点击返回播放页</p>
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
