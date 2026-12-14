'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useMusicPlayer, hydrateMusicPlayer } from '@/lib/music/store';
import { MusicMiniPlayer } from './mini-player';
import { MusicFloatingBall } from './floating-ball';
import { PlayerScreen } from './player-screen';
import { PlaylistSheet } from './playlist-sheet';

/**
 * 全站音乐浮层：迷你播放条 + 沉浸播放页 + 歌单详情。
 * 挂在 Providers 里，切页面不会中断播放；
 * 迷你播放条只出现在「听歌」页面（/music）底部；
 * 其他页面用右下角圆形悬浮球（对齐安卓）：点击展开播放器，× 关闭即停止播放。
 */
export function MusicLayer() {
  const pathname = usePathname();
  const current = useMusicPlayer((s) => s.current);

  useEffect(() => {
    hydrateMusicPlayer();
  }, []);

  const showMini = pathname === '/music' || pathname.startsWith('/music/');

  return (
    <>
      {current && showMini ? <MusicMiniPlayer /> : null}
      <MusicFloatingBall />
      <PlayerScreen />
      <PlaylistSheet />
    </>
  );
}
