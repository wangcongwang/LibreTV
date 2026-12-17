'use client';

import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { SourceManagerContent } from '@/components/source-manager';

export default function SourcesPage() {
  const router = useRouter();

  return (
    <div className="relative min-h-screen flex flex-col bg-transparent text-content dark:bg-none dark:bg-[#0b101a]">
      <Header desktopOnly showSearch={false} showFilter={false} hideBottomNav transparentHome />

      <header className="sticky top-0 z-30 bg-white/70 backdrop-blur-xl dark:bg-[#0b101a]/80 px-4 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] sm:top-14 sm:pt-5">
        <div className="mx-auto w-full max-w-3xl">
          <div className="grid grid-cols-[40px_1fr_40px] items-center">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label="返回"
              className="-ml-1.5 flex h-8 w-8 items-center justify-center rounded-full text-neutral-800 active:scale-95 dark:text-white"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h1 className="text-left text-[22px] font-bold tracking-tight text-neutral-900 dark:text-content">数据源管理</h1>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-3xl mx-auto px-4 pt-2 pb-12">
        <SourceManagerContent android />
      </main>
    </div>
  );
}
