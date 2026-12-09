'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { EmptyState } from '@/components/states';
import { SmartImage } from '@/components/smart-image';
import { CoverArt } from '@/components/music/cover-art';
import { TrackActionSheet } from '@/components/music/track-action-sheet';
import { HeartIcon, MoreIcon, PlayIcon } from '@/components/music/player-icons';
import { TRACKS } from '@/lib/music/catalog';
import { useMusicPlayer } from '@/lib/music/store';
import { favoriteKey, formatDuration, trackKey, type Track } from '@/lib/music/types';
import { cn } from '@/lib/utils';

export default function FavoritesPage() {
  const router = useRouter();
  const favorites = useMusicPlayer((s) => s.favorites);
  const favoriteTracks = useMusicPlayer((s) => s.favoriteTracks);
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const play = useMusicPlayer((s) => s.play);
  const toggle = useMusicPlayer((s) => s.toggle);
  const toggleFavorite = useMusicPlayer((s) => s.toggleFavorite);

  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  // 合并已持久化的完整曲目对象与本地曲库兜底匹配，确保旧收藏也能正常显示与播放
  const tracks = useMemo<Track[]>(() => {
    const byKey = new Map<string, Track>();
    for (const t of favoriteTracks) byKey.set(favoriteKey(t), t);
    for (const t of TRACKS) {
      const k = favoriteKey(t);
      if (!byKey.has(k)) byKey.set(k, t);
    }
    return favorites
      .map((k) => byKey.get(k))
      .filter((t): t is Track => Boolean(t));
  }, [favorites, favoriteTracks]);

  const isCurrent = (t: Track) => Boolean(current && trackKey(current) === trackKey(t));

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#eef2ff_0%,#f7f3fc_22%,#fcfbfd_48%,#ffffff_100%)] pb-24 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} hideBottomNav />

      <header className="sticky top-0 z-30 border-b border-black/[0.04] bg-[#eef3ff]/96 px-4 pb-2.5 pt-[max(14px,env(safe-area-inset-top))] backdrop-blur-xl sm:static sm:border-0 sm:pt-6 dark:border-white/10 dark:bg-[#0b101a]/88">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label="返回"
              className="-ml-1.5 flex h-8 w-8 items-center justify-center rounded-full text-neutral-800 active:scale-95 dark:text-white"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h1 className="text-[20px] font-bold tracking-tight">我的收藏</h1>
          </div>

          {tracks.length > 0 && (
            <button
              type="button"
              onClick={() => play(tracks[0], tracks)}
              className="flex items-center gap-1 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] px-3 py-1 text-[11.5px] font-medium text-white shadow-[0_4px_12px_rgba(139,107,255,0.3)] active:scale-95"
            >
              <PlayIcon className="h-3 w-3" />
              播放全部 ({tracks.length})
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 pt-3">
        {tracks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-black/10 bg-white/70 py-14 dark:border-line dark:bg-surface/60">
            <EmptyState variant="plain" title="还没有收藏的歌曲" />
          </div>
        ) : (
          <ul className="divide-y divide-black/[0.04] rounded-2xl bg-white/90 px-3 shadow-[0_4px_18px_rgba(60,40,110,0.05)] dark:divide-white/10 dark:bg-surface">
            {tracks.map((track, i) => {
              const active = isCurrent(track);
              return (
                <li key={`${trackKey(track)}-${i}`} className={cn('flex items-center gap-3 py-2.5', active && 'bg-[#8b6bff]/5 -mx-1.5 px-1.5 rounded-xl')}>
                  <button
                    type="button"
                    onClick={() => (active ? toggle() : play(track, tracks))}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#1a1230]">
                      {track.cover ? (
                        <SmartImage url={track.cover} mode="direct" alt={track.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={track.album || track.name} className="h-full w-full" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[14px] font-medium', active ? 'text-[#7c5cff]' : 'text-neutral-900 dark:text-content')}>
                        {track.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-neutral-400">
                        {track.artist}
                        {track.album ? ` · ${track.album}` : ''}
                      </span>
                    </span>
                  </button>
                  <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">
                    {formatDuration(track.duration)}
                  </span>
                  <button
                    type="button"
                    aria-label="取消收藏"
                    onClick={() => toggleFavorite(track)}
                    className="shrink-0 rounded-full p-1.5 text-[#ff5f8f] active:scale-95"
                  >
                    <HeartIcon className="h-4 w-4" filled />
                  </button>
                  <button
                    type="button"
                    aria-label="更多操作"
                    onClick={() => setActionTrack(track)}
                    className="shrink-0 rounded-full p-1 text-neutral-400 active:scale-95 dark:text-white/40"
                  >
                    <MoreIcon className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      <TrackActionSheet track={actionTrack} onClose={() => setActionTrack(null)} />
    </div>
  );
}
