'use client';

import { api } from './client-api';
import { mergeMusicFreePlugins, type MusicFreePluginItem } from './musicfree';
import { useAppStore } from './store';

/** 返回值为本次合并后的插件总数 */
export async function syncMusicFreeSubscriptions(force = false): Promise<number> {
  const state = useAppStore.getState();
  const subs = state.musicFreeSubscriptions;
  if (subs.length === 0) return state.musicFreePlugins.length;
  const now = Date.now();
  if (!force && state.musicFreeLastSyncAt && sameLocalDay(state.musicFreeLastSyncAt, now)) {
    return state.musicFreePlugins.length;
  }
  if (syncing) return useAppStore.getState().musicFreePlugins.length;
  syncing = true;
  try {
    const results = await Promise.all(
      subs.map(async (sub) => {
        try {
          const res = await api.fetchMusicFreePlugins(sub);
          return (res.plugins || []).map((p) => ({
            name: p.name,
            url: p.url,
            version: p.version || '0.0.0',
            subscriptionUrl: sub,
            enabled: true,
          }));
        } catch {
          return [] as MusicFreePluginItem[];
        }
      })
    );
    const fetched = results.flat();
    if (fetched.length === 0) return useAppStore.getState().musicFreePlugins.length;
    const current = useAppStore.getState();
    const merged = mergeMusicFreePlugins(current.musicFreePlugins, fetched);
    current.setMusicFreePlugins(merged);
    current.markMusicFreeSynced(now);
    return merged.length;
  } finally {
    syncing = false;
  }
}

let syncing = false;

function sameLocalDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}
