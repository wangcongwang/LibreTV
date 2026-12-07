'use client';

/**
 * Chromecast Web Sender 封装：只在用户点投屏时懒加载 Google Cast SDK。
 * 国内网络可能无法访问 gstatic，此时静默降级，不影响其它投屏方式。
 */

const CAST_SCRIPT_SRC =
  'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
const RECEIVER_ID = 'CC1AD845'; // Google Default Media Receiver

/* eslint-disable @typescript-eslint/no-explicit-any */
type CastWindow = Window & {
  cast?: any;
  chrome?: any;
};

function castWindow(): CastWindow | null {
  return typeof window === 'undefined' ? null : (window as CastWindow);
}

let loader: Promise<boolean> | null = null;

/** 懒加载 Cast SDK；脚本加载失败返回 false */
export function loadChromecast(): Promise<boolean> {
  const w = castWindow();
  if (!w) return Promise.resolve(false);
  if (w.chrome?.cast?.framework) return Promise.resolve(true);
  if (loader) return loader;

  loader = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-libretv-cast]');
    const script = existing ?? document.createElement('script');
    if (!existing) {
      script.src = CAST_SCRIPT_SRC;
      script.async = true;
      script.dataset.libretvCast = '1';
      document.head.appendChild(script);
    }
    const timeout = window.setTimeout(() => resolve(false), 8000);
    const check = () => {
      if (w.chrome?.cast?.framework) {
        window.clearTimeout(timeout);
        resolve(true);
      }
    };
    script.addEventListener('load', check);
    script.addEventListener('error', () => {
      window.clearTimeout(timeout);
      resolve(false);
    });
    // SDK 加载后还会异步初始化 chrome.cast，轮询兜底
    const poll = window.setInterval(() => {
      check();
      if (w.chrome?.cast?.framework) window.clearInterval(poll);
    }, 200);
    window.setTimeout(() => window.clearInterval(poll), 8000);
  });
  return loader;
}

function contentTypeOf(url: string): string {
  if (/\.m3u8(\?|$)/i.test(url)) return 'application/x-mpegURL';
  if (/\.mpd(\?|$)/i.test(url)) return 'application/dash+xml';
  if (/\.mp4(\?|$)/i.test(url)) return 'video/mp4';
  if (/\.webm(\?|$)/i.test(url)) return 'video/webm';
  return 'video/mp4';
}

/** 建立会话并把当前片源投到 Chromecast；从 position 秒开始 */
export async function startChromecast(options: {
  url: string;
  title: string;
  position?: number;
}): Promise<string> {
  if (!(await loadChromecast())) throw new Error('Cast SDK 不可用（当前网络可能无法访问 Google 服务）');
  const w = castWindow();
  const cast = w?.chrome?.cast;
  if (!cast?.framework) throw new Error('Cast SDK 未就绪');

  const context = cast.framework.CastContext.getInstance();
  context.setOptions({
    receiverApplicationId: RECEIVER_ID,
    autoJoinPolicy: cast.AutoJoinPolicy.ORIGIN_SCOPED,
    language: 'zh-CN',
  });

  let session = context.getCurrentSession();
  if (!session) session = await context.requestSession();
  if (!session) throw new Error('未找到 Chromecast 设备');

  const mediaInfo = new cast.media.MediaInfo(options.url, contentTypeOf(options.url));
  const metadata = new cast.media.GenericMediaMetadata();
  metadata.title = options.title || 'LibreTV';
  mediaInfo.metadata = metadata;
  const request = new cast.media.LoadRequest(mediaInfo);
  request.currentTime = Math.max(0, options.position ?? 0);
  await session.loadMedia(request);
  return '已投屏到 Chromecast';
}

export async function stopChromecast(): Promise<void> {
  const w = castWindow();
  if (!w?.chrome?.cast?.framework) return;
  const context = w.chrome.cast.framework.CastContext.getInstance();
  await context.endCurrentSession(true);
}

export function hasAirPlay(video: HTMLVideoElement | null | undefined): boolean {
  return typeof (video as any)?.webkitShowPlaybackTargetPicker === 'function';
}

export function showAirPlayPicker(video: HTMLVideoElement | null | undefined): void {
  if (!hasAirPlay(video)) throw new Error('当前浏览器不支持 AirPlay');
  (video as any).webkitShowPlaybackTargetPicker();
}
/* eslint-enable @typescript-eslint/no-explicit-any */
