'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { NavSolidIcon } from './icon';
import { cn } from '@/lib/utils';
import { useTvMode } from '@/lib/tv-mode';
import { useMusicPlayer } from '@/lib/music/store';
import { SmartImage } from './smart-image';
import { CoverArt } from './music/cover-art';

/** 显示底部导航的一级路由（与安卓版一致：首页 / 短剧 / 听歌 / 下载 / 我的） */
const TAB_ROUTES = ['/', '/drama', '/music', '/downloads', '/mine'];

/**
 * 全站常驻底部导航：挂在 Providers 里，切 Tab 时不会随页面卸载重建，避免底栏闪动。
 * 只在一级 Tab 页面显示；首页带查询参数（搜索结果态）时隐藏。
 */
export function BottomNav() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isTv = useTvMode();
  const musicPlaying = useMusicPlayer((s) => s.playing);
  const musicCurrent = useMusicPlayer((s) => s.current);
  const musicBarMinimized = useMusicPlayer((s) => s.musicBarMinimized);
  const [orbBounce, setOrbBounce] = useState(false);
  const lastOrbTapRef = useRef<number>(0);
  const orbTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setOrbBounce(true);
    const t = setTimeout(() => setOrbBounce(false), 360);
    return () => clearTimeout(t);
  }, [musicBarMinimized]);

  if (isTv) return null;
  if (!TAB_ROUTES.includes(pathname)) return null;
  if (pathname === '/' && searchParams.toString().length > 0) return null;

  return (
    <nav
      aria-label="底部导航"
      className={cn(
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
          className="absolute bottom-[14px] left-1/2 -translate-x-1/2"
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
                  'bg-[linear-gradient(135deg,#5b86ff_0%,#8b5cf6_42%,#ec4899_78%,#ff6b8b_100%)]',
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
  icon: 'home' | 'drama' | 'download' | 'mine' | 'music' | 'clock' | 'gear';
  label: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="flex h-full w-full flex-col items-center justify-center gap-[3px]"
    >
      {/* 图标固定 23×23 盒子，选中/未选中同尺寸，切换时不会因描边/填充差异跳动 */}
      <span className="flex h-[23px] w-[23px] shrink-0 items-center justify-center">
        <NavSolidIcon
          name={icon}
          variant={active ? 'color' : 'outline'}
          className={cn(
            'block h-[23px] w-[23px] shrink-0',
            !active && 'text-[#9aa1ab] dark:text-neutral-400'
          )}
        />
      </span>
      <span
        className={cn(
          'text-[10px] leading-none tracking-wide whitespace-nowrap',
          active ? 'font-medium text-[#8b5cf6] dark:text-[#c0a6ff]' : 'text-[#9aa1ab] dark:text-neutral-400'
        )}
      >
        {label}
      </span>
    </Link>
  );
}
