'use client';

import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { SourceManagerContent } from '@/components/source-manager';

export default function SourcesPage() {
  const router = useRouter();

  return (
    <div className="relative min-h-screen flex flex-col bg-transparent text-content dark:bg-none dark:bg-[#0b101a]">
      <Header desktopOnly showSearch={false} showFilter={false} hideBottomNav transparentHome />

      <header className="sticky top-0 z-30 border-b border-line/60 bg-[#EEF2FF]/85 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl dark:bg-[#0b101a]/85 sm:top-14 sm:pt-4">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="返回"
            className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border border-line bg-surface text-content active:scale-95"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold leading-tight tracking-tight text-content">数据源管理</h1>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-3xl mx-auto px-4 pt-2 pb-12">
        <SourceManagerContent android />
      </main>
    </div>
  );
}
