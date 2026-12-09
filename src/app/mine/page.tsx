'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { Header } from '@/components/header';
import { Icon } from '@/components/icon';
import { CoverArt } from '@/components/music/cover-art';
import { ChevronRightIcon, HeartIcon } from '@/components/music/player-icons';
import { SmartImage } from '@/components/smart-image';
import { useMusicPlayer } from '@/lib/music/store';
import { PLAYLISTS } from '@/lib/music/catalog';
import { db } from '@/lib/db';
import { buildWatchUrl, cn } from '@/lib/utils';

/**
 * 个人中心：顶部「我的」与设置齿轮，2×2 彩色图标四宫格，
 * 我创建的歌单列表，以及统一的「最近观看/听过」三列封面网格。
 */
export default function MinePage() {
  const router = useRouter();

  const history = useLiveQuery(() => db.history.orderBy('timestamp').reverse().limit(6).toArray(), []);
  const downloads = useLiveQuery(() => db.downloads.toArray(), []);
  const finishedDownloads = (downloads ?? []).filter((d) => d.status === 'completed').length;

  const favorites = useMusicPlayer((s) => s.favorites);
  const recent = useMusicPlayer((s) => s.recent);
  const current = useMusicPlayer((s) => s.current);
  const openFull = useMusicPlayer((s) => s.openFull);
  const openPlaylist = useMusicPlayer((s) => s.openPlaylist);
  const play = useMusicPlayer((s) => s.play);
  const imageMode = 'direct' as const;

  const quickCards = [
    {
      id: 'downloads',
      name: '本地下载',
      value: `${finishedDownloads} 部`,
      href: '/downloads',
      iconCls: 'text-[#8b5cf6]',
    },
    {
      id: 'recent',
      name: '最近播放',
      value: `${recent.length} 首`,
      action: () => (current ? openFull() : router.push('/music')),
      iconCls: 'text-[#3b82f6]',
    },
    {
      id: 'favorites',
      name: '我的收藏',
      value: `${favorites.length} 首`,
      action: () => router.push('/music'),
      iconCls: 'text-[#ec4899]',
    },
    {
      id: 'rank',
      name: '听歌排行',
      value: `${recent.length} 首`,
      action: () => router.push('/music'),
      iconCls: 'text-[#f59e0b]',
    },
  ];

  // 合并最近观看（影视）与最近听过（音乐）为统一的 3 列封面展示
  const combinedRecent = [
    ...(history ?? []).slice(0, 2).map((item) => ({
      kind: 'video' as const,
      key: `v-${item.id}`,
      title: item.title,
      pic: item.pic,
      href: buildWatchUrl({
        sourceKey: item.sourceKey,
        sourceUrl: item.sourceUrl,
        vodId: item.vodId,
        index: item.episodeIndex,
        title: item.title,
        position: item.playbackPosition,
      }),
    })),
    ...recent.slice(0, 3).map((track, idx) => ({
      kind: 'music' as const,
      key: `m-${track.name}-${idx}`,
      title: track.name,
      coverSeed: track.album || track.name,
      pic: track.cover,
      onClick: () => play(track, recent),
    })),
  ].slice(0, 3);

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#eef2ff_0%,#f7f3fc_22%,#fcfbfd_48%,#ffffff_100%)] pb-44 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} />

      <header className="px-4 pb-3 pt-[max(14px,env(safe-area-inset-top))] sm:pt-6">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between">
          <h1 className="text-[22px] font-bold tracking-tight">我的</h1>
          <Link
            href="/settings"
            aria-label="设置"
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-700 active:scale-95 dark:text-content"
          >
            <svg className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth={1.7} viewBox="0 0 24 24" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path strokeLinecap="round" d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z" />
            </svg>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-6 px-4">
        {/* 四宫格：彩色图标 + 名称与数量横向排布 */}
        <section className="grid grid-cols-2 gap-3">
          {quickCards.map((card) => {
            const inner = (
              <span className="flex items-center gap-3">
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/[0.03] dark:bg-white/5', card.iconCls)}>
                  {card.id === 'downloads' ? (
                    <Icon name="download" className="h-5 w-5" />
                  ) : card.id === 'recent' ? (
                    <Icon name="clock" className="h-5 w-5" />
                  ) : card.id === 'favorites' ? (
                    <HeartIcon className="h-5 w-5" />
                  ) : (
                    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
                      <rect x="4" y="11" width="3.2" height="9" rx="1" />
                      <rect x="10.4" y="5" width="3.2" height="15" rx="1" />
                      <rect x="16.8" y="8" width="3.2" height="12" rx="1" />
                    </svg>
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold text-neutral-900 dark:text-content">{card.name}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-neutral-400">{card.value}</span>
                </span>
              </span>
            );
            const cls =
              'rounded-2xl bg-white px-3.5 py-3.5 text-left shadow-[0_4px_16px_rgba(60,40,110,0.06)] active:scale-[0.98] dark:bg-surface';
            return card.href ? (
              <Link key={card.id} href={card.href} className={cls}>
                {inner}
              </Link>
            ) : (
              <button key={card.id} type="button" onClick={card.action} className={cls}>
                {inner}
              </button>
            );
          })}
        </section>

        {/* 我创建的歌单 */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[16px] font-bold tracking-tight">我创建的歌单</h2>
            <Link href="/music" className="flex items-center text-[11px] text-neutral-400">
              查看更多
              <ChevronRightIcon className="h-3 w-3" />
            </Link>
          </div>
          <div className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_16px_rgba(60,40,110,0.06)] dark:bg-surface">
            {PLAYLISTS.slice(0, 3).map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openPlaylist(p.id)}
                className={cn(
                  'flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-black/5',
                  i > 0 && 'border-t border-black/5 dark:border-line'
                )}
              >
                <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl">
                  <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{p.name}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-neutral-400">{p.tracks.length}首</span>
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-neutral-300" />
              </button>
            ))}
          </div>
        </section>

        {/* 最近观看/听过 */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[16px] font-bold tracking-tight">最近观看/听过</h2>
            <Link href="/history" className="flex items-center text-[11px] text-neutral-400">
              查看更多
              <ChevronRightIcon className="h-3 w-3" />
            </Link>
          </div>
          {combinedRecent.length > 0 ? (
            <div className="grid grid-cols-3 gap-2.5">
              {combinedRecent.map((item) =>
                item.kind === 'video' ? (
                  <Link key={item.key} href={item.href} aria-label={item.title} className="active:scale-[0.97]">
                    <span className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-[linear-gradient(150deg,#efe8ff,#ffe3ee)] shadow-[0_6px_16px_rgba(60,40,110,0.10)]">
                      {item.pic ? (
                        <SmartImage url={item.pic} mode={imageMode} alt={item.title} className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center p-2 text-center text-[14px] font-semibold text-[#8b6bff]">
                          {item.title}
                        </span>
                      )}
                    </span>
                  </Link>
                ) : (
                  <button key={item.key} type="button" onClick={item.onClick} aria-label={item.title} className="text-left active:scale-[0.97]">
                    <span className="relative block aspect-[3/4] overflow-hidden rounded-xl shadow-[0_6px_16px_rgba(60,40,110,0.10)]">
                      {item.pic ? (
                        <SmartImage url={item.pic} mode={imageMode} alt={item.title} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={item.coverSeed} className="h-full w-full" />
                      )}
                    </span>
                  </button>
                )
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              {PLAYLISTS.slice(0, 3).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openPlaylist(p.id)}
                  aria-label={p.name}
                  className="text-left active:scale-[0.97]"
                >
                  <span className="relative block aspect-[3/4] overflow-hidden rounded-xl shadow-[0_6px_16px_rgba(60,40,110,0.10)]">
                    <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 更多设置入口 */}
        <section className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_16px_rgba(60,40,110,0.06)] dark:bg-surface">
          {[
            { name: '下载管理', href: '/downloads' },
            { name: '观看历史', href: '/history' },
            { name: '数据源与播放设置', href: '/settings' },
            { name: '关于影小集', href: '/about' },
          ].map((row, i) => (
            <Link
              key={row.href}
              href={row.href}
              className={cn(
                'flex items-center justify-between px-3.5 py-3 text-[13px] active:bg-black/5',
                i > 0 && 'border-t border-black/5 dark:border-line'
              )}
            >
              <span>{row.name}</span>
              <ChevronRightIcon className="h-4 w-4 text-neutral-300" />
            </Link>
          ))}
        </section>
      </main>
    </div>
  );
}
