/**
 * LRC 歌词解析：支持一行多时间标签、[mm:ss.xx] / [mm:ss:xx] 两种格式，
 * 解析后按时间升序，播放页据此高亮当前行。
 */

export interface LyricLine {
  time: number;
  text: string;
}

const TAG_RE = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(raw?: string | null): LyricLine[] {
  if (!raw) return [];
  const lines: LyricLine[] = [];
  for (const row of raw.split(/\r?\n/)) {
    const tags = Array.from(row.matchAll(TAG_RE));
    if (tags.length === 0) continue;
    const text = row.replace(TAG_RE, '').trim();
    if (!text) continue;
    for (const tag of tags) {
      const min = Number(tag[1]);
      const sec = Number(tag[2]);
      const frac = tag[3] ? Number(tag[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0;
      lines.push({ time: min * 60 + sec + frac, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** 当前时间对应的歌词行下标（-1 表示还没到第一句） */
export function activeLyricIndex(lines: LyricLine[], time: number): number {
  if (lines.length === 0) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= time + 0.15) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
