'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { EmptyState } from '@/components/states';
import { SmartImage } from '@/components/smart-image';
import { CoverArt } from '@/components/music/cover-art';
import { HeartIcon, PlayIcon, ShuffleIcon } from '@/components/music/player-icons';
import { TrackActionSheet } from '@/components/music/track-action-sheet';
import { TRACKS } from '@/lib/music/catalog';
import { useMusicPlayer } from '@/lib/music/store';
import { favoriteKey, formatDuration, trackKey, type Track } from '@/lib/music/types';
import { cn } from '@/lib/utils';

export default function FavoritesPage() {
  const router = useRouter();
  const favorites = useMusicPlayer((s) => s.favorites);
  const favoriteTracks = useMusicPlayer((s) => s.favoriteTracks);
  const current = useMusicPlayer((s) => s.current);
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
    <div className="min-h-screen bg-[linear-gradient(180deg,#fdf4ec_0%,#fbf5fa_24%,#f9f7fd_56%,#ffffff_100%)] pb-24 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} hideBottomNav />

      <header className="sticky top-0 z-30 bg-white/70 sm:top-14 px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl dark:bg-[#0b101a]/80 sm:pt-6">
        <div className="mx-auto grid w-full max-w-3xl grid-cols-[40px_1fr_40px] items-center">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="返回"
            className="-ml-1.5 flex h-9 w-9 items-center justify-center rounded-full text-neutral-800 active:scale-95 dark:text-white"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-left text-[22px] font-bold tracking-tight text-neutral-900 dark:text-content">我的收藏</h1>
          <span className="h-9 w-9" aria-hidden />
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 pt-2">
        {tracks.length > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => play(tracks[0], tracks)}
              className="flex h-[46px] items-center justify-center gap-1.5 rounded-2xl border border-line bg-surface text-[13.5px] font-medium text-content shadow-[0_2px_10px_rgba(60,40,110,0.05)] active:scale-[0.98]"
            >
              <PlayIcon className="h-3.5 w-3.5" />
              播放全部
            </button>
            <button
              type="button"
              onClick={() => {
                const shuffled = [...tracks].sort(() => Math.random() - 0.5);
                if (shuffled[0]) play(shuffled[0], shuffled);
              }}
              className="flex h-[46px] items-center justify-center gap-1.5 rounded-2xl border border-line bg-surface text-[13.5px] font-medium text-content shadow-[0_2px_10px_rgba(60,40,110,0.05)] active:scale-[0.98]"
            >
              <ShuffleIcon className="h-3.5 w-3.5" />
              随机播放
            </button>
          </div>
        )}

        {tracks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-black/10 bg-white/70 py-14 dark:border-line dark:bg-surface/60">
            <EmptyState variant="plain" title="还没有收藏的歌曲" />
          </div>
        ) : (
          <ul className="space-y-1">
            {tracks.map((track, i) => {
              const active = isCurrent(track);
              return (
                <li
                  key={`${trackKey(track)}-${i}`}
                  className={cn(
                    'flex items-center gap-2.5 rounded-2xl px-2 py-2 transition-colors',
                    active && 'bg-[#8b6bff]/[0.08]'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => (active ? toggle() : play(track, tracks))}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#1a1230] shadow-sm">
                      {track.cover ? (
                        <SmartImage url={track.cover} mode="direct" alt={track.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={track.album || track.name} className="h-full w-full" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[15px] font-medium', active ? 'text-[#7c5cff]' : 'text-neutral-900 dark:text-content')}>
                        {track.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-neutral-400">
                        {track.artist}
                      </span>
                    </span>
                  </button>
                  <span className="shrink-0 text-[12px] tabular-nums text-neutral-400">
                    {formatDuration(track.duration)}
                  </span>
                  <button
                    type="button"
                    aria-label="取消收藏"
                    onClick={() => toggleFavorite(track)}
                    className="shrink-0 rounded-full p-1.5 text-[#ff4d88] active:scale-95"
                  >
                    <HeartIcon className="h-4 w-4" filled />
                  </button>
                  <button
                    type="button"
                    aria-label={`更多操作 ${track.name}`}
                    onClick={() => setActionTrack(track)}
                    className="shrink-0 rounded-full p-1.5 text-neutral-400 hover:text-neutral-600 active:scale-95 dark:text-white/40"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <circle cx="5" cy="12" r="1.75" />
                      <circle cx="12" cy="12" r="1.75" />
                      <circle cx="19" cy="12" r="1.75" />
                    </svg>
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
