'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { trackKey, type Track } from './types';

/** 我的页面里「我创建的歌单」上限 */
export const MAX_USER_PLAYLISTS = 10;

export type CoverPresetId = 'purple' | 'aurora' | 'sunset' | 'ocean';

export interface UserPlaylist {
  id: string;
  name: string;
  desc?: string;
  createdAt: number;
  /** 新建歌单时为空，后续可往里加歌 */
  tracks: Track[];
  /** 与精选歌单保持同一套封面生成规则 */
  motif: 'nebula' | 'mist' | 'city' | 'sunset';
  coverPreset?: CoverPresetId;
  isPrivate?: boolean;
  tags?: string[];
}

interface UserPlaylistStore {
  playlists: UserPlaylist[];
  create: (
    name: string,
    desc?: string,
    options?: { coverPreset?: CoverPresetId; isPrivate?: boolean; tags?: string[] }
  ) => { ok: boolean; error?: string; id?: string };
  remove: (id: string) => void;
  rename: (id: string, name: string, desc?: string) => { ok: boolean; error?: string };
  addTrack: (playlistId: string, track: Track) => { ok: boolean; error?: string };
  removeTrack: (playlistId: string, track: Track) => void;
}

const MOTIFS: UserPlaylist['motif'][] = ['nebula', 'mist', 'city', 'sunset'];
const PRESET_TO_MOTIF: Record<CoverPresetId, UserPlaylist['motif']> = {
  purple: 'nebula',
  aurora: 'mist',
  sunset: 'sunset',
  ocean: 'city',
};

/**
 * 用户自建歌单：只存本地（localStorage），不涉及账号，
 * 上限 10 个；删除后不可恢复，因此界面上用长按 + 二次确认来触发。
 */
export const useUserPlaylists = create<UserPlaylistStore>()(
  persist(
    (set, get) => ({
      playlists: [],
      create: (name, desc, options) => {
        const value = name.trim();
        if (!value) return { ok: false, error: '歌单名称不能为空' };
        if (value.length > 20) return { ok: false, error: '歌单名称最多 20 个字' };
        const list = get().playlists;
        if (list.length >= MAX_USER_PLAYLISTS) {
          return { ok: false, error: `最多创建 ${MAX_USER_PLAYLISTS} 个歌单` };
        }
        if (list.some((p) => p.name === value)) return { ok: false, error: '已有同名歌单' };
        const id = `mine-${Date.now().toString(36)}`;
        const coverPreset = options?.coverPreset;
        const next: UserPlaylist = {
          id,
          name: value,
          desc: desc?.trim() || '',
          createdAt: Date.now(),
          tracks: [],
          motif: coverPreset ? PRESET_TO_MOTIF[coverPreset] : MOTIFS[list.length % MOTIFS.length],
          coverPreset,
          isPrivate: options?.isPrivate ?? false,
          tags: options?.tags ?? [],
        };
        set({ playlists: [next, ...list] });
        return { ok: true, id };
      },
      remove: (id) => set({ playlists: get().playlists.filter((p) => p.id !== id) }),
      rename: (id, name, desc) => {
        const value = name.trim();
        if (!value) return { ok: false, error: '歌单名称不能为空' };
        if (value.length > 20) return { ok: false, error: '歌单名称最多 20 个字' };
        set({
          playlists: get().playlists.map((p) =>
            p.id === id ? { ...p, name: value, desc: desc?.trim() ?? p.desc } : p
          ),
        });
        return { ok: true };
      },
      addTrack: (playlistId, track) => {
        const list = get().playlists;
        const target = list.find((p) => p.id === playlistId);
        if (!target) return { ok: false, error: '歌单不存在' };
        const key = trackKey(track);
        if (target.tracks.some((t) => trackKey(t) === key)) {
          return { ok: false, error: '歌曲已在该歌单中' };
        }
        set({
          playlists: list.map((p) =>
            p.id === playlistId ? { ...p, tracks: [...p.tracks, track] } : p
          ),
        });
        return { ok: true };
      },
      removeTrack: (playlistId, track) => {
        const key = trackKey(track);
        set({
          playlists: get().playlists.map((p) =>
            p.id === playlistId
              ? { ...p, tracks: p.tracks.filter((t) => trackKey(t) !== key) }
              : p
          ),
        });
      },
    }),
    { name: 'libretv-user-playlists' }
  )
);
