import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REPO = 'wangcongwang/LibreTV';

function normalizeVer(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
}

function compareSemver(a: string, b: string): number {
  const pa = normalizeVer(a);
  const pb = normalizeVer(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json', 'User-Agent': 'LibreTV-Updater' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface GitHubRelease {
  tag_name?: string;
  html_url?: string;
  body?: string;
  assets?: { name?: string; browser_download_url?: string }[];
}

export async function GET() {
  const currentVersion = process.env.APP_VERSION || '0.0.0';

  const [release, pkgDirect] = await Promise.all([
    fetchJsonWithTimeout<GitHubRelease>(`https://api.github.com/repos/${REPO}/releases/latest`),
    fetchJsonWithTimeout<{ version?: string }>(
      `https://raw.githubusercontent.com/${REPO}/main/package.json`
    ),
  ]);

  let pkgFallback: { version?: string } | null = null;
  if (!pkgDirect?.version && !release?.tag_name) {
    pkgFallback = await fetchJsonWithTimeout<{ version?: string }>(
      `https://ghfast.top/https://raw.githubusercontent.com/${REPO}/main/package.json`,
      5000
    );
  }

  const releaseVer = release?.tag_name?.replace(/^v/i, '') || '';
  const pkgVer = pkgDirect?.version || pkgFallback?.version || '';

  let latestVersion = currentVersion;
  if (releaseVer && compareSemver(releaseVer, latestVersion) > 0) {
    latestVersion = releaseVer;
  }
  if (pkgVer && compareSemver(pkgVer, latestVersion) > 0) {
    latestVersion = pkgVer;
  }

  const assets = release?.assets ?? [];
  // 优先 GitHub Release 资源；没有 Release 时用站点自带的静态 APK（部署时上传到 public/downloads）
  const apkUrl =
    assets.find((a) => a.name?.toLowerCase().includes('phone') && a.name?.endsWith('.apk'))
      ?.browser_download_url ??
    assets.find((a) => a.name?.endsWith('.apk'))?.browser_download_url ??
    '/downloads/yxj-android-phone.apk';
  const macUrl =
    assets.find((a) => a.name?.endsWith('.dmg') || a.name?.endsWith('.zip'))
      ?.browser_download_url ?? null;

  return NextResponse.json({
    currentVersion,
    latestVersion,
    hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
    releaseUrl: release?.html_url || `https://github.com/${REPO}/releases`,
    apkUrl,
    macUrl,
    notes: release?.body ? release.body.slice(0, 300) : '',
  });
}
