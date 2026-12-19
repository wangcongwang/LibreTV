'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { ToastProvider } from './toast';
import { AuthProvider } from './auth';
import { ThemeProvider } from './theme';
import { GlobalDownloadManager } from './download-manager';
import { GlobalCastBanner } from './cast-panel';
import { MusicLayer } from './music/music-layer';
import { BottomNav } from './bottom-nav';
import { useAppStore, hydrateLiveProbeResults } from '@/lib/store';
import { api, STATUS_QUERY_KEY } from '@/lib/client-api';
import { applyEnvPresets } from '@/lib/subscription-sync';
import { canAutoFailover, findFirstAliveSite, markAutoFailover } from '@/lib/site-failover';
import { useTvMode } from '@/lib/tv-mode';
import { TvRemote } from './tv-remote';
import { UpdateNotice } from './update-notice';

export function Providers({ children }: { children: ReactNode }) {
  const isTv = useTvMode();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 60_000 },
        },
      })
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    // 不再使用 Service Worker 缓存页面：部署后普通刷新必须立刻看到新版本。
    // 旧版本注册过的 Worker 与页面缓存在这里一次性清掉，然后自动刷新一次。
    const FLAG = 'libretv-sw-purged-v1';
    void (async () => {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        if (!regs.length) return;
        const hadController = Boolean(navigator.serviceWorker.controller);
        await Promise.all(regs.map((reg) => reg.unregister().catch(() => false)));
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((key) => key.startsWith('libretv-')).map((key) => caches.delete(key))
        );
        if (hadController && !sessionStorage.getItem(FLAG)) {
          sessionStorage.setItem(FLAG, '1');
          window.location.reload();
        }
      } catch {
        /* 清缓存失败也不阻塞页面 */
      }
    })();
  }, []);

  // store 配置了 skipHydration：等挂载后再读 localStorage，
  // 保证 hydration 阶段客户端与服务端渲染结果一致。
  useEffect(() => {
    // 先等持久化状态恢复，再拉服务端下发数据：
    // 避免 setEnvSources/setLiveEnvSources 的勾选合并发生在 rehydrate 之前被覆盖
    Promise.resolve(useAppStore.persist.rehydrate())
      .then(() => {
        // 测活缓存从 IndexedDB 恢复（并顺带搬迁旧 localStorage 快照里的存量），
        // 与下方 /api/status 拉取互不依赖，失败静默
        void hydrateLiveProbeResults();
        // 拉取部署者通过 DEFAULT_SOURCES / DEFAULT_LIVE_SOURCES 预置的源（失败时静默忽略）
        // 与 AuthProvider 共用同一 query key，/api/status 全站只发一次
        return queryClient.fetchQuery({ queryKey: STATUS_QUERY_KEY, queryFn: () => api.status() });
      })
      .then((d) => {
        // 预置数据（DEFAULT_SOURCES / DEFAULT_LIVE_SOURCES / DEFAULT_SUBSCRIPTIONS）
        // 预置订阅要经鉴权接口拉取，首屏这次可能发生在登录之前而 401 静默失败；
        // 登录成功后由 AuthProvider 再调一次 applyEnvPresets 补齐（函数幂等）
        if (d) return applyEnvPresets(d);
      })
      .catch(() => {});
  }, [queryClient]);

  // 断开蓝牙/有线耳机后停止播放：监听音频输出设备变化，设备数量减少时暂停所有正在播放的媒体元素
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    let lastOutputCount = -1;
    const refresh = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const count = devices.filter((d) => d.kind === 'audiooutput').length;
        const prev = lastOutputCount;
        lastOutputCount = count;
        if (prev > 0 && count < prev) {
          document.querySelectorAll<HTMLMediaElement>('audio, video').forEach((el) => {
            if (!el.paused) {
              try {
                el.pause();
              } catch {
                /* ignore */
              }
            }
          });
        }
      } catch {
        /* 设备枚举失败不影响正常播放 */
      }
    };
    void refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh);
  }, []);

  // 站点失效自动切换：页面可见时每 60s 探测当前站点，连续 2 次失败
  // 则自动跳转到其他可用站点（15 分钟限频，防止在失效站点间来回弹跳）
  useEffect(() => {
    let failures = 0;
    let checking = false;
    const check = async () => {
      if (document.visibilityState !== 'visible' || checking) return;
      if (!canAutoFailover()) return;
      checking = true;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        await fetch('/api/status', { cache: 'no-store', signal: controller.signal });
        clearTimeout(timer);
        failures = 0;
      } catch {
        failures += 1;
        if (failures >= 2) {
          const current = `${window.location.origin}/`;
          const target = await findFirstAliveSite(current);
          if (target) {
            markAutoFailover();
            window.location.href = target.url;
          }
        }
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          {/* 全站常驻：下载事件监听（enqueueDownload）依赖它存在——
              挂在 Header 里会让 /watch 等不渲染 Header 的页面派发的事件凭空丢失 */}
          <GlobalDownloadManager />
          <GlobalCastBanner />
          {/* 音乐播放器常驻：音频是单例，切页面不中断；迷你条/播放页按需出现（TV 版弱化音乐，不挂载） */}
          {!isTv && <MusicLayer />}
          {/* 全站常驻底部导航：切 Tab 不随页面卸载，避免底栏闪动 */}
          <Suspense fallback={null}>
            <BottomNav />
          </Suspense>
          {/* 发现新版本弹窗（网页版 / TV 模式通用） */}
          <UpdateNotice />
          {/* 电视遥控器：方向键空间导航 + 确认/返回键 */}
          <TvRemote active={isTv} />
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
