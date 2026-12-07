import type { SearchResultItem } from './types';

export type FilterCategory = '' | 'movie' | 'tv' | 'short' | 'anime' | 'variety';
export type FilterSort = 'T' | 'R' | 'S';

export interface HomeFilters {
  category: FilterCategory;
  genre: string;
  year: string;
  country: string;
  sort: FilterSort;
}

export const DEFAULT_HOME_FILTERS: HomeFilters = {
  category: '',
  genre: '',
  year: '',
  country: '',
  sort: 'T',
};

export const CATEGORY_OPTIONS: { value: FilterCategory; label: string }[] = [
  { value: '', label: '全部' },
  { value: 'movie', label: '电影' },
  { value: 'tv', label: '剧集' },
  { value: 'short', label: '短剧' },
  { value: 'anime', label: '动漫' },
  { value: 'variety', label: '综艺' },
];

export const YEAR_OPTIONS: { value: string; label: string; range?: string }[] = [
  { value: '', label: '全部' },
  { value: '2026', label: '2026', range: '2026,2026' },
  { value: '2025', label: '2025', range: '2025,2025' },
  { value: '2024', label: '2024', range: '2024,2024' },
  { value: '2023', label: '2023', range: '2023,2023' },
  { value: '2020-2022', label: '2020-2022', range: '2020,2022' },
  { value: '2010-2019', label: '2010年代', range: '2010,2019' },
  { value: '2000-2009', label: '2000年代', range: '2000,2009' },
  { value: 'earlier', label: '更早', range: '1900,1999' },
];

export const COUNTRY_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '全部' },
  { value: '中国大陆', label: '中国大陆' },
  { value: '中国香港', label: '中国香港' },
  { value: '中国台湾', label: '中国台湾' },
  { value: '美国', label: '美国' },
  { value: '日本', label: '日本' },
  { value: '韩国', label: '韩国' },
  { value: '英国', label: '英国' },
  { value: '泰国', label: '泰国' },
];

export const GENRE_OPTIONS: string[] = [
  '',
  '动作',
  '喜剧',
  '爱情',
  '科幻',
  '悬疑',
  '犯罪',
  '惊悚',
  '恐怖',
  '纪录片',
  '古装',
];

export const SORT_OPTIONS: { value: FilterSort; label: string }[] = [
  { value: 'T', label: '综合推荐' },
  { value: 'R', label: '最新上映' },
  { value: 'S', label: '评分最高' },
];

export function countActiveFilters(f: HomeFilters): number {
  let n = 0;
  if (f.category) n++;
  if (f.genre) n++;
  if (f.year) n++;
  if (f.country) n++;
  if (f.sort !== 'T') n++;
  return n;
}

export function yearOptionToRange(year: string): string {
  return YEAR_OPTIONS.find((y) => y.value === year)?.range || '';
}

const COUNTRY_PATTERNS: Record<string, RegExp> = {
  中国大陆: /大陆|内地|中国|国产/i,
  中国香港: /香港|港剧|粤语/i,
  中国台湾: /台湾|台剧/i,
  美国: /美国|欧美|美剧/i,
  日本: /日本|日剧|日漫/i,
  韩国: /韩国|韩剧/i,
  英国: /英国|英剧/i,
  泰国: /泰国|泰剧/i,
};

const CATEGORY_PATTERNS: Record<Exclude<FilterCategory, ''>, RegExp> = {
  movie: /电影|片$/i,
  tv: /剧|连续剧/i,
  short: /短剧|微短剧|爽剧/i,
  anime: /动漫|动画|番剧|里番/i,
  variety: /综艺|真人秀|脱口秀|选秀|访谈/i,
};

/** 搜索结果页按筛选条件过滤条目 */
export function matchesSearchFilters(item: SearchResultItem, filters: HomeFilters): boolean {
  if (filters.year) {
    const y = parseInt((item.year || '').slice(0, 4), 10);
    if (!Number.isFinite(y)) return false;
    if (filters.year === 'earlier') {
      if (y > 1999) return false;
    } else if (filters.year.includes('-')) {
      const [min, max] = filters.year.split('-').map((v) => parseInt(v, 10));
      if (y < min || y > max) return false;
    } else {
      if (y !== parseInt(filters.year, 10)) return false;
    }
  }

  if (filters.country) {
    const text = `${item.area || ''} ${item.typeName || ''}`;
    const re = COUNTRY_PATTERNS[filters.country];
    if (re ? !re.test(text) : !text.includes(filters.country)) return false;
  }

  if (filters.category) {
    const typeText = item.typeName || '';
    if (!CATEGORY_PATTERNS[filters.category].test(typeText)) return false;
  }

  if (filters.genre) {
    const typeText = item.typeName || '';
    if (!typeText.includes(filters.genre)) return false;
  }

  return true;
}
