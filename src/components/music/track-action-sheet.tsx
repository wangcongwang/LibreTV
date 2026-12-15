'use client';

import { useState } from 'react';
import { useMusicPlayer } from '@/lib/music/store';
import { useUserPlaylists } from '@/lib/music/user-playlists';
import { downloadMusicTrack } from '@/lib/music/download';
import { favoriteKey, trackKey, type Track } from '@/lib/music/types';
import { SmartImage } from '@/components/smart-image';
import { CoverArt } from './cover-art';
import { DownloadIcon, HeartIcon, ShareIcon } from './player-icons';
import { buildTrackShareUrl, shareWithFallback } from '@/lib/share';
import { useToast } from '@/components/toast';
import { cn } from '@/lib/utils';

/**
 * 歌曲操作浮层：收藏、下载、添加到自建歌单（支持现场新建歌单）。
 */
export function TrackActionSheet({
  track,
  onClose,
}: {
  track: Track | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const favorites = useMusicPlayer((s) => s.favorites);
  const toggleFavorite = useMusicPlayer((s) => s.toggleFavorite);
  const playlists = useUserPlaylists((s) => s.playlists);
  const createPlaylist = useUserPlaylists((s) => s.create);
  const addTrack = useUserPlaylists((s) => s.addTrack);

  const [downloading, setDownloading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  if (!track) return null;

  const isFav = favorites.includes(favoriteKey(track));

  const handleFavorite = () => {
    toggleFavorite(track);
    toast(isFav ? '已取消收藏' : '已加入「我的收藏」', 'success');
    onClose();
  };

  const handleShare = async () => {
    const url = buildTrackShareUrl(track);
    const res = await shareWithFallback(
      `${track.name} - ${track.artist}`,
      `推荐一首好听的歌：${track.name} - ${track.artist}`,
      url
    );
    if (res === 'copied') toast('分享链接已复制，点击即可打开播放', 'success');
    else if (res === 'failed') toast('分享失败，请重试', 'error');
    onClose();
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    toast(`开始下载「${track.name}」`, 'info');
    onClose();
    const res = await downloadMusicTrack(track);
    if (res.ok) {
      toast(`「${track.name}」下载完成，已加入下载管理`, 'success');
    } else {
      toast(res.error || '下载失败', 'error');
    }
  };

  const handleAddToPlaylist = (playlistId: string, playlistName: string) => {
    const res = addTrack(playlistId, track);
    if (res.ok) {
      toast(`已加入歌单「${playlistName}」`, 'success');
      onClose();
    } else {
      toast(res.error || '添加失败', 'info');
    }
  };

  const handleCreateAndAdd = () => {
    const res = createPlaylist(newName);
    if (!res.ok || !res.id) {
      toast(res.error || '创建失败', 'error');
      return;
    }
    addTrack(res.id, track);
    toast(`已创建歌单「${newName.trim()}」并加入歌曲`, 'success');
    setNewName('');
    setCreating(false);
    onClose();
  };

  return (
    <div
      className={cn(
        'fixed inset-0 z-[85] flex justify-center overflow-y-auto bg-black/45 px-3 sm:items-center sm:py-6',
        creating
          ? 'items-start pb-6 pt-[max(44px,10dvh)]'
          : 'items-end pb-[calc(env(safe-area-inset-bottom)+12px)]'
      )}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="歌曲操作"
        className="max-h-[84dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-4 shadow-[0_20px_50px_rgba(30,20,60,0.3)] dark:bg-surface"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 歌曲信息头部 */}
        <div className="flex items-center gap-3 border-b border-black/5 pb-3 dark:border-line">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#1a1230]">
            {track.cover ? (
              <SmartImage url={track.cover} mode="direct" alt={track.name} className="h-full w-full object-cover" />
            ) : (
              <CoverArt seed={track.album || track.name} className="h-full w-full" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-neutral-900 dark:text-content">{track.name}</p>
            <p className="mt-0.5 truncate text-[12px] text-neutral-400">
              {track.artist}
              {track.album ? ` · ${track.album}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-400 active:bg-black/5"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {/* 快捷操作：收藏 & 下载 & 分享 */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleFavorite}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-[12.5px] font-medium transition-colors active:scale-[0.98]',
              isFav
                ? 'border-[#ff5f8f]/30 bg-[#ff5f8f]/10 text-[#ff5f8f]'
                : 'border-black/5 bg-black/[0.02] text-neutral-800 dark:border-line dark:bg-white/5 dark:text-content'
            )}
          >
            <HeartIcon className="h-4 w-4" filled={isFav} />
            {isFav ? '已收藏' : '收藏'}
          </button>

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-black/5 bg-black/[0.02] py-2.5 text-[12.5px] font-medium text-neutral-800 transition-colors active:scale-[0.98] disabled:opacity-50 dark:border-line dark:bg-white/5 dark:text-content"
          >
            <DownloadIcon className="h-4 w-4" />
            {downloading ? '下载中…' : '下载'}
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-black/5 bg-black/[0.02] py-2.5 text-[12.5px] font-medium text-neutral-800 transition-colors active:scale-[0.98] dark:border-line dark:bg-white/5 dark:text-content"
          >
            <ShareIcon className="h-4 w-4" />
            分享歌曲
          </button>
        </div>

        {/* 添加到歌单 */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-neutral-800 dark:text-content">添加到歌单</span>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="text-[12px] font-medium text-[#7c3aed] active:opacity-60 dark:text-[#c7b5ff]"
            >
              {creating ? '取消新建' : '+ 新建歌单'}
            </button>
          </div>

          {creating && (
            <div className="mb-2.5 flex items-center gap-2">
              <input
                autoFocus
                value={newName}
                maxLength={20}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="输入新歌单名称"
                className="h-9 min-w-0 flex-1 rounded-xl border border-black/10 bg-black/[0.02] px-3 text-[13px] outline-none focus:border-[#8b6bff] dark:border-line dark:bg-white/5"
              />
              <button
                type="button"
                disabled={!newName.trim()}
                onClick={handleCreateAndAdd}
                className="h-9 shrink-0 rounded-xl bg-gradient-to-r from-[#8b6bff] to-[#ff6ba8] px-3.5 text-[12px] font-medium text-white disabled:opacity-45"
              >
                创建并加入
              </button>
            </div>
          )}

          {playlists.length === 0 ? (
            <p className="rounded-xl border border-dashed border-black/10 py-4 text-center text-[12px] text-neutral-400 dark:border-line">
              还没有自建歌单，点右上角「+ 新建歌单」即可添加
            </p>
          ) : (
            <div className="max-h-48 space-y-1 overflow-y-auto no-scrollbar">
              {playlists.map((p) => {
                const already = p.tracks.some((t) => trackKey(t) === trackKey(track));
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleAddToPlaylist(p.id, p.name)}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-black/[0.03] active:bg-black/5 dark:hover:bg-white/5"
                  >
                    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                      {p.tracks[0]?.cover ? (
                        <SmartImage url={p.tracks[0].cover} mode="direct" alt={p.name} className="h-full w-full object-cover" />
                      ) : (
                        <CoverArt
                          seed={p.tracks[0] ? p.tracks[0].album || p.tracks[0].name : p.id}
                          motif={p.tracks[0] ? undefined : p.motif}
                          className="h-full w-full"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-neutral-900 dark:text-content">
                        {p.name}
                      </span>
                      <span className="block truncate text-[11px] text-neutral-400">{p.tracks.length} 首</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-neutral-400">
                      {already ? '已加入' : '加入'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
