'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { Switch } from '@/components/settings-shared';
import { SourceManagerDrawer } from '@/components/source-manager';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useTheme, type ThemeChoice } from '@/components/theme';
import { useAppStore } from '@/lib/store';
import { useToast } from '@/components/toast';
import { clearVideoCache, getCacheSummary, loadCacheSettings, saveCacheSettings, type CacheSummary } from '@/lib/video-cache';
import { SITE_OPTIONS, findFirstAliveSite, probeSite } from '@/lib/site-failover';
import { cn } from '@/lib/utils';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

interface VersionInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  apkUrl: string | null;
  macUrl: string | null;
}

function formatBuildStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function SettingsPage() {
  const router = useRouter();
  const store = useAppStore();
  const { toast } = useToast();
  const { theme, setTheme } = useTheme();
  const [scrolled, setScrolled] = useState(false);
  const [activeSite, setActiveSite] = useState<string>('recommended');
  const [clearMarksOpen, setClearMarksOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [downloadNetwork, setDownloadNetwork] = useState<'wifi_only' | 'wifi_mobile'>('wifi_only');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const markCount = Object.keys(store.skipMarks).length;

  // 本地分片缓存状态
  const [cacheEnabled, setCacheEnabled] = useState(() => loadCacheSettings().enabled);
  const [summary, setSummary] = useState<CacheSummary>({ segments: 0, bytes: 0, episodes: 0 });
  const [clearing, setClearing] = useState(false);

  // 手机端后台保活权限状态
  const [hasOverlay, setHasOverlay] = useState<boolean | null>(null);
  const [batteryIgnored, setBatteryIgnored] = useState<boolean | null>(null);

  const getBridge = () => {
    if (typeof window === 'undefined') return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (window as any).LibreCast ?? null;
  };

  const refreshNativeStatus = useCallback(() => {
    const bridge = getBridge();
    if (!bridge) return;
    if (typeof bridge.hasOverlayPermission === 'function') {
      try {
        setHasOverlay(Boolean(bridge.hasOverlayPermission()));
      } catch {
        setHasOverlay(null);
      }
    }
    if (typeof bridge.isIgnoringBatteryOptimizations === 'function') {
      try {
        setBatteryIgnored(Boolean(bridge.isIgnoringBatteryOptimizations()));
      } catch {
        setBatteryIgnored(null);
      }
    }
  }, []);

  const refreshCache = useCallback(() => {
    void getCacheSummary().then(setSummary);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const bridge = getBridge();
      let currentUrl = window.location.origin;
      if (bridge && typeof bridge.getServerUrl === 'function') {
        try {
          const nativeUrl = bridge.getServerUrl();
          if (nativeUrl) currentUrl = nativeUrl;
        } catch {
          /* 忽略 */
        }
      }
      if (currentUrl.includes('59.80.20.98')) {
        setActiveSite('recommended');
      } else if (currentUrl.includes('onrender.com')) {
        setActiveSite('proxy');
      } else {
        setActiveSite('recommended');
      }
    }
    refreshCache();
    refreshNativeStatus();
    window.addEventListener('focus', refreshNativeStatus);
    document.addEventListener('visibilitychange', refreshNativeStatus);
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('focus', refreshNativeStatus);
      document.removeEventListener('visibilitychange', refreshNativeStatus);
      window.removeEventListener('scroll', onScroll);
    };
  }, [refreshCache, refreshNativeStatus]);

  return (
    <div className="relative min-h-screen flex flex-col bg-transparent text-content dark:bg-none dark:bg-[#0b101a]">
      <Header desktopOnly showSearch={false} showFilter={false} hideBottomNav transparentHome scrolled={scrolled} />

      {/* 统一吸顶标题栏：与安卓 SettingsScreen 对齐 */}
      <header className="sticky top-0 z-30 border-b border-line/60 bg-white/70 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl dark:bg-[#0b101a]/80 sm:top-14 sm:pt-4">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="返回"
            className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border border-line bg-surface text-content active:scale-95"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="min-w-0">
            <h1 className="text-[24px] font-bold leading-tight tracking-tight text-content">设置</h1>
            <p className="mt-0.5 text-[12px] text-muted">播放、下载与通知</p>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-3xl mx-auto px-3 sm:px-4 pt-3 pb-10 sm:py-6 space-y-5">

        {/* 顶部偏好卡：与安卓 SettingsScreen 一致 */}
        <section className="relative overflow-hidden rounded-[20px] bg-[linear-gradient(135deg,#5b6cf9_0%,#8b6bff_45%,#ff6ba8_100%)] px-4 py-4 shadow-[0_10px_26px_rgba(120,80,220,0.28)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[17px] font-bold text-white">影小集偏好设置</p>
              <p className="mt-1 text-[11.5px] leading-4 text-white/80">所有设置只保存在本机，随时可以调整</p>
            </div>
            <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-medium text-white/95 backdrop-blur">
              v{process.env.APP_VERSION || '2.25.165'}
            </span>
          </div>
          <span aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-white/15 blur-2xl" />
        </section>

        {/* 分组 1：播放体验 */}
        <SettingsGroup title="播放体验">
          <SettingActionRow
            title="数据源"
            subtitle={`已启用 ${store.selectedKeys.length} 个 · 内置与自定义共 ${store.envSources.length + store.customAPIs.length} 个`}
            actionLabel="管理"
            primary
            onClick={() => router.push('/sources')}
          />
          <SettingToggleRow
            title="广告切片过滤"
            subtitle="自动剔除片头及片中广告分片"
            checked={store.adFilter}
            onChange={(v) => store.updateSettings({ adFilter: v })}
          />
          <SettingToggleRow
            title="自动连播"
            subtitle="单集结束后自动播放下一集"
            checked={store.autoplayNext}
            onChange={(v) => store.updateSettings({ autoplayNext: v })}
          />
          <SettingToggleRow
            title="自动跳过片段"
            subtitle="命中片头、中段或片尾标记时自动跳过"
            checked={store.autoSkipSegments}
            onChange={(v) => store.updateSettings({ autoSkipSegments: v })}
          />
          <SettingToggleRow
            title="音量增强"
            subtitle="输出音量放大约 1.8 倍并防破音"
            checked={store.volumeBoost}
            onChange={(v) => store.updateSettings({ volumeBoost: v })}
          />
          <SettingToggleRow
            title="底部细进度条"
            subtitle="控制栏收起后保留底边进度线"
            checked={store.miniProgressBar}
            onChange={(v) => store.updateSettings({ miniProgressBar: v })}
          />
          {markCount > 0 && (
            <SettingActionRow
              title="跳过片段标记"
              subtitle={`已记录 ${markCount} 部剧集`}
              actionLabel="清除全部"
              danger
              onClick={() => setClearMarksOpen(true)}
            />
          )}
        </SettingsGroup>

        {/* 分组 2：缓存与存储 */}
        <SettingsGroup title="下载与存储">
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-content">下载网络</div>
              <div className="mt-0.5 truncate text-[12.5px] text-muted">默认仅 WLAN，避免后台下载消耗流量</div>
            </div>
            <div className="inline-flex shrink-0 rounded-full bg-chip p-0.5">
              {[
                { id: 'wifi_only', label: '仅 WLAN' },
                { id: 'wifi_mobile', label: 'WLAN+流量' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setDownloadNetwork(opt.id as 'wifi_only' | 'wifi_mobile');
                    try {
                      localStorage.setItem('yxj-download-network', opt.id);
                    } catch {}
                  }}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                    downloadNetwork === opt.id
                      ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] text-white shadow-sm'
                      : 'text-muted hover:text-content'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <SettingToggleRow
            title="片段本地缓存"
            subtitle="观看时缓存后续分片，二次播放更流畅"
            checked={cacheEnabled}
            onChange={(v) => {
              const next = saveCacheSettings({ enabled: v });
              setCacheEnabled(next.enabled);
            }}
          />
          <SettingActionRow
            title="本地缓存占用"
            subtitle={`${summary.segments} 个分片 · ${formatBytes(summary.bytes)} · ${summary.episodes} 集`}
            actionLabel={clearing ? '清理中' : '清理缓存'}
            disabled={clearing || summary.segments === 0}
            onClick={async () => {
              setClearing(true);
              await clearVideoCache();
              refreshCache();
              setClearing(false);
              toast('本地缓存已清理', 'success');
            }}
          />
        </SettingsGroup>

        {/* 分组 3：后台保活与投屏权限（华为 / 鸿蒙重点优化） */}
        <SettingsGroup title="通知与后台">
          <SettingActionRow
            title="控制中心媒体卡"
            subtitle="开启通知后，锁屏与下拉控制中心会显示歌曲、封面和播放按钮"
            badge={{ text: '已开启', ok: true }}
            actionLabel="去开启"
            onClick={() => toast('请在系统设置中允许影小集发送通知', 'info')}
          />
          <SettingActionRow
            title="电池优化白名单"
            subtitle="防止省电策略中断后台投屏"
            badge={
              batteryIgnored !== null
                ? { text: batteryIgnored ? '已放行' : '未放行', ok: batteryIgnored }
                : undefined
            }
            actionLabel={batteryIgnored ? '已放行' : '去放行'}
            onClick={() => {
              const bridge = getBridge();
              if (bridge && typeof bridge.requestIgnoreBatteryOptimizations === 'function') {
                bridge.requestIgnoreBatteryOptimizations();
              } else {
                toast('请在手机客户端中使用此功能', 'info');
              }
            }}
          />
          <SettingActionRow
            title="应用详情与通知设置"
            subtitle="开启通知权限；多任务界面下滑卡片加锁防清理"
            actionLabel="去设置"
            primary
            onClick={() => {
              const bridge = getBridge();
              if (bridge && typeof bridge.openStartupManager === 'function') {
                bridge.openStartupManager();
              } else {
                toast('请在手机客户端中使用此功能', 'info');
              }
            }}
          />
          <SettingActionRow
            title="悬浮窗保活权限"
            subtitle="投屏时豁免鸿蒙后台墓碑冻结"
            badge={
              hasOverlay !== null
                ? { text: hasOverlay ? '已授权' : '未授权', ok: hasOverlay }
                : undefined
            }
            actionLabel={hasOverlay ? '已授权' : '去授权'}
            onClick={() => {
              const bridge = getBridge();
              if (bridge && typeof bridge.requestOverlayPermission === 'function') {
                bridge.requestOverlayPermission();
              } else {
                toast('请在手机客户端中使用此功能', 'info');
              }
            }}
          />
        </SettingsGroup>

        {/* 分组 4：站点与外观 */}
        <SettingsGroup title="站点与外观">
          <div className="flex items-center justify-between gap-2 px-4 py-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium text-content">站点</div>
              <div className="text-xs text-muted mt-0.5">切换连接的服务线路</div>
            </div>
            <div className="inline-flex flex-wrap justify-end rounded-full bg-chip p-0.5 shrink-0">
              {SITE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={async () => {
                    if (activeSite === opt.id) return;
                    toast(`正在切换至「${opt.label}」...`, 'info');
                    // 目标站点不可达时自动改切到其他可用站点，避免跳到失效线路
                    let target = opt;
                    if (!(await probeSite(opt.url))) {
                      toast(`「${opt.label}」暂时无法访问，正在寻找可用站点...`, 'warning');
                      const alive = await findFirstAliveSite(`${window.location.origin}/`);
                      if (!alive) {
                        toast('所有站点均无法访问，请稍后再试', 'error');
                        return;
                      }
                      target = alive;
                      toast(`已自动改切至「${target.label}」`, 'warning');
                    }
                    // 目标就是当前站点时不做跳转，否则只会原地刷新、看起来像没生效
                    if (target.url === `${window.location.origin}/`) {
                      setActiveSite(target.id);
                      toast(`当前已在「${target.label}」站点`, 'info');
                      return;
                    }
                    setActiveSite(target.id);
                    toast(`正在切换至「${target.label}」...`, 'info');
                    const bridge = getBridge();
                    if (bridge && typeof bridge.setServerUrl === 'function') {
                      bridge.setServerUrl(target.url);
                      return;
                    }
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    const macHandler = (window as any).webkit?.messageHandlers?.libreHost;
                    if (macHandler && typeof macHandler.postMessage === 'function') {
                      macHandler.postMessage({ action: 'setServerUrl', url: target.url });
                      return;
                    }
                    window.location.href = target.url;
                  }}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                    activeSite === opt.id
                      ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] text-white shadow-sm'
                      : 'text-muted hover:text-content'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium text-content">外观主题</div>
              <div className="text-xs text-muted mt-0.5">切换浅色、深色或跟随系统</div>
            </div>
            <div className="inline-flex rounded-full bg-chip p-0.5 shrink-0">
              {(
                [
                  { id: 'system', label: '自动' },
                  { id: 'light', label: '浅色' },
                  { id: 'dark', label: '深色' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id as ThemeChoice)}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                    theme === opt.id
                      ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] text-white shadow-sm'
                      : 'text-muted hover:text-content'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <SettingActionRow
            title="关于影小集"
            subtitle="版本信息、开源组件与反馈"
            actionLabel="查看"
            onClick={() => router.push('/about')}
          />
          <SettingActionRow
            title="版本更新"
            subtitle={
              (versionInfo
                ? versionInfo.hasUpdate
                  ? `当前 v${versionInfo.currentVersion} · 发现新版本 v${versionInfo.latestVersion}`
                  : `当前 v${versionInfo.currentVersion} · 已是最新版本`
                : `当前版本 v${process.env.APP_VERSION || '2.25.165'}`) +
              (process.env.NEXT_PUBLIC_BUILD_STAMP
                ? ` · 构建 ${formatBuildStamp(process.env.NEXT_PUBLIC_BUILD_STAMP)}`
                : '')
            }
            badge={
              versionInfo?.hasUpdate
                ? { text: `v${versionInfo.latestVersion}`, ok: false }
                : versionInfo
                  ? { text: '最新', ok: true }
                  : undefined
            }
            primary={Boolean(versionInfo?.hasUpdate)}
            disabled={checkingUpdate || updating}
            actionLabel={
              updating
                ? '更新中...'
                : checkingUpdate
                  ? '检测中...'
                  : versionInfo?.hasUpdate
                    ? '立即更新'
                    : '检查更新'
            }
            onClick={async () => {
              if (versionInfo?.hasUpdate) {
                setUpdating(true);
                try {
                  const isAndroid = /Android/i.test(navigator.userAgent);
                  const isMac = /Macintosh/i.test(navigator.userAgent);
                  if (isAndroid && versionInfo.apkUrl) {
                    toast('正在打开新版 APK 下载...', 'info');
                    window.open(versionInfo.apkUrl, '_blank');
                    return;
                  }
                  if (
                    isMac &&
                    versionInfo.macUrl &&
                    (window as unknown as { webkit?: { messageHandlers?: { libreHost?: unknown } } }).webkit?.messageHandlers?.libreHost
                  ) {
                    toast('正在打开新版 Mac 安装包...', 'info');
                    window.open(versionInfo.macUrl, '_blank');
                    return;
                  }
                  if ('serviceWorker' in navigator) {
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(regs.map((r) => r.update().catch(() => {})));
                  }
                  if ('caches' in window) {
                    const keys = await caches.keys();
                    await Promise.all(
                      keys
                        .filter((k) => k.startsWith('libretv-') && !k.includes('video'))
                        .map((k) => caches.delete(k))
                    );
                  }
                  toast('正在更新并刷新页面...', 'success');
                  setTimeout(() => window.location.reload(), 300);
                } finally {
                  setUpdating(false);
                }
                return;
              }

              setCheckingUpdate(true);
              try {
                if ('serviceWorker' in navigator) {
                  const regs = await navigator.serviceWorker.getRegistrations();
                  await Promise.all(regs.map((r) => r.update().catch(() => {})));
                }
                const res = await fetch('/api/version', { cache: 'no-store' });
                if (!res.ok) throw new Error('检测失败');
                const data = (await res.json()) as VersionInfo;
                setVersionInfo(data);
                if (data.hasUpdate) {
                  toast(`发现新版本 v${data.latestVersion}，点击「立即更新」即可升级`, 'info');
                } else {
                  toast(`当前已是最新版本 v${data.currentVersion}`, 'success');
                }
              } catch {
                toast('版本检测失败，请稍后重试', 'warning');
              } finally {
                setCheckingUpdate(false);
              }
            }}
          />
        </SettingsGroup>
      </main>

      <SourceManagerDrawer open={sourceOpen} onClose={() => setSourceOpen(false)} />

      <ConfirmDialog
        open={clearMarksOpen}
        danger
        title="清除全部跳过片段？"
        message={`将删除已记录的 ${markCount} 部剧的跳过片段，之后播放不再自动跳过。`}
        confirmLabel="清除全部"
        onCancel={() => setClearMarksOpen(false)}
        onConfirm={() => {
          store.clearAllSkipMarks();
          setClearMarksOpen(false);
          toast('已清除全部跳过片段标记', 'success');
        }}
      />
    </div>
  );
}

const GROUP_ICONS: Record<string, string> = {
  播放体验: 'M8 5.5v13l11-6.5-11-6.5Z',
  播放设置: 'M8 5.5v13l11-6.5-11-6.5Z',
  下载与存储: 'M12 4v10m0 0 4-4m-4 4-4-4M5 19h14',
  缓存与存储: 'M12 4v10m0 0 4-4m-4 4-4-4M5 19h14',
  通知与后台: 'M6 16V10a6 6 0 1 1 12 0v6l1.5 2h-15L6 16Zm4 4h4',
  后台保活与权限: 'M6 16V10a6 6 0 1 1 12 0v6l1.5 2h-15L6 16Zm4 4h4',
  外观与关于: 'M12 4a8 8 0 1 0 0 16c1.4 0 2-1 1.4-2-.7-1.2.1-2.4 1.5-2.4H18a3 3 0 0 0 3-3A8.6 8.6 0 0 0 12 4Z',
  站点与外观: 'M12 4a8 8 0 1 0 0 16c1.4 0 2-1 1.4-2-.7-1.2.1-2.4 1.5-2.4H18a3 3 0 0 0 3-3A8.6 8.6 0 0 0 12 4Z',
  桌面胶囊: 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
};

function SettingsGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const icon = GROUP_ICONS[title] ?? 'M12 4v16M4 12h16';
  return (
    <section aria-label={title}>
      <div className="mb-2.5 flex items-center gap-2 pl-0.5">
        <span className="flex h-[26px] w-[26px] items-center justify-center rounded-[9px] bg-[linear-gradient(135deg,#8b6bff,#ff6ba8)]">
          <svg viewBox="0 0 24 24" className="h-[15px] w-[15px]" fill="none" stroke="white" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={icon} />
          </svg>
        </span>
        <h2 className="text-[15.5px] font-bold text-content">{title}</h2>
      </div>
      <div className="overflow-hidden rounded-[20px] border border-line/80 bg-surface divide-y divide-line/75">
        {children}
      </div>
    </section>
  );
}

function SettingToggleRow({
  title,
  subtitle,
  checked,
  onChange,
}: {
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[15px] font-semibold text-content">{title}</div>
        <div className="text-[12.5px] text-muted mt-0.5 truncate">{subtitle}</div>
      </div>
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

function SettingActionRow({
  title,
  subtitle,
  badge,
  actionLabel,
  primary = false,
  danger = false,
  disabled = false,
  onClick,
}: {
  title: string;
  subtitle: string;
  badge?: { text: string; ok: boolean };
  actionLabel: string;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-medium text-content">{title}</span>
          {badge && (
            <span
              className={cn(
                'text-[10px] px-1.5 py-0.5 rounded-full font-medium',
                badge.ok ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              )}
            >
              {badge.text}
            </span>
          )}
        </div>
        <div className="text-[12.5px] text-muted mt-0.5 truncate">{subtitle}</div>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-40',
          primary
            ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] text-white shadow-sm'
            : danger
              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-500/25'
              : 'bg-chip text-content hover:bg-hover'
        )}
      >
        {actionLabel}
      </button>
    </div>

  );
}
