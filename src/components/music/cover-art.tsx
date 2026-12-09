'use client';

import { useId, useMemo } from 'react';

/**
 * 曲目/歌单封面。
 *
 * 精选曲库没有真实专辑图，这里按种子字符串生成四种抽象封面（星云 / 雾山 / 城市夜色 / 落日），
 * 同一首歌每次渲染得到同一张图，不会在列表与播放页之间「变脸」。
 */

type Motif = 'nebula' | 'mist' | 'city' | 'sunset';

const PALETTES: Record<Motif, { from: string; to: string; a: string; b: string; fg: string }> = {
  nebula: { from: '#150d2b', to: '#2a1038', a: '#7c5cff', b: '#ff5fa2', fg: '#cbb8ff' },
  mist: { from: '#dbe7ee', to: '#93aec1', a: '#ffffff', b: '#5f8199', fg: '#37505f' },
  city: { from: '#101a2e', to: '#243a58', a: '#ffbe6b', b: '#5f9bff', fg: '#cfe0ff' },
  sunset: { from: '#ffe2cf', to: '#f7a6b8', a: '#ff9a5a', b: '#ff5f8f', fg: '#7a3b52' },
};

const MOTIFS: Motif[] = ['nebula', 'mist', 'city', 'sunset'];

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function coverMotif(seed: string): Motif {
  return MOTIFS[hashSeed([...seed].reverse().join('')) % MOTIFS.length];
}

export function CoverArt({
  seed,
  className = '',
  motif,
}: {
  seed: string;
  className?: string;
  motif?: Motif;
}) {
  const uid = useId().replace(/:/g, '');
  const h = useMemo(() => hashSeed(seed || 'libretv'), [seed]);
  // 用倒序再散列一次，避免长度相近的种子（如几个歌单 id）撞到同一种封面
  const varied = useMemo(() => hashSeed([...(seed || 'libretv')].reverse().join('')), [seed]);
  const kind = motif ?? MOTIFS[varied % MOTIFS.length];
  const p = PALETTES[kind];
  const rot = (h % 60) - 30;

  return (
    <svg className={className} viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={p.from} />
          <stop offset="100%" stopColor={p.to} />
        </linearGradient>
        <radialGradient id={`${uid}-glow`} cx="50%" cy="55%" r="55%">
          <stop offset="0%" stopColor={p.a} stopOpacity="0.95" />
          <stop offset="100%" stopColor={p.a} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-glow2`} cx="30%" cy="30%" r="50%">
          <stop offset="0%" stopColor={p.b} stopOpacity="0.8" />
          <stop offset="100%" stopColor={p.b} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="120" height="120" fill={`url(#${uid}-bg)`} />

      {kind === 'nebula' && (
        <g transform={`rotate(${rot} 60 60)`}>
          <ellipse cx="62" cy="62" rx="52" ry="22" fill="none" stroke={p.a} strokeOpacity="0.9" strokeWidth="1.6" />
          <ellipse cx="62" cy="62" rx="40" ry="14" fill="none" stroke={p.b} strokeOpacity="0.85" strokeWidth="1.2" />
          <ellipse cx="62" cy="62" rx="28" ry="8" fill="none" stroke={p.fg} strokeOpacity="0.6" strokeWidth="0.9" />
          <circle cx="62" cy="62" r="9" fill={`url(#${uid}-glow)`} />
        </g>
      )}

      {kind === 'mist' && (
        <g>
          <rect width="120" height="120" fill={`url(#${uid}-glow2)`} opacity="0.5" />
          <path d="M0 84 L26 58 L44 74 L66 44 L92 76 L120 52 L120 120 L0 120 Z" fill={p.b} opacity="0.45" />
          <path d="M0 96 L30 70 L52 88 L78 62 L104 90 L120 78 L120 120 L0 120 Z" fill={p.from} opacity="0.75" />
          <path d="M0 104 L34 84 L60 98 L88 78 L120 96 L120 120 L0 120 Z" fill={p.b} opacity="0.35" />
        </g>
      )}

      {kind === 'city' && (
        <g>
          <circle cx="38" cy="34" r="26" fill={`url(#${uid}-glow)`} opacity="0.55" />
          <rect x="0" y="74" width="120" height="46" fill="#080e18" opacity="0.65" />
          <g fill={p.a} opacity="0.9">
            <rect x="12" y="80" width="3" height="3" />
            <rect x="24" y="66" width="2.5" height="2.5" />
            <rect x="34" y="86" width="2" height="2" />
            <rect x="48" y="72" width="3" height="3" />
            <rect x="62" y="90" width="2" height="2" />
            <rect x="74" y="78" width="2.5" height="2.5" />
            <rect x="86" y="64" width="2" height="2" />
            <rect x="98" y="84" width="3" height="3" />
          </g>
          <path d="M0 96 C20 78 34 92 52 86 C72 78 86 96 104 88 C112 84 118 86 120 88 L120 120 L0 120 Z" fill={p.b} opacity="0.35" />
        </g>
      )}

      {kind === 'sunset' && (
        <g>
          <circle cx="60" cy="66" r="34" fill={`url(#${uid}-glow)`} />
          <circle cx="60" cy="68" r="20" fill={p.a} opacity="0.85" />
          <rect x="0" y="78" width="120" height="42" fill={p.b} opacity="0.35" />
          <path d="M0 84 H120" stroke={p.fg} strokeOpacity="0.35" strokeWidth="1.5" />
          <path d="M0 92 H120" stroke={p.fg} strokeOpacity="0.22" strokeWidth="1.5" />
        </g>
      )}

      <rect width="120" height="120" fill={`url(#${uid}-glow)`} opacity="0.25" />
    </svg>
  );
}
