'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { isArtistExpanded, playlistById, setArtistPlaylistTracks } from '@/lib/music/catalog';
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
  DownloadIcon,
  HeartIcon,
  ListIcon,
  MoreIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  ShareIcon,
  ShuffleIcon,
} from './player-icons';
import { TRACKS } from '@/lib/music/catalog';
import { useTrackDownload } from './use-track-download';
import { buildPlaylistShareUrl, shareWithFallback } from '@/lib/share';
import { useToast } from '@/components/toast';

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
  const { toast } = useToast();

  const [order, setOrder] = useState<string[] | null>(null);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const userPlaylists = useUserPlaylists((s) => s.playlists);
  const addTrack = useUserPlaylists((s) => s.addTrack);
  const removeTrack = useUserPlaylists((s) => s.removeTrack);
  const renamePlaylist = useUserPlaylists((s) => s.rename);
  const { download: downloadTrack } = useTrackDownload();
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [batch, setBatch] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [artistLoading, setArtistLoading] = useState(false);
  const [artistVersion, setArtistVersion] = useState(0);
  const pushedRef = useRef(false);

  const playlist = useMemo(
    () => {
      void artistVersion;
      return playlistId ? playlistById(playlistId) ?? userPlaylists.find((p) => p.id === playlistId) : undefined;
    },
    [playlistId, userPlaylists, artistVersion]
  );

  // 歌手歌单：打开详情时联网拉取该歌手尽可能全的曲目（最多 600 首），本地曲库做兜底
  useEffect(() => {
    if (!playlistId || !playlistId.startsWith('artist-')) {
      setArtistLoading(false);
      return;
    }
    const name = playlistId.slice('artist-'.length);
    if (!name || isArtistExpanded(name)) {
      setArtistLoading(false);
      return;
    }
    let cancelled = false;
    setArtistLoading(true);
    fetch(`/api/music?type=artist&name=${encodeURIComponent(name)}`)
      .then((r) => r.json())
      .then((data: { ok?: boolean; list?: Track[] }) => {
        if (cancelled || !data?.ok || !Array.isArray(data.list) || !data.list.length) return;
        setArtistPlaylistTracks(name, data.list);
        setArtistVersion((v) => v + 1);
      })
      .catch(() => {
        /* 联网失败时保留本地曲库 */
      })
      .finally(() => {
        if (!cancelled) setArtistLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [playlistId]);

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

  const isUser = userPlaylists.some((p) => p.id === playlist.id);
  const createdAt = 'createdAt' in playlist && playlist.createdAt ? playlist.createdAt : null;
  const dateStr = createdAt
    ? new Date(createdAt).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
    : '影小集音乐库';
  const candidates = addQuery.trim()
    ? TRACKS.filter((t) => `${t.name}${t.artist}`.toLowerCase().includes(addQuery.trim().toLowerCase())).slice(0, 40)
    : TRACKS.slice(0, 30);

  return (
    <div className="fixed inset-0 z-[60] flex animate-fade-in flex-col bg-[#f7f6fc] text-neutral-900 dark:bg-[#0b101a] dark:text-content">
      <div className="mx-auto flex h-full w-full max-w-lg flex-col">
        {/* 顶栏：< 歌单详情 编辑 */}
        <div className="flex items-center justify-between px-2 py-2 pt-[max(8px,env(safe-area-inset-top))]">
          <button type="button" aria-label="返回" onClick={closePlaylist} className="flex h-10 w-10 items-center justify-center text-content active:scale-95">
            <ChevronDownIcon className="h-7 w-7 rotate-90" />
          </button>
          <h2 className="text-[16px] font-bold text-content">歌单详情</h2>
          {isUser ? (
            <button
              type="button"
              onClick={() => {
                setEditName(playlist.name);
                setEditDesc(playlist.desc ?? '');
                setEditOpen(true);
              }}
              className="px-2 py-1 text-[13.5px] text-content active:opacity-60"
            >
              编辑
            </button>
          ) : (
            <span className="w-10" aria-hidden />
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-32">
          {/* 封面 + 标题 + 创建者 + 日期 */}
          <div className="flex items-center gap-3.5">
            <div className="h-[98px] w-[98px] shrink-0 overflow-hidden rounded-2xl bg-[#14182b]">
              {coverUrl ? (
                <SmartImage url={coverUrl} mode="direct" alt={playlist.name} className="h-full w-full object-cover" />
              ) : (
                <CoverArt seed={playlist.tracks[0] ? playlist.tracks[0].album || playlist.tracks[0].name : playlist.id} motif={(playlist as { motif?: 'nebula' | 'mist' | 'city' | 'sunset' }).motif} className="h-full w-full" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <h1 className="line-clamp-2 text-[19px] font-bold leading-tight text-content">{playlist.name}</h1>
              <p className="flex items-center gap-1.5 text-[12.5px] text-content">
                <span className="flex h-[17px] w-[17px] items-center justify-center rounded-[5px] bg-[linear-gradient(135deg,#5b6cf9,#a43cf4,#ff4d8d)] text-[9px] font-bold text-white">
                  影
                </span>
                影小集
              </p>
              <p className="text-[11.5px] text-faint">创建于 {dateStr}</p>
            </div>
          </div>

          {playlist.desc && <p className="mt-2.5 text-[12.5px] leading-relaxed text-muted">{playlist.desc}</p>}
          {artistLoading && (
            <p className="mt-2 flex items-center gap-2 text-[12px] text-[#8b6bff]">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#8b6bff]/30 border-t-[#8b6bff]" />
              正在加载歌手全部歌曲…
            </p>
          )}

          {/* 两个胶囊操作：+ 添加歌曲 / 批量管理 */}
          {isUser && (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="flex flex-1 items-center justify-center gap-1 rounded-full border border-line bg-surface py-2 text-[11.5px] text-content active:scale-[0.98]"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                添加歌曲
              </button>
              <button
                type="button"
                onClick={() => {
                  setBatch((v) => !v);
                  setSelected([]);
                }}
                className="flex flex-1 items-center justify-center gap-1 rounded-full border border-line bg-surface py-2 text-[11.5px] text-content active:scale-[0.98]"
              >
                <ListIcon className="h-3.5 w-3.5" />
                {batch ? '完成管理' : '批量管理'}
              </button>
            </div>
          )}

          {/* 播放全部 / 随机播放 / 下载全部 */}
          <div className="mt-3 flex items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => (isCurrentList ? toggle() : play(tracks[0], tracks))}
              className="flex flex-[1.2] items-center justify-center gap-1 rounded-xl border border-line bg-surface py-2.5 text-[13px] font-semibold text-content active:scale-[0.98] disabled:opacity-45"
            >
              {isCurrentList && playing ? <PauseIcon className="h-[17px] w-[17px]" /> : <PlayIcon className="h-[17px] w-[17px]" />}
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
              className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-line bg-surface py-2.5 text-[13px] text-content active:scale-[0.98] disabled:opacity-45"
            >
              <ShuffleIcon className="h-4 w-4" />
              随机播放
            </button>
            <button
              type="button"
              aria-label="下载全部"
              disabled={tracks.length === 0}
              onClick={() => tracks.forEach((t) => void downloadTrack(t))}
              className="flex h-10 w-8 items-center justify-center text-content active:scale-95 disabled:opacity-40"
            >
              <DownloadIcon className="h-[22px] w-[22px]" />
            </button>
            <button
              type="button"
              aria-label="分享歌单"
              onClick={() => {
                const url = buildPlaylistShareUrl(playlist.id, playlist.name);
                void shareWithFallback(playlist.name, `推荐歌单「${playlist.name}」`, url).then((res) => {
                  if (res === 'copied') toast('歌单分享链接已复制，点击即可打开', 'success');
                  else if (res === 'failed') toast('分享失败，请重试', 'error');
                });
              }}
              className="flex h-10 w-8 items-center justify-center text-content active:scale-95"
            >
              <ShareIcon className="h-[20px] w-[20px]" />
            </button>
          </div>

          {tracks.length === 0 && (
            <div className="flex flex-col items-center py-9">
              <p className="text-[13px] text-faint">歌单还没有歌曲，点击上方「+ 添加歌曲」</p>
            </div>
          )}

          {/* 曲目列表 */}
          <ul className="mt-3 space-y-0.5">
            {tracks.map((track, i) => {
              const key = trackKey(track);
              const active = current ? trackKey(current) === key : false;
              const fav = favorites.includes(favoriteKey(track));
              const checked = selected.includes(key);
              return (
                <li
                  key={`${key}-${i}`}
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl px-1 py-2 transition-colors',
                    active ? 'bg-[#8b6bff]/[0.07]' : 'active:bg-black/5 dark:active:bg-white/5'
                  )}
                >
                  {batch && (
                    <button
                      type="button"
                      aria-label={checked ? '取消选择' : '选择'}
                      onClick={() => setSelected((prev) => (checked ? prev.filter((k) => k !== key) : [...prev, key]))}
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
                        checked ? 'border-transparent bg-[#8b6bff] text-white' : 'border-line text-transparent'
                      )}
                    >
                      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M4 12.5 9.5 18 20 6.5" />
                      </svg>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => (batch ? setSelected((prev) => (checked ? prev.filter((k) => k !== key) : [...prev, key])) : active ? toggle() : play(track, tracks))}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span className={cn('w-4 shrink-0 text-center text-[11.5px] tabular-nums', active ? 'font-bold text-[#8b6bff]' : 'text-faint')}>
                      {i + 1}
                    </span>
                    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-[10px] bg-[#14182b]">
                      {coverSrc(track) ? (
                        <SmartImage url={coverSrc(track)} mode="direct" alt={track.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt seed={track.album || track.name} className="h-full w-full" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[13.5px]', active ? 'font-semibold text-[#8b6bff]' : 'text-content')}>
                        {track.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-faint">{track.artist}</span>
                    </span>
                  </button>

                  {!batch && <span className="shrink-0 text-[11px] tabular-nums text-faint">{formatDuration(track.duration)}</span>}
                  {!batch && (
                    <button
                      type="button"
                      aria-label={fav ? '取消收藏' : '收藏'}
                      onClick={() => toggleFavorite(track)}
                      className={cn('shrink-0 p-1', fav ? 'text-[#ff4d88]' : 'text-neutral-300 dark:text-white/25')}
                    >
                      <HeartIcon className="h-4 w-4" filled={fav} />
                    </button>
                  )}
                  {!batch && (
                    <button
                      type="button"
                      aria-label={`更多操作 ${track.name}`}
                      onClick={() => setActionTrack(track)}
                      className="shrink-0 p-1 text-neutral-300 dark:text-white/25"
                    >
                      <MoreIcon className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          {batch && (
            <div className="fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
              <button
                type="button"
                disabled={selected.length === 0}
                onClick={() => {
                  selected.forEach((k) => {
                    const t = playlist.tracks.find((x) => trackKey(x) === k);
                    if (t) removeTrack(playlist.id, t);
                  });
                  setSelected([]);
                  setBatch(false);
                }}
                className="w-full max-w-[360px] rounded-full bg-[#ff4d6d] py-3 text-[14px] font-semibold text-white shadow-lg disabled:opacity-45"
              >
                删除选中（{selected.length}）
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 添加歌曲 */}
      {addOpen && (
        <div className="absolute inset-0 z-30 flex flex-col bg-black/40 backdrop-blur-[2px]" onClick={() => setAddOpen(false)}>
          <div className="mt-auto flex max-h-[82%] flex-col rounded-t-[24px] bg-[#f7f8fc] pb-[env(safe-area-inset-bottom)] dark:bg-[#141c29]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 pb-2 pt-4">
              <h3 className="text-[16px] font-bold text-content">添加歌曲到歌单</h3>
              <button type="button" onClick={() => setAddOpen(false)} className="text-[13px] text-faint">完成</button>
            </div>
            <div className="mx-4 flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-2">
              <SearchIcon className="h-4 w-4 text-faint" />
              <input
                value={addQuery}
                onChange={(e) => setAddQuery(e.target.value)}
                placeholder="搜索歌曲或歌手"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-content placeholder:text-faint focus:outline-none"
              />
            </div>
            <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-4">
              {candidates.map((t) => {
                const exists = playlist.tracks.some((x) => trackKey(x) === trackKey(t));
                return (
                  <button
                    key={trackKey(t)}
                    type="button"
                    disabled={exists}
                    onClick={() => {
                      const res = addTrack(playlist.id, t);
                      if (!res.ok) return;
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left active:bg-black/5 disabled:opacity-40 dark:active:bg-white/5"
                  >
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-[#14182b]">
                      {coverSrc(t) ? <SmartImage url={coverSrc(t)} mode="direct" alt={t.name} className="h-full w-full object-cover" /> : <CoverArt seed={t.album || t.name} className="h-full w-full" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-content">{t.name}</span>
                      <span className="block truncate text-[11px] text-faint">{t.artist}</span>
                    </span>
                    <span className="shrink-0 text-[11.5px] text-[#8b6bff]">{exists ? '已添加' : '+ 添加'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 编辑歌单 */}
      {editOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 px-6 backdrop-blur-[2px]" onClick={() => setEditOpen(false)}>
          <div className="w-full max-w-[320px] rounded-2xl bg-surface p-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[15px] font-bold text-content">编辑歌单</h3>
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="歌单名称"
              className="mt-3 w-full rounded-xl border border-line bg-white px-3 py-2 text-[13.5px] text-content focus:outline-none"
            />
            <textarea
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="歌单简介（可选）"
              rows={3}
              className="mt-2 w-full resize-none rounded-xl border border-line bg-white px-3 py-2 text-[12.5px] text-content focus:outline-none"
            />
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => setEditOpen(false)} className="flex-1 rounded-full border border-line py-2 text-[13px] text-content">
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = renamePlaylist(playlist.id, editName, editDesc);
                  if (res.ok) setEditOpen(false);
                }}
                className="flex-1 rounded-full bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] py-2 text-[13px] font-semibold text-white"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      <TrackActionSheet track={actionTrack} onClose={() => setActionTrack(null)} />
    </div>
  );
}
