'use client';

import { useEffect, useState } from 'react';

const TV_STORAGE_KEY = 'libretv-tv';

/**
 * TV 专用包：构建时注入 NEXT_PUBLIC_TV_BUILD=1，整站恒定 TV 模式（无需 ?tv=1）。
 * 用字面量读取，Next 才会在客户端做编译期内联。
 */
export const TV_BUILD_FORCED = process.env.NEXT_PUBLIC_TV_BUILD === '1';

/** 常见电视浏览器 UA 关键字，命中即默认进入 TV 模式 */
const TV_UA_RE = /LibreTV-TV|Smart-?TV|SMART-TV|Tizen|Web0S|WebOS|Android ?TV|BRAVIA|HbbTV|GoogleTV|AFT[A-Z]|MiTV/i;

/** 检测当前是否运行在 TV 壳、电视浏览器或 ?tv=1 模式下（跨页面跳转持久保存） */
export function detectTvMode(): boolean {
  if (TV_BUILD_FORCED) return true;
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '0') {
      localStorage.removeItem(TV_STORAGE_KEY);
      sessionStorage.removeItem(TV_STORAGE_KEY);
      return false;
    }
    if (params.get('tv') === '1') {
      localStorage.setItem(TV_STORAGE_KEY, '1');
      sessionStorage.setItem(TV_STORAGE_KEY, '1');
      return true;
    }
    if (TV_UA_RE.test(navigator.userAgent)) {
      localStorage.setItem(TV_STORAGE_KEY, '1');
      return true;
    }
    return localStorage.getItem(TV_STORAGE_KEY) === '1' || sessionStorage.getItem(TV_STORAGE_KEY) === '1';
  } catch {
    return TV_UA_RE.test(navigator.userAgent);
  }
}

export function useTvMode(): boolean {
  // TV 专用包首屏即 TV 模式，避免服务端/客户端首帧不一致产生闪烁
  const [isTv, setIsTv] = useState(TV_BUILD_FORCED);

  useEffect(() => {
    const tv = detectTvMode();
    setIsTv(tv);
    document.documentElement.classList.toggle('tv-mode', tv);
  }, []);

  return isTv;
}
