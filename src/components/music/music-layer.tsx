'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useMusicPlayer, hydrateMusicPlayer } from '@/lib/music/store';
import type { MusicSource, Track } from '@/lib/music/types';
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

  // 处理从分享链接直达 /music?shareType=track|playlist 的深链唤醒
  useEffect(() => {
    if (!onMusicPage || typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const shareType = sp.get('shareType');
    if (!shareType) return;

    const store = useMusicPlayer.getState();
    if (shareType === 'track') {
      const name = sp.get('trackName') || '';
      const id = sp.get('trackId') || '';
      if (name && id) {
        const track: Track = {
          id,
          source: (sp.get('trackSource') as MusicSource) || 'netease',
          name,
          artist: sp.get('trackArtist') || '未知歌手',
          album: sp.get('trackAlbum') || '',
          cover: sp.get('trackCover') || undefined,
          duration: sp.get('trackDuration') ? Number(sp.get('trackDuration')) : undefined,
        };
        store.play(track);
        store.openFull();
      }
    } else if (shareType === 'playlist') {
      const playlistId = sp.get('playlistId');
      if (playlistId) {
        store.openPlaylist(playlistId);
      }
    }
    window.history.replaceState(null, '', window.location.pathname);
  }, [onMusicPage, pathname]);

  return (
    <>
      {current && miniOpen && !onMusicPage ? <MusicMiniPlayer onMinimize={() => setMiniOpen(false)} /> : null}
      <MusicFloatingBall hidden={miniOpen} onOpen={() => setMiniOpen(true)} />
      <PlayerScreen />
      <PlaylistSheet />
    </>
  );
}
