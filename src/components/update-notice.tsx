'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

const SHOWN_KEY = 'yxj-update-dialog-shown';

interface VersionPayload {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  notes?: string;
}

/**
 * 发现新版本弹窗（网页版 / 网页 TV 模式通用）：
 * 进入站点后自动请求 /api/version；有新版本时弹出居中提示，点「立即更新」清缓存并刷新。
 * 每次会话每个版本只弹一次，设置页/关于页不弹（那里已有版本面板）。
 */
export function UpdateNotice() {
  const pathname = usePathname();
  const [info, setInfo] = useState<VersionPayload | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (pathname === '/settings' || pathname === '/about') return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch('/api/version', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: VersionPayload | null) => {
          if (cancelled || !d?.hasUpdate) return;
          try {
            if (window.sessionStorage.getItem(SHOWN_KEY) === d.latestVersion) return;
            window.sessionStorage.setItem(SHOWN_KEY, d.latestVersion);
          } catch {
            /* 隐私模式忽略 */
          }
          setInfo(d);
        })
        .catch(() => {});
    }, 2600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pathname]);

  if (!info) return null;

  const doUpdate = async () => {
    setBusy(true);
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith('libretv-') && !k.includes('video'))
            .map((k) => caches.delete(k))
        );
      }
    } catch {
      /* 清缓存失败也继续刷新 */
    }
    window.location.reload();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="发现新版本"
    >
      <div className="w-full max-w-[340px] rounded-2xl bg-surface p-5 text-content shadow-2xl">
        <h3 className="text-[16px] font-bold">发现新版本 v{info.latestVersion}</h3>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          当前版本 v{info.currentVersion}，更新到最新版本即可体验新功能。
        </p>
        {info.notes ? <p className="mt-2 line-clamp-3 text-[12px] text-faint">{info.notes}</p> : null}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setInfo(null)}
            className="flex-1 rounded-full bg-chip py-2 text-[13px] text-muted disabled:opacity-50"
          >
            稍后
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void doUpdate()}
            className="flex-1 rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] py-2 text-[13px] font-semibold text-white disabled:opacity-60"
          >
            {busy ? '更新中…' : '立即更新'}
          </button>
        </div>
      </div>
    </div>
  );
}
