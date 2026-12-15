'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SourceManagerDrawer } from './source-manager';
import { HistoryPanel } from './history-panel';
import { requestShowDownloadManager } from './download-manager';
import { Icon, LogoMark, NavSolidIcon } from './icon';
import { SearchHistoryDropdown, useSearchHistory } from './search-history';
import { cn } from '@/lib/utils';
import { useTvMode } from '@/lib/tv-mode';
import { useMusicPlayer } from '@/lib/music/store';
import { SmartImage } from './smart-image';
import { CoverArt } from './music/cover-art';

export interface HeaderFilterConfig {
  open: boolean;
  activeCount: number;
  onToggle: () => void;
}

interface HeaderProps {
  showSearch?: boolean;
  showFilter?: boolean;
  /** 首页进入搜索结果时也显示右上角「搜索」按钮（/search 页默认显示） */
  showSearchButton?: boolean;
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
  /** 顶栏只在桌面端出现（听歌/短剧/我的这类自带标题栏的页面用），手机端不占首屏高度 */
  desktopOnly?: boolean;
  /** 隐藏手机端底部导航（设置这类二级页面用） */
  hideBottomNav?: boolean;
}

/** 顶部导航：Logo + 搜索框（全端位于 title 栏）+ 右侧功能按钮；手机端底部 5 格 Tab 栏（首页/短剧/听歌/下载/我的） */
export function Header({
  showSearch = true,
  showFilter = true,
  showSearchButton = false,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  onSearchClear,
  searchInputRef,
  filterConfig,
  transparentHome = false,
  scrolled = false,
  bottomNavOnly = false,
  desktopOnly = false,
  hideBottomNav = false,
}: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isTv = useTvMode();
  const musicPlaying = useMusicPlayer((s) => s.playing);
  const musicCurrent = useMusicPlayer((s) => s.current);
  const musicBarMinimized = useMusicPlayer((s) => s.musicBarMinimized);
  const [orbBounce, setOrbBounce] = useState(false);
  const lastOrbTapRef = useRef<number>(0);
  const orbTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [internalQuery, setInternalQuery] = useState('');
  const internalInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setOrbBounce(true);
    const t = setTimeout(() => setOrbBounce(false), 360);
    return () => clearTimeout(t);
  }, [musicBarMinimized]);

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


  return (
    <>
      {bottomNavOnly ? null : (
      <header
        className={cn(
          'sticky top-0 z-40 transition-colors duration-200',
          desktopOnly && 'hidden sm:block',
          transparentHome
            ? scrolled
              ? 'bg-white dark:bg-[#0d1526]/95 backdrop-blur-md border-b-0'
              : 'bg-transparent border-b-0'
            : 'bg-white dark:bg-surface/90 dark:backdrop-blur border-b border-line'
        )}
      >
        <div
          className={cn(
            'mx-auto flex items-center gap-2 sm:gap-3',
            isTv ? 'max-w-7xl h-16 px-8' : 'max-w-6xl h-[52px] sm:h-14 px-3 sm:px-4'
          )}
        >
          {pathname === '/search' ? (
            <button
              type="button"
              aria-label="返回"
              onClick={() => {
                if (window.history.length > 1) router.back();
                else router.push('/');
              }}
              className="flex shrink-0 items-center justify-center rounded-full p-1.5 text-content transition-colors hover:bg-hover active:scale-95"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
          ) : (
            <Link href="/" aria-label="影小集 首页" className="flex items-center shrink-0 p-0.5">
              <LogoMark variant="color" className={isTv ? 'w-8 h-8' : 'w-[30px] h-[30px]'} />
            </Link>
          )}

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
                          ? 'rounded-full border border-white/70 bg-white shadow-[0_2px_14px_rgba(120,80,150,0.10)] dark:border-white/15 dark:bg-white/10'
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
                        transparentHome ? 'text-neutral-900 placeholder:text-neutral-400 dark:text-white dark:placeholder:text-white/70' : 'text-content placeholder:text-faint',
                        pathname !== '/search' && 'cursor-pointer'
                      )}
                      aria-label="搜索影片"
                      placeholder="搜索电影、剧集、音乐、歌手…"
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

              {(pathname === '/search' || showSearchButton) && (
                <button
                  type="button"
                  onClick={() => submitSearch(query)}
                  className="h-8 shrink-0 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] px-3 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(139,107,255,0.35)] transition-transform active:scale-95 sm:h-9 sm:px-4 sm:text-sm"
                >
                  搜索
                </button>
              )}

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
                  {transparentHome ? (
                    <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" viewBox="0 0 24 24" aria-hidden>
                      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
                      <circle cx="16" cy="7" r="2.2" />
                      <circle cx="8" cy="17" r="2.2" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                    </svg>
                  )}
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
          <nav className={cn('items-center gap-1 ml-auto shrink-0', isTv ? 'flex gap-2' : 'hidden')}>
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
                  href="/drama"
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors',
                    pathname === '/drama' ? 'bg-accent text-on-accent' : 'bg-chip text-content hover:bg-hover'
                  )}
                >
                  <Icon name="drama" className="w-4 h-4" />
                  短剧
                </Link>
                <Link
                  href="/music"
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors',
                    pathname === '/music' ? 'bg-accent text-on-accent' : 'bg-chip text-content hover:bg-hover'
                  )}
                >
                  <Icon name="music" className="w-4 h-4" />
                  听歌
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
                  href="/drama"
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                    pathname === '/drama'
                      ? 'bg-accent text-on-accent'
                      : transparentHome
                        ? 'text-neutral-800 hover:bg-black/5 dark:text-white/90 dark:hover:bg-white/15'
                        : 'text-muted hover:text-content hover:bg-hover'
                  )}
                >
                  短剧
                </Link>
                <Link
                  href="/music"
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                    pathname === '/music'
                      ? 'bg-accent text-on-accent'
                      : transparentHome
                        ? 'text-neutral-800 hover:bg-black/5 dark:text-white/90 dark:hover:bg-white/15'
                        : 'text-muted hover:text-content hover:bg-hover'
                  )}
                >
                  <Icon name="music" className="w-3.5 h-3.5" />
                  听歌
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

      {/* 手机 App 底部导航栏：首页 / 短剧 / 听歌（中央悬浮球）/ 下载 / 我的 */}
      {!isTv && !hideBottomNav && (
        <nav
          aria-label="底部导航"
          className={cn(
            // 与安卓一致：平底、无圆角、无投影，只保留 0.5px 顶部分隔线
            'fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-full border-t-[0.5px] border-line/75 bg-surface pb-[env(safe-area-inset-bottom)] sm:max-w-[392px] sm:rounded-t-[20px] sm:border-x-[0.5px] sm:border-x-line/60'
          )}
        >
          <div className="relative mx-auto grid h-[62px] grid-cols-5 items-center">
            <BottomTabLink href="/" active={pathname === '/'} icon="home" label="首页" />
            <BottomTabLink href="/drama" active={pathname.startsWith('/drama')} icon="drama" label="短剧" />
            {/* 中央听歌球占用中间格，不放文字标签（与设计稿一致） */}
            <div aria-hidden />
            <BottomTabLink href="/downloads" active={pathname.startsWith('/downloads')} icon="download" label="下载" />
            <BottomTabLink href="/mine" active={pathname.startsWith('/mine')} icon="mine" label="我的" />

            {/* 中央微凸白底外圈 + 蓝紫粉渐变圆球 / 播放中切换为顺时针旋转的歌曲封面图与霓虹外环 */}
            <button
              type="button"
              onClick={() => {
                const now = Date.now();
                if (now - lastOrbTapRef.current < 240) {
                  if (orbTapTimerRef.current) {
                    clearTimeout(orbTapTimerRef.current);
                    orbTapTimerRef.current = null;
                  }
                  lastOrbTapRef.current = 0;
                  useMusicPlayer.getState().setMyPlaylistsOpen(true);
                  return;
                }
                lastOrbTapRef.current = now;
                orbTapTimerRef.current = setTimeout(() => {
                  orbTapTimerRef.current = null;
                  const state = useMusicPlayer.getState();
                  if (pathname === '/music' && state.current) {
                    state.toggleMusicBarMinimized();
                  } else {
                    state.setMusicBarMinimized(false);
                    router.push('/music');
                  }
                }, 230);
              }}
              aria-label={musicPlaying && musicCurrent ? `正在播放：${musicCurrent.name}` : '听歌'}
              className="absolute bottom-[calc(env(safe-area-inset-bottom)+14px)] left-1/2 -translate-x-1/2 transition-transform active:scale-95"
            >
              <span
                className={cn(
                  'relative flex h-[62px] w-[62px] items-center justify-center rounded-full bg-white shadow-[0_4px_14px_rgba(15,23,42,0.10)] dark:bg-[#0d1526]',
                  orbBounce && 'animate-orb-bounce'
                )}
              >
                {musicPlaying && (
                  <>
                    <span
                      className="pointer-events-none absolute -top-[10px] left-1/2 h-[72px] w-[72px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(139,92,246,0.15)_0%,rgba(139,92,246,0.08)_42%,rgba(139,92,246,0.03)_70%,transparent_100%)]"
                      aria-hidden
                    />
                    <span className="music-orb-ripple pointer-events-none absolute inset-0 rounded-full" aria-hidden />
                    <span className="music-orb-ripple-2 pointer-events-none absolute inset-0 rounded-full" aria-hidden />
                  </>
                )}
                {musicPlaying && musicCurrent ? (
                  <>
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-0 rounded-full"
                      style={{ background: 'conic-gradient(from 0deg,#2ee8b5,#33a8ff,#8b60ff,#f04a85,#2ee8b5)' }}
                    />
                    <span aria-hidden className="pointer-events-none absolute inset-[2px] rounded-full bg-white dark:bg-[#0d1526]" />
                    <span className="relative z-10 h-[52px] w-[52px] overflow-hidden rounded-full bg-[#1a1230]">
                      <span className="animate-disc block h-full w-full">
                        {musicCurrent.cover ? (
                          <SmartImage
                            url={musicCurrent.cover}
                            mode="direct"
                            alt={musicCurrent.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <CoverArt seed={musicCurrent.album || musicCurrent.name} className="h-full w-full" />
                        )}
                      </span>
                    </span>
                  </>
                ) : (
                  <span
                    className={cn(
                      'relative flex h-[52px] w-[52px] items-center justify-center rounded-full text-white',
                      'bg-[linear-gradient(135deg,#5b86ff_0%,#8b5cf6_42%,#ec4899_78%,#ff6b8b_100%)] transition-transform',
                      pathname === '/music' && 'scale-105'
                    )}
                  >
                    <NavSolidIcon name="headphone" variant="black" className="relative h-[25px] w-[25px] text-white" />
                  </span>
                )}
              </span>
            </button>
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
  icon: 'home' | 'drama' | 'download' | 'mine' | 'music' | 'clock' | 'gear';
  label: string;
  /** 深色页（播放页）上把未选中图标转白 */
  onDark?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="flex h-full flex-col items-center justify-center gap-[3px] transition-transform active:scale-95"
    >
      <NavSolidIcon
        name={icon}
        variant={active ? 'color' : 'outline'}
        className={cn(
          'h-[23px] w-[23px]',
          !active && (onDark ? 'text-white/80' : 'text-[#9aa1ab] dark:text-neutral-400')
        )}
      />
      <span
        className={cn(
          'text-[10px] leading-none tracking-wide',
          active ? 'font-medium text-[#8b5cf6] dark:text-[#c0a6ff]' : onDark ? 'text-white/60' : 'text-[#9aa1ab] dark:text-neutral-400'
        )}
      >
        {label}
      </span>
    </Link>
  );
}


