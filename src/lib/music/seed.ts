import type { MusicSource, Track } from './types';

/** 上游音乐接口（GD 音乐台）整站 503 时，页面至少要有一份可点的歌单：
 *  这些条目只存歌名/歌手，播放时按名字现搜取流，接口恢复后自然变成正常曲目。 */
export const SEED_POOL: { name: string; artist: string; album: string }[] = [
  { name: '起风了', artist: '买辣椒也用券', album: '起风了' },
  { name: '海阔天空', artist: 'Beyond', album: '乐与怒' },
  { name: '后来', artist: '刘若英', album: '我等你' },
  { name: '晴天', artist: '周杰伦', album: '叶惠美' },
  { name: '夜空中最亮的星', artist: '逃跑计划', album: '世界' },
  { name: '平凡之路', artist: '朴树', album: '猎户星座' },
  { name: '成都', artist: '赵雷', album: '无法长大' },
  { name: '光年之外', artist: 'G.E.M. 邓紫棋', album: '光年之外' },
  { name: '红豆', artist: '王菲', album: '唱游' },
  { name: '后来遇见他', artist: '胡66', album: '后来遇见他' },
  { name: '晚安', artist: '颜人中', album: '晚安' },
  { name: '没有理想的人不伤心', artist: '新裤子', album: '生命因你而火热' },
];

export function seedTracks(key: string, count = 10, source: MusicSource = 'netease'): Track[] {
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) % 997;
  const start = h % SEED_POOL.length;
  return Array.from({ length: count }, (_, i) => {
    const s = SEED_POOL[(start + i) % SEED_POOL.length];
    return {
      id: '',
      name: s.name,
      artist: s.artist,
      album: s.album,
      picId: '',
      lyricId: '',
      source,
    };
  });
}

/** 分类歌单用：保持旧名字，避免改动过多调用点 */
export function seedList(key: string): Track[] {
  return seedTracks(key, 10);
}
