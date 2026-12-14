/**
 * 集数 / 期号文案，与安卓端同一套规则（ui/components/ContentTypeBadge.kt）。
 *
 * - 综艺用「期」，其余用「集」；
 * - 综艺期号优先取片源里的更新日期：`20261212第4期` / `20261212熟人局`
 *   → `第20261212期` / `第20261212期·熟人局`；
 * - 格子、列表这类窄位置用 compactEpisodeLabel 去掉「第 / 期」：
 *   → `20261212` / `20261212·熟人局`。
 */

export type EpisodeUnit = '集' | '期';

/** 片源类型/标题里出现这些词，按综艺处理 */
const VARIETY_HINTS = [
  '综艺',
  '脱口秀',
  '喜剧大赛',
  '喜人',
  '真人秀',
  '访谈',
  '晚会',
  '巡演',
  '相声',
  '舞台',
];

export function resolveEpisodeUnit(typeName?: string | null, title?: string | null): EpisodeUnit {
  const text = `${typeName ?? ''} ${title ?? ''}`;
  return VARIETY_HINTS.some((hint) => text.includes(hint)) ? '期' : '集';
}

/** 从片源集名里取出期号：优先 8 位更新日期，其次「第12期」里的序号 */
export function varietyIssueOf(name?: string | null): string | null {
  if (!name) return null;
  const date = /(20\d{2})\s*[-./年]?\s*(\d{1,2})\s*[-./月]?\s*(\d{1,2})/.exec(name);
  if (date) {
    const [, y, m, d] = date;
    return `${y}${m.padStart(2, '0')}${d.padStart(2, '0')}`;
  }
  const issue = /第?\s*0*(\d{1,4})\s*期/.exec(name);
  return issue?.[1] ?? null;
}

/** 综艺期号：`第20261212期`，同一天多期带上后缀 `·特别加更` */
export function varietyLabelOf(name: string | undefined | null, index: number): string {
  const raw = (name ?? '').trim();
  if (!raw) return `第${index + 1}期`;
  const date = /(20\d{2})\s*[-./年]?\s*(\d{1,2})\s*[-./月]?\s*(\d{1,2})/.exec(raw);
  if (date) {
    const issue = `${date[1]}${date[2].padStart(2, '0')}${date[3].padStart(2, '0')}`;
    let tail = raw.slice(date.index + date[0].length).trim();
    tail = tail.replace(/^第?\s*0*\d{1,4}\s*期/, '').trim();
    tail = tail.replace(/^[·\-_| ]+/, '');
    return tail ? `第${issue}期·${tail}` : `第${issue}期`;
  }
  const issue = /第?\s*0*(\d{1,4})\s*期/.exec(raw)?.[1];
  return issue ? `第${issue}期` : `第${index + 1}期`;
}

/** 一集的显示文案：综艺用更新日期当期号，其它按序号 */
export function episodeLabelOf(unit: EpisodeUnit, index: number, name?: string | null): string {
  if (unit === '期') return varietyLabelOf(name, index);
  return `第${index + 1}${unit}`;
}

/** 窄位置用的短期号：太长就砍掉「第 / 期」 */
export function compactEpisodeLabel(label: string): string {
  if (label.length <= 7) return label;
  let out = label.replace(/^第/, '').replace(/期·/, '·');
  if (out.endsWith('期')) out = out.slice(0, -1);
  return out;
}

/** 从下载标题里还原期号（下载标题形如「剧名 第20261212期·加更」） */
export function varietyLabelInTitle(title: string): string | null {
  const hit = /第\s*(\d{6,8})\s*期(?:[·\-]([^\s·\-]+))?/.exec(title);
  if (!hit) return null;
  const [, issue, tail] = hit;
  return tail ? `第${issue}期·${tail}` : `第${issue}期`;
}

/** 去掉标题尾巴上的「第N集 / 第20261212期」，用于把剧集聚成一个文件夹 */
export function seriesTitleOf(title: string): string {
  const stripped = title
    .replace(/\s*[·\-–—]?\s*第\s*0*\d+\s*[集话期]\s*$/, '')
    .replace(/\s*[·\-–—]?\s*第\s*\d{8}\s*期(?:[·\-][^\s·\-]+)?\s*$/, '')
    .trim();
  return stripped || title;
}