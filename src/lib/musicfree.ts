/**
 * MusicFree 音频插件源配置：与安卓端保持一致。
 * - 默认订阅两个 MusicFree 插件清单；
 * - 隐藏两个重复/失效插件（w电台_1 / 酷我_1）；
 * - 同名插件只保留一个入口，优先已启用，其次优先 Huibq 源（版本较新）；
 * - 新同步到的插件默认全部启用，用户手动关闭的状态按 URL 保留。
 */

export interface MusicFreePluginItem {
  name: string;
  url: string;
  version: string;
  subscriptionUrl: string;
  enabled: boolean;
}

export const DEFAULT_MUSICFREE_SUBSCRIPTIONS: string[] = [
  'https://musicfreepluginshub.2020818.xyz/plugins.json',
  'https://fastly.jsdelivr.net/gh/Huibq/keep-alive/Music_Free/myPlugins.json',
];

export const HIDDEN_AUDIO_PLUGIN_NAMES: string[] = ['w电台_1', '酷我_1'];

export function isHiddenAudioPlugin(name: string): boolean {
  const low = (name || '').trim().toLowerCase();
  return HIDDEN_AUDIO_PLUGIN_NAMES.some((h) => h.toLowerCase() === low);
}

export function normalizeMusicFreeSubscriptions(urls: unknown): string[] {
  if (!Array.isArray(urls)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().replace(/\/+$/, '');
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) continue;
    const low = clean.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(clean);
  }
  return out;
}

/** 与安卓端 MusicFreePluginEngine.syncSubscriptions 一致的合并/去重逻辑 */
export function mergeMusicFreePlugins(
  existing: MusicFreePluginItem[],
  fetched: MusicFreePluginItem[]
): MusicFreePluginItem[] {
  const prevByUrl = new Map<string, MusicFreePluginItem>();
  for (const p of existing || []) {
    const name = (p.name || '').trim();
    const url = (p.url || '').trim();
    if (!name || !url || isHiddenAudioPlugin(name)) continue;
    prevByUrl.set(url, p);
  }
  const byUrl = new Map<string, MusicFreePluginItem>();
  for (const raw of fetched || []) {
    const name = (raw.name || '').trim();
    const url = (raw.url || '').trim();
    if (!name || !url) continue;
    if (!url.startsWith('http://') && !url.startsWith('https://')) continue;
    if (isHiddenAudioPlugin(name)) continue;
    const prev = prevByUrl.get(url);
    const version = (raw.version || '').trim() || '0.0.0';
    byUrl.set(url, {
      name,
      url,
      version,
      subscriptionUrl: raw.subscriptionUrl || prev?.subscriptionUrl || '',
      enabled: prev ? prev.enabled : raw.enabled !== false,
    });
  }
  const list = Array.from(byUrl.values()).sort((a, b) => {
    const ah = a.url.includes('Huibq/keep-alive') ? 1 : 0;
    const bh = b.url.includes('Huibq/keep-alive') ? 1 : 0;
    return bh - ah;
  });
  const seenEnabledNames = new Set<string>();
  return list.map((item) => {
    if (item.enabled && seenEnabledNames.has(item.name)) {
      return { ...item, enabled: false };
    }
    if (item.enabled) seenEnabledNames.add(item.name);
    return item;
  });
}

/** 列表展示口径：同名插件只显示一个，优先已启用，其次优先 Huibq 源 */
export function uniqueAudioPlugins(plugins: MusicFreePluginItem[]): MusicFreePluginItem[] {
  const byName = new Map<string, MusicFreePluginItem>();
  for (const p of plugins || []) {
    const key = (p.name || '').trim();
    if (!key) continue;
    const cur = byName.get(key);
    if (!cur) {
      byName.set(key, p);
      continue;
    }
    if (cur.enabled !== p.enabled) {
      if (p.enabled) byName.set(key, p);
      continue;
    }
    const curH = cur.url.includes('Huibq/keep-alive');
    const pH = p.url.includes('Huibq/keep-alive');
    if (pH && !curH) byName.set(key, p);
  }
  return Array.from(byName.values());
}
