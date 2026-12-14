'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useMusicPlayer, hydrateMusicPlayer } from '@/lib/music/store';
import { MusicMiniPlayer } from './mini-player';
import { PlayerScreen } from './player-screen';
import { PlaylistSheet } from './playlist-sheet';

/**
 * 全站音乐浮层：迷你播放条 + 沉浸播放页 + 歌单详情。
 * 挂在 Providers 里，切页面不会中断播放；
 * 音乐悬浮窗只出现在「听歌」页面（/music）底部，其他页面不再悬浮任何播放控件，
 * 想回到播放页统一走底部导航中央的听歌球。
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
      <PlayerScreen />
      <PlaylistSheet />
    </>
  );
}
