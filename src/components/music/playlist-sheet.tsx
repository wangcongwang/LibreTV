'use client';

import { useEffect, useRef, useState } from 'react';
import { playlistById } from '@/lib/music/catalog';
import { useMusicPlayer } from '@/lib/music/store';
import { useUserPlaylists } from '@/lib/music/user-playlists';
import { favoriteKey, formatDuration, trackKey, type Track } from '@/lib/music/types';
import { SmartImage } from '@/components/smart-image';
import { CoverArt } from './cover-art';
import { coverSrc, playlistCover } from '@/lib/music/cover';
import { TrackActionSheet } from './track-action-sheet';
import { cn } from '@/lib/utils';
import {
  ChevronDownIcon,
  HeartIcon,
  MoreIcon,
  PauseIcon,
  PlayIcon,
  ShuffleIcon,
} from './player-icons';

/**
 * 歌单详情浮层：深色模糊头部玻璃信息卡 + 下方圆角曲目抽屉。
 * 由 useMusicPlayer.playlistOpen 控制，任意页面点击歌单封面都能打开。
 */
export function PlaylistSheet() {
  const playlistId = useMusicPlayer((s) => s.playlistOpen);
  const closePlaylist = useMusicPlayer((s) => s.closePlaylist);
  const play = useMusicPlayer((s) => s.play);
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const toggle = useMusicPlayer((s) => s.toggle);
  const favorites = useMusicPlayer((s) => s.favorites);
  const toggleFavorite = useMusicPlayer((s) => s.toggleFavorite);

  const [order, setOrder] = useState<string[] | null>(null);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const userPlaylists = useUserPlaylists((s) => s.playlists);
  const pushedRef = useRef(false);

  const playlist = playlistId
    ? playlistById(playlistId) ?? userPlaylists.find((p) => p.id === playlistId)
    : undefined;

  useEffect(() => {
    if (!playlistId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (actionTrack) setActionTrack(null);
        else closePlaylist();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [playlistId, actionTrack, closePlaylist]);

  // 同步浏览器历史记录，支持手机系统返回键 / 侧滑返回关闭歌单
  useEffect(() => {
    if (!playlistId) return;
    const marker = `playlist-${playlistId}-${Date.now()}`;
    window.history.pushState({ ...(window.history.state || {}), __musicModal: marker }, '');
    pushedRef.current = true;

    const onPopState = () => {
      if (!pushedRef.current) return;
      if (window.history.state?.__musicModal === marker) return;
      pushedRef.current = false;
      if (useMusicPlayer.getState().playlistOpen === playlistId) {
        closePlaylist();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (pushedRef.current) {
        pushedRef.current = false;
        if (window.history.state?.__musicModal === marker) {
          window.history.back();
        }
      }
    };
  }, [playlistId, closePlaylist]);

  useEffect(() => {
    setOrder(null);
    setActionTrack(null);
  }, [playlistId]);

  if (!playlist) return null;

  const tracks = order
    ? order.map((k) => playlist.tracks.find((t) => trackKey(t) === k)).filter((t): t is (typeof playlist.tracks)[number] => Boolean(t))
    : playlist.tracks;

  const isCurrentList = current ? playlist.tracks.some((t) => trackKey(t) === trackKey(current)) : false;
  const coverUrl = playlistCover(playlist);
  const playsText = 'plays' in playlist && playlist.plays ? playlist.plays : '—';

  return (
    <div className="fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-white animate-fade-in dark:bg-[#0b101a]">
      {/* 顶部模糊封面背景 */}
      <div className="relative overflow-hidden bg-[#161428] pb-7 text-white">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {coverUrl ? (
            <SmartImage
              url={coverUrl}
              mode="direct"
              alt=""
              className="h-full w-full scale-125 object-cover opacity-35 blur-2xl"
            />
          ) : (
            <CoverArt
              seed={playlist.tracks[0] ? playlist.tracks[0].album || playlist.tracks[0].name : playlist.id}
              motif={playlist.tracks[0] ? undefined : playlist.motif}
              className="h-full w-full scale-125 opacity-45 blur-2xl"
            />
          )}
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(14,12,28,0.55)_0%,rgba(14,12,28,0.82)_100%)]" />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-lg">
          {/* 顶栏 */}
          <div className="grid grid-cols-[44px_1fr_44px] items-center px-4 pb-3 pt-[max(16px,env(safe-area-inset-top))]">
            <button
              type="button"
              aria-label="返回"
              onClick={closePlaylist}
              className="relative z-20 -ml-1 flex h-11 w-11 items-center justify-center rounded-full text-white/90 active:scale-95"
            >
              <ChevronDownIcon className="h-5 w-5 rotate-90" />
            </button>
            <h2 className="text-center text-[16px] font-semibold tracking-wide text-white">歌单详情</h2>
            <span className="h-11 w-11" aria-hidden />
          </div>

          {/* 玻璃信息卡 */}
          <div className="mx-4 rounded-2xl border border-white/15 bg-white/10 p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.28)] backdrop-blur-md">
            <div className="flex items-start gap-3.5">
              <div className="h-[88px] w-[88px] shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#1a1230] shadow-md">
                {coverUrl ? (
                  <SmartImage url={coverUrl} mode="direct" alt={playlist.name} className="h-full w-full object-cover" />
                ) : (
                  <CoverArt
                    seed={playlist.tracks[0] ? playlist.tracks[0].album || playlist.tracks[0].name : playlist.id}
                    motif={playlist.tracks[0] ? undefined : playlist.motif}
                    className="h-full w-full"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <h1 className="truncate text-[18px] font-bold leading-snug text-white">{playlist.name}</h1>
                <p className="mt-1 text-[12px] text-white/75">
                  {playlist.tracks.length}首 · 播放 {playsText}
                </p>
                <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-white/65">
                  <span className="h-3.5 w-3.5 rounded-full bg-gradient-to-br from-[#b18cff] to-[#ff6ba8]" />
                  {'owner' in playlist ? playlist.owner || '影小集音乐' : '我创建的歌单'}
                </p>
              </div>
            </div>

            {playlist.desc && (
              <p className="mt-2.5 line-clamp-2 text-[12px] leading-relaxed text-white/80">{playlist.desc}</p>
            )}

          </div>
        </div>
      </div>

      {/* 下方白色/深色圆角曲目抽屉 */}
      <div className="relative z-10 -mt-3 flex-1 rounded-t-[24px] bg-white px-4 pb-32 pt-4 dark:bg-[#0b101a]">
        <div className="mx-auto w-full max-w-lg">
          {/* 播放全部 / 随机播放 */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => (isCurrentList ? toggle() : play(tracks[0], tracks))}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1a1829] text-[13px] font-medium text-white shadow-[0_6px_16px_rgba(26,24,41,0.22)] active:scale-[0.98] disabled:opacity-45 dark:bg-gradient-to-r dark:from-[#8b6bff] dark:to-[#ff6ba8]"
            >
              {isCurrentList && playing ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
              {isCurrentList && playing ? '暂停播放' : `播放全部 (${tracks.length}首)`}
            </button>
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => {
                const shuffled = [...playlist.tracks].sort(() => Math.random() - 0.5);
                setOrder(shuffled.map((t) => trackKey(t)));
                play(shuffled[0], shuffled);
              }}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-black/10 bg-white text-[13px] font-medium text-neutral-800 shadow-sm active:scale-[0.98] disabled:opacity-45 dark:border-line dark:bg-surface dark:text-content"
            >
              <ShuffleIcon className="h-4 w-4" />
              随机播放
            </button>
          </div>

          {tracks.length === 0 && (
            <div className="mt-6 rounded-2xl border border-dashed border-black/10 bg-black/[0.02] px-5 py-8 text-center dark:border-line dark:bg-surface/70">
              <p className="text-[13px] font-medium text-neutral-700 dark:text-content">这个歌单还是空的</p>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-neutral-400">
                在听歌页点击歌曲右侧「···」，即可添加到自建歌单。
              </p>
            </div>
          )}

          {/* 曲目列表 */}
          <ul className="mt-4 space-y-0.5">
            {tracks.map((track, i) => {
              const active = current ? trackKey(current) === trackKey(track) : false;
              const fav = favorites.includes(favoriteKey(track));
              return (
                <li
                  key={`${trackKey(track)}-${i}`}
                  className={cn(
                    'flex items-center gap-2.5 rounded-2xl px-2 py-2 transition-colors',
                    active ? 'bg-[#8b6bff]/[0.07]' : 'active:bg-black/5 dark:active:bg-white/5'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => (active ? toggle() : play(track, tracks))}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span className={cn('w-5 shrink-0 text-center text-[13px] tabular-nums', active ? 'font-bold text-[#8b6bff]' : 'text-neutral-400')}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-[#1a1230] shadow-sm">
                      {coverSrc(track) ? (
                        <SmartImage url={coverSrc(track)} mode="direct" alt={track.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={track.album || track.name} className="h-full w-full" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[14px] font-medium', active ? 'text-[#7c5cff]' : 'text-neutral-900 dark:text-content')}>
                        {track.name}
                      </span>
                      <span className="block truncate text-[11.5px] text-neutral-400">{track.artist}</span>
                    </span>
                  </button>

                  {active && (
                    <span className="flex h-4 shrink-0 items-end gap-[2px]" aria-hidden>
                      <span className={cn('w-[2.5px] rounded-full bg-[#8b6bff]', playing ? 'h-3 animate-pulse' : 'h-1.5')} />
                      <span className={cn('w-[2.5px] rounded-full bg-[#a78bfa]', playing ? 'h-4 animate-pulse' : 'h-2.5')} />
                      <span className={cn('w-[2.5px] rounded-full bg-[#ff6ba8]', playing ? 'h-2.5 animate-pulse' : 'h-1.5')} />
                      <span className={cn('w-[2.5px] rounded-full bg-[#8b6bff]', playing ? 'h-3.5 animate-pulse' : 'h-2')} />
                    </span>
                  )}

                  <span className="shrink-0 text-[11.5px] tabular-nums text-neutral-400">{formatDuration(track.duration)}</span>
                  <button
                    type="button"
                    aria-label={fav ? '取消收藏' : '收藏'}
                    onClick={() => toggleFavorite(track)}
                    className={cn('shrink-0 p-1', fav ? 'text-[#ff4d88]' : 'text-neutral-300 dark:text-white/30')}
                  >
                    <HeartIcon className="h-4 w-4" filled={fav} />
                  </button>
                  <button
                    type="button"
                    aria-label={`更多操作 ${track.name}`}
                    onClick={() => setActionTrack(track)}
                    className="shrink-0 p-1 text-neutral-300 transition-colors hover:text-neutral-500 dark:text-white/30"
                  >
                    <MoreIcon className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <TrackActionSheet track={actionTrack} onClose={() => setActionTrack(null)} />
    </div>
  );
}
