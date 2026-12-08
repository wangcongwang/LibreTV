/** LRC 歌词解析：支持 [mm:ss.xx] 多时间标签、翻译行合并 */

export interface LyricLine {
  time: number;
  text: string;
  trans?: string;
}

const TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(raw?: string | null): LyricLine[] {
  if (!raw) return [];
  const lines: LyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const text = rawLine.replace(TAG, '').trim();
    const times: number[] = [];
    TAG.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TAG.exec(rawLine))) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const ms = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0;
      times.push(min * 60 + sec + ms / 1000);
    }
    if (!times.length) continue;
    for (const time of times) lines.push({ time, text });
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** 把翻译歌词按时间就近合并到主歌词，返回新数组（不修改入参） */
export function mergeTranslation(main: LyricLine[], trans: LyricLine[]): LyricLine[] {
  if (!main.length || !trans.length) return main;
  let j = 0;
  return main.map((line) => {
    while (j + 1 < trans.length && Math.abs(trans[j + 1].time - line.time) <= Math.abs(trans[j].time - line.time)) j += 1;
    const near = trans[j];
    const ok = near && Math.abs(near.time - line.time) < 0.6 && near.text && near.text !== line.text;
    return ok ? { ...line, trans: near.text } : line;
  });
}

/** 二分查找当前时间对应的歌词行下标，没有则返回 -1 */
export function findLyricIndex(lines: LyricLine[], time: number): number {
  if (!lines.length) return -1;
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
