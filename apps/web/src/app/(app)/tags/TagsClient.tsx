'use client';

import { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import type { ClientTag } from '@/components/TagPicker';
import { toast } from '@/components/toast';

type EditorState = { id: string | null; name: string; parentId: string } | null;

function rootClass(rootKey: string | null): string {
  if (rootKey === 'content_category') return 'root-category';
  if (rootKey === 'content_source') return 'root-source';
  if (rootKey === 'language') return 'root-lang';
  if (rootKey === 'reading_topic') return 'root-ielts';
  if (rootKey === 'knowledge') return 'root-kb';
  return 'root-other';
}

export function TagsClient({ initialTags }: { initialTags: ClientTag[] }) {
  const [nodes, setNodes] = useState(initialTags);
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<EditorState>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const children = useMemo(() => {
    const map = new Map<string | null, ClientTag[]>();
    for (const n of nodes) {
      const list = map.get(n.parentId) ?? [];
      list.push(n);
      map.set(n.parentId, list);
    }
    return map;
  }, [nodes]);

  const stats = useMemo(() => {
    const roots = nodes.filter((n) => !n.parentId).length;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let depth = 0;
    for (const n of nodes) {
      let cur: ClientTag | undefined = n;
      let d = 1;
      const guard = new Set<string>();
      while (cur?.parentId && !guard.has(cur.id)) {
        guard.add(cur.id);
        cur = byId.get(cur.parentId);
        d++;
      }
      depth = Math.max(depth, d);
    }
    const used = nodes.filter((n) => n.usage > 0).length;
    return { roots, depth, used };
  }, [nodes]);

  async function refreshTags() {
    const data = await clientFetch<{ tags: ClientTag[] }>('/api/tags');
    setNodes(data.tags);
  }

  const searchRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return nodes.filter((n) => `${n.name} ${n.path}`.toLowerCase().includes(q));
  }, [nodes, query]);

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

  function openEditor(id: string | null, presetParentId = '') {
    const node = id ? nodes.find((n) => n.id === id) : null;
    setEditor({ id: node?.id ?? null, name: node?.name ?? '', parentId: node?.parentId ?? presetParentId });
    setError('');
  }

  async function saveTag() {
    if (!editor) return;
    if (!editor.name.trim()) {
      setError('请填写标签名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editor.id) {
        await clientFetch(`/api/tags/${editor.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: editor.name.trim(), parentId: editor.parentId || null }),
        });
        toast(`已保存标签「${editor.name.trim()}」，相关页面已同步`);
      } else {
        await clientFetch('/api/tags', {
          method: 'POST',
          body: JSON.stringify({ name: editor.name.trim(), parentId: editor.parentId || null }),
        });
        toast(`已新增标签「${editor.name.trim()}」`);
      }
      await refreshTags();
      setEditor(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function deleteTag(node: ClientTag) {
    const ids = [node.id];
    const stack = [node.id];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const child of children.get(cur) ?? []) {
        ids.push(child.id);
        stack.push(child.id);
      }
    }
    const usage = nodes.filter((n) => ids.includes(n.id)).reduce((sum, n) => sum + n.usage, 0);
    const ok = window.confirm(
      `删除「${node.name}」${ids.length > 1 ? `及其 ${ids.length - 1} 个子标签` : ''}？` +
        (usage ? `会从 ${usage} 处已打标签的内容上移除引用；` : '当前未被任何内容使用；') +
        '学习数据本身不受影响，此操作不可恢复。',
    );
    if (!ok) return;
    try {
      setSaving(true);
      await clientFetch(`/api/tags/${node.id}`, { method: 'DELETE' });
      await refreshTags();
      toast(`已删除标签「${node.name}」，并同步移除引用`);
    } catch (e) {
      toast(e instanceof Error ? e.message : '删除失败', 'warn');
    } finally {
      setSaving(false);
    }
  }

  function TagRow({ node, depth }: { node: ClientTag; depth: number }) {
    return (
      <div className="tag-node">
        <div className={`tag-row ${rootClass(node.rootKey)}`}>
          <span className="tag-dot" />
          <div className="tag-row-main">
            <span className="tag-name">{node.name}</span>
            <span className={`tag-usage${node.usage ? ' used' : ''}`}>{node.usage ? `已用 ${node.usage} 次` : '未使用'}</span>
          </div>
          <div className="tag-row-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditor(null, node.id)}>＋ 子标签</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditor(node.id)}>编辑</button>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => void deleteTag(node)}>删除</button>
          </div>
        </div>
        {(children.get(node.id) ?? []).length ? (
          <div className="tag-children">
            {(children.get(node.id) ?? []).map((child) => (
              <TagRow key={child.id} node={child} depth={depth + 1} />
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">标签管理 · Tags</div>
          <h1>所有标签，都来自同一棵标签树。</h1>
          <p className="lede">文章、词条、句子、小知识的标签都从这棵统一的标签树中选择。可以新增、改名、移动或删除；改名 / 移动后各页面同步更新，删除标签会从所有已打标签的对象上移除。</p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => openEditor(null)}>
          <Plus size={15} /> 新增根标签
        </button>
      </div>

      <div className="stat-row mb-16" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="stat"><div className="label">标签总数</div><div className="value">{nodes.length} <small>个</small></div><div className="delta">多层级树状结构</div></div>
        <div className="stat"><div className="label">根分组</div><div className="value">{stats.roots} <small>个</small></div><div className="delta">内容分类 / 来源网站 / 语言学习 / 阅读题材 / 小知识…</div></div>
        <div className="stat"><div className="label">最大层级</div><div className="value">{stats.depth} <small>层</small></div><div className="delta">例如：语言学习 → 语法 → 从句 → 宾语从句</div></div>
        <div className="stat"><div className="label">已使用标签</div><div className="value">{stats.used} <small>个</small></div><div className="delta">被文章 / 词条 / 句子 / 小知识引用</div></div>
      </div>

      <div className="lib-toolbar">
        <div className="search-box" style={{ maxWidth: 340, flex: 1, minWidth: 220 }}>
          <Search size={14} />
          <input className="input" type="search" placeholder="搜索标签名称或路径…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <span className="small muted">{searchRows ? `找到 ${searchRows.length} 个标签` : `共 ${nodes.length} 个标签 · ${stats.roots} 个根分组`}</span>
      </div>

      <div className="card" id="tag-tree-card" style={{ overflow: 'hidden' }}>
        {searchRows ? (
          searchRows.length ? (
            searchRows.map((node) => (
              <div key={node.id} className={`tag-row ${rootClass(node.rootKey)}`}>
                <span className="tag-dot" />
                <div className="tag-row-main">
                  <span className="tag-name">{node.name}</span>
                  <span className="tag-path">{node.path}</span>
                  <span className={`tag-usage${node.usage ? ' used' : ''}`}>{node.usage ? `已用 ${node.usage} 次` : '未使用'}</span>
                </div>
                <div className="tag-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditor(null, node.id)}>＋ 子标签</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditor(node.id)}>编辑</button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => void deleteTag(node)}>删除</button>
                </div>
              </div>
            ))
          ) : (
            <div className="lib-empty">没有匹配的标签。换个关键词，或点击右上角「新增根标签」。</div>
          )
        ) : (children.get(null) ?? []).length ? (
          (children.get(null) ?? []).map((node) => <TagRow key={node.id} node={node} depth={0} />)
        ) : (
          <div className="lib-empty">
            标签树还是空的。点击右上角「新增根标签」开始创建；也可以直接在文章 / 词条 / 句子 / 小知识的标签选择弹窗里新增。
          </div>
        )}
      </div>

      <div className="preview-banner mt-16" style={{ marginBottom: 0 }}>
        <span className="banner-ico">i</span>
        <span>
          <strong>统一标签约定：</strong>标签只在这棵树里创建和维护；在文章、词条、句子、小知识中选择标签时，也可以直接在弹窗里新增 / 编辑 / 删除。标签与「小知识 AI 预设内容」（文化背景 / 词汇延伸等）是两套概念。
        </span>
      </div>

      {editor ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tag-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditor(null);
          }}
        >
          <div className="modal">
            <div className="modal-head">
              <div>
                <h3 id="tag-modal-title">{editor.id ? '编辑标签' : editor.parentId ? '新增子标签' : '新增根标签'}</h3>
                <p>标签属于统一的标签树；改名或移动后，所有引用它的页面会同步显示新名称 / 路径。</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setEditor(null)} aria-label="关闭"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="tag-name">标签名称</label>
                <input
                  id="tag-name"
                  className="input"
                  type="text"
                  maxLength={24}
                  placeholder="例如：宾语从句、饮食文化"
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                />
              </div>
              <div className="field mt-12">
                <label htmlFor="tag-parent">父标签</label>
                <select
                  id="tag-parent"
                  className="select"
                  value={editor.parentId}
                  onChange={(e) => setEditor({ ...editor, parentId: e.target.value })}
                >
                  {parentOptions(editor.id).map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
                <div className="hint">选择「无（根标签）」成为顶级分组；移动父标签时，它的子标签会一起移动。</div>
              </div>
              {error ? <div className="field-error" role="alert">{error}</div> : null}
              <div className="row wrap mt-16">
                <button type="button" className="btn btn-primary" disabled={saving} onClick={saveTag}>
                  {saving ? '保存中…' : '保存标签'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setEditor(null)}>取消</button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
