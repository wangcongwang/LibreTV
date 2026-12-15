'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { CoverArt } from '@/components/music/cover-art';
import { SmartImage } from '@/components/smart-image';
import { HeartIcon } from '@/components/music/player-icons';
import { TrackActionSheet } from '@/components/music/track-action-sheet';
import { useMusicPlayer } from '@/lib/music/store';
import { TRACKS } from '@/lib/music/catalog';
import { coverSrc } from '@/lib/music/cover';
import { favoriteKey, formatDuration, trackKey, type Track } from '@/lib/music/types';
import { cn } from '@/lib/utils';

export default function MusicRankPage() {
  const router = useRouter();
  const recent = useMusicPlayer((s) => s.recent);
  const favoriteTracks = useMusicPlayer((s) => s.favoriteTracks);
  const favorites = useMusicPlayer((s) => s.favorites);
  const playCounts = useMusicPlayer((s) => s.playCounts);
  const current = useMusicPlayer((s) => s.current);
  const playing = useMusicPlayer((s) => s.playing);
  const play = useMusicPlayer((s) => s.play);
  const toggle = useMusicPlayer((s) => s.toggle);
  const toggleFavorite = useMusicPlayer((s) => s.toggleFavorite);

  const [tab, setTab] = useState<'week' | 'all'>('week');
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const rankList = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of [...recent, ...favoriteTracks, ...TRACKS]) {
      const k = favoriteKey(t);
      if (!map.has(k)) map.set(k, t);
    }
    const known = Array.from(map.values());
    const base =
      tab === 'week'
        ? known.filter((t) => (playCounts[favoriteKey(t)] ?? 0) > 0)
        : known;
    return base
      .sort((a, b) => {
        const diff = (playCounts[favoriteKey(b)] ?? 0) - (playCounts[favoriteKey(a)] ?? 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, 'zh-CN');
      })
      .slice(0, tab === 'week' ? 30 : 50);
  }, [tab, recent, favoriteTracks, playCounts]);

  return (
    <div className="min-h-screen bg-transparent pb-32 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} hideBottomNav />

      <header className="sticky top-0 z-30 bg-transparent px-4 pb-2 pt-[max(12px,env(safe-area-inset-top))] sm:top-14 sm:pt-4">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label="返回"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-content active:scale-95"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h1 className="text-[19px] font-bold tracking-tight text-content">听歌排行</h1>
          </div>
          <button
            type="button"
            disabled={rankList.length === 0}
            onClick={() => {
              const first = rankList[0];
              if (first) play(first, rankList);
            }}
            className="shrink-0 rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] px-3.5 py-1.5 text-[12px] font-semibold text-white shadow-sm active:scale-95 disabled:opacity-45"
          >
            播放全部
          </button>
        </div>

        <div className="mx-auto mt-2.5 flex w-full max-w-3xl gap-2">
          {(
            [
              { id: 'week', label: '最近一周' },
              { id: 'all', label: '所有时间' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-[12.5px] transition-all active:scale-95',
                  active
                    ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] font-semibold text-white shadow-[0_6px_16px_rgba(139,107,255,0.28)]'
                    : 'border border-line bg-surface text-content'
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-3.5 pt-2">
        {rankList.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-black/10 bg-white/75 px-6 py-16 text-center dark:border-line dark:bg-surface/60">
            <p className="text-[14px] font-medium text-content">最近一周暂无听歌记录</p>
            <p className="mt-1 text-[12px] text-faint">播放过的歌曲会自动统计到这里</p>
          </div>
        ) : (
          <div className="space-y-1">
            {rankList.map((track, idx) => {
              const isCur = Boolean(current && trackKey(current) === trackKey(track));
              const isFav = favorites.includes(favoriteKey(track));
              const count = playCounts[favoriteKey(track)] ?? 0;
              const cov = coverSrc(track);
              return (
                <div
                  key={`${favoriteKey(track)}-${idx}`}
                  onClick={() => (isCur ? toggle() : play(track, rankList))}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-2.5 transition-colors active:scale-[0.99]',
                    isCur ? 'bg-[#8b6bff]/10' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  )}
                >
                  <span
                    className={cn(
                      'w-6 shrink-0 text-center text-[14px] font-bold tabular-nums',
                      idx < 3 ? 'text-[#ec4899]' : 'text-faint'
                    )}
                  >
                    {isCur && playing ? '♪' : idx + 1}
                  </span>
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-chip">
                    {cov ? (
                      <SmartImage url={cov} mode="direct" alt={track.name} className="h-full w-full object-cover" />
                    ) : (
                      <CoverArt seed={track.album || track.name} className="h-full w-full" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={cn('truncate text-[14.5px] font-semibold', isCur ? 'text-[#8b5cf6] dark:text-[#c4b5fd]' : 'text-content')}>
                      {track.name}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-muted">
                      {track.artist || '未知歌手'}
                      {count > 0 ? ` · 播放 ${count} 次` : ''}
                    </p>
                  </div>
                  {track.duration ? (
                    <span className="shrink-0 text-[11px] tabular-nums text-faint">{formatDuration(track.duration)}</span>
                  ) : null}
                  <button
                    type="button"
                    aria-label={isFav ? '取消收藏' : '收藏'}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(track);
                    }}
                    className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', isFav ? 'text-[#f43f5e]' : 'text-faint')}
                  >
                    <HeartIcon className="h-[18px] w-[18px]" filled={isFav} />
                  </button>
                  <button
                    type="button"
                    aria-label="更多"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActionTrack(track);
                    }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-faint"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <circle cx="5" cy="12" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="19" cy="12" r="1.8" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <TrackActionSheet track={actionTrack} onClose={() => setActionTrack(null)} />
    </div>
  );
}
