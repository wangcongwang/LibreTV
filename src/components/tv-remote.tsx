'use client';

import { useEffect, useRef } from 'react';

/**
 * 电视遥控器空间导航：
 * - 方向键：在当前焦点元素的上下左右方向里，找几何距离最近的可聚焦元素并聚焦（自动滚动到屏幕中间）
 * - 确认键：原生 a/button/input 走浏览器默认行为；带 role=button 的 div 等代发 click
 * - 返回键（Escape / 输入框外的 Backspace）：回退上一页
 * 只在 TV 模式下激活（tv-mode class 由 useTvMode 切换）。
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]',
].join(',');

function isVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') return false;
  if (style.pointerEvents === 'none') return false;
  return true;
}

function collectCandidates(): HTMLElement[] {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const seen = new Set<HTMLElement>();
  const out: HTMLElement[] = [];
  for (const el of nodes) {
    if (seen.has(el)) continue;
    seen.add(el);
    if (isVisible(el)) out.push(el);
  }
  return out;
}

type Dir = 'up' | 'down' | 'left' | 'right';

function pickNext(current: HTMLElement, dir: Dir): HTMLElement | null {
  const cr = current.getBoundingClientRect();
  const cx = cr.left + cr.width / 2;
  const cy = cr.top + cr.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of collectCandidates()) {
    if (cand === current || current.contains(cand)) continue;
    const r = cand.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;

    let primary = 0;
    let secondary = 0;
    if (dir === 'up') {
      primary = -dy;
      secondary = Math.abs(dx);
    } else if (dir === 'down') {
      primary = dy;
      secondary = Math.abs(dx);
    } else if (dir === 'left') {
      primary = -dx;
      secondary = Math.abs(dy);
    } else {
      primary = dx;
      secondary = Math.abs(dy);
    }
    // 必须确实在目标方向（留 4px 容差，避免相邻同行元素互相干扰）
    if (primary <= 4) continue;
    // 主方向距离为主，垂直方向的偏移加权：优先同一列/同一行
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/** 页面刚加载还没有焦点时：优先选视口内第一个可见元素 */
function pickInitial(): HTMLElement | null {
  const cands = collectCandidates();
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  return (
    cands.find((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= vh && r.left >= 0 && r.right <= vw;
    }) ??
    cands[0] ??
    null
  );
}

export function TvRemote({ active }: { active: boolean }) {
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRef.current) return;
      if (!document.documentElement.classList.contains('tv-mode')) return;

      const key = e.key;
      const activeEl = document.activeElement as HTMLElement | null;
      const inField =
        !!activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable);

      // 返回键：输入框外 Backspace 或 Escape 回上一页
      if (key === 'Escape' || (key === 'Backspace' && !inField)) {
        // 有打开的弹层（例如详情弹层）先交给弹层自己处理
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (window.history.length > 1) window.history.back();
        else window.location.href = '/';
        return;
      }

      if (key === 'Enter') {
        if (!activeEl || inField) return;
        const tag = activeEl.tagName;
        if (tag !== 'A' && tag !== 'BUTTON' && tag !== 'SELECT') {
          e.preventDefault();
          activeEl.click();
        }
        return;
      }

      if (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'ArrowLeft' && key !== 'ArrowRight') return;
      // 输入框里左右键留给光标移动；上下键允许离开输入框去选下方的热搜词/结果
      if (inField && (key === 'ArrowLeft' || key === 'ArrowRight')) return;

      e.preventDefault();
      const dir: Dir =
        key === 'ArrowUp' ? 'up' : key === 'ArrowDown' ? 'down' : key === 'ArrowLeft' ? 'left' : 'right';

      const current =
        activeEl && activeEl !== document.body && isVisible(activeEl) ? activeEl : pickInitial();
      if (!current) return;

      const next = pickNext(current, dir);
      if (next) {
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return null;
}