'use client';

import { useEffect, useState } from 'react';

const TV_SESSION_KEY = 'libretv-tv';

/** 检测当前是否运行在 TV 壳或 ?tv=1 模式下（跨页面跳转通过 sessionStorage 保持） */
export function detectTvMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '1') {
      sessionStorage.setItem(TV_SESSION_KEY, '1');
      return true;
    }
    if (navigator.userAgent.includes('LibreTV-TV')) {
      sessionStorage.setItem(TV_SESSION_KEY, '1');
      return true;
    }
    return sessionStorage.getItem(TV_SESSION_KEY) === '1';
  } catch {
    return navigator.userAgent.includes('LibreTV-TV');
  }
}

export function useTvMode(): boolean {
  const [isTv, setIsTv] = useState(false);

  useEffect(() => {
    const tv = detectTvMode();
    setIsTv(tv);
    document.documentElement.classList.toggle('tv-mode', tv);
  }, []);

  return isTv;
}
