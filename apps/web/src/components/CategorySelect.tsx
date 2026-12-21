'use client';

import { useMemo } from 'react';
import type { ClientTag } from './TagPicker';

export type CategoryOption = { id: string; name: string; depth: number; label: string };

/**
 * Flattens the 内容分类 tag branch (root → 内容类型 → 子分类 → …) into indented
 * options for a native select. The root node itself is not selectable.
 */
export function buildCategoryOptions(tags: ClientTag[]): CategoryOption[] {
  const children = new Map<string | null, ClientTag[]>();
  for (const tag of tags) {
    const key = tag.parentId ?? null;
    const list = children.get(key) ?? [];
    list.push(tag);
    children.set(key, list);
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  }
  const options: CategoryOption[] = [];
  const walk = (parentId: string, depth: number, guard: Set<string>) => {
    if (guard.has(parentId)) return;
    const nextGuard = new Set(guard);
    nextGuard.add(parentId);
    for (const node of children.get(parentId) ?? []) {
      options.push({ id: node.id, name: node.name, depth, label: `${'　'.repeat(depth)}${node.name}` });
      walk(node.id, depth + 1, nextGuard);
    }
  };
  for (const root of tags.filter((t) => !t.parentId)) {
    walk(root.id, 0, new Set());
  }
  return options;
}

export function CategorySelect({
  tags,
  value,
  onChange,
  disabled,
  emptyLabel = '未分类',
  id,
}: {
  tags: ClientTag[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  emptyLabel?: string;
  id?: string;
}) {
  const options = useMemo(() => buildCategoryOptions(tags), [tags]);
  return (
    <select
      id={id}
      className="select input-sm"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      style={{ width: '100%' }}
    >
      <option value="">{emptyLabel}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
