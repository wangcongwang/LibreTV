import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { checkLiveUrlAllowed, checkUpstreamAllowed, isValidProxyUrl } from '@/lib/ssrf';
import { fetchUpstream } from '@/lib/fetch-utils';
import { describeParseStats, extractTvBoxRepoEntries, isTvboxPayload, parseSubscriptionJson, parseSubscriptionPayload, withSkipped } from '@/lib/tvbox-parser';
import type { SourceListPayload, SubscriptionSkipReason } from '@/lib/types';

export const runtime = 'nodejs';

/**
 * 拉取远程数据源订阅，自动识别两种格式：
 * 1. LibreTV-SourceList JSON：{ name?, sources: [点播源], liveSources: [直播源] }（也接受裸数组与老格式）；
 * 2. TVBOX 配置 JSON：{ sites: [站点], lives: [直播源] }，仅导入直连类条目
 *    （type=1 的 Apple CMS 接口与 M3U 直播），Spider / XML 等跳过并计入统计。
 *
 * 点播源与直播源的地址放行策略不同（点播一律拒绝内网，直播可用 LIVE_ALLOW_PRIVATE 放行），
 * 因此两类分别校验，不能共用一把尺子；被校验拦下的条目同样计入统计，便于前端说明导入结果。
 */

/** 并发受限地执行异步任务，避免多仓 15 个子配置一次全部打出 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

/** 合并 TVBox 多仓下各子配置的解析结果：按 URL 去重、上限裁剪，统计累加 */
function mergeTvboxRepoPayloads(payloads: SourceListPayload[], name?: string): SourceListPayload {
  const sources: SourceListPayload['sources'] = [];
  const liveSources: SourceListPayload['liveSources'] = [];
  const seenVod = new Set<string>();
  const seenLive = new Set<string>();
  const stats: NonNullable<SourceListPayload['stats']> = {
    format: 'tvbox',
    skipped: 0,
    skippedByReason: {},
    truncated: 0,
  };
  const samples: string[] = [];
  for (const payload of payloads) {
    for (const s of payload.sources) {
      if (seenVod.has(s.url)) continue;
      if (sources.length >= 100) {
        stats.truncated += 1;
        continue;
      }
      seenVod.add(s.url);
      sources.push(s);
    }
    for (const s of payload.liveSources) {
      if (seenLive.has(s.url)) continue;
      if (liveSources.length >= 50) {
        stats.truncated += 1;
        continue;
      }
      seenLive.add(s.url);
      liveSources.push(s);
    }
    if (payload.stats) {
      stats.skipped += payload.stats.skipped;
      stats.truncated += payload.stats.truncated;
      for (const [reason, count] of Object.entries(payload.stats.skippedByReason)) {
        const key = reason as SubscriptionSkipReason;
        stats.skippedByReason[key] = (stats.skippedByReason[key] ?? 0) + (count ?? 0);
      }
      if (payload.stats.skippedSamples) samples.push(...payload.stats.skippedSamples);
    }
  }
  if (samples.length > 0) stats.skippedSamples = samples.slice(0, 3);
  return { name, sources, liveSources, stats };
}

export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const requestUrl = new URL(req.url);
  const target = (requestUrl.searchParams.get('url') || '').trim();
  if (!/^https?:\/\//.test(target)) {
    return NextResponse.json({ error: '无效的订阅地址' }, { status: 400 });
  }

  const verdict = await checkUpstreamAllowed(target);
  if (!verdict.ok) {
    return NextResponse.json({ error: verdict.reason }, { status: 403 });
  }

  try {
    const res = await fetchUpstream(target, { timeoutMs: 8000, headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return NextResponse.json({ error: `订阅地址返回 HTTP ${res.status}` }, { status: 502 });
    }
    // 读文本而非 res.json()：部分配置带注释/尾随逗号，需要宽容解析
    const text = await res.text();

    let parsed: SourceListPayload;
    try {
      const rootJson = parseSubscriptionJson(text);
      const repoEntries = extractTvBoxRepoEntries(rootJson);
      if (repoEntries.length > 0) {
        // TVBox 多仓索引：顶层只有 urls，需逐个拉取单仓配置再解析（与安卓/鸿蒙端一致）
        const rootName =
          rootJson && typeof rootJson === 'object' && !Array.isArray(rootJson) &&
          typeof (rootJson as Record<string, unknown>).name === 'string'
            ? ((rootJson as Record<string, unknown>).name as string).trim() || undefined
            : undefined;
        const repoPayloads = (
          await mapLimit(repoEntries.slice(0, 12), 5, async (repo): Promise<SourceListPayload | null> => {
            const verdict = await checkUpstreamAllowed(repo.url);
            if (!verdict.ok) return null;
            try {
              const res = await fetchUpstream(repo.url, {
                timeoutMs: 6000,
                headers: { Accept: 'application/json' },
              });
              if (!res.ok) return null;
              const txt = await res.text();
              return parseSubscriptionPayload(parseSubscriptionJson(txt));
            } catch {
              return null;
            }
          })
        ).filter((p): p is SourceListPayload => p !== null);
        if (repoPayloads.length === 0) {
          throw new Error('TVBox 多仓中没有可导入的订阅：子配置均无法访问，或只包含 Spider 站点');
        }
        parsed = mergeTvboxRepoPayloads(repoPayloads, rootName);
      } else {
        parsed = parseSubscriptionPayload(rootJson);
      }
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '订阅内容格式不正确' },
        { status: 400 }
      );
    }

    // 点播源：拒绝非公网地址（DNS 层校验在搜索/详情请求时另有兜底）
    const sources = parsed.sources.filter((s) => isValidProxyUrl(s.url));

    // 直播源：按直播策略校验，EPG 地址非法时丢弃该字段而非整条源
    const checkedLive = await Promise.all(
      parsed.liveSources.map(async (s) => {
        if (!(await checkLiveUrlAllowed(s.url)).ok) return null;
        if (s.epg && !(await checkLiveUrlAllowed(s.epg)).ok) return { ...s, epg: undefined };
        return s;
      })
    );
    const liveSources = checkedLive.filter((s): s is NonNullable<typeof s> => s !== null);

    // 被服务端校验拦下的条目也计入统计，用户能看清「配置里有 N 条却只导入 M 条」的原因
    const dropped = parsed.sources.length - sources.length + (parsed.liveSources.length - liveSources.length);
    const stats = withSkipped(parsed.stats, 'invalidUrl', dropped);

    if (sources.length === 0 && liveSources.length === 0) {
      const detail = describeParseStats(stats);
      return NextResponse.json(
        { error: detail ? `订阅未导入任何可用源：${detail}` : '订阅内容为空' },
        { status: 400 }
      );
    }

    const payload: SourceListPayload = { name: parsed.name, sources, liveSources, stats };
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '订阅拉取失败' },
      { status: 502 }
    );
  }
}
