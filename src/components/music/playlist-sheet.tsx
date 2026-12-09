'use client';

import { useEffect, useState } from 'react';
import { playlistById } from '@/lib/music/catalog';
import { useMusicPlayer } from '@/lib/music/store';
import { useUserPlaylists } from '@/lib/music/user-playlists';
import { favoriteKey, formatDuration, trackKey } from '@/lib/music/types';
import { SmartImage } from '@/components/smart-image';
import { CoverArt } from './cover-art';
import { cn } from '@/lib/utils';
import { useTrackDownload } from './use-track-download';
import {
  ChevronDownIcon,
  DownloadIcon,
  HeartIcon,
  PauseIcon,
  PlayIcon,
  ShuffleIcon,
} from './player-icons';

/**
 * 歌单详情浮层：头部歌单信息 + 播放全部 / 随机播放 / 下载，下面为曲目列表。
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
  const { download, isDownloading } = useTrackDownload();

  const [order, setOrder] = useState<string[] | null>(null);
  const userPlaylists = useUserPlaylists((s) => s.playlists);
  // 精选歌单与「我创建的歌单」共用同一个浮层
  const playlist = playlistId
    ? playlistById(playlistId) ?? userPlaylists.find((p) => p.id === playlistId)
    : undefined;

  useEffect(() => {
    if (!playlistId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePlaylist();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [playlistId, closePlaylist]);

  useEffect(() => setOrder(null), [playlistId]);

  if (!playlist) return null;

  const tracks = order
    ? order.map((k) => playlist.tracks.find((t) => trackKey(t) === k)).filter((t): t is (typeof playlist.tracks)[number] => Boolean(t))
    : playlist.tracks;

  const isCurrentList = current ? playlist.tracks.some((t) => trackKey(t) === trackKey(current)) : false;

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-[linear-gradient(180deg,#ffffff_0%,#fdf6fa_34%,#f6f4ff_100%)] dark:bg-none dark:bg-[#0b101a] animate-fade-in">
      <div className="mx-auto w-full max-w-lg pb-32">
        {/* 顶部栏 */}
        <div className="sticky top-0 z-10 flex items-center justify-between bg-white/80 px-4 pb-2 pt-[max(10px,env(safe-area-inset-top))] backdrop-blur-xl dark:bg-[#0b101a]/85">
          <button
            type="button"
            aria-label="返回"
            onClick={closePlaylist}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black/5 text-neutral-800 active:scale-95 dark:bg-white/10 dark:text-white"
          >
            <ChevronDownIcon className="h-5 w-5 rotate-90" />
          </button>
          <h2 className="text-[15px] font-semibold text-neutral-900 dark:text-content">歌单详情</h2>
          <div className="h-9 w-9" aria-hidden />
        </div>

        {/* 歌单信息 */}
        <div className="px-4 pt-3">
          <div className="flex items-start gap-3.5">
            <div className="h-[92px] w-[92px] shrink-0 overflow-hidden rounded-2xl shadow-[0_10px_24px_rgba(70,50,120,0.22)]">
              {playlist.tracks[0]?.cover ? (
                <SmartImage
                  url={playlist.tracks[0].cover}
                  mode="direct"
                  alt={playlist.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <CoverArt
                  seed={playlist.tracks[0] ? playlist.tracks[0].album || playlist.tracks[0].name : playlist.id}
                  motif={playlist.tracks[0] ? undefined : playlist.motif}
                  className="h-full w-full"
                />
              )}
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <h1 className="text-[17px] font-semibold leading-snug text-neutral-900 dark:text-content">{playlist.name}</h1>
              <p className="mt-1 text-[11px] text-neutral-500 dark:text-muted">
                {playlist.tracks.length} 首 · 播放 {'plays' in playlist ? playlist.plays || '—' : '—'}
              </p>
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-muted">
                <span className="h-4 w-4 overflow-hidden rounded-full bg-gradient-to-br from-[#b18cff] to-[#ff6ba8]" />
                {'owner' in playlist ? playlist.owner || '影小集音乐' : '我'}
              </p>
              {playlist.desc && (
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-neutral-500 dark:text-muted">{playlist.desc}</p>
              )}
            </div>
          </div>

          {/* 操作 */}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => (isCurrentList ? toggle() : play(tracks[0], tracks))}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] text-[13px] font-medium text-white shadow-[0_8px_20px_rgba(139,107,255,0.32)] active:scale-[0.98] disabled:opacity-45 disabled:shadow-none"
            >
              {isCurrentList && playing ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
              {isCurrentList && playing ? '暂停播放' : `播放全部（${tracks.length}）`}
            </button>
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => {
                const shuffled = [...playlist.tracks].sort(() => Math.random() - 0.5);
                setOrder(shuffled.map((t) => trackKey(t)));
                play(shuffled[0], shuffled);
              }}
              className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 text-[12px] text-neutral-700 active:scale-[0.98] disabled:opacity-45 dark:border-line dark:bg-surface dark:text-content"
            >
              <ShuffleIcon className="h-4 w-4" />
              随机
            </button>
          </div>
        </div>

        {tracks.length === 0 && (
          <div className="mx-4 mt-6 rounded-2xl border border-dashed border-black/10 bg-white/70 px-5 py-8 text-center dark:border-line dark:bg-surface/70">
            <p className="text-[13px] font-medium text-neutral-700 dark:text-content">这个歌单还是空的</p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-neutral-400">
              去听歌页挑几首喜欢的歌，之后会支持直接加进自建歌单。
            </p>
          </div>
        )}

        {/* 曲目列表 */}
        <ul className="mt-4 px-2">
          {tracks.map((track, i) => {
            const active = current ? trackKey(current) === trackKey(track) : false;
            const fav = favorites.includes(favoriteKey(track));
            return (
              <li key={`${trackKey(track)}-${i}`}>
                <div
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl px-2 py-2 transition-colors',
                    active ? 'bg-[#8b6bff]/8' : 'active:bg-black/5'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => (active ? toggle() : play(track, tracks))}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span className={cn('w-4 shrink-0 text-center text-[11px] tabular-nums', active ? 'text-[#8b6bff]' : 'text-neutral-400')}>
                      {active && playing ? '♪' : String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                      {track.cover ? (
                        <SmartImage url={track.cover} mode="direct" alt={track.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={track.album || track.name} className="h-full w-full" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[13px]', active ? 'font-medium text-[#7c5cff]' : 'text-neutral-900 dark:text-content')}>
                        {track.name}
                      </span>
                      <span className="block truncate text-[11px] text-neutral-500 dark:text-muted">{track.artist}</span>
                    </span>
                  </button>
                  <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">{formatDuration(track.duration)}</span>
                  <button
                    type="button"
                    aria-label={isDownloading(track) ? '下载中' : '下载'}
                    disabled={isDownloading(track)}
                    onClick={() => void download(track)}
                    className="shrink-0 p-1.5 text-neutral-300 transition-colors hover:text-neutral-500 disabled:opacity-40 dark:text-white/25"
                  >
                    <DownloadIcon className={cn('h-4 w-4', isDownloading(track) && 'animate-pulse')} />
                  </button>
                  <button
                    type="button"
                    aria-label={fav ? '取消收藏' : '收藏'}
                    onClick={() => toggleFavorite(track)}
                    className={cn('shrink-0 p-1.5', fav ? 'text-[#ff5f8f]' : 'text-neutral-300 dark:text-white/30')}
                  >
                    <HeartIcon className="h-4 w-4" filled={fav} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
