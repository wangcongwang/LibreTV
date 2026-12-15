'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useMusicPlayer, hydrateMusicPlayer } from '@/lib/music/store';
import { MusicMiniPlayer } from './mini-player';
import { MusicFloatingBall } from './floating-ball';
import { PlayerScreen } from './player-screen';
import { PlaylistSheet } from './playlist-sheet';

/**
 * 全站音乐浮层：悬浮球 / 迷你播放条 / 沉浸播放页 / 歌单详情。
 * 交互（对齐安卓）：
 * - 非听歌页面有当前曲目时显示右下角悬浮球；
 * - 点悬浮球 → 弹出迷你播放条（悬浮窗）；点迷你条 → 进播放页；
 * - 迷你条「收起」回到悬浮球；「×」关闭即停止播放，再次播放自动重现；
 * - 听歌页（/music）本身有完整播放器，不出现悬浮球。
 */
export function MusicLayer() {
  const pathname = usePathname();
  const current = useMusicPlayer((s) => s.current);
  const [miniOpen, setMiniOpen] = useState(false);

  useEffect(() => {
    hydrateMusicPlayer();
  }, []);

  const onMusicPage = pathname === '/music' || pathname.startsWith('/music/');

  useEffect(() => {
    if (!current || onMusicPage) setMiniOpen(false);
  }, [current, onMusicPage]);

  return (
    <>
      {current && miniOpen && !onMusicPage ? <MusicMiniPlayer onMinimize={() => setMiniOpen(false)} /> : null}
      <MusicFloatingBall hidden={miniOpen} onOpen={() => setMiniOpen(true)} />
      <PlayerScreen />
      <PlaylistSheet />
    </>
  );
}
