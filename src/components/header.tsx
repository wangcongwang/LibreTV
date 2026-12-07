'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SourceManagerDrawer } from './source-manager';
import { HistoryPanel } from './history-panel';
import { requestShowDownloadManager } from './download-manager';
import { Icon, type IconName } from './icon';
import { SearchHistoryDropdown, useSearchHistory } from './search-history';
import { cn } from '@/lib/utils';
import { useTvMode } from '@/lib/tv-mode';

/** 顶部导航：Logo、搜索框（首页外）、历史、设置；手机端改为底部 App Tab 栏；TV 端使用遥控器友好顶栏 */
export function Header({ showSearch = false }: { showSearch?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const isTv = useTvMode();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchHistory = useSearchHistory(query);

  const submitSearch = (text: string) => {
    const q = text.trim().slice(0, 100);
    if (!q) return;
    searchHistory.close();
    router.push(`/?s=${encodeURIComponent(q)}`, { scroll: false });
    searchHistory.record(q);
  };

  const pickHistory = (text: string) => {
    setQuery(text);
    submitSearch(text);
  };

  return (
    <>
      <header className="sticky top-0 z-40 bg-surface/90 backdrop-blur border-b border-line">
        <div className={cn('mx-auto px-4 flex items-center gap-2 sm:gap-3', isTv ? 'max-w-7xl h-16 px-8' : 'max-w-6xl h-12 sm:h-14')}>
          <Link href="/" aria-label="LibreTV 首页" className="flex items-center gap-2 shrink-0 rounded-lg p-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-512.png" alt="LibreTV" className={cn('rounded-lg', isTv ? 'w-8 h-8' : 'w-7 h-7')} />
            <span className={cn('font-semibold brand-gradient', isTv ? 'text-base' : 'sm:hidden text-sm')}>LibreTV</span>
          </Link>

          {showSearch && (
            <form
              className="flex-1 max-w-xl hidden sm:block"
              onSubmit={(e) => {
                e.preventDefault();
                submitSearch(query);
              }}
            >
              <div ref={searchHistory.containerRef} className="relative">
                <input
                  className={cn(
                    'input w-full h-9',
                    searchHistory.visible &&
                      'rounded-b-none border-accent border-b-line bg-surface-raised focus-visible:ring-0'
                  )}
                  aria-label="搜索影片"
                  placeholder="搜索影片..."
                  value={query}
                  maxLength={100}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    searchHistory.resetActive();
                  }}
                  onFocus={searchHistory.onFocus}
                  onKeyDown={(e) => searchHistory.onKeyDown(e, pickHistory)}
                  role="combobox"
                  aria-expanded={searchHistory.visible}
                  aria-controls="header-search-history"
                  aria-autocomplete="list"
                  aria-activedescendant={
                    searchHistory.visible && searchHistory.activeIndex >= 0
                      ? `header-search-history-${searchHistory.activeIndex}`
                      : undefined
                  }
                />
                {searchHistory.visible && (
                  <SearchHistoryDropdown
                    id="header-search-history"
                    matches={searchHistory.matches}
                    activeIndex={searchHistory.activeIndex}
                    onPick={pickHistory}
                    onRemove={searchHistory.remove}
                    onClearAll={searchHistory.clearAll}
                  />
                )}
              </div>
            </form>
          )}

          {/* 窄屏占位：把顶栏右侧按钮推到最右 */}
          {!isTv && <div className="flex-1 sm:hidden" />}

          {/* TV 端 / 桌面 / 平板：遥控器友好顶栏（TV 端带文字标签，方便遥控器定位） */}
          <nav className={cn('items-center gap-1 ml-auto', isTv ? 'flex gap-2' : 'hidden sm:flex')}>
            {isTv && (
              <Link
                href="/"
                className={cn(
                  'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors',
                  pathname === '/' ? 'bg-accent text-on-accent' : 'bg-chip text-content hover:bg-hover'
                )}
              >
                <Icon name="home" className="w-4 h-4" />
                首页
              </Link>
            )}
            {isTv ? (
              <>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-chip text-sm font-medium text-content hover:bg-hover transition-colors"
                  onClick={() => setHistoryOpen(true)}
                >
                  <Icon name="clock" className="w-4 h-4" />
                  历史
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-chip text-sm font-medium text-content hover:bg-hover transition-colors"
                  onClick={requestShowDownloadManager}
                >
                  <Icon name="download" className="w-4 h-4" />
                  下载
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-chip text-sm font-medium text-content hover:bg-hover transition-colors"
                  onClick={() => setSettingsOpen(true)}
                >
                  <Icon name="gear" className="w-4 h-4" />
                  设置
                </button>
              </>
            ) : (
              <>
                <IconButton label="观看历史" onClick={() => setHistoryOpen(true)}>
                  <Icon name="clock" />
                </IconButton>
                <IconButton label="下载管理" onClick={requestShowDownloadManager}>
                  <Icon name="download" />
                </IconButton>
                <IconButton label="设置" onClick={() => setSettingsOpen(true)}>
                  <Icon name="gear" />
                </IconButton>
              </>
            )}
          </nav>

          {/* 手机顶栏右侧：设置按钮 */}
          {!isTv && (
            <div className="sm:hidden flex items-center gap-1 shrink-0">
              <IconButton label="设置" onClick={() => setSettingsOpen(true)}>
                <Icon name="gear" />
              </IconButton>
            </div>
          )}
        </div>
      </header>

      {/* 手机 App 底部导航栏：首页 / 历史 / 下载（TV 端隐藏） */}
      {!isTv && (
        <nav
          aria-label="底部导航"
          className="sm:hidden fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-3 h-14">
            <BottomTabLink href="/" active={pathname === '/'} icon="home" label="首页" />
            <BottomTabButton
              icon="clock"
              label="历史"
              active={historyOpen}
              onClick={() => setHistoryOpen(true)}
            />
            <BottomTabButton
              icon="download"
              label="下载"
              active={false}
              onClick={requestShowDownloadManager}
            />
          </div>
        </nav>
      )}

      <SourceManagerDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </>
  );
}

function IconButton({
  label,
  onClick,
  expanded,
  children,
}: {
  label: string;
  onClick: () => void;
  expanded?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      className="p-2 rounded-md text-muted hover:text-content hover:bg-hover transition-colors"
      title={label}
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function BottomTabLink({
  href,
  active,
  icon,
  label,
}: {
  href: string;
  active: boolean;
  icon: IconName;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors',
        active ? 'text-accent font-medium' : 'text-muted hover:text-content'
      )}
    >
      <Icon name={icon} className="w-5 h-5" />
      <span>{label}</span>
    </Link>
  );
}

function BottomTabButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: IconName;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors',
        active ? 'text-accent font-medium' : 'text-muted hover:text-content'
      )}
    >
      <Icon name={icon} className="w-5 h-5" />
      <span>{label}</span>
    </button>
  );
}
