'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { buildCategoryOptions } from './CategorySelect';
import type { ClientTag } from './TagPicker';

/**
 * Multi-select dropdown for a classification dimension tree. Any non-root node
 * can be checked, so one article can belong to several categories (for example
 * both 新闻 / AI and 新闻 / 经济/商业).
 */
export function CategoryMultiSelect({
  tags,
  value,
  onChange,
  disabled,
  emptyLabel = '未选择',
  id,
}: {
  tags: ClientTag[];
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  emptyLabel?: string;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const options = useMemo(() => buildCategoryOptions(tags), [tags]);
  const selectedSet = useMemo(() => new Set(value), [value]);
  const selectedLabels = options
    .filter((option) => selectedSet.has(option.id))
    .map((option) => option.name);

  useEffect(() => {
    if (!open) return;
    function handleMouseDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function toggle(tagId: string) {
    if (disabled) return;
    if (selectedSet.has(tagId)) {
      onChange(value.filter((item) => item !== tagId));
    } else {
      onChange([...value, tagId]);
    }
  }

  return (
    <div className="multi-select" ref={containerRef}>
      <button
        id={id}
        type="button"
        className="multi-select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={`multi-select-value${selectedLabels.length ? '' : ' placeholder'}`}>
          {selectedLabels.length ? selectedLabels.join('、') : emptyLabel}
        </span>
        <ChevronDown size={14} />
      </button>
      {open ? (
        <div className="multi-select-panel" role="listbox" aria-multiselectable="true">
          {options.length ? (
            options.map((option) => {
              const checked = selectedSet.has(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={checked}
                  className={`multi-select-option${checked ? ' selected' : ''}`}
                  style={{ paddingLeft: 8 + option.depth * 14 }}
                  onClick={() => toggle(option.id)}
                >
                  <span className="multi-select-check">{checked ? <Check size={12} /> : null}</span>
                  <span>{option.name}</span>
                </button>
              );
            })
          ) : (
            <div className="small muted" style={{ padding: '6px 8px' }}>
              暂无分类标签
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
