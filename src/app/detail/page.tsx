'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DetailModal } from '@/components/detail-modal';
import type { SearchResultItem } from '@/lib/types';

function DetailContent() {
  const router = useRouter();
  const sp = useSearchParams();
  const item: SearchResultItem = {
    sourceKey: sp.get('source') || '',
    sourceName: sp.get('sourceName') || '',
    vodId: sp.get('id') || '',
    name: sp.get('title') || '',
    pic: sp.get('pic') || undefined,
    typeName: sp.get('type') || undefined,
    sourceUrl: sp.get('sourceUrl') || undefined,
  };
  if (!item.sourceKey || !item.vodId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-transparent p-6 text-center text-sm text-muted">
        缺少影片信息，请返回重新搜索
      </div>
    );
  }
  return <DetailModal item={item} onClose={() => router.back()} pageMode />;
}

export default function DetailPage() {
  return (
    <Suspense>
      <DetailContent />
    </Suspense>
  );
}
