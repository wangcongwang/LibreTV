'use client';

import { cn } from '@/lib/utils';
import { Cover } from './cover';
import { CloseIcon, HeartIcon, MusicNoteIcon, SearchIcon } from './icons';
import { MUSIC_SOURCES, QUALITY_OPTIONS, trackKey, type MusicSource, type Track } from '@/lib/music/types';

export type LibraryTab = 'search' | 'favorite' | 'recent';

/**
 * 音乐库：从播放页左上角「菜单」或右上角「搜索」拉起。
 * 检索 / 收藏 / 最近 + 音源、音质都在这里，播放页本身只负责「看和听」。
 */
export function MusicLibrary({
  open,
  onClose,
  query,
  onQueryChange,
  onSearch,
  searching,
  source,
  onSourceChange,
  quality,
  onQualityChange,
  tab,
  onTabChange,
  results,
  favorites,
  recent,
  current,
  playing,
  onPlay,
  onToggleFavorite,
  isFavorite,
}: {
  open: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (v: string) => void;
  onSearch: () => void;
  searching: boolean;
  source: MusicSource;
  onSourceChange: (s: MusicSource) => void;
  quality: number;
  onQualityChange: (q: number) => void;
  tab: LibraryTab;
  onTabChange: (t: LibraryTab) => void;
  results: Track[];
  favorites: Track[];
  recent: Track[];
  current: Track | null;
  playing: boolean;
  onPlay: (track: Track, list: Track[], index: number) => void;
  onToggleFavorite: (track: Track) => void;
  isFavorite: (track: Track) => boolean;
}) {
  if (!open) return null;

  const list = tab === 'search' ? results : tab === 'favorite' ? favorites : recent;
  const emptyHint =
    tab === 'favorite'
      ? '还没有收藏，点歌曲右侧的心形即可收藏'
      : tab === 'recent'
        ? '播放过的歌曲会出现在这里'
        : results.length
          ? ''
          : '搜歌名 / 歌手 / 专辑，默认网易云，可切 JOOX、B站';

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <button
        type="button"
        aria-label="关闭音乐库"
        onClick={onClose}
        className="music-fade absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div className="music-sheet relative flex max-h-[90dvh] flex-col overflow-hidden rounded-t-[28px] bg-[#241b15] text-white shadow-[0_-12px_40px_rgba(0,0,0,.45)]">
        <div className="flex items-center justify-between px-5 pb-1 pt-3">
          <span className="text-[15px] font-semibold tracking-wide">音乐库</span>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="rounded-full p-1.5 text-white/60 transition hover:text-white"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="px-5 pt-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
              <input
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSearch();
                }}
                enterKeyHint="search"
                placeholder="搜歌名 / 歌手 / 专辑"
                className="h-10 w-full rounded-full border border-white/10 bg-white/10 pl-10 pr-3 text-[13px] text-white outline-none placeholder:text-white/40 focus:border-white/30"
              />
            </div>
            <button
              type="button"
              onClick={onSearch}
              disabled={searching}
              className="h-10 shrink-0 rounded-full bg-white/90 px-4 text-[13px] font-medium text-[#2a1f18] transition active:scale-95 disabled:opacity-50"
            >
              {searching ? '搜索中' : '搜索'}
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="inline-flex shrink-0 rounded-full bg-white/["0.8"] p-0.5">
              {MUSIC_SOURCES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSourceChange(s.id)}
                  className={cn(
                    'rounded-full px-3 py-1 text-[11px] font-medium transition-colors',
                    source === s.id ? 'bg-white/90 text-[#2a1f18]' : 'text-white/55'
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="inline-flex shrink-0 rounded-full bg-white/["0.8"] p-0.5">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  title={q.hint}
                  onClick={() => onQualityChange(q.value)}
                  className={cn(
                    'rounded-full px-3 py-1 text-[11px] font-medium transition-colors',
                    quality === q.value ? 'bg-white/90 text-[#2a1f18]' : 'text-white/55'
                  )}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex items-center gap-5 border-b border-white/10">
            {(
              [
                { id: 'search', label: `搜索${results.length ? ` ${results.length}` : ''}` },
                { id: 'favorite', label: `收藏${favorites.length ? ` ${favorites.length}` : ''}` },
                { id: 'recent', label: `最近${recent.length ? ` ${recent.length}` : ''}` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                className={cn(
                  'relative pb-2 text-[13px] transition-colors',
                  tab === t.id ? 'font-semibold text-white' : 'text-white/50'
                )}
              >
                {t.label}
                {tab === t.id ? (
                  <span className="absolute inset-x-0 -bottom-px mx-auto h-[2px] w-5 rounded-full bg-white" />
                ) : null}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+10px)]">
          {list.length ? (
            list.map((track, i) => {
              const active = current ? trackKey(current) === trackKey(track) : false;
              const fav = isFavorite(track);
              return (
                <div
                  key={`${trackKey(track)}-${i}`}
                  className={cn('flex items-center gap-3 px-5 py-2.5', active && 'bg-white/["0.6"]')}
                >
                  <button
                    type="button"
                    onClick={() => onPlay(track, list, i)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    aria-label={`播放 ${track.name}`}
                  >
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg">
                      <Cover track={track} className="h-full w-full" />
                      {active && playing ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45">
                          <span className="flex items-end gap-[2px]">
                            <i className="music-eq h-2 w-[3px] rounded-full bg-white" style={{ animationDelay: '0ms' }} />
                            <i className="music-eq h-3 w-[3px] rounded-full bg-white" style={{ animationDelay: '160ms' }} />
                            <i className="music-eq h-2 w-[3px] rounded-full bg-white" style={{ animationDelay: '320ms' }} />
                          </span>
                        </span>
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate text-[14px]', active ? 'text-white' : 'text-white/["0.92"]')}>
                        {track.name}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-white/45">
                        {track.artist}
                        {track.album ? ` · ${track.album}` : ''}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(track)}
                    aria-label={fav ? '取消收藏' : '收藏'}
                    className={cn('shrink-0 rounded-full p-2 transition-colors', fav ? 'text-[#ff6b81]' : 'text-white/35')}
                  >
                    <HeartIcon filled={fav} className="h-[18px] w-[18px]" />
                  </button>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center gap-3 px-8 py-14 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/["0.8"] text-white/50">
                <MusicNoteIcon className="h-6 w-6" />
              </span>
              <p className="text-xs leading-relaxed text-white/45">{emptyHint}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
