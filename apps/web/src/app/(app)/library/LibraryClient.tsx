'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Link2, Plus, Search } from 'lucide-react';
import { CategoryMultiSelect } from '@/components/CategoryMultiSelect';
import { clientFetch } from '@/components/client-fetch';
import type { ClientTag } from '@/components/TagPicker';
import { toast } from '@/components/toast';
import type { ContentDimensionValue, ContentListItem } from '@/modules/contents/service';
import {
  CONTENT_CATEGORY_ROOT_KEY,
  CONTENT_SOURCE_ROOT_KEY,
  isContentDimensionRootKey,
  type ContentDimensionRootKey,
} from '@/modules/tags/default-tree';
import type { DimensionTagGroup } from '@/modules/tags/dimensions';

type DimensionGroup = DimensionTagGroup<ClientTag> & {
  children: Map<string | null, ClientTag[]>;
  top: ClientTag[];
};

type DimensionSelection = Partial<Record<ContentDimensionRootKey, string[]>>;

function buildChildren(tags: ClientTag[]): Map<string | null, ClientTag[]> {
  const map = new Map<string | null, ClientTag[]>();
  for (const tag of tags) {
    const key = tag.parentId ?? null;
    const list = map.get(key) ?? [];
    list.push(tag);
    map.set(key, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  }
  return map;
}

function collectSubtree(children: Map<string | null, ClientTag[]>, rootId: string): Set<string> {
  const ids = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (ids.has(cur)) continue;
    ids.add(cur);
    for (const child of children.get(cur) ?? []) stack.push(child.id);
  }
  return ids;
}

function toDimensionGroups(dimensionTags: DimensionTagGroup<ClientTag>[]): DimensionGroup[] {
  return dimensionTags.map((group) => {
    const children = buildChildren(group.tags);
    const roots = group.tags.filter((tag) => !tag.parentId);
    const top = roots.flatMap((root) => children.get(root.id) ?? []);
    return { ...group, children, top };
  });
}

function selectedInGroup(group: DimensionGroup, selection: DimensionSelection): string[] {
  const ids = selection[group.key] ?? [];
  return ids.filter((id) => group.tags.some((tag) => tag.id === id));
}

function itemDimensionTagIds(item: ContentListItem, rootKey: ContentDimensionRootKey): string[] {
  const dimension = item.dimensions.find((value) => value.rootKey === rootKey);
  if (!dimension) return [];
  return dimension.tagIds.length ? dimension.tagIds : dimension.tagId ? [dimension.tagId] : [];
}

function matchesDimensions(
  item: ContentListItem,
  groups: DimensionGroup[],
  selection: DimensionSelection,
  skipKey?: ContentDimensionRootKey,
): boolean {
  for (const group of groups) {
    if (group.key === skipKey) continue;
    const selectedIds = selectedInGroup(group, selection);
    if (!selectedIds.length) continue;
    const itemTagIds = itemDimensionTagIds(item, group.key);
    if (!itemTagIds.length) return false;
    const allowed = new Set<string>();
    for (const selectedId of selectedIds) {
      for (const id of collectSubtree(group.children, selectedId)) allowed.add(id);
    }
    if (!itemTagIds.some((tagId) => allowed.has(tagId))) return false;
  }
  return true;
}

function dimensionBadgeLabel(dimension: ContentDimensionValue): string {
  if (dimension.rootKey === CONTENT_CATEGORY_ROOT_KEY) return '分类';
  if (dimension.rootKey === CONTENT_SOURCE_ROOT_KEY) return '来源';
  return dimension.name;
}

export function LibraryClient({
  initialContents,
  dimensionTags,
}: {
  initialContents: ContentListItem[];
  dimensionTags: DimensionTagGroup<ClientTag>[];
}) {
  const router = useRouter();
  const contents = initialContents;
  const groups = useMemo(() => toDimensionGroups(dimensionTags), [dimensionTags]);
  const categoryTagGroup = groups.find((group) => group.key === CONTENT_CATEGORY_ROOT_KEY);
  const sourceTagGroup = groups.find((group) => group.key === CONTENT_SOURCE_ROOT_KEY);

  const [query, setQuery] = useState('');
  const [selectedDimensions, setSelectedDimensions] = useState<DimensionSelection>({});

  const [showImport, setShowImport] = useState(false);
  const [mode, setMode] = useState<'url' | 'manual'>('url');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [body, setBody] = useState('');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [sourceTagIds, setSourceTagIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const activeDimensionCount = useMemo(
    () =>
      groups.reduce(
        (count, group) => count + (selectedInGroup(group, selectedDimensions).length ? 1 : 0),
        0,
      ),
    [groups, selectedDimensions],
  );

  const dimensionCounts = useMemo(() => {
    const result = new Map<ContentDimensionRootKey, Map<string, number>>();
    for (const group of groups) {
      const counts = new Map<string, number>();
      // Count within the current selection of the other dimensions.
      const candidates = contents.filter((item) => matchesDimensions(item, groups, selectedDimensions, group.key));
      for (const tag of group.tags) {
        const subtree = collectSubtree(group.children, tag.id);
        counts.set(
          tag.id,
          candidates.filter((item) => {
            const tagIds = itemDimensionTagIds(item, group.key);
            return tagIds.some((tagId) => subtree.has(tagId));
          }).length,
        );
      }
      result.set(group.key, counts);
    }
    return result;
  }, [contents, groups, selectedDimensions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contents.filter((item) => {
      if (!matchesDimensions(item, groups, selectedDimensions)) return false;
      if (!q) return true;
      const dimensionText = item.dimensions
        .map((dimension) => {
          const entries = dimension.items.length
            ? dimension.items
                .map((entry) => `${entry.label ?? ''} ${entry.path.join(' ')}`)
                .join(' ')
            : `${dimension.label ?? ''} ${dimension.path.join(' ')}`;
          return `${dimension.name} ${entries}`;
        })
        .join(' ');
      const haystack = `${item.title} ${item.source} ${item.categoryPath.join(' ')} ${dimensionText} ${item.tags
        .map((tag) => `${tag.name} ${tag.path}`)
        .join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [contents, query, groups, selectedDimensions]);

  async function submitUrl(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError('');
    try {
      const data = await clientFetch<{ id: string }>('/api/contents/import', {
        method: 'POST',
        body: JSON.stringify({
          url,
          categoryIds,
          sourceTagIds,
        }),
      });
      toast('已导入文章，正在进入阅读器…');
      setCategoryIds([]);
      setSourceTagIds([]);
      router.push(`/reader/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败，请改用手动粘贴');
    } finally {
      setPending(false);
    }
  }

  async function submitManual(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError('');
    try {
      const data = await clientFetch<{ id: string }>('/api/contents', {
        method: 'POST',
        body: JSON.stringify({
          title,
          source: source || '手动粘贴',
          body,
          categoryIds,
          sourceTagIds,
        }),
      });
      toast('已加入内容库');
      setTitle('');
      setSource('');
      setBody('');
      setCategoryIds([]);
      setSourceTagIds([]);
      setShowImport(false);
      router.push(`/reader/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setPending(false);
    }
  }

  function toggleDimensionTag(rootKey: ContentDimensionRootKey, tagId: string) {
    setSelectedDimensions((prev) => {
      const current = prev[rootKey] ?? [];
      return {
        ...prev,
        [rootKey]: current.includes(tagId)
          ? current.filter((id) => id !== tagId)
          : [...current, tagId],
      };
    });
  }

  function DimensionNode({ group, node, depth }: { group: DimensionGroup; node: ClientTag; depth: number }) {
    const children = group.children.get(node.id) ?? [];
    const active = selectedInGroup(group, selectedDimensions).includes(node.id);
    const count = dimensionCounts.get(group.key)?.get(node.id) ?? 0;
    return (
      <div>
        <button
          type="button"
          className={`lib-cat-item${active ? ' active' : ''}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          aria-current={active ? 'true' : undefined}
          aria-pressed={active}
          onClick={() => toggleDimensionTag(group.key, node.id)}
        >
          <span className="lib-cat-name">{node.name}</span>
          <span className="lib-cat-count">{count}</span>
        </button>
        {children.length ? (
          <div>
            {children.map((child) => (
              <DimensionNode key={child.id} group={group} node={child} depth={depth + 1} />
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
          <div className="eyebrow">内容库 · Library</div>
          <h1>你的阅读材料，按多维度分类归档。</h1>
          <p className="lede">
            按「内容分类」（如新闻、招聘广告、学术论文及其新闻类型）与「来源网站」（如 Silicon Republic）等多个维度同时分类与筛选。URL
            抓取失败时可降级手动粘贴；导入后的分类可在阅读器里手动调整。
          </p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => setShowImport((v) => !v)}>
          <Plus size={15} /> {showImport ? '收起导入' : '导入文章'}
        </button>
      </div>

      {showImport ? (
        <section className="card card-pad mb-16">
          <div className="auth-tabs" style={{ maxWidth: 320 }}>
            <button type="button" className={mode === 'url' ? 'active' : ''} onClick={() => { setMode('url'); setError(''); }}>
              URL 抓取
            </button>
            <button type="button" className={mode === 'manual' ? 'active' : ''} onClick={() => { setMode('manual'); setError(''); }}>
              手动粘贴
            </button>
          </div>
          {mode === 'url' ? (
            <form onSubmit={submitUrl} className="form-stack">
              <div className="field">
                <label htmlFor="import-url">文章链接</label>
                <input
                  id="import-url"
                  className="input"
                  type="url"
                  placeholder="https://example.com/article"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                />
                <div className="hint">仅支持可公开访问的静态网页；本地 / 内网地址会被拒绝。抓取成功后会自动使用 AI 翻译全文并按段生成译文。抓取失败时请切换到「手动粘贴」。</div>
              </div>
              <div className="field">
                <label htmlFor="import-url-category">内容分类（可多选，可选）</label>
                <CategoryMultiSelect
                  id="import-url-category"
                  tags={categoryTagGroup?.tags ?? []}
                  value={categoryIds}
                  onChange={setCategoryIds}
                  emptyLabel="自动识别（AI 推荐）"
                />
                <div className="hint">不选择时由系统按标题与正文推荐，可在阅读器里随时调整。</div>
              </div>
              <div className="field">
                <label htmlFor="import-url-source">来源网站（可多选，可选）</label>
                <CategoryMultiSelect
                  id="import-url-source"
                  tags={sourceTagGroup?.tags ?? []}
                  value={sourceTagIds}
                  onChange={setSourceTagIds}
                  emptyLabel="自动识别（按文章站点）"
                />
                <div className="hint">不选择时会按抓取到的文章站点自动归入「来源网站」维度，例如 Silicon Republic。</div>
              </div>
              {error ? <div className="field-error" role="alert">{error}</div> : null}
              <div className="row gap-8">
                <button className="btn btn-primary" type="submit" disabled={pending}>
                  <Link2 size={15} /> {pending ? '抓取并翻译中…' : '抓取并保存'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitManual} className="form-stack">
              <div className="grid grid-2" style={{ gap: 12 }}>
                <div className="field">
                  <label htmlFor="manual-title">标题</label>
                  <input id="manual-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
                </div>
                <div className="field">
                  <label htmlFor="manual-source">来源（可选）</label>
                  <input id="manual-source" className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="手动粘贴 / 文章出处" maxLength={100} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="manual-body">正文</label>
                <textarea
                  id="manual-body"
                  className="textarea"
                  rows={9}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="粘贴英文正文，段落之间用空行分隔…"
                  required
                  minLength={20}
                />
              </div>
              <div className="field">
                <label htmlFor="manual-category">内容分类（可多选，可选）</label>
                <CategoryMultiSelect
                  id="manual-category"
                  tags={categoryTagGroup?.tags ?? []}
                  value={categoryIds}
                  onChange={setCategoryIds}
                  emptyLabel="自动识别（AI 推荐）"
                />
                <div className="hint">不选择时由系统按标题与正文推荐，可在阅读器里随时调整。</div>
              </div>
              <div className="field">
                <label htmlFor="manual-source-tag">来源网站分类（可多选，可选）</label>
                <CategoryMultiSelect
                  id="manual-source-tag"
                  tags={sourceTagGroup?.tags ?? []}
                  value={sourceTagIds}
                  onChange={setSourceTagIds}
                  emptyLabel="自动识别（按来源名称）"
                />
                <div className="hint">不选择时，若上方填写了来源，会自动按来源名称归入「来源网站」维度。</div>
              </div>
              {error ? <div className="field-error" role="alert">{error}</div> : null}
              <div className="row gap-8">
                <button className="btn btn-primary" type="submit" disabled={pending}>
                  <Plus size={15} /> {pending ? '保存中…' : '保存到内容库'}
                </button>
              </div>
            </form>
          )}
        </section>
      ) : null}

      <div className="lib-layout">
        <aside className="card card-pad lib-side" aria-label="多维度分类">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 13.5 }}>多维度分类</h2>
          </div>
          <button
            type="button"
            className={`lib-cat-item${activeDimensionCount === 0 ? ' active' : ''}`}
            onClick={() => setSelectedDimensions({})}
          >
            <span className="lib-cat-name">全部内容</span>
            <span className="lib-cat-count">{contents.length}</span>
          </button>
          {groups.map((group) => {
            const selectedIds = selectedInGroup(group, selectedDimensions);
            return (
              <div key={group.key} style={{ marginTop: 12 }}>
                <div
                  className="row"
                  style={{ alignItems: 'center', justifyContent: 'space-between', padding: '2px 8px 4px' }}
                >
                  <span className="xsmall muted" style={{ fontWeight: 650 }}>
                    {group.name}
                  </span>
                  {selectedIds.length ? (
                    <button
                      type="button"
                      className="xsmall muted"
                      style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                      onClick={() => setSelectedDimensions((prev) => ({ ...prev, [group.key]: [] }))}
                    >
                      清除
                    </button>
                  ) : null}
                </div>
                {group.top.length ? (
                  group.top.map((node) => <DimensionNode key={node.id} group={group} node={node} depth={0} />)
                ) : (
                  <div className="xsmall muted" style={{ padding: '2px 8px' }}>
                    暂无分类标签
                  </div>
                )}
              </div>
            );
          })}
          <div className="xsmall muted mt-12" style={{ lineHeight: 1.7 }}>
            支持多维度同时分类，且每个维度均可多选：例如「内容分类」可同时选择 AI 与经济/商业，「来源网站」可选择 Silicon Republic。不同维度可组合筛选；分类树可在「标签管理」中增删、改名或继续加层级。
          </div>
        </aside>

        <div className="lib-main">
          <div className="lib-toolbar">
            <div className="search-box" style={{ flex: 1, maxWidth: 360 }}>
              <Search size={14} />
              <input
                className="input"
                type="search"
                placeholder="搜索标题、来源、分类或标签…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <span className="small muted">
              共 {contents.length} 篇 · 当前显示 {filtered.length} 篇
              {activeDimensionCount ? ` · 已按 ${activeDimensionCount} 个维度筛选` : ''}
            </span>
          </div>

          <section className="card" id="lib-list" style={{ padding: '4px 16px' }}>
            {filtered.length === 0 ? (
              <div className="lib-empty">
                {contents.length === 0
                  ? '内容库还是空的，点击右上角「导入文章」添加第一篇。'
                  : activeDimensionCount
                    ? '当前组合筛选下还没有内容，清除部分维度或换个关键词试试。'
                    : '没有匹配的文章，换个关键词试试。'}
              </div>
            ) : (
              filtered.map((item) => (
                <div className="content-row" key={item.id} style={{ padding: '14px 0', alignItems: 'flex-start' }}>
                  <div className="thumb g1">{item.categoryPath[0]?.slice(0, 1) ?? '读'}</div>
                  <div className="grow">
                    <a href={`/reader/${item.id}`} className="t" style={{ display: 'block', textDecoration: 'none', color: 'var(--ink)', fontSize: 14, whiteSpace: 'normal' }}>
                      {item.title}
                    </a>
                    <div className="m">
                      <span>{item.source}</span>
                      <span>{item.publishedDate}</span>
                      <span>{item.wordCount} 词</span>
                      {item.dimensions.flatMap((dimension) =>
                        dimension.items.map((entry) => (
                          <span
                            key={`${dimension.rootKey}-${entry.tagId}`}
                            className={`badge ${dimension.rootKey === CONTENT_CATEGORY_ROOT_KEY ? 'badge-green' : 'badge-outline'}`}
                            title={`${dimension.name}：${entry.label ?? ''}`}
                          >
                            {dimensionBadgeLabel(dimension)} · {entry.label}
                          </span>
                        )),
                      )}
                      {item.dimensions.every((dimension) => dimension.items.length === 0) ? (
                        <span className="badge badge-outline">未分类</span>
                      ) : null}
                      {item.tags
                        .filter((t) => !isContentDimensionRootKey(t.rootKey))
                        .map((t) => (
                          <span className="tag-pill" key={t.id} title={t.path}>
                            {t.name}
                          </span>
                        ))}
                      <span className="badge">{item.cefr ?? '—'}</span>
                    </div>
                  </div>
                  <div className="right">
                    <div className="small muted">{item.progress}%</div>
                    <a className="btn btn-soft btn-sm mt-8" href={`/reader/${item.id}`}>
                      阅读 <ArrowRight size={13} />
                    </a>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </>
  );
}
