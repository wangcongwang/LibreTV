import type { Playlist, Track } from './types';

/**
 * 精选曲库（离线兜底）。
 *
 * 在线音源（GD 音乐台 / iTunes 试听）不可用时，听歌页依然要有一份可浏览、可点开的曲库：
 * 这里只存歌名/歌手/专辑/时长，播放时按名称现搜取流，音源恢复后自动变回真实音频。
 */

const track = (name: string, artist: string, album: string, duration: number): Track => ({
  id: '',
  name,
  artist,
  album,
  duration,
  source: 'netease',
});

export const TRACKS: Track[] = [
  track('起风了', '买辣椒也用券', '起风了', 281),
  track('海阔天空', 'Beyond', '乐与怒', 325),
  track('晴天', '周杰伦', '叶惠美', 269),
  track('后来', '刘若英', '我等你', 341),
  track('夜空中最亮的星', '逃跑计划', '世界', 252),
  track('平凡之路', '朴树', '猎户星座', 300),
  track('成都', '赵雷', '无法长大', 328),
  track('光年之外', 'G.E.M. 邓紫棋', '光年之外', 235),
  track('红豆', '王菲', '唱游', 276),
  track('晚安', '颜人中', '晚安', 222),
  track('富士山下', '陈奕迅', "What's Going On...?", 259),
  track('突然好想你', '五月天', '后青春期的诗', 356),
  track('稻香', '周杰伦', '魔杰座', 223),
  track('演员', '薛之谦', '绅士', 261),
  track('消愁', '毛不易', '平凡的一天', 286),
  track('慢慢喜欢你', '莫文蔚', '我们在中场相遇', 242),
  track('匆匆那年', '王菲', '匆匆那年', 235),
  track('画心', '张靓颖', '画心', 272),
  track('好久不见', '陈奕迅', '认了吧', 250),
  track('一生所爱', '卢冠廷', '齐天周大圣之西游双记', 305),
  track('海底', '一支榴莲', '海底', 255),
  track('云烟成雨', '房东的猫', '云烟成雨', 262),
  track('漠河舞厅', '柳爽', '漠河舞厅', 311),
  track('孤勇者', '陈奕迅', '孤勇者', 256),
  track('如果当时', '许嵩', '自定义', 264),
  track('雨爱', '杨丞琳', 'Rainie & Love', 258),
];

const pick = (...names: string[]): Track[] =>
  names
    .map((name) => TRACKS.find((t) => t.name === name))
    .filter((t): t is Track => Boolean(t));

export const PLAYLISTS: Playlist[] = [
  {
    id: 'midnight-loop',
    motif: 'nebula',
    name: '深夜循环',
    desc: '深夜专属的温柔氛围音与慢拍旋律，陪伴每一个失眠夜。',
    plays: '12.4万',
    owner: '影小集音乐',
    tags: ['夜晚', '治愈', '慢歌'],
    tracks: pick('海底', '晚安', '红豆', '后来', '消愁', '漠河舞厅', '云烟成雨', '一生所爱'),
  },
  {
    id: 'ambient-lab',
    motif: 'mist',
    name: '氛围实验室',
    desc: '空旷混响与轻盈律动，写稿、阅读、放空时最合适的背景。',
    plays: '2.8万',
    owner: '影小集音乐',
    tags: ['氛围', '专注', '纯享'],
    tracks: pick('云烟成雨', '雨爱', '慢慢喜欢你', '如果当时', '漠河舞厅', '画心'),
  },
  {
    id: 'ost-collection',
    motif: 'city',
    name: '收藏的影视原声',
    desc: '那些让你在片尾字幕亮起时舍不得退出播放器的旋律。',
    plays: '5.6万',
    owner: '影小集音乐',
    tags: ['影视原声', '回忆'],
    tracks: pick('一生所爱', '画心', '匆匆那年', '孤勇者', '光年之外', '雨爱'),
  },
  {
    id: 'commute-charge',
    motif: 'sunset',
    name: '通勤充电',
    desc: '地铁与早高峰的节奏补给，从第一站就有精神。',
    plays: '8.1万',
    owner: '影小集音乐',
    tags: ['通勤', '元气'],
    tracks: pick('海阔天空', '夜空中最亮的星', '平凡之路', '孤勇者', '稻香', '突然好想你'),
  },
  {
    id: 'mandarin-picks',
    motif: 'nebula',
    name: '华语精选',
    desc: '华语流行里最耐听的那一档，循环十遍也不会腻。',
    plays: '9.7万',
    owner: '影小集音乐',
    tags: ['华语', '流行'],
    tracks: pick('起风了', '晴天', '富士山下', '演员', '慢慢喜欢你', '稻香', '后来'),
  },
  {
    id: 'indie-folk',
    motif: 'mist',
    name: '独立民谣',
    desc: '木吉他与故事感，适合一个人走很长的路。',
    plays: '3.2万',
    owner: '影小集音乐',
    tags: ['民谣', '独立'],
    tracks: pick('成都', '平凡之路', '漠河舞厅', '云烟成雨', '消愁'),
  },
];

export const HOME_TILES: {
  id: string;
  name: string;
  hint: string;
  playlistId: string;
  motif: 'nebula' | 'mist' | 'city' | 'sunset';
}[] = [
  { id: 'new', name: '热门新歌', hint: '本周上新', playlistId: 'commute-charge', motif: 'sunset' },
  { id: 'daily', name: '今日推荐', hint: '为你挑选', playlistId: 'midnight-loop', motif: 'mist' },
  { id: 'mandarin', name: '华语精选', hint: '经典耐听', playlistId: 'mandarin-picks', motif: 'nebula' },
];

export const RANK_BOARDS: { id: string; name: string; hint: string; trackNames: string[] }[] = [
  { id: 'hot', name: '热歌榜', hint: '每日更新', trackNames: ['起风了', '孤勇者', '晴天'] },
  { id: 'new', name: '新歌榜', hint: '本周上新', trackNames: ['漠河舞厅', '云烟成雨', '雨爱'] },
  { id: 'rising', name: '飙升榜', hint: '热度飙升', trackNames: ['海底', '晚安', '如果当时'] },
];

export const MUSIC_CATEGORIES: { id: string; name: string; playlistIds: string[] }[] = [
  { id: 'night', name: '深夜', playlistIds: ['midnight-loop', 'ambient-lab'] },
  { id: 'commute', name: '通勤', playlistIds: ['commute-charge'] },
  { id: 'ost', name: '影视原声', playlistIds: ['ost-collection'] },
  { id: 'mandarin', name: '华语', playlistIds: ['mandarin-picks'] },
  { id: 'folk', name: '民谣', playlistIds: ['indie-folk'] },
];

/** 全部艺人（按曲库出现顺序去重） */
export const ARTISTS: { name: string; tracks: Track[] }[] = (() => {
  const map = new Map<string, Track[]>();
  for (const t of TRACKS) {
    const list = map.get(t.artist);
    if (list) list.push(t);
    else map.set(t.artist, [t]);
  }
  return Array.from(map, ([name, tracks]) => ({ name, tracks }));
})();

export function playlistById(id: string): Playlist | undefined {
  return PLAYLISTS.find((p) => p.id === id);
}

/** 首页「音乐特辑」播放的推荐池 */
export const RECOMMEND_POOL: Track[] = PLAYLISTS[0].tracks.concat(PLAYLISTS[1].tracks).filter(
  (t, i, arr) => arr.findIndex((x) => x.name === t.name) === i
);
