'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SourceManagerDrawer } from './source-manager';
import { HistoryPanel } from './history-panel';
import { requestShowDownloadManager } from './download-manager';
import { Icon, LogoMark, NavSolidIcon, type IconName } from './icon';
import { SearchHistoryDropdown, useSearchHistory } from './search-history';
import { cn } from '@/lib/utils';
import { useTvMode } from '@/lib/tv-mode';

export interface HeaderFilterConfig {
  open: boolean;
  activeCount: number;
  onToggle: () => void;
}

interface HeaderProps {
  showSearch?: boolean;
  showFilter?: boolean;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onSearchSubmit?: (value: string) => void;
  onSearchClear?: () => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  filterConfig?: HeaderFilterConfig;
  /** 首页推荐态：顶栏透明融入毛玻璃背景 */
  transparentHome?: boolean;
  /** 首页滚动状态：轮播图滑到分类栏底部后与分类栏融合为同一背景 */
  scrolled?: boolean;
  /** 只渲染手机端底部导航（播放页这类自带顶栏的全屏页面用） */
  bottomNavOnly?: boolean;
}

/** 顶部导航：Logo + 搜索框（全端位于 title 栏）+ 右侧功能按钮；手机端底部 5 格 Tab 栏（首页/历史/音乐/下载/设置） */
export function Header({
  showSearch = true,
  showFilter = true,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  onSearchClear,
  searchInputRef,
  filterConfig,
  transparentHome = false,
  scrolled = false,
  bottomNavOnly = false,
}: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isTv = useTvMode();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [internalQuery, setInternalQuery] = useState('');
  const internalInputRef = useRef<HTMLInputElement>(null);

  // 供 Android / 鸿蒙 WebView 原生返回键优先关闭当前打开的弹窗/抽屉（历史/下载/设置/筛选等）
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__libreTvHandleBack = () => {
      if (historyOpen) {
        setHistoryOpen(false);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (document.querySelector('[role="alertdialog"], [role="dialog"][aria-modal="true"]')) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return true;
      }
      if (filterConfig?.open) {
        filterConfig.onToggle();
        return true;
      }
      return false;
    };
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).__libreTvHandleBack;
    };
  }, [historyOpen, settingsOpen, filterConfig]);

  const isControlled = searchValue !== undefined;
  const query = isControlled ? searchValue : internalQuery;
  const setQuery = (val: string) => {
    if (isControlled) onSearchChange?.(val);
    else setInternalQuery(val);
  };
  const inputRef = searchInputRef ?? internalInputRef;

  const searchHistory = useSearchHistory(query);

  const submitSearch = (text: string) => {
    const q = text.trim().slice(0, 100);
    if (onSearchSubmit) {
      searchHistory.close();
      onSearchSubmit(text);
      if (q) searchHistory.record(q);
      return;
    }
    if (!q) return;
    searchHistory.close();
    inputRef.current?.blur();
    router.push(`/?s=${encodeURIComponent(q)}`, { scroll: false });
    searchHistory.record(q);
  };

  const pickHistory = (text: string) => {
    setQuery(text);
    submitSearch(text);
  };

  const isHomeTabActive = pathname === '/' && !historyOpen && !settingsOpen;

  return (
    <>
      {bottomNavOnly ? null : (
      <header
        className={cn(
          'sticky top-0 z-40 transition-colors duration-200',
          transparentHome
            ? scrolled
              ? 'bg-white/95 dark:bg-[#0d1526]/95 backdrop-blur-md border-b-0'
              : 'bg-transparent border-b-0'
            : 'bg-surface/90 backdrop-blur border-b border-line'
        )}
      >
        <div
          className={cn(
            'mx-auto flex items-center gap-2 sm:gap-3',
            isTv ? 'max-w-7xl h-16 px-8' : 'max-w-6xl h-12 sm:h-14 px-3 sm:px-4'
          )}
        >
          <Link href="/" aria-label="影小集 首页" className="flex items-center shrink-0 p-0.5">
            <LogoMark variant="color" className={isTv ? 'w-8 h-8' : 'w-7 h-7'} />
          </Link>

          {showSearch && (
            <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0 sm:max-w-xl">
              <div ref={searchHistory.containerRef} className="relative flex-1 min-w-0">
                <form
                  className="w-full"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitSearch(query);
                  }}
                >
                  <button type="submit" className="sr-only" aria-hidden="true" tabIndex={-1}>
                    搜索
                  </button>
                  <div
                    className={cn(
                      'flex items-center h-8 sm:h-9 pl-2.5 sm:pl-3 pr-1.5 gap-1.5 sm:gap-2 border',
                      'transition-[background-color,border-color,border-radius] duration-200',
                      searchHistory.visible
                        ? 'rounded-t-xl rounded-b-none border-accent border-b-line bg-surface-raised'
                        : transparentHome
                          ? 'rounded-full border-black/10 bg-black/5 dark:border-white/25 dark:bg-white/15 backdrop-blur-sm focus-within:border-black/30 dark:focus-within:border-white/60'
                          : 'rounded-full border-line bg-chip/90 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/40'
                    )}
                  >
                    <Icon
                      name="search"
                      className={cn('w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0', transparentHome ? 'text-neutral-600 dark:text-white/80' : 'text-faint')}
                    />
                    <input
                      ref={inputRef}
                      type="search"
                      enterKeyHint="search"
                      readOnly={pathname !== '/search'}
                      className={cn(
                        'flex-1 min-w-0 py-1 bg-transparent text-xs sm:text-sm focus:outline-none [&::-webkit-search-cancel-button]:appearance-none',
                        transparentHome ? 'text-neutral-900 placeholder:text-neutral-500 dark:text-white dark:placeholder:text-white/70' : 'text-content placeholder:text-faint',
                        pathname !== '/search' && 'cursor-pointer'
                      )}
                      aria-label="搜索影片"
                      placeholder="搜索电影、剧集、短剧、动漫、综艺..."
                      value={query}
                      maxLength={100}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        searchHistory.resetActive();
                      }}
                      onFocus={() => {
                        if (pathname !== '/search') {
                          inputRef.current?.blur();
                          router.push('/search');
                          return;
                        }
                        searchHistory.onFocus();
                      }}
                      onClick={() => {
                        if (pathname !== '/search') {
                          router.push('/search');
                        }
                      }}
                      onKeyDown={(e) => {
                        searchHistory.onKeyDown(e, pickHistory);
                        if (
                          e.key === 'Enter' &&
                          !e.nativeEvent.isComposing &&
                          (!searchHistory.visible || searchHistory.activeIndex < 0)
                        ) {
                          e.preventDefault();
                          submitSearch(query);
                        }
                      }}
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
                    {query && (
                      <button
                        type="button"
                        className="shrink-0 p-1 rounded-full text-faint hover:text-content hover:bg-hover transition-colors"
                        onClick={() => {
                          setQuery('');
                          onSearchClear?.();
                          searchHistory.resetActive();
                          inputRef.current?.focus();
                        }}
                        aria-label="清空"
                      >
                        <Icon name="close" className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </form>

                {searchHistory.visible && (
                  <SearchHistoryDropdown
                    id="header-search-history"
                    suggestions={searchHistory.suggestions}
                    matches={searchHistory.matches}
                    activeIndex={searchHistory.activeIndex}
                    onPick={pickHistory}
                    onRemove={searchHistory.remove}
                    onClearAll={searchHistory.clearAll}
                  />
                )}
              </div>

              {(showFilter || filterConfig) && (
                <button
                  type="button"
                  data-filter-trigger="true"
                  onClick={() => {
                    if (filterConfig?.onToggle) filterConfig.onToggle();
                    else router.push('/filter');
                  }}
                  aria-expanded={filterConfig?.open}
                  aria-label="筛选"
                  title="筛选"
                  className={cn(
                    'relative shrink-0 inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full transition-colors',
                    filterConfig?.open || (filterConfig?.activeCount ?? 0) > 0
                      ? 'text-accent'
                      : transparentHome
                        ? 'text-neutral-800 hover:bg-black/5 dark:text-white/95 dark:hover:text-white dark:hover:bg-white/15'
                        : 'text-content hover:bg-hover'
                  )}
                >
                  <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                  </svg>
                  {(filterConfig?.activeCount ?? 0) > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-on-accent text-[10px] font-bold leading-none">
                      {filterConfig?.activeCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          )}

          {/* TV 端 / 桌面 / 平板：遥控器友好顶栏（TV 端带文字标签，方便遥控器定位） */}
          <nav className={cn('items-center gap-1 ml-auto shrink-0', isTv ? 'flex gap-2' : 'hidden sm:flex')}>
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
                <Link
                  href="/music"
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors',
                    pathname === '/music' ? 'bg-accent text-on-accent' : 'bg-chip text-content hover:bg-hover'
                  )}
                >
                  <Icon name="music" className="w-4 h-4" />
                  音乐
                </Link>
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
                <Link
                  href="/music"
                  aria-label="音乐"
                  title="音乐"
                  className={cn(
                    'p-2 rounded-md transition-colors',
                    pathname === '/music'
                      ? 'text-accent'
                      : 'text-muted hover:text-content hover:bg-hover'
                  )}
                >
                  <Icon name="music" />
                </Link>
                <IconButton label="观看历史" transparentHome={transparentHome} onClick={() => setHistoryOpen(true)}>
                  <Icon name="clock" />
                </IconButton>
                <IconButton label="下载管理" transparentHome={transparentHome} onClick={requestShowDownloadManager}>
                  <Icon name="download" />
                </IconButton>
                <IconButton label="设置" transparentHome={transparentHome} onClick={() => setSettingsOpen(true)}>
                  <Icon name="gear" />
                </IconButton>
              </>
            )}
          </nav>
        </div>
      </header>
      )}

      {/* 手机 App 底部导航栏：无文字、放大图标，首页 / 历史 / 音乐 / 下载 / 设置 Tab 切换 */}
      {!isTv && (
        <nav
          aria-label="底部导航"
          className={cn(
            'sm:hidden fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur pb-[env(safe-area-inset-bottom)]',
            pathname === '/music'
              ? 'bg-[#2c1f17]/94 border-white/10'
              : transparentHome ||
                  pathname === '/history' ||
                  pathname === '/downloads' ||
                  pathname === '/settings'
                ? 'bg-white/95 border-neutral-200 dark:bg-surface/95 dark:border-line'
                : 'bg-surface/95 border-line'
          )}
        >
          <div className="grid grid-cols-5 h-14">
            <Link
              href="/"
              aria-label="首页"
              className="flex items-center justify-center transition-transform active:scale-95"
            >
              <LogoMark
                variant={pathname === '/' || pathname === '/music' ? 'color' : 'black'}
                className={cn(
                  'w-7 h-7',
                  pathname !== '/' && pathname !== '/music' && 'text-black dark:text-neutral-200',
                  pathname === '/music' && 'text-white/90'
                )}
              />
            </Link>
            <BottomTabLink
              href="/history"
              active={pathname === '/history'}
              icon="clock"
              label="历史"
              onDark={pathname === '/music'}
            />
            <MusicTabLink active={pathname === '/music'} />
            <BottomTabLink
              href="/downloads"
              active={pathname === '/downloads'}
              icon="download"
              label="下载"
              onDark={pathname === '/music'}
            />
            <BottomTabLink href="/settings" active={pathname === '/settings'} icon="gear" label="设置" />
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
  transparentHome,
  children,
}: {
  label: string;
  onClick: () => void;
  expanded?: boolean;
  transparentHome?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      className={cn(
        'p-2 rounded-md transition-colors',
        transparentHome ? 'text-neutral-700 hover:text-neutral-900 hover:bg-black/5 dark:text-white/85 dark:hover:text-white dark:hover:bg-white/15' : 'text-muted hover:text-content hover:bg-hover'
      )}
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
  onDark = false,
}: {
  href: string;
  active: boolean;
  icon: 'clock' | 'download' | 'gear' | 'music';
  label: string;
  /** 深色页（播放页）上把未选中图标转白 */
  onDark?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className={cn(
        'flex items-center justify-center transition-all active:scale-95',
        !active && (onDark ? 'text-white/85' : 'text-black dark:text-neutral-200')
      )}
    >
      <NavSolidIcon name={icon} variant={active ? 'color' : 'black'} className="w-7 h-7" />
    </Link>
  );
}

/** 中间突出的音乐 Tab：渐变圆钮 + 旋转光晕，做成导航视觉焦点 */
function MusicTabLink({ active }: { active: boolean }) {
  return (
    <Link href="/music" aria-label="音乐" className="relative flex items-center justify-center">
      <span className="pointer-events-none absolute -top-4 h-12 w-12">
        <span aria-hidden className="music-orb-glow absolute inset-0 rounded-full blur-md" />
        <span
          className={cn(
            'absolute inset-[3px] grid place-items-center rounded-full text-white shadow-[0_8px_20px_-6px_rgba(139,96,255,0.85)] transition-transform active:scale-95',
            active && 'scale-105 ring-2 ring-white/80 dark:ring-white/40'
          )}
          style={{
            background: 'linear-gradient(135deg,#20d6a4 0%,#3a86ff 38%,#8b5cf6 68%,#f04a85 100%)',
          }}
        >
          <NavSolidIcon name="music" className="w-6 h-6 text-white" />
        </span>
      </span>
    </Link>
  );
}
