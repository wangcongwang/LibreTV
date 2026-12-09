'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import { trackKey, type Track } from '@/lib/music/types';
import { ChevronLeftIcon, ChevronRightIcon, HeartIcon, HomeIcon, MusicNoteIcon, SearchIcon } from './icons';
import { Cover, proxiedCover } from './cover';

export interface Station {
  id: string;
  title: string;
  desc: string;
  keyword: string;
}

/** 沉浸电台的选题：关键词直接拿去上游检索，不伪造「xx 万人在线」这类假数据 */
export const STATIONS: Station[] = [
  { id: 'late', title: '深夜emo', desc: '慢歌 · 孤独 · 失眠', keyword: '深夜 emo' },
  { id: 'study', title: '一起学习', desc: '纯音乐 · 专注 · Lo-fi', keyword: '学习 纯音乐' },
  { id: 'drive', title: '开车必听', desc: '公路 · 节奏 · 兜风', keyword: '开车 车载' },
  { id: 'sleep', title: '一起睡大觉', desc: '助眠 · 轻音乐 · 白噪', keyword: '助眠 轻音乐' },
  { id: 'slow', title: '0.8倍速', desc: '降速 · 氛围 · 松弛', keyword: '氛围 慢歌' },
];

const CARD_TINTS = [
  'from-[#6d7fd6]/70 to-[#2f3b7a]/80',
  'from-[#4fb89a]/70 to-[#1f5f52]/80',
  'from-[#e08a5a]/75 to-[#7a3c22]/85',
  'from-[#8f6fc0]/70 to-[#43305e]/85',
  'from-[#5d8fd0]/70 to-[#25405f]/85',
];

/**
 * 左侧「听你想听」抽屉：
 * - 四宫格快捷入口（私人推荐 / 热歌熟悉 / 新鲜探索 / 我喜欢的）；
 * - 沉浸电台：卡片底图取该主题首曲的专辑图，点一下即按主题组队播放。
 */
export function MusicMenu({
  open,
  onClose,
  onSearchOpen,
  onQuick,
  stations,
  covers,
  busyStation,
  onPlayStation,
  favoriteCount,
  recentCount,
  category,
  onCloseCategory,
  onPlayCategoryAll,
  onPlayCategoryTrack,
}: {
  open: boolean;
  onClose: () => void;
  onSearchOpen: () => void;
  onQuick: (key: 'private' | 'hot' | 'fresh' | 'favorite') => void;
  stations: Station[];
  covers: Record<string, string>;
  busyStation: string | null;
  onPlayStation: (station: Station) => void;
  favoriteCount: number;
  recentCount: number;
  category: { key: string; title: string; tracks: Track[]; loading: boolean } | null;
  onCloseCategory: () => void;
  onPlayCategoryAll: (list: Track[], title: string) => void;
  onPlayCategoryTrack: (track: Track, list: Track[], index: number, title: string) => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="关闭菜单"
        onClick={onClose}
        className="music-fade absolute inset-0 bg-black/35"
      />
      <aside className="music-drawer absolute inset-y-0 left-0 flex w-[84%] max-w-[380px] flex-col bg-[#5c3f2c]/95 text-white shadow-[12px_0_40px_rgba(0,0,0,.35)] backdrop-blur-xl">
        <div className="flex items-center gap-3 px-6 pt-[calc(env(safe-area-inset-top)+26px)]">
          <h2 className="text-[22px] font-bold tracking-wide">听你想听</h2>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              aria-label="搜索歌曲"
              onClick={onSearchOpen}
              className="rounded-full p-2 text-white/75 transition hover:text-white"
            >
              <SearchIcon className="h-5 w-5" />
            </button>
            <Link
              href="/"
              aria-label="返回首页"
              className="rounded-full p-2 text-white/75 transition hover:text-white"
            >
              <HomeIcon className="h-5 w-5" />
            </Link>
          </div>
        </div>

        {category ? (
          <>
            <div className="mt-4 flex items-center gap-2 px-5">
              <button
                type="button"
                aria-label="返回菜单"
                onClick={onCloseCategory}
                className="-ml-1 rounded-full p-1.5 text-white/80 transition active:scale-95"
              >
                <ChevronLeftIcon className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h3 className="truncate text-[16px] font-semibold">{category.title}</h3>
                <p className="text-[10px] text-white/45">
                  {category.loading ? `${category.tracks.length} 首 · 正在挑选更多` : `${category.tracks.length} 首`}
                </p>
              </div>
              <button
                type="button"
                disabled={!category.tracks.length}
                onClick={() => onPlayCategoryAll(category.tracks, category.title)}
                className="ml-auto shrink-0 rounded-full bg-white/90 px-3.5 py-1.5 text-[12px] font-medium text-[#2a1f18] transition active:scale-95 disabled:opacity-40"
              >
                播放全部
              </button>
            </div>

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+24px)]">
              {category.loading && !category.tracks.length ? (
                <div className="flex flex-col items-center gap-2 px-6 py-14 text-center text-white/45">
                  <span className="flex items-end gap-1">
                    <i className="music-eq h-3 w-1 rounded-full bg-white/70" style={{ animationDelay: '0ms' }} />
                    <i className="music-eq h-5 w-1 rounded-full bg-white/70" style={{ animationDelay: '140ms' }} />
                    <i className="music-eq h-4 w-1 rounded-full bg-white/70" style={{ animationDelay: '280ms' }} />
                  </span>
                  <span className="text-[11px]">正在挑选这个分类的歌曲</span>
                </div>
              ) : category.tracks.length ? (
                category.tracks.map((track, i) => (
                  <button
                    key={`${trackKey(track)}-${i}`}
                    type="button"
                    onClick={() => onPlayCategoryTrack(track, category.tracks, i, category.title)}
                    className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition active:bg-white/5"
                  >
                    <span className="w-4 shrink-0 text-center text-[11px] tabular-nums text-white/35">{i + 1}</span>
                    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                      <Cover track={track} className="h-full w-full" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-white/92">{track.name}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-white/45">
                        {track.artist}
                        {track.album ? ` · ${track.album}` : ''}
                      </span>
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-6 py-14 text-center text-[12px] leading-relaxed text-white/45">
                  这个分类还没有歌曲，先去搜索或播放几首，再回来看看
                </p>
              )}
            </div>
          </>
        ) : (
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+24px)]">
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                { key: 'private', label: '私人推荐', icon: <MusicNoteIcon className="h-4 w-4" />, hint: `${favoriteCount + recentCount} 首` },
                { key: 'hot', label: '热歌熟悉', icon: <DiscIcon />, hint: '' },
                { key: 'fresh', label: '新鲜探索', icon: <CompassIcon />, hint: '' },
                { key: 'favorite', label: '我喜欢的', icon: <HeartIcon className="h-4 w-4" filled />, hint: `${favoriteCount}` },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onQuick(item.key)}
                className="flex h-[86px] flex-col items-start justify-between rounded-2xl bg-white/10 px-3.5 py-3 text-left transition active:scale-[.98]"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.18] text-white">
                  {item.icon}
                </span>
                <span className="flex w-full items-baseline gap-2">
                  <span className="text-[14px] font-medium">{item.label}</span>
                  {item.hint && item.hint !== '0 首' && item.hint !== '0' ? (
                    <span className="text-[10px] text-white/45">{item.hint}</span>
                  ) : null}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-6 flex items-center justify-between">
            <h3 className="text-[13px] text-white/55">沉浸电台</h3>
            <span className="text-[10px] text-white/30">按主题自动成组</span>
          </div>

          <div className="mt-3 space-y-2.5">
            {stations.map((station, i) => {
              const cover = covers[station.id];
              const busy = busyStation === station.id;
              return (
                <button
                  key={station.id}
                  type="button"
                  onClick={() => onPlayStation(station)}
                  disabled={Boolean(busyStation)}
                  className="relative block h-[84px] w-full overflow-hidden rounded-2xl text-left transition active:scale-[.99] disabled:opacity-70"
                >
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={proxiedCover(cover)}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className={cn('absolute inset-0 bg-gradient-to-br', CARD_TINTS[i % CARD_TINTS.length])} />
                  )}
                  <span className="absolute inset-0 bg-gradient-to-r from-black/[0.72] via-black/[0.38] to-black/10" />
                  <span className="absolute inset-0 bg-gradient-to-t from-black/55 to-transparent" />
                  <span className="relative flex h-full flex-col justify-end px-4 pb-3">
                    <span className="text-[17px] font-semibold leading-tight">{station.title}</span>
                    <span className="mt-0.5 flex items-center gap-1 text-[11px] text-white/60">
                      {busy ? '正在准备…' : station.desc}
                      {!busy ? <ChevronRightIcon className="h-3 w-3" /> : null}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <p className="mt-6 text-center text-[10px] leading-relaxed text-white/30">
            音乐数据来自 GD 音乐台，仅供学习使用
          </p>
        </div>
        )}
      </aside>
    </div>
  );
}

function DiscIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function CompassIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Zm3.6 5a.9.9 0 0 1 1.2 1.2l-2.2 5.2a2.4 2.4 0 0 1-1.2 1.2l-5.2 2.2a.9.9 0 0 1-1.2-1.2l2.2-5.2a2.4 2.4 0 0 1 1.2-1.2Z" />
    </svg>
  );
}
