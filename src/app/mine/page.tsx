'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { Header } from '@/components/header';
import { Switch } from '@/components/settings-shared';
import { CoverArt } from '@/components/music/cover-art';
import { ChevronRightIcon, HeartIcon } from '@/components/music/player-icons';
import { SmartImage } from '@/components/smart-image';
import { useMusicPlayer } from '@/lib/music/store';
import { PLAYLISTS } from '@/lib/music/catalog';
import { trackKey } from '@/lib/music/types';
import { MAX_USER_PLAYLISTS, useUserPlaylists, type CoverPresetId, type UserPlaylist } from '@/lib/music/user-playlists';
import { db, type HistoryEntry } from '@/lib/db';
import { buildWatchUrl, cn } from '@/lib/utils';

function classifyHistoryKind(entry: HistoryEntry): 'video' | 'drama' {
  if (entry.totalEpisodes >= 20 || /短剧|赘婿|神医|千金|霸总|逆袭|重生|战神/.test(entry.title)) {
    return 'drama';
  }
  return 'video';
}

/**
 * 个人中心：顶部「我的」与设置齿轮，双列快捷卡片（本地下载 / 我的收藏），
 * 我创建的歌单列表，以及带分类角标、进度条与标题的「最近观看/听过」三列封面网格。
 */
export default function MinePage() {
  const history = useLiveQuery(() => db.history.orderBy('timestamp').reverse().limit(6).toArray(), []);
  const historyCount = useLiveQuery(() => db.history.count(), []) ?? 0;
  const downloadCount = useLiveQuery(() => db.downloads.count(), []) ?? 0;
  const favorites = useMusicPlayer((s) => s.favorites);
  const favoriteTracks = useMusicPlayer((s) => s.favoriteTracks);
  const recent = useMusicPlayer((s) => s.recent);
  const currentMusic = useMusicPlayer((s) => s.current);
  const musicProgress = useMusicPlayer((s) => s.progress);
  const musicDuration = useMusicPlayer((s) => s.duration);
  const openPlaylist = useMusicPlayer((s) => s.openPlaylist);
  const play = useMusicPlayer((s) => s.play);
  const imageMode = 'direct' as const;

  const playlists = useUserPlaylists((s) => s.playlists);
  const createPlaylist = useUserPlaylists((s) => s.create);
  const removePlaylist = useUserPlaylists((s) => s.remove);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [coverPreset, setCoverPreset] = useState<CoverPresetId>('purple');
  const [isPrivate, setIsPrivate] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>(['放松']);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UserPlaylist | null>(null);
  const reachedMax = playlists.length >= MAX_USER_PLAYLISTS;

  const openCreate = () => {
    setName('');
    setDesc('');
    setCoverPreset('purple');
    setIsPrivate(false);
    setSelectedTags(['放松']);
    setFormError(reachedMax ? `最多创建 ${MAX_USER_PLAYLISTS} 个歌单，请先删除一个` : '');
    setCreateOpen(true);
  };

  const submitCreate = () => {
    const res = createPlaylist(name, desc, { coverPreset, isPrivate, tags: selectedTags });
    if (!res.ok) {
      setFormError(res.error || '创建失败');
      return;
    }
    setCreateOpen(false);
    if (res.id) openPlaylist(res.id);
  };

  // 合并最近观看（影视/短剧）与最近听过（音乐）为统一的 3 列封面展示
  const combinedRecent = [
    ...(history ?? []).slice(0, 2).map((item) => {
      const kind = classifyHistoryKind(item);
      const percent =
        item.duration > 0
          ? Math.min(100, Math.max(6, Math.round((item.playbackPosition / item.duration) * 100)))
          : item.totalEpisodes > 0
            ? Math.min(100, Math.max(8, Math.round(((item.episodeIndex + 1) / item.totalEpisodes) * 100)))
            : 0;
      return {
        kind,
        key: `v-${item.id}`,
        title: item.title,
        pic: item.pic,
        percent,
        href: buildWatchUrl({
          sourceKey: item.sourceKey,
          sourceUrl: item.sourceUrl,
          vodId: item.vodId,
          index: item.episodeIndex,
          title: item.title,
          position: item.playbackPosition,
        }),
      };
    }),
    ...recent.slice(0, 3).map((track, idx) => {
      const isCurrent = Boolean(currentMusic && trackKey(currentMusic) === trackKey(track));
      const percent =
        isCurrent && musicDuration > 0
          ? Math.min(100, Math.max(6, Math.round((musicProgress / musicDuration) * 100)))
          : 0;
      return {
        kind: 'music' as const,
        key: `m-${track.name}-${idx}`,
        title: track.name,
        coverSeed: track.album || track.name,
        pic: track.cover,
        percent,
        onClick: () => play(track, recent),
      };
    }),
  ].slice(0, 3);

  return (
    <div className="min-h-screen bg-transparent pb-44 text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content">
      <Header desktopOnly showSearch={false} showFilter={false} />

      <header className="sticky top-0 z-30 bg-transparent sm:top-14 px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] sm:pt-6">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between">
          <h1 className="text-[24px] font-bold tracking-tight">我的</h1>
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
        {/* 2x2 快捷功能卡片：与安卓 MineScreen 一致 */}
        <section className="grid grid-cols-2 gap-2.5 pt-1">
          <MineShortcutCard
            href="/downloads"
            title="本地下载"
            subtitle={`${downloadCount} 个任务`}
            tint="#8b5cf6"
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-[18px] w-[18px]" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16" />
              </svg>
            }
          />
          <MineShortcutCard
            href="/history"
            title="最近播放"
            subtitle={`${historyCount + recent.length} 条记录`}
            tint="#3b82f6"
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-[18px] w-[18px]" aria-hidden>
                <circle cx="12" cy="12" r="9" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
              </svg>
            }
          />
          <MineShortcutCard
            href="/favorites"
            title="我的收藏"
            subtitle={`${favorites.length} 首歌曲`}
            tint="#ec4899"
            icon={<HeartIcon className="h-[18px] w-[18px]" />}
          />
          <MineShortcutCard
            href="/music/rank"
            title="听歌排行"
            subtitle="热歌榜 / 新歌榜"
            tint="#f59e0b"
            icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-[18px] w-[18px]" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 19V9m5 10V5m5 14v-7m5 7V8" />
              </svg>
            }
          />
        </section>

        {/* 我创建的歌单：右上角创建入口，长按条目可删除 */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[16px] font-bold tracking-tight">我创建的歌单</h2>
            <button
              type="button"
              onClick={openCreate}
              className="text-[12.5px] font-semibold text-[#8b6bff] active:opacity-70"
            >
              + 创建歌单
            </button>
          </div>

          {playlists.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-black/[0.05] bg-white shadow-[0_4px_16px_rgba(60,40,110,0.05)] dark:border-line dark:bg-surface dark:shadow-none">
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
              className="flex w-full flex-col items-center gap-1 rounded-2xl border border-dashed border-black/10 bg-white/70 px-4 py-6 text-center active:scale-[0.99] dark:border-line dark:bg-surface/60"
            >
              <span className="text-[13px] font-medium text-neutral-700 dark:text-content">还没有创建歌单</span>
              <span className="text-[11px] text-neutral-400 dark:text-muted">点这里新建，最多 {MAX_USER_PLAYLISTS} 个</span>
            </button>
          )}

          <p className="mt-2 px-1 text-[11px] text-neutral-400 dark:text-faint">
            长按歌单可删除 · 已创建 {playlists.length}/{MAX_USER_PLAYLISTS}
          </p>
        </section>

        {/* 最近观看/听过 */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[16px] font-bold tracking-tight">最近观看/听过</h2>
            <Link href="/history" className="flex items-center text-[12px] text-neutral-400 dark:text-muted">
              查看更多
              <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          </div>
          {combinedRecent.length > 0 ? (
            <div className="grid grid-cols-3 gap-2.5">
              {combinedRecent.map((item) => {
                const badgeCls =
                  item.kind === 'music'
                    ? 'bg-[linear-gradient(90deg,#7c5cff,#ec4899)]'
                    : item.kind === 'drama'
                      ? 'bg-[#f59e0b]'
                      : 'bg-[#3b82f6]';
                const badgeLabel = item.kind === 'music' ? '音乐' : item.kind === 'drama' ? '短剧' : '视频';

                const cardInner = (
                  <>
                    <span className="relative block aspect-[3/4] overflow-hidden rounded-xl border border-black/[0.05] bg-[linear-gradient(150deg,#efe8ff,#ffe3ee)] shadow-[0_6px_16px_rgba(60,40,110,0.08)] dark:border-line dark:bg-surface dark:shadow-none">
                      {item.pic ? (
                        <SmartImage url={item.pic} mode={imageMode} alt={item.title} className="h-full w-full object-cover" />
                      ) : item.kind === 'music' ? (
                        <CoverArt seed={item.coverSeed} className="h-full w-full" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center p-2 text-center text-[13px] font-semibold text-[#8b6bff] dark:text-[#c7b5ff]">
                          {item.title}
                        </span>
                      )}
                      <span className={cn('absolute left-1.5 top-1.5 rounded px-1.5 py-[2px] text-[10px] font-medium leading-tight text-white shadow-sm', badgeCls)}>
                        {badgeLabel}
                      </span>
                      {item.percent > 0 && (
                        <span className="absolute inset-x-2 bottom-2 h-[3px] overflow-hidden rounded-full bg-black/35">
                          <span
                            className="block h-full rounded-full bg-gradient-to-r from-[#5b6cf9] to-[#ff6ba8]"
                            style={{ width: `${item.percent}%` }}
                          />
                        </span>
                      )}
                    </span>
                    <span className="mt-1.5 block truncate px-0.5 text-[12px] font-medium text-neutral-800 dark:text-content">
                      {item.title}
                    </span>
                  </>
                );

                return item.kind === 'music' ? (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    aria-label={item.title}
                    className="min-w-0 text-left transition-transform active:scale-[0.97]"
                  >
                    {cardInner}
                  </button>
                ) : (
                  <Link
                    key={item.key}
                    href={item.href}
                    aria-label={item.title}
                    className="min-w-0 transition-transform active:scale-[0.97]"
                  >
                    {cardInner}
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              {PLAYLISTS.slice(0, 3).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openPlaylist(p.id)}
                  aria-label={p.name}
                  className="min-w-0 text-left transition-transform active:scale-[0.97]"
                >
                  <span className="relative block aspect-[3/4] overflow-hidden rounded-xl border border-black/[0.05] shadow-[0_6px_16px_rgba(60,40,110,0.08)] dark:border-line dark:shadow-none">
                    <CoverArt seed={p.id} motif={p.motif} className="h-full w-full" />
                    <span className="absolute left-1.5 top-1.5 rounded bg-[linear-gradient(90deg,#7c5cff,#ec4899)] px-1.5 py-[2px] text-[10px] font-medium leading-tight text-white shadow-sm">
                      歌单
                    </span>
                  </span>
                  <span className="mt-1.5 block truncate px-0.5 text-[12px] font-medium text-neutral-800 dark:text-content">
                    {p.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* 新建歌单弹层：与安卓 CreatePlaylistModalSheet 对齐 */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center overflow-y-auto bg-black/45 px-0 sm:items-center sm:px-3 sm:py-6"
          onClick={() => setCreateOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="新建歌单"
            className="max-h-[86dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-[0_20px_50px_rgba(30,20,60,0.28)] dark:bg-surface sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="关闭"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.04] text-neutral-600 active:scale-95 dark:bg-white/10 dark:text-content"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <h3 className="text-[16px] font-bold">新建歌单</h3>
              <button
                type="button"
                onClick={submitCreate}
                disabled={!name.trim()}
                className="rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] px-3.5 py-1.5 text-[12.5px] font-semibold text-white shadow-sm active:scale-95 disabled:opacity-45"
              >
                完成
              </button>
            </div>

            <p className="mt-2 text-center text-[11px] text-neutral-400 dark:text-muted">
              最多创建 {MAX_USER_PLAYLISTS} 个 · 当前 {playlists.length}/{MAX_USER_PLAYLISTS}
            </p>

            <div className="mt-3 relative">
              <input
                autoFocus
                value={name}
                maxLength={20}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError('');
                }}
                placeholder="歌单名称（必填）"
                aria-label="歌单名称"
                className="h-11 w-full rounded-xl border border-black/8 bg-black/[0.02] pl-3 pr-12 text-[13.5px] outline-none placeholder:text-neutral-400 focus:border-[#8b6bff] dark:border-line dark:bg-white/5"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] tabular-nums text-neutral-400 dark:text-muted">
                {name.length}/20
              </span>
            </div>

            <input
              value={desc}
              maxLength={40}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="简介（选填）"
              aria-label="歌单简介"
              className="mt-2.5 h-10 w-full rounded-xl border border-black/8 bg-black/[0.02] px-3 text-[13px] outline-none placeholder:text-neutral-400 focus:border-[#8b6bff] dark:border-line dark:bg-white/5"
            />

            <div className="mt-4">
              <p className="mb-2 text-[12.5px] font-semibold text-neutral-700 dark:text-content">封面风格</p>
              <div className="grid grid-cols-4 gap-2">
                {COVER_PRESETS.map((preset) => {
                  const active = coverPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setCoverPreset(preset.id)}
                      className={cn(
                        'flex flex-col items-center gap-1.5 rounded-xl border p-2 text-[11.5px] transition-all active:scale-95',
                        active
                          ? 'border-[#8b6bff] bg-[#8b6bff]/8 font-semibold text-[#8b6bff] dark:text-[#c7b5ff]'
                          : 'border-line bg-black/[0.02] text-neutral-600 dark:bg-white/5 dark:text-muted'
                      )}
                    >
                      <span className={cn('h-9 w-9 rounded-lg shadow-sm', preset.gradient)} />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-black/[0.02] px-3 py-2.5 dark:bg-white/5">
              <div>
                <p className="text-[13px] font-medium text-neutral-800 dark:text-content">设为私密歌单</p>
                <p className="text-[11px] text-neutral-400 dark:text-muted">仅自己可见，不参与分享推荐</p>
              </div>
              <Switch checked={isPrivate} onChange={setIsPrivate} label="设为私密歌单" />
            </div>

            <div className="mt-4">
              <p className="mb-2 text-[12.5px] font-semibold text-neutral-700 dark:text-content">场景标签</p>
              <div className="flex flex-wrap gap-1.5">
                {PLAYLIST_TAGS.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setSelectedTags((prev) =>
                          prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                        )
                      }
                      className={cn(
                        'rounded-full px-3 py-1 text-[12px] transition-colors active:scale-95',
                        active
                          ? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] font-medium text-white'
                          : 'border border-line bg-black/[0.02] text-neutral-600 dark:bg-white/5 dark:text-muted'
                      )}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {formError && <p className="mt-2.5 text-[11.5px] text-[#e5484d]">{formError}</p>}

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-10 flex-1 rounded-full border border-line bg-surface text-[13px] text-neutral-600 active:scale-[0.98] dark:text-muted"
              >
                取消
              </button>
              <button
                type="button"
                onClick={submitCreate}
                disabled={!name.trim()}
                className="h-10 flex-1 rounded-full bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] text-[13px] font-semibold text-white shadow-[0_8px_20px_rgba(139,107,255,0.3)] active:scale-[0.98] disabled:opacity-45 disabled:shadow-none"
              >
                立即创建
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
        'flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-black/5 dark:active:bg-white/5',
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
        ) : playlist.tracks.length === 0 && playlist.coverPreset ? (
          <span
            className={cn(
              'flex h-full w-full items-center justify-center text-white',
              COVER_PRESETS.find((c) => c.id === playlist.coverPreset)?.gradient ?? 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)]'
            )}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            </svg>
          </span>
        ) : (
          <CoverArt
            seed={playlist.tracks[0] ? playlist.tracks[0].album || playlist.tracks[0].name : playlist.id}
            motif={playlist.tracks[0] ? undefined : playlist.motif}
            className="h-full w-full"
          />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-neutral-900 dark:text-content">{playlist.name}</span>
        <span className="mt-0.5 block truncate text-[11.5px] text-neutral-400 dark:text-muted">
          {playlist.tracks.length}首{playlist.desc ? ` · ${playlist.desc}` : ''}
        </span>
      </span>
      <ChevronRightIcon className="h-4 w-4 shrink-0 text-neutral-300 dark:text-muted" />
    </button>
  );
}


const COVER_PRESETS: { id: CoverPresetId; label: string; gradient: string }[] = [
  { id: 'purple', label: '星空紫', gradient: 'bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)]' },
  { id: 'aurora', label: '极光绿', gradient: 'bg-[linear-gradient(135deg,#10b981_0%,#06b6d4_100%)]' },
  { id: 'sunset', label: '落日橘', gradient: 'bg-[linear-gradient(135deg,#f97316_0%,#ec4899_100%)]' },
  { id: 'ocean', label: '海盐蓝', gradient: 'bg-[linear-gradient(135deg,#3b82f6_0%,#6366f1_100%)]' },
];

const PLAYLIST_TAGS = ['学习', '睡前', '放松', '车载', '通勤', '复古'];

/** 我的页 2x2 快捷卡：左侧浅底彩色图标、右侧标题与数量，与安卓 MineShortcutCard 对齐 */
function MineShortcutCard({
  href,
  title,
  subtitle,
  tint,
  icon,
}: {
  href: string;
  title: string;
  subtitle: string;
  tint: string;
  icon: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3.5 transition-transform active:scale-[0.97]"
    >
      <span
        className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px]"
        style={{ backgroundColor: `${tint}24`, color: tint }}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-semibold text-neutral-900 dark:text-content">{title}</span>
        <span className="mt-0.5 block truncate text-[11.5px] text-neutral-400 dark:text-muted">{subtitle}</span>
      </span>
    </Link>
  );
}
