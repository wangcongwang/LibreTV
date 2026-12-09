'use client';

import { useCallback, useState } from 'react';
import { useToast } from '@/components/toast';
import { downloadMusicTrack } from '@/lib/music/download';
import { trackKey, type Track } from '@/lib/music/types';

/** 单曲下载的统一入口：自带进行中状态与结果提示，供列表行、歌单、播放页复用 */
export function useTrackDownload() {
  const { toast } = useToast();
  const [pending, setPending] = useState<string[]>([]);

  const isDownloading = useCallback((track: Track) => pending.includes(trackKey(track)), [pending]);

  const download = useCallback(
    async (track: Track) => {
      const key = trackKey(track);
      if (pending.includes(key)) return;
      setPending((prev) => [...prev, key]);
      toast(`开始下载「${track.name}」`, 'info');
      const res = await downloadMusicTrack(track);
      setPending((prev) => prev.filter((item) => item !== key));
      if (res.ok) toast(`「${track.name}」已下载，可在下载管理中查看`, 'success');
      else toast(res.error || '下载失败', 'error');
    },
    [pending, toast]
  );

  return { download, isDownloading };
}
