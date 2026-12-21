'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { toast } from './toast';

export type ClientTag = {
  id: string;
  parentId: string | null;
  rootKey: string | null;
  name: string;
  sortOrder: number;
  usage: number;
  path: string;
};

type Props = {
  open: boolean;
  title?: string;
  subtitle?: string;
  selectedIds: string[];
  single?: boolean;
  /** Hide whole branches from the picker (e.g. 内容分类, which is edited separately). */
  excludeRootKeys?: string[];
  onClose: () => void;
  onSave: (ids: string[]) => Promise<void> | void;
  onChanged?: () => void;
};

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
  });
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || '请求失败');
  return payload;
}

export function TagPicker(props: Props) {
  if (!props.open) return null;
  return <TagPickerDialog {...props} />;
}

function TagPickerDialog({ title, subtitle, selectedIds, single = false, excludeRootKeys, onClose, onSave, onChanged }: Omit<Props, 'open'>) {
  const excludeKey = (excludeRootKeys ?? []).join('|');
  const [nodes, setNodes] = useState<ClientTag[]>([]);
  const [selected, setSelected] = useState<string[]>(selectedIds);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<{ id: string | null; name: string; parentId: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; text: string } | null>(null);

  const loadTags = useCallback(async () => {
    const data = await requestJson<{ tags: ClientTag[] }>('/api/tags');
    const excluded = excludeKey ? excludeKey.split('|') : [];
    const visible = excluded.length
      ? data.tags.filter((t) => !excluded.includes(t.rootKey ?? ''))
      : data.tags;
    setNodes(visible);
    return visible;
  }, [excludeKey]);

  useEffect(() => {
    let cancelled = false;
    // Loading the tag tree is an external sync; state updates happen in callbacks.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadTags()
      .then((data) => {
        if (!cancelled) setNodes(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : '加载标签失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadTags]);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const children = useMemo(() => {
    const map = new Map<string | null, ClientTag[]>();
    for (const node of nodes) {
      const list = map.get(node.parentId) ?? [];
      list.push(node);
      map.set(node.parentId, list);
    }
    return map;
  }, [nodes]);

  const visibleNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter((n) => `${n.name} ${n.path}`.toLowerCase().includes(q));
  }, [nodes, query]);

  const flatRows = useMemo(() => {
    const q = query.trim();
    if (q) {
      return visibleNodes.map((n) => ({ node: n, depth: 0, flat: true }));
    }
    const rows: Array<{ node: ClientTag; depth: number; flat: boolean }> = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const n of children.get(parentId) ?? []) {
        rows.push({ node: n, depth, flat: false });
        walk(n.id, depth + 1);
      }
    };
    walk(null, 0);
    return rows;
  }, [children, visibleNodes, query]);

  function toggle(id: string) {
    if (single) {
      setSelected([id]);
    } else {
      setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }
  }

  function parentOptions(editId: string | null) {
    const excluded = new Set<string>();
    if (editId) {
      const stack = [editId];
      while (stack.length) {
        const cur = stack.pop()!;
        excluded.add(cur);
        for (const child of children.get(cur) ?? []) stack.push(child.id);
      }
    }
    const rows: Array<{ id: string; label: string }> = [{ id: '', label: '无（根标签）' }];
    const walk = (parentId: string | null, depth: number) => {
      for (const n of children.get(parentId) ?? []) {
        if (!excluded.has(n.id)) rows.push({ id: n.id, label: `${'　'.repeat(depth)}${n.name}` });
        walk(n.id, depth + 1);
      }
    };
    walk(null, 0);
    return rows;
  }

  function openEditor(editId: string | null) {
    setPendingDelete(null);
    const target = editId ? byId.get(editId) ?? null : null;
    setEditor({ id: target?.id ?? null, name: target?.name ?? '', parentId: target?.parentId ?? '' });
    setError('');
  }

  async function saveEditor() {
    if (!editor) return;
    try {
      if (!editor.name.trim()) {
        setError('请填写标签名称');
        return;
      }
      setSaving(true);
      if (editor.id) {
        await requestJson(`/api/tags/${editor.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: editor.name.trim(), parentId: editor.parentId || null }),
        });
        toast(`已保存标签「${editor.name.trim()}」`);
      } else {
        const data = await requestJson<{ tag: ClientTag }>('/api/tags', {
          method: 'POST',
          body: JSON.stringify({ name: editor.name.trim(), parentId: editor.parentId || null }),
        });
        setSelected((prev) => (single ? [data.tag.id] : prev.includes(data.tag.id) ? prev : [...prev, data.tag.id]));
        toast(`已新增并选中标签「${data.tag.name}」`);
      }
      setEditor(null);
      await loadTags();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存标签失败');
    } finally {
      setSaving(false);
    }
  }

  async function askDelete(id: string) {
    setEditor(null);
    setError('');
    const ids = new Set<string>([id]);
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const child of children.get(cur) ?? []) {
        ids.add(child.id);
        stack.push(child.id);
      }
    }
    const node = byId.get(id);
    const used = window.confirm(
      `删除「${node?.name ?? ''}」${ids.size > 1 ? `及其 ${ids.size - 1} 个子标签` : ''}？已打标签的内容会同步移除该标签，此操作不可恢复。`,
    );
    if (!used) return;
    try {
      setSaving(true);
      await requestJson(`/api/tags/${id}`, { method: 'DELETE' });
      setSelected((prev) => prev.filter((x) => !ids.has(x)));
      await loadTags();
      onChanged?.();
      toast(`已删除标签「${node?.name ?? ''}」`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除标签失败');
    } finally {
      setSaving(false);
    }
  }

  async function confirmSelection() {
    setSaving(true);
    setError('');
    try {
      await onSave(selected);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存标签失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      id="tag-picker-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal medium" role="dialog" aria-modal="true" aria-labelledby="tp-title">
        <div className="modal-head">
          <div>
            <h3 id="tp-title">{title ?? '选择标签'}</h3>
            <p>{subtitle ?? '标签来自统一标签树 · 可多选；也可在这里直接新增或编辑'}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body tp-body">
          <div className="row gap-8" style={{ marginBottom: 10 }}>
            <div className="search-box" style={{ flex: 1 }}>
              <Search size={14} />
              <input
                className="input input-sm"
                type="search"
                placeholder="搜索标签名称或路径…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => openEditor(null)}>
              <Plus size={14} /> 新增标签
            </button>
          </div>

          {error ? <div className="field-error" style={{ marginBottom: 8 }}>{error}</div> : null}

          {editor ? (
            <div className="tp-editor">
              <div className="tp-editor-title">{editor.id ? '编辑标签' : '新增标签'}</div>
              <div className="grid grid-2" style={{ gap: 10 }}>
                <div className="field">
                  <label htmlFor="tp-edit-name">标签名称</label>
                  <input
                    id="tp-edit-name"
                    className="input input-sm"
                    maxLength={24}
                    value={editor.name}
                    onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                    placeholder="例如：宾语从句、饮食"
                  />
                </div>
                <div className="field">
                  <label htmlFor="tp-edit-parent">父标签</label>
                  <select
                    id="tp-edit-parent"
                    className="select input-sm"
                    value={editor.parentId}
                    onChange={(e) => setEditor({ ...editor, parentId: e.target.value })}
                  >
                    {parentOptions(editor.id).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="row gap-8" style={{ marginTop: 10 }}>
                <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={saveEditor}>
                  保存
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditor(null)}>
                  取消
                </button>
              </div>
            </div>
          ) : null}

          {pendingDelete ? <div className="tp-confirm">{pendingDelete.text}</div> : null}

          <div className="tp-tree">
            {loading ? (
              <div className="lib-empty">加载标签中…</div>
            ) : flatRows.length === 0 ? (
              <div className="lib-empty">还没有标签，可点击上方「新增标签」直接添加。</div>
            ) : (
              flatRows.map(({ node, depth, flat }) => {
                const isSelected = selected.includes(node.id);
                return (
                  <div
                    key={node.id}
                    className={`tp-row${isSelected ? ' selected' : ''}`}
                    data-tp-id={node.id}
                    style={{ paddingLeft: 10 + depth * 20 }}
                  >
                    <button type="button" className="tp-select" aria-pressed={isSelected} onClick={() => toggle(node.id)}>
                      <span className="tp-check">{isSelected ? '✓' : ''}</span>
                      <span className="tp-name">{node.name}</span>
                      {flat ? <span className="tp-path">{node.path}</span> : null}
                    </button>
                    <button
                      type="button"
                      className="tp-mini"
                      data-tp-edit={node.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditor(node.id);
                      }}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="tp-mini danger"
                      data-tp-del={node.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void askDelete(node.id);
                      }}
                    >
                      删除
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
        <div className="modal-foot tp-foot">
          <span className="small muted">已选 {selected.length} 个标签</span>
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={confirmSelection}>
            {saving ? '保存中…' : '确定'}
          </button>
        </div>
      </div>
    </div>
  );
}
