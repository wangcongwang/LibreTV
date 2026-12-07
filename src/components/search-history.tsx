'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { addSearchHistory, clearSearchHistory, db, removeSearchHistory, restoreSearchHistory } from '@/lib/db';
import { api } from '@/lib/client-api';
import { cn } from '@/lib/utils';
import { useToast } from './toast';
import { Icon } from './icon';

/** 下拉最多展示条数，与 db 层 MAX_SEARCH_HISTORY 保持一致 */
const HISTORY_LIMIT = 10;

export interface SuggestItem {
  title: string;
  year?: string;
  type?: string;
}

/**
 * 「搜索联想 + 最近搜索」下拉交互逻辑：
 * - 输入关键词时防抖拉取实时影视联想词；
 * - 聚焦或清空时展示最近搜索记录，并自动去重。
 */
export function useSearchHistory(input: string) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  /** 键盘高亮项下标，-1 表示未选中 */
  const [activeIndex, setActiveIndex] = useState(-1);
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const history = useQuery({
    queryKey: ['searchHistory'],
    queryFn: () => db.searchHistory.orderBy('timestamp').reverse().limit(HISTORY_LIMIT).toArray(),
  });

  useEffect(() => {
    const kw = input.trim();
    if (!open || !kw) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .suggest(kw, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setSuggestions(res.suggestions ?? []);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setSuggestions([]);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [input, open]);

  const matches = useMemo(() => {
    const all = history.data ?? [];
    const keyword = input.trim().toLowerCase();
    const suggestSet = new Set(suggestions.map((s) => s.title.toLowerCase()));
    const filtered = keyword ? all.filter((h) => h.text.toLowerCase().includes(keyword)) : all;
    return filtered.filter((h) => !suggestSet.has(h.text.toLowerCase()));
  }, [history.data, input, suggestions]);

  const combinedTitles = useMemo(
    () => [...suggestions.map((s) => s.title), ...matches.map((m) => m.text)],
    [suggestions, matches]
  );

  // 唯一命中历史且与输入完全一致（且无联想词）时不展开
  const hasHistoryOnlyExact =
    suggestions.length === 0 && matches.length === 1 && matches[0].text === input.trim();
  const visible = open && (suggestions.length > 0 || (matches.length > 0 && !hasHistoryOnlyExact));

  // 点按下拉之外的任意位置收起
  useEffect(() => {
    if (!visible) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [visible]);

  const close = () => {
    setOpen(false);
    setActiveIndex(-1);
  };

  /** 记录一次搜索；顺带刷新下拉数据（历史也会在播放页被写入） */
  const record = (text: string) => {
    addSearchHistory(text)
      .then(() => history.refetch())
      .catch(() => {});
  };

  const remove = (text: string) => {
    setActiveIndex(-1);
    removeSearchHistory(text).then(() => history.refetch());
  };

  const clearAll = async () => {
    const snapshot = history.data ?? [];
    if (snapshot.length === 0) return;
    close();
    await clearSearchHistory();
    await history.refetch();
    toast('已清空搜索记录', 'info', {
      action: {
        label: '撤销',
        onClick: () => {
          restoreSearchHistory(snapshot).then(() => history.refetch());
        },
      },
    });
  };

  const onFocus = () => {
    setOpen(true);
    history.refetch();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, onPick: (text: string) => void) => {
    if (e.key === 'Escape') {
      close();
      return;
    }
    if (!visible || combinedTitles.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % combinedTitles.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? combinedTitles.length - 1 : i - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && activeIndex < combinedTitles.length) {
      e.preventDefault();
      onPick(combinedTitles[activeIndex]);
    }
  };

  return {
    visible,
    suggestions,
    matches,
    activeIndex,
    containerRef,
    close,
    record,
    remove,
    clearAll,
    onFocus,
    onKeyDown,
    /** 输入变化时清掉键盘高亮，避免指向已过滤掉的项 */
    resetActive: () => setActiveIndex(-1),
  };
}

/**
 * 搜索联想 + 最近搜索浮层：紧贴输入框下方，与输入框「拼成同一个面板」。
 */
export function SearchHistoryDropdown({
  id,
  suggestions = [],
  matches,
  activeIndex,
  onPick,
  onRemove,
  onClearAll,
}: {
  id: string;
  suggestions?: SuggestItem[];
  matches: { text: string }[];
  activeIndex: number;
  onPick: (text: string) => void;
  onRemove: (text: string) => void;
  onClearAll: () => void;
}) {
  return (
    <div
      className={cn(
        'absolute left-0 right-0 top-full z-40 overflow-hidden text-left',
        'rounded-b-xl border-x border-b border-accent bg-surface-raised shadow-2xl animate-fade-in'
      )}
    >
      <div className="max-h-[min(70vh,420px)] overflow-y-auto scrollbar-thin">
        {suggestions.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 pl-4 pr-3 py-1.5 border-b border-line/70 text-xs text-faint">
              <Icon name="search" className="w-3.5 h-3.5" />
              <span>搜索联想</span>
            </div>
            <ul id={`${id}-suggest`} role="listbox" aria-label="搜索联想" className="py-1">
              {suggestions.map((s, i) => (
                <li
                  key={s.title}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  className={cn('flex items-center hover:bg-hover', i === activeIndex && 'bg-hover')}
                >
                  <button
                    type="button"
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 pl-4 pr-3 py-2 text-left text-sm text-content"
                    onClick={() => onPick(s.title)}
                  >
                    <span className="truncate">{s.title}</span>
                    {(s.year || s.type) && (
                      <span className="shrink-0 text-[11px] text-faint">
                        {[s.year, s.type].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {matches.length > 0 && (
          <div className={cn(suggestions.length > 0 && 'border-t border-line')}>
            <div className="flex items-center justify-between pl-4 pr-2 py-2 border-b border-line">
              <span className="flex items-center gap-1.5 text-xs text-faint">
                <Icon name="clock" className="w-3.5 h-3.5" />
                最近搜索
              </span>
              <button
                type="button"
                className="px-2 py-1 rounded-md text-xs text-faint hover:text-danger hover:bg-hover transition-colors"
                onClick={onClearAll}
              >
                清空
              </button>
            </div>
            <ul id={id} role="listbox" aria-label="最近搜索" className="py-1">
              {matches.map((h, idx) => {
                const combinedIdx = suggestions.length + idx;
                return (
                  <li
                    key={h.text}
                    id={`${id}-${combinedIdx}`}
                    role="option"
                    aria-selected={combinedIdx === activeIndex}
                    className={cn('flex items-center hover:bg-hover', combinedIdx === activeIndex && 'bg-hover')}
                  >
                    <button
                      type="button"
                      className="flex-1 min-w-0 pl-4 pr-2 py-2.5 text-left text-sm text-content truncate"
                      onClick={() => onPick(h.text)}
                    >
                      {h.text}
                    </button>
                    <button
                      type="button"
                      className="shrink-0 p-1.5 mr-2 rounded-md text-faint hover:text-danger hover:bg-chip transition-colors"
                      aria-label={`删除搜索记录 ${h.text}`}
                      onClick={() => onRemove(h.text)}
                    >
                      <Icon name="close" className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
