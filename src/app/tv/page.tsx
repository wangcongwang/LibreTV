'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** 电视端入口：写入 TV 模式标记后跳回首页（之后刷新/跳转都保持 TV 布局） */
export default function TvEntryPage() {
  const router = useRouter();

  useEffect(() => {
    try {
      localStorage.setItem('libretv-tv', '1');
      sessionStorage.setItem('libretv-tv', '1');
    } catch {
      /* 隐私模式忽略 */
    }
    document.documentElement.classList.add('tv-mode');
    router.replace('/');
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0b101a] text-white">
      <div className="text-center">
        <p className="text-xl font-bold">影小集 · 电视版</p>
        <p className="mt-2 text-sm text-white/60">正在进入大屏模式…</p>
      </div>
    </div>
  );
}
