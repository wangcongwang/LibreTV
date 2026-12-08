'use client';

import { useEffect, useState } from 'react';

/**
 * 从封面提取主题色，给播放页刷一层「暖棕」渐变底。
 * 参考图（QQ 音乐播放页）整页底色就是封面主色的低饱和版本；
 * 取不到图时回落到固定的暖棕，避免页面闪白。
 */
export interface PlayerTheme {
  top: string;
  mid: string;
  bottom: string;
  accent: string;
}

export const DEFAULT_THEME: PlayerTheme = {
  top: 'hsl(28 30% 37%)',
  mid: 'hsl(26 28% 28%)',
  bottom: 'hsl(24 26% 19%)',
  accent: 'hsl(30 42% 78%)',
};

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

export function useCoverTheme(src?: string): PlayerTheme {
  const [theme, setTheme] = useState<PlayerTheme>(DEFAULT_THEME);

  useEffect(() => {
    if (!src) {
      setTheme(DEFAULT_THEME);
      return;
    }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!alive) return;
      try {
        const size = 20;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 128) continue;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n += 1;
        }
        if (!n) return;
        const [h, s] = rgbToHsl(r / n, g / n, b / n);
        // 饱和度压到 18%~42%、明度固定三档：主色只决定色相，亮度统一交给设计稿
        const sat = Math.min(42, Math.max(18, s * 100));
        setTheme({
          top: `hsl(${h.toFixed(0)} ${sat.toFixed(0)}% 37%)`,
          mid: `hsl(${h.toFixed(0)} ${(sat * 0.92).toFixed(0)}% 28%)`,
          bottom: `hsl(${h.toFixed(0)} ${(sat * 0.85).toFixed(0)}% 19%)`,
          accent: `hsl(${h.toFixed(0)} ${Math.min(55, sat + 12).toFixed(0)}% 78%)`,
        });
      } catch {
        /* 防盗链 / 画布被污染时保持默认色 */
      }
    };
    img.src = src;
    return () => {
      alive = false;
    };
  }, [src]);

  return theme;
}
