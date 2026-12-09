'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useMusicPlayer, hydrateMusicPlayer } from '@/lib/music/store';
import { MusicMiniPlayer } from './mini-player';
import { PlayerScreen } from './player-screen';
import { PlaylistSheet } from './playlist-sheet';

/**
 * 全站音乐浮层：迷你播放条 + 沉浸播放页 + 歌单详情。
 * 挂在 Providers 里，切页面不会中断播放；播放页（/watch）不显示迷你条，避免遮挡播放器控制栏。
 */
export function MusicLayer() {
  const pathname = usePathname();
  const current = useMusicPlayer((s) => s.current);

  useEffect(() => {
    hydrateMusicPlayer();
  }, []);

  const hideMini = pathname.startsWith('/watch') || pathname.startsWith('/live');

  return (
    <>
      {current && !hideMini ? <MusicMiniPlayer /> : null}
      <PlayerScreen />
      <PlaylistSheet />
    </>
  );
}
