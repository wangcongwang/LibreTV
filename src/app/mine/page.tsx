'use client';

import { useRef, useState } from 'react';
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
import { MAX_USER_PLAYLISTS, useUserPlaylists, type UserPlaylist } from '@/lib/music/user-playlists';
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
  const openPlaylist = useMusicPlayer((s) => s.openPlaylist);
  const play = useMusicPlayer((s) => s.play);
  const imageMode = 'direct' as const;

  const playlists = useUserPlaylists((s) => s.playlists);
  const createPlaylist = useUserPlaylists((s) => s.create);
  const removePlaylist = useUserPlaylists((s) => s.remove);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UserPlaylist | null>(null);
  const reachedMax = playlists.length >= MAX_USER_PLAYLISTS;

  const openCreate = () => {
    setName('');
    setDesc('');
    setFormError(reachedMax ? `最多创建 ${MAX_USER_PLAYLISTS} 个歌单，请先删除一个` : '');
    setCreateOpen(true);
  };

  const submitCreate = () => {
    const res = createPlaylist(name, desc);
    if (!res.ok) {
      setFormError(res.error || '创建失败');
      return;
    }
    setCreateOpen(false);
    if (res.id) openPlaylist(res.id);
  };

  const quickCards = [
    {
      id: 'downloads',
      name: '本地下载',
      value: `${finishedDownloads} 部`,
      href: '/downloads',
      iconCls: 'bg-[#8b5cf6]/10 text-[#8b5cf6] dark:bg-[#8b5cf6]/15',
    },
    {
      id: 'favorites',
      name: '我的收藏',
      value: `${favorites.length} 首`,
      href: '/favorites',
      iconCls: 'bg-[#ec4899]/10 text-[#ec4899] dark:bg-[#ec4899]/15',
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

      <header className="sticky top-0 z-30 border-b border-black/[0.04] bg-[#eef3ff]/96 px-4 pb-2.5 pt-[max(14px,env(safe-area-inset-top))] backdrop-blur-xl sm:static sm:border-0 sm:pt-6 dark:border-white/10 dark:bg-[#0b101a]/88">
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
        {/* 快捷入口：与下方歌单卡片一致的纵向列表样式 */}
        <section className="pt-1">
          <div className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_16px_rgba(60,40,110,0.06)] dark:bg-surface">
            {quickCards.map((card, i) => {
              const inner = (
                <>
                  <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', card.iconCls)}>
                    {card.id === 'downloads' ? (
                      <Icon name="download" className="h-5 w-5" />
                    ) : (
                      <HeartIcon className="h-5 w-5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-neutral-900 dark:text-content">{card.name}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-neutral-400">{card.value}</span>
                  </span>
                  <ChevronRightIcon className="h-4 w-4 shrink-0 text-neutral-300" />
                </>
              );
              const cls = cn(
                'flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-black/5',
                i > 0 && 'border-t border-black/5 dark:border-line'
              );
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
          </div>
        </section>

        {/* 我创建的歌单：右上角创建入口，长按条目可删除 */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[16px] font-bold tracking-tight">我创建的歌单</h2>
            <button
              type="button"
              onClick={openCreate}
              className="flex items-center gap-1 text-[11px] font-medium text-[#7c3aed] active:opacity-60 dark:text-[#c7b5ff]"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
                <path strokeLinecap="round" d="M12 5v14M5 12h14" />
              </svg>
              创建歌单
            </button>
          </div>

          {playlists.length > 0 ? (
            <div className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_16px_rgba(60,40,110,0.06)] dark:bg-surface">
              {playlists.map((p, i) => (
                <UserPlaylistRow
                  key={p.id}
                  playlist={p}
                  first={i === 0}
                  onOpen={() => openPlaylist(p.id)}
                  onLongPress={() => setDeleteTarget(p)}
                />
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={openCreate}
              className="flex w-full flex-col items-center gap-1 rounded-2xl border border-dashed border-black/10 bg-white/60 px-4 py-6 text-center active:scale-[0.99] dark:border-line dark:bg-surface/60"
            >
              <span className="text-[13px] font-medium text-neutral-700 dark:text-content">还没有创建歌单</span>
              <span className="text-[11px] text-neutral-400">点这里新建，最多 {MAX_USER_PLAYLISTS} 个</span>
            </button>
          )}

          <p className="mt-2 px-1 text-[10.5px] text-neutral-400">
            长按歌单可删除 · 已创建 {playlists.length}/{MAX_USER_PLAYLISTS}
          </p>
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

      </main>

      {/* 新建歌单弹层 */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] sm:items-center"
          onClick={() => setCreateOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="创建歌单"
            className="w-full max-w-md rounded-3xl bg-white p-4 shadow-[0_20px_50px_rgba(30,20,60,0.28)] dark:bg-surface"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[16px] font-semibold">创建歌单</h3>
            <p className="mt-1 text-[11px] text-neutral-400">
              最多创建 {MAX_USER_PLAYLISTS} 个 · 当前 {playlists.length}/{MAX_USER_PLAYLISTS}
            </p>

            <input
              autoFocus
              value={name}
              maxLength={20}
              onChange={(e) => {
                setName(e.target.value);
                setFormError('');
              }}
              placeholder="歌单名称（必填，20 字以内）"
              aria-label="歌单名称"
              className="mt-3 h-10 w-full rounded-xl border border-black/8 bg-black/[0.02] px-3 text-[13px] outline-none placeholder:text-neutral-400 focus:border-[#b9a4ff] dark:border-line dark:bg-white/5"
            />
            <input
              value={desc}
              maxLength={40}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="简介（选填）"
              aria-label="歌单简介"
              className="mt-2 h-10 w-full rounded-xl border border-black/8 bg-black/[0.02] px-3 text-[13px] outline-none placeholder:text-neutral-400 focus:border-[#b9a4ff] dark:border-line dark:bg-white/5"
            />

            {formError && <p className="mt-2 text-[11.5px] text-[#e5484d]">{formError}</p>}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-10 flex-1 rounded-full border border-black/8 bg-white text-[13px] text-neutral-600 active:scale-[0.98] dark:border-line dark:bg-white/5 dark:text-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={submitCreate}
                disabled={!name.trim()}
                className="h-10 flex-1 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] text-[13px] font-medium text-white shadow-[0_8px_20px_rgba(139,107,255,0.3)] active:scale-[0.98] disabled:opacity-45 disabled:shadow-none"
              >
                创建
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 删除确认：长按触发，二次确认 */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 px-6" onClick={() => setDeleteTarget(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="删除歌单确认"
            className="w-full max-w-sm overflow-hidden rounded-2xl bg-white text-center shadow-[0_20px_50px_rgba(30,20,60,0.3)] dark:bg-surface"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pb-4 pt-5">
              <p className="text-[15px] font-semibold">删除「{deleteTarget.name}」？</p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-neutral-500 dark:text-muted">
                删除后无法恢复，歌单内的歌曲不会从曲库移除。
              </p>
            </div>
            <div className="flex border-t border-black/8 dark:border-line">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-11 flex-1 border-r border-black/8 text-[14px] text-neutral-600 active:bg-black/5 dark:border-line dark:text-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  removePlaylist(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="h-11 flex-1 text-[14px] font-medium text-[#e5484d] active:bg-[#e5484d]/5"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 自建歌单行：长按 600ms 触发删除（无可见删除按钮） */
function UserPlaylistRow({
  playlist,
  first,
  onOpen,
  onLongPress,
}: {
  playlist: UserPlaylist;
  first: boolean;
  onOpen: () => void;
  onLongPress: () => void;
}) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);

  const start = () => {
    fired.current = false;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      fired.current = true;
      onLongPress();
    }, 600);
  };
  const clear = () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  return (
    <button
      type="button"
      onClick={() => {
        if (fired.current) {
          fired.current = false;
          return;
        }
        onOpen();
      }}
      onPointerDown={start}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        'flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-black/5',
        !first && 'border-t border-black/5 dark:border-line'
      )}
    >
      <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl">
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
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{playlist.name}</span>
        <span className="mt-0.5 block truncate text-[11px] text-neutral-400">
          {playlist.tracks.length}首{playlist.desc ? ` · ${playlist.desc}` : ''}
        </span>
      </span>
      <ChevronRightIcon className="h-4 w-4 shrink-0 text-neutral-300" />
    </button>
  );
}
