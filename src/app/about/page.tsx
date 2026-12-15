'use client';

import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';

export default function AboutPage() {
  const router = useRouter();
  const version = process.env.APP_VERSION || '2.25.166';

  return (
    <div className="min-h-screen bg-transparent text-neutral-900 dark:bg-none dark:bg-[#0b101a] dark:text-content flex flex-col">
      <Header desktopOnly showSearch={false} showFilter={false} hideBottomNav />

      <header className="sticky top-0 z-30 bg-white/70 sm:top-14 px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl dark:bg-[#0b101a]/80 sm:pt-6">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (window.history.length > 1) router.back();
              else router.push('/settings');
            }}
            aria-label="返回"
            className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border border-line bg-surface text-neutral-800 active:scale-95 dark:text-white"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-[20px] font-bold tracking-tight">关于影小集</h1>
        </div>
      </header>

      <main className="flex-1 w-full max-w-xl mx-auto px-6 pt-12 pb-20 flex flex-col items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-[linear-gradient(135deg,#8b6bff_0%,#ff6ba8_100%)] shadow-[0_12px_28px_rgba(139,107,255,0.32)]">
          <svg className="h-8 w-8 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M8 5.5v13l11-6.5-11-6.5Z" />
          </svg>
        </div>

        <h2 className="mt-5 text-[24px] font-bold tracking-tight text-content">影小集</h2>
        <p className="mt-1 text-[13px] font-medium text-muted">v{version}</p>

        <p className="mt-6 text-[13.5px] leading-relaxed text-muted">
          影小集是一个集影视点播、短剧、电视直播与音乐播放于一体的轻量媒体客户端。
          所有播放记录、收藏、歌单与设置均保存在本机，无需注册、无内嵌广告。
        </p>

        <div className="mt-8 w-full rounded-2xl border border-line/80 bg-surface p-4 text-left space-y-2">
          <p className="text-[13px] font-semibold text-content">隐私与免责声明</p>
          <p className="text-[12px] leading-relaxed text-faint">
            本应用不存储、不制作任何音视频内容，仅提供第三方公开接口的聚合检索与播放能力。请尊重版权，所有内容的合法性由对应数据源负责。
          </p>
        </div>
      </main>
    </div>
  );
}
