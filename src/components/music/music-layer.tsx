'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useMusicPlayer, hydrateMusicPlayer } from '@/lib/music/store';
import { useUserPlaylists } from '@/lib/music/user-playlists';
import type { MusicSource, Track } from '@/lib/music/types';
import { MusicMiniPlayer } from './mini-player';
import { MusicFloatingBall } from './floating-ball';
import { PlayerScreen } from './player-screen';
import { PlaylistSheet } from './playlist-sheet';
import { CoverArt } from './cover-art';
import { SmartImage } from '@/components/smart-image';

/**
 * 全站音乐浮层：悬浮球 / 迷你播放条 / 沉浸播放页 / 歌单详情 / 双击我的歌单弹窗。
 * 交互（完全对齐安卓 MainActivity）：
 * - 在听歌页（/music）：当有当前曲目且未打开全屏播放器且未收起（!musicBarMinimized）时，
 *   底部导航上方显示悬浮迷你播放条；点击底部中间听歌球可切换收起/展开；
 * - 在非听歌页：有当前曲目且未打开全屏播放器时，右下角显示悬浮球，点击直接打开全屏播放页；
 * - 双击底部中间听歌球：弹出「我的歌单」底部抽屉，点击歌单立即播放。
 */
export function MusicLayer() {
  const pathname = usePathname();
  const router = useRouter();
  const current = useMusicPlayer((s) => s.current);
  const fullOpen = useMusicPlayer((s) => s.fullOpen);
  const openFull = useMusicPlayer((s) => s.openFull);
  const musicBarMinimized = useMusicPlayer((s) => s.musicBarMinimized);
  const setMusicBarMinimized = useMusicPlayer((s) => s.setMusicBarMinimized);
  const myPlaylistsOpen = useMusicPlayer((s) => s.myPlaylistsOpen);
  const setMyPlaylistsOpen = useMusicPlayer((s) => s.setMyPlaylistsOpen);
  const play = useMusicPlayer((s) => s.play);
  const playlists = useUserPlaylists((s) => s.playlists);

  useEffect(() => {
    hydrateMusicPlayer();
  }, []);

  const onMusicPage = pathname === '/music' || pathname.startsWith('/music/');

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
      {current && !fullOpen && onMusicPage && !musicBarMinimized ? (
        <MusicMiniPlayer
          onMinimize={() => setMusicBarMinimized(true)}
          onClose={() => useMusicPlayer.getState().stop()}
        />
      ) : null}

      {!onMusicPage && !fullOpen ? <MusicFloatingBall onOpen={openFull} /> : null}

      <PlayerScreen />
      <PlaylistSheet />

      {myPlaylistsOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-end justify-center bg-black/45 animate-fade-in"
          onClick={() => setMyPlaylistsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="我的歌单"
            className="w-full max-w-md rounded-t-[26px] bg-surface px-4 pb-[max(26px,env(safe-area-inset-bottom))] pt-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-[20px] font-bold text-content">我的歌单</h3>
                <p className="mt-0.5 text-[12px] text-faint">选一个歌单，立刻开始播放</p>
              </div>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setMyPlaylistsOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-faint active:scale-95"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            {playlists.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-7 text-center">
                <p className="text-[14px] text-muted">还没有创建歌单</p>
                <button
                  type="button"
                  onClick={() => {
                    setMyPlaylistsOpen(false);
                    if (!onMusicPage) router.push('/music');
                  }}
                  className="rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] px-5 py-2 text-[13px] font-semibold text-white active:scale-95"
                >
                  去听歌页创建
                </button>
              </div>
            ) : (
              <div className="max-h-[55vh] space-y-2 overflow-y-auto no-scrollbar">
                {playlists.map((pl) => {
                  const firstCover = pl.tracks[0]?.cover;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        const first = pl.tracks[0];
                        if (first) play(first, pl.tracks);
                        setMyPlaylistsOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-2xl bg-chip/50 p-2.5 text-left active:scale-[0.99]"
                    >
                      <div className="h-[52px] w-[52px] shrink-0 overflow-hidden rounded-xl bg-[#1a1230]">
                        {firstCover ? (
                          <SmartImage url={firstCover} mode="direct" alt={pl.name} className="h-full w-full object-cover" />
                        ) : (
                          <CoverArt seed={pl.id} motif={pl.motif} className="h-full w-full" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-semibold text-content">{pl.name}</p>
                        <p className="mt-0.5 text-[11.5px] text-faint">{pl.tracks.length} 首 · 点击播放</p>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] text-white">
                        <svg className="ml-0.5 h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                          <path d="M8 5.5v13l11-6.5-11-6.5z" />
                        </svg>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
