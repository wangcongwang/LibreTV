import type { LiveSourceConfig, SourceConfig } from './types';
import type { EnvSubscription } from './env-subscriptions';

/**
 * 与安卓端 DirectDefaults.kt 完全对齐的内置点播源、直播源与 TVBox 多仓订阅。
 * 仅在服务端未通过环境变量显式覆盖时作为默认兜底。
 */
export const DIRECT_DEFAULT_SOURCES: SourceConfig[] = [
  { key: 'env_0', name: '暴风资源', url: 'https://bfzyapi.com/api.php/provide/vod' },
  { key: 'env_1', name: '非凡资源', url: 'https://cj.ffzyapi.com/api.php/provide/vod' },
  { key: 'env_4', name: '光速资源', url: 'https://api.guangsuapi.com/api.php/provide/vod' },
  { key: 'env_7', name: '新狼资源', url: 'https://api.xinlangapi.com/xinlangapi.php/provide/vod' },
  { key: 'env_8', name: '电影天堂', url: 'https://caiji.dyttzyapi.com/api.php/provide/vod' },
  { key: 'env_9', name: '360资源', url: 'https://360zy.com/api.php/provide/vod' },
  { key: 'hhduc', name: 'HH影视', url: 'https://m.hhduc.com/api/mw-movie' },
  { key: 'uuuka', name: '即刻短剧', url: 'https://api.uuuka.com', detail: 'https://api.uuuka.com' },
];

export const DIRECT_DEFAULT_LIVE_SOURCES: LiveSourceConfig[] = [
  {
    key: 'envlive_0',
    name: '4K 专区（3 台）',
    url: 'https://gist.githubusercontent.com/yifanwang-yet/c2c9263066c0c5d20f50ce9b31d40e7e/raw/libretv-4k.m3u',
  },
  {
    key: 'envlive_1',
    name: 'zbds IPTV4（333 台）',
    url: 'https://live.zbds.top/tv/iptv4.m3u',
  },
  {
    key: 'envlive_2',
    name: 'iptv-org 中国大陆（523 台）',
    url: 'https://raw.githubusercontent.com/iptv-org/iptv/master/streams/cn.m3u',
  },
  {
    key: 'envlive_3',
    name: 'fanmingming IPv6 直播',
    url: 'https://raw.githubusercontent.com/fanmingming/live/main/tv/m3u/ipv6.m3u',
  },
];

export const DIRECT_DEFAULT_SUBSCRIPTIONS: EnvSubscription[] = [
  {
    url: 'https://gitlab.com/noimank/tvbox/-/raw/main/tvboxmuti.json',
    name: 'TVBox 多仓',
    refreshDays: 3,
  },
  {
    url: 'https://gh-proxy.com/https://raw.githubusercontent.com/noimank/tvbox/main/tvboxmuti.json',
    name: 'TVBox 多仓备用',
    refreshDays: 3,
  },
];
