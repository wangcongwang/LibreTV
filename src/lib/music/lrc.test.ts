import { describe, expect, it } from 'vitest';
import { activeLyricIndex, parseLrc } from './lrc';
import { favoriteKey, formatDuration, trackKey } from './types';

describe('parseLrc', () => {
  it('解析多行时间标签并按时间排序', () => {
    const lines = parseLrc('[00:12.50]第一句\n[00:03.00][00:20.00]重复句');
    expect(lines.map((l) => l.text)).toEqual(['重复句', '第一句', '重复句']);
    expect(lines[0].time).toBeCloseTo(3);
    expect(lines[1].time).toBeCloseTo(12.5);
    expect(lines[2].time).toBeCloseTo(20);
  });

  it('忽略没有时间标签或空文本的行', () => {
    expect(parseLrc('作词 : 某人\n[00:01.00]\n[ar:歌手]')).toEqual([]);
    expect(parseLrc(null)).toEqual([]);
  });

  it('兼容 [mm:ss:xx] 写法', () => {
    const [line] = parseLrc('[01:02:50]副歌');
    expect(line.time).toBeCloseTo(62.5);
  });
});

describe('activeLyricIndex', () => {
  const lines = parseLrc('[00:00.00]a\n[00:10.00]b\n[00:20.00]c');

  it('返回当前时间对应的歌词行', () => {
    expect(activeLyricIndex(lines, -1)).toBe(-1);
    expect(activeLyricIndex(lines, 11)).toBe(1);
    expect(activeLyricIndex(lines, 25)).toBe(2);
  });
});

describe('music track helpers', () => {
  it('trackKey 优先用音源 + ID，没有 ID 时退化为歌名 + 歌手', () => {
    expect(trackKey({ id: '123', source: 'netease', name: '海底', artist: '一支榴莲' })).toBe('netease:123');
    expect(trackKey({ id: '', source: 'netease', name: '海底', artist: '一支榴莲' })).toBe('海底__一支榴莲');
  });

  it('favoriteKey 与音源无关，换源后收藏状态仍然命中', () => {
    expect(favoriteKey({ name: '海底', artist: '一支榴莲' })).toBe(
      favoriteKey({ name: ' 海底 ', artist: '一支榴莲' })
    );
  });

  it('formatDuration 输出 mm:ss，异常值回退 --:--', () => {
    expect(formatDuration(0)).toBe('--:--');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(undefined)).toBe('--:--');
  });
});
