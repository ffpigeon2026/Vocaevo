'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Link2, Plus, Search } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { toast } from '@/components/toast';
import type { ContentListItem } from '@/modules/contents/service';

export function LibraryClient({ initialContents }: { initialContents: ContentListItem[] }) {
  const router = useRouter();
  const contents = initialContents;
  const [query, setQuery] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [mode, setMode] = useState<'url' | 'manual'>('url');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contents;
    return contents.filter((c) =>
      `${c.title} ${c.source} ${c.tags.map((t) => `${t.name} ${t.path}`).join(' ')}`.toLowerCase().includes(q),
    );
  }, [contents, query]);

  async function submitUrl(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError('');
    try {
      const data = await clientFetch<{ id: string }>('/api/contents/import', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      toast('已导入文章，正在进入阅读器…');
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
        body: JSON.stringify({ title, source: source || '手动粘贴', body }),
      });
      toast('已加入内容库');
      setTitle('');
      setSource('');
      setBody('');
      setShowImport(false);
      router.push(`/reader/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">内容库 · Library</div>
          <h1>你读过的文章，都留在这里。</h1>
          <p className="lede">URL 抓取失败时可降级手动粘贴。导入后的文章会自动获得 AI 推荐的阅读题材与其他多维标签，可在阅读器里手动调整。</p>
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

      <div className="lib-toolbar">
        <div className="search-box" style={{ flex: 1, maxWidth: 360 }}>
          <Search size={14} />
          <input
            className="input"
            type="search"
            placeholder="搜索标题、来源或标签…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className="small muted">共 {contents.length} 篇 · 当前显示 {filtered.length} 篇</span>
      </div>

      <section className="card" id="lib-list" style={{ padding: '4px 16px' }}>
        {filtered.length === 0 ? (
          <div className="lib-empty">
            {contents.length === 0 ? '内容库还是空的，点击右上角「导入文章」添加第一篇。' : '没有匹配的文章，换个关键词试试。'}
          </div>
        ) : (
          filtered.map((item) => (
            <div className="content-row" key={item.id} style={{ padding: '14px 0', alignItems: 'flex-start' }}>
              <div className="thumb g1">读</div>
              <div className="grow">
                <a href={`/reader/${item.id}`} className="t" style={{ display: 'block', textDecoration: 'none', color: 'var(--ink)', fontSize: 14, whiteSpace: 'normal' }}>
                  {item.title}
                </a>
                <div className="m">
                  <span>{item.source}</span>
                  <span>{item.publishedDate}</span>
                  <span>{item.wordCount} 词</span>
                  <span className="badge badge-green">题材 · {item.topic ?? '未分类'}</span>
                  {item.tags
                    .filter((t) => t.rootKey !== 'reading_topic')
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
    </>
  );
}
