'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

/**
 * 全站统一的状态呈现：加载中 / 空态 / 错误态。
 */

const SPINNER_SIZE = {
  sm: 'w-4 h-4 border-2',
  md: 'w-8 h-8 border-4',
  lg: 'w-9 h-9 border-4',
} as const;

export function Spinner({
  size = 'md',
  tone = 'default',
  className,
}: {
  size?: keyof typeof SPINNER_SIZE;
  /** onDark：播放器错误层等深色背景之上 */
  tone?: 'default' | 'onDark';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-block rounded-full animate-spin shrink-0',
        SPINNER_SIZE[size],
        tone === 'onDark' ? 'border-white/30 border-t-white' : 'border-line border-t-accent',
        className
      )}
      aria-hidden
    />
  );
}

const COLORFUL_SIZE = {
  sm: 'w-5 h-5',
  md: 'w-8 h-8',
  lg: 'w-10 h-10',
} as const;

/** 与 Logo 同款霓虹渐变的彩色加载动画（动态渐变圆环 + 中心播放三角） */
export function ColorfulLoader({
  size = 'md',
  label,
  className,
}: {
  size?: keyof typeof COLORFUL_SIZE;
  label?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  return (
    <div className={cn('inline-flex items-center justify-center gap-2.5', className)} role="status">
      <div className={cn('relative shrink-0', COLORFUL_SIZE[size])}>
        <svg className="w-full h-full animate-spin" viewBox="0 0 50 50" aria-hidden>
          <defs>
            <linearGradient id={`${uid}-ring`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#2ee8b5" />
              <stop offset="28%" stopColor="#33a8ff" />
              <stop offset="56%" stopColor="#8b60ff" />
              <stop offset="80%" stopColor="#f04a85" />
              <stop offset="100%" stopColor="#ff9952" />
            </linearGradient>
          </defs>
          <circle
            cx="25"
            cy="25"
            r="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            className="text-line/40"
          />
          <circle
            cx="25"
            cy="25"
            r="20"
            fill="none"
            stroke={`url(#${uid}-ring)`}
            strokeWidth="4.5"
            strokeLinecap="round"
            className="animate-logo-dash"
          />
        </svg>
        <svg className="absolute inset-0 m-auto w-[42%] h-[42%]" viewBox="0 0 24 24" aria-hidden>
          <defs>
            <linearGradient id={`${uid}-play`} x1="0%" y1="15%" x2="100%" y2="85%">
              <stop offset="0%" stopColor="#32e4ff" />
              <stop offset="50%" stopColor="#8b60ff" />
              <stop offset="100%" stopColor="#ff9952" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${uid}-play)`}
            d="M8 5.6c0-.9 1-1.4 1.8-.9l9.8 6.4c.7.4.7 1.4 0 1.8l-9.8 6.4c-.8.5-1.8 0-1.8-.9V5.6z"
          />
        </svg>
      </div>
      {label && <span className="text-xs sm:text-sm text-muted">{label}</span>}
    </div>
  );
}

/** 加载中：Logo 同款彩色加载动画 + 可选文案 */
export function LoadingState({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 py-10', className)}>
      <ColorfulLoader size="md" />
      {label && <p className="text-sm text-muted">{label}</p>}
    </div>
  );
}

export function EmptyState({
  icon = 'link',
  title,
  description,
  action,
  /** boxed：虚线框引导（列表为空）；plain：单行文字（筛选无结果等） */
  variant = 'boxed',
  className,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  action?: ReactNode;
  variant?: 'boxed' | 'plain';
  className?: string;
}) {
  if (variant === 'plain') {
    return <p className={cn('text-center text-xs text-faint py-6', className)}>{title}</p>;
  }
  return (
    <div className={cn('border border-dashed border-line rounded-lg p-6 text-center', className)}>
      <Icon name={icon} className="w-6 h-6 mx-auto text-faint mb-2" />
      <p className="text-sm text-muted">{title}</p>
      {description && <p className="text-xs text-faint mt-1 leading-relaxed">{description}</p>}
      {action && <div className="mt-3 flex items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  retryLabel = '重试',
  tone = 'default',
  className,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  tone?: 'default' | 'onDark';
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 py-8 text-center', className)}>
      <Icon name="alert" className={cn('w-6 h-6', tone === 'onDark' ? 'text-white/80' : 'text-danger')} />
      <p className={cn('text-sm break-words max-w-md', tone === 'onDark' ? 'text-white/80' : 'text-muted')}>
        {message}
      </p>
      {onRetry && (
        <button
          className={cn('btn-ghost btn-sm', tone === 'onDark' && '!bg-white/10 !text-white !border-white/20')}
          onClick={onRetry}
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}
