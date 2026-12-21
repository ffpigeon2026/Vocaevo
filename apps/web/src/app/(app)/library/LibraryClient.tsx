'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Link2, Plus, Search } from 'lucide-react';
import { CategorySelect } from '@/components/CategorySelect';
import { clientFetch } from '@/components/client-fetch';
import type { ClientTag } from '@/components/TagPicker';
import { toast } from '@/components/toast';
import type { ContentListItem } from '@/modules/contents/service';
import { CONTENT_CATEGORY_ROOT_KEY } from '@/modules/tags/default-tree';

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

export function LibraryClient({
  initialContents,
  categoryTags: initialCategoryTags,
}: {
  initialContents: ContentListItem[];
  categoryTags: ClientTag[];
}) {
  const router = useRouter();
  const contents = initialContents;
  // listTags (server) never returns other roots in this prop; keep the guard for safety.
  const categoryTags = useMemo(
    () => initialCategoryTags.filter((t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY),
    [initialCategoryTags],
  );
  const categoryChildren = useMemo(() => buildChildren(categoryTags), [categoryTags]);
  const categoryRoots = useMemo(() => categoryTags.filter((t) => !t.parentId), [categoryTags]);
  const topCategories = useMemo(
    () => categoryRoots.flatMap((root) => categoryChildren.get(root.id) ?? []),
    [categoryRoots, categoryChildren],
  );

  const [query, setQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const activeCategoryId =
    selectedCategoryId && categoryTags.some((t) => t.id === selectedCategoryId) ? selectedCategoryId : null;

  const [showImport, setShowImport] = useState(false);
  const [mode, setMode] = useState<'url' | 'manual'>('url');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [body, setBody] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tag of categoryTags) counts.set(tag.id, 0);
    const itemIds = contents.map((c) => c.categoryId).filter((id): id is string => Boolean(id));
    for (const tag of categoryTags) {
      const subtree = collectSubtree(categoryChildren, tag.id);
      counts.set(tag.id, itemIds.filter((id) => subtree.has(id)).length);
    }
    return counts;
  }, [contents, categoryTags, categoryChildren]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const selectedSubtree = activeCategoryId ? collectSubtree(categoryChildren, activeCategoryId) : null;
    return contents.filter((c) => {
      if (selectedSubtree) {
        if (!c.categoryId || !selectedSubtree.has(c.categoryId)) return false;
      }
      if (!q) return true;
      const haystack = `${c.title} ${c.source} ${c.categoryPath.join(' ')} ${c.tags.map((t) => `${t.name} ${t.path}`).join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [contents, query, activeCategoryId, categoryChildren]);

  async function submitUrl(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError('');
    try {
      const data = await clientFetch<{ id: string }>('/api/contents/import', {
        method: 'POST',
        body: JSON.stringify({ url, categoryId: categoryId || null }),
      });
      toast('已导入文章，正在进入阅读器…');
      setCategoryId('');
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
        body: JSON.stringify({ title, source: source || '手动粘贴', body, categoryId: categoryId || null }),
      });
      toast('已加入内容库');
      setTitle('');
      setSource('');
      setBody('');
      setCategoryId('');
      setShowImport(false);
      router.push(`/reader/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setPending(false);
    }
  }

  function CategoryNode({ node, depth }: { node: ClientTag; depth: number }) {
    const children = categoryChildren.get(node.id) ?? [];
    const active = activeCategoryId === node.id;
    return (
      <div>
        <button
          type="button"
          className={`lib-cat-item${active ? ' active' : ''}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          aria-current={active ? 'true' : undefined}
          onClick={() => setSelectedCategoryId(node.id)}
        >
          <span className="lib-cat-name">{node.name}</span>
          <span className="lib-cat-count">{categoryCounts.get(node.id) ?? 0}</span>
        </button>
        {children.length ? (
          <div>
            {children.map((child) => (
              <CategoryNode key={child.id} node={child} depth={depth + 1} />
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
          <h1>你的阅读材料，按多级分类归档。</h1>
          <p className="lede">
            内容库按「新闻 / 招聘广告 / 学术论文」分门别类，每类下可继续细分（题材、行业、学科……）。URL 抓取失败时可降级手动粘贴；导入后的分类与其他多维标签都可以在阅读器里手动调整。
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
                <div className="hint">仅支持可公开访问的静态网页；本地 / 内网地址会被拒绝。抓取失败时请切换到「手动粘贴」。</div>
              </div>
              <div className="field">
                <label htmlFor="import-url-category">内容分类（可选）</label>
                <CategorySelect
                  id="import-url-category"
                  tags={categoryTags}
                  value={categoryId}
                  onChange={setCategoryId}
                  emptyLabel="自动识别（AI 推荐）"
                />
                <div className="hint">不选择时由系统按标题与正文推荐，可在阅读器里随时调整。</div>
              </div>
              {error ? <div className="field-error" role="alert">{error}</div> : null}
              <div className="row gap-8">
                <button className="btn btn-primary" type="submit" disabled={pending}>
                  <Link2 size={15} /> {pending ? '抓取中…' : '抓取并保存'}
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
                <label htmlFor="manual-category">内容分类（可选）</label>
                <CategorySelect
                  id="manual-category"
                  tags={categoryTags}
                  value={categoryId}
                  onChange={setCategoryId}
                  emptyLabel="自动识别（AI 推荐）"
                />
                <div className="hint">不选择时由系统按标题与正文推荐，可在阅读器里随时调整。</div>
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
        <aside className="card card-pad lib-side" aria-label="内容分类">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 13.5 }}>内容分类</h2>
          </div>
          <button
            type="button"
            className={`lib-cat-item${activeCategoryId === null ? ' active' : ''}`}
            onClick={() => setSelectedCategoryId(null)}
          >
            <span className="lib-cat-name">全部内容</span>
            <span className="lib-cat-count">{contents.length}</span>
          </button>
          {topCategories.length ? (
            topCategories.map((node) => <CategoryNode key={node.id} node={node} depth={0} />)
          ) : (
            <div className="xsmall muted mt-8">分类标签为空，可在「标签管理」中新增根分类。</div>
          )}
          <div className="xsmall muted mt-12" style={{ lineHeight: 1.7 }}>
            一篇内容归属一个分类；点击分类可按其下所有子级筛选。分类树可在「标签管理」中增删、改名或继续加层级。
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
              {activeCategoryId ? ` · 已按分类筛选` : ''}
            </span>
          </div>

          <section className="card" id="lib-list" style={{ padding: '4px 16px' }}>
            {filtered.length === 0 ? (
              <div className="lib-empty">
                {contents.length === 0
                  ? '内容库还是空的，点击右上角「导入文章」添加第一篇。'
                  : activeCategoryId
                    ? '这个分类下还没有内容，换个分类或清除筛选试试。'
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
                      <span className={`badge ${item.category ? 'badge-green' : 'badge-outline'}`}>
                        分类 · {item.category ?? '未分类'}
                      </span>
                      {item.tags
                        .filter((t) => t.rootKey !== CONTENT_CATEGORY_ROOT_KEY)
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
