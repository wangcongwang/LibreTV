'use client';

import { useCallback, useEffect, useState } from 'react';
import { Header } from '@/components/header';
import { Switch } from '@/components/settings-shared';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useTheme, type ThemeChoice } from '@/components/theme';
import { useAppStore } from '@/lib/store';
import { useToast } from '@/components/toast';
import { clearVideoCache, getCacheSummary, loadCacheSettings, saveCacheSettings, type CacheSummary } from '@/lib/video-cache';
import { cn } from '@/lib/utils';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export default function SettingsPage() {
  const store = useAppStore();
  const { toast } = useToast();
  const { theme, setTheme } = useTheme();
  const [scrolled, setScrolled] = useState(false);
  const [clearMarksOpen, setClearMarksOpen] = useState(false);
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
    <div className="relative min-h-screen flex flex-col bg-neutral-50 text-neutral-900">
      {/* 与首页一致的顶部磨砂渐变背景，向下过渡为浅灰白功能卡片底 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[210px] sm:h-[250px] z-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(13,21,38,0.92) 0%, rgba(19,32,60,0.65) 45%, rgba(250,250,250,0.88) 85%, #fafafa 100%)',
        }}
      />

      <Header showSearch transparentHome scrolled={scrolled} />

      <main className="relative z-10 flex-1 w-full max-w-3xl mx-auto px-3 sm:px-4 pt-3 pb-24 sm:py-6 space-y-5">
        <h1 className="text-xl font-bold text-white drop-shadow-sm">设置</h1>

        {/* 分组 1：播放设置 */}
        <SettingsGroup title="播放设置">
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
        <SettingsGroup title="缓存与存储">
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
        <SettingsGroup title="后台保活与权限">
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
            title="后台运行（应用详情）"
            subtitle="在「电池 / 耗电」中开启允许后台运行"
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

        {/* 分组 4：外观主题 */}
        <SettingsGroup title="外观显示">
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium text-neutral-900">外观主题</div>
              <div className="text-xs text-neutral-500 mt-0.5">切换浅色、深色或跟随系统</div>
            </div>
            <div className="inline-flex rounded-full bg-neutral-100 p-0.5 shrink-0">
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
                    theme === opt.id ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </SettingsGroup>
      </main>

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

function SettingsGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="px-1 mb-2 text-xs font-semibold text-neutral-500">{title}</h2>
      <div className="rounded-2xl bg-white border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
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
        <div className="text-sm font-medium text-neutral-900">{title}</div>
        <div className="text-xs text-neutral-500 mt-0.5 truncate">{subtitle}</div>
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
          <span className="text-sm font-medium text-neutral-900">{title}</span>
          {badge && (
            <span
              className={cn(
                'text-[10px] px-1.5 py-0.5 rounded-full font-medium',
                badge.ok ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'
              )}
            >
              {badge.text}
            </span>
          )}
        </div>
        <div className="text-xs text-neutral-500 mt-0.5 truncate">{subtitle}</div>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-40',
          primary
            ? 'bg-accent text-on-accent hover:bg-accent-hover'
            : danger
              ? 'bg-rose-50 text-rose-600 hover:bg-rose-100'
              : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
        )}
      >
        {actionLabel}
      </button>
    </div>
  );
}
