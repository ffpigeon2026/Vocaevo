'use client';

import { Fragment, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import {
  ChildNoteModal,
  SentenceNoteModal,
  type ChildNoteDraft,
  type ChildNoteModalState,
  type SentenceChildItem,
  type SentenceChildKind,
} from '@/components/SentenceNotes';
import { TagPicker } from '@/components/TagPicker';
import { toast } from '@/components/toast';
import type {
  NotebookChunkDto,
  NotebookCohesionDto,
  NotebookDataDto,
  SentenceNoteDto,
  TagItemDto,
} from '@/shared/dto';

const STATUS_META: Record<string, { label: string; cls: string }> = {
  new: { label: '新词', cls: 'badge-outline' },
  learning: { label: '学习中', cls: 'badge-amber' },
  mastered: { label: '已掌握', cls: 'badge-green' },
  ignored: { label: '已忽略', cls: 'badge-outline' },
};

type PickerTarget =
  | {
      kind: 'word' | 'sentence' | 'knowledge' | 'chunk' | 'cohesion' | 'segmentation';
      id: string;
      title: string;
      selectedIds: string[];
    }
  | null;

function TagRow({ tags, source, onEdit }: { tags: TagItemDto[]; source: 'ai' | 'user'; onEdit: () => void }) {
  return (
    <div className="row wrap gap-8" style={{ alignItems: 'center' }}>
      <span className="xsmall muted">标签</span>
      <span className={`badge ${source === 'user' ? 'badge-amber' : 'badge-ai'}`}>{source === 'user' ? '已手动调整' : 'AI 推荐'}</span>
      <div className="tag-chip-list">
        {tags.length ? (
          tags.map((tag) => (
            <span className="tag-pill" key={tag.id} title={tag.path}>
              {tag.name}
            </span>
          ))
        ) : (
          <span className="small muted">未选择标签</span>
        )}
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>调整标签</button>
    </div>
  );
}

export function NotebookClient({ data }: { data: NotebookDataDto }) {
  const router = useRouter();
  const [tab, setTab] = useState<'words' | 'sentences' | 'segmentations' | 'knowledge'>('words');
  const [wordQuery, setWordQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sentenceQuery, setSentenceQuery] = useState('');
  const [sentenceCategory, setSentenceCategory] = useState<'sentences' | 'chunks' | 'cohesions'>('sentences');
  const [segmentationQuery, setSegmentationQuery] = useState('');
  const [segmentationTagFilter, setSegmentationTagFilter] = useState('all');
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [knowledgeTagFilter, setKnowledgeTagFilter] = useState('all');
  const [wordId, setWordId] = useState<string | null>(null);
  const [sentenceId, setSentenceId] = useState<string | null>(null);
  const [segmentationId, setSegmentationId] = useState<string | null>(null);
  const [knowledgeId, setKnowledgeId] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [childModal, setChildModal] = useState<ChildNoteModalState | null>(null);
  const [childModalContext, setChildModalContext] = useState<string | null>(null);
  const [deletingSegmentation, setDeletingSegmentation] = useState(false);

  const word = data.words.find((w) => w.id === wordId) ?? null;
  const sentence = data.sentences.find((s) => s.id === sentenceId) ?? null;
  const segmentation = data.segmentations.find((s) => s.id === segmentationId) ?? null;
  const knowledge = data.knowledge.find((k) => k.id === knowledgeId) ?? null;

  const chunkEntries = useMemo(
    () =>
      data.sentences.flatMap((parent) =>
        parent.chunks.map((chunk) => ({ chunk, parent })),
      ),
    [data.sentences],
  );
  const cohesionEntries = useMemo(
    () =>
      data.sentences.flatMap((parent) =>
        parent.cohesions.map((cohesion) => ({ cohesion, parent })),
      ),
    [data.sentences],
  );

  const filteredWords = useMemo(() => {
    const q = wordQuery.trim().toLowerCase();
    return data.words.filter((w) => {
      if (statusFilter !== 'all' && w.status !== statusFilter) return false;
      if (!q) return true;
      return `${w.lemma} ${w.definition ?? ''} ${w.tags.map((t) => t.name).join(' ')}`.toLowerCase().includes(q);
    });
  }, [data.words, statusFilter, wordQuery]);

  const filteredSentences = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    return data.sentences.filter((s) => {
      if (!q) return true;
      const childText = [
        ...s.chunks.map((c) => `${c.text} ${c.description}`),
        ...s.cohesions.map((c) => `${c.text} ${c.description}`),
      ].join(' ');
      return `${s.text} ${s.translation ?? ''} ${childText} ${s.sourceTitle ?? ''} ${s.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [data.sentences, sentenceQuery]);

  const filteredChunkEntries = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    return chunkEntries.filter(({ chunk, parent }) => {
      if (!q) return true;
      return `${chunk.text} ${chunk.description} ${chunk.context ?? ''} ${parent.text} ${chunk.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [chunkEntries, sentenceQuery]);

  const filteredCohesionEntries = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    return cohesionEntries.filter(({ cohesion, parent }) => {
      if (!q) return true;
      return `${cohesion.text} ${cohesion.description} ${cohesion.context ?? ''} ${parent.text} ${cohesion.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [cohesionEntries, sentenceQuery]);

  const knowledgeTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const k of data.knowledge) for (const t of k.tags) map.set(t.id, t.name);
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [data.knowledge]);

  const segmentationTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data.segmentations) for (const t of s.tags) map.set(t.id, t.name);
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [data.segmentations]);

  const filteredSegmentations = useMemo(() => {
    const q = segmentationQuery.trim().toLowerCase();
    return data.segmentations.filter((s) => {
      if (segmentationTagFilter !== 'all' && !s.tags.some((t) => t.id === segmentationTagFilter)) {
        return false;
      }
      if (!q) return true;
      return `${s.text} ${s.parts.join(' ')} ${s.context ?? ''} ${s.sourceTitle ?? ''} ${s.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [data.segmentations, segmentationQuery, segmentationTagFilter]);

  const filteredKnowledge = useMemo(() => {
    const q = knowledgeQuery.trim().toLowerCase();
    return data.knowledge.filter((k) => {
      if (knowledgeTagFilter !== 'all' && !k.tags.some((t) => t.id === knowledgeTagFilter)) return false;
      if (!q) return true;
      return `${k.content} ${k.quote ?? ''} ${k.supplement ?? ''} ${k.source} ${k.aiOptions.join(' ')}`.toLowerCase().includes(q);
    });
  }, [data.knowledge, knowledgeQuery, knowledgeTagFilter]);

  async function saveTagSelection(ids: string[]) {
    if (!picker) return;
    await clientFetch(`/api/materials/${picker.kind}/${picker.id}/tags`, {
      method: 'PATCH',
      body: JSON.stringify({ tagIds: ids }),
    });
    toast('已保存标签');
    router.refresh();
  }

  async function setWordStatus(next: string) {
    if (!word) return;
    setSavingStatus(true);
    try {
      await clientFetch(`/api/words/${word.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
      toast('已更新词条状态');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : '更新失败', 'warn');
    } finally {
      setSavingStatus(false);
    }
  }

  function openSentenceChildCreate(kind: SentenceChildKind) {
    if (!sentence) return;
    setChildModal({
      kind,
      mode: 'create',
      contentId: sentence.contentId,
      sentenceId: sentence.id,
      sentenceText: sentence.text,
      initialText: '',
      initialDescription: '',
    });
    setChildModalContext(sentence.context ?? null);
  }

  function openChildEdit(
    kind: SentenceChildKind,
    child: NotebookChunkDto | NotebookCohesionDto,
    parent: SentenceNoteDto,
  ) {
    setChildModal({
      kind,
      mode: 'edit',
      id: child.id,
      contentId: parent.contentId,
      sentenceId: child.sentenceId,
      sentenceText: parent.text,
      initialText: child.text,
      initialDescription: child.description,
      tags: child.tags,
      tagSource: child.tagSource,
    });
    setChildModalContext(parent.context ?? null);
  }

  async function saveChildNote(draft: ChildNoteDraft) {
    if (!childModal) return;
    const endpoint = childModal.kind === 'chunk' ? '/api/chunks' : '/api/cohesions';
    if (childModal.mode === 'create') {
      if (!childModal.contentId) throw new Error('缺少所属文章');
      await clientFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          contentId: childModal.contentId,
          text: draft.text,
          description: draft.description,
          context: childModalContext ?? undefined,
          sentenceId: childModal.sentenceId,
          sentenceText: childModal.sentenceText,
        }),
      });
      toast(
        childModal.kind === 'chunk'
          ? '已添加语块，已归属到句子笔记'
          : '已添加语篇衔接，已归属到句子笔记',
      );
    } else {
      if (!childModal.id) throw new Error('缺少要修改的笔记');
      await clientFetch(`${endpoint}/${childModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ text: draft.text, description: draft.description }),
      });
      toast(childModal.kind === 'chunk' ? '已保存语块' : '已保存语篇衔接');
    }
    router.refresh();
  }

  async function deleteChildNote(kind: SentenceChildKind, child: SentenceChildItem) {
    const endpoint = kind === 'chunk' ? '/api/chunks' : '/api/cohesions';
    await clientFetch(`${endpoint}/${child.id}`, { method: 'DELETE' });
    toast(kind === 'chunk' ? '已删除语块' : '已删除语篇衔接');
    router.refresh();
  }

  async function saveSentenceNote(
    id: string,
    input: { text: string; translation: string | null },
  ) {
    await clientFetch(`/api/sentences/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    toast('已保存句子');
    router.refresh();
  }

  async function deleteSentenceNote(id: string) {
    await clientFetch(`/api/sentences/${id}`, { method: 'DELETE' });
    setSentenceId(null);
    toast('已删除句子及它的语块、语篇衔接');
    router.refresh();
  }

  async function deleteSegmentation(id: string) {
    if (deletingSegmentation) return;
    if (!window.confirm('确定删除这条断句分析吗？')) return;
    setDeletingSegmentation(true);
    try {
      await clientFetch(`/api/segmentations/${id}`, { method: 'DELETE' });
      setSegmentationId(null);
      toast('已删除断句分析');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除断句分析失败', 'warn');
    } finally {
      setDeletingSegmentation(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">笔记本 · Notebook</div>
          <h1>词条、句子、断句和小知识，都收在一个本子里。</h1>
          <p className="lede">
            语块和语篇衔接是句子笔记的二级分类，在「句子」中统一添加、查看和修改；所有内容都可以从统一标签树选择多维标签。
          </p>
        </div>
      </div>

      <div className="tabs mb-16">
        <button type="button" className={`tab${tab === 'words' ? ' active' : ''}`} onClick={() => setTab('words')}>
          词条 <span className="badge">{data.words.length}</span>
        </button>
        <button type="button" className={`tab${tab === 'sentences' ? ' active' : ''}`} onClick={() => setTab('sentences')}>
          句子 <span className="badge">{data.sentences.length}</span>
        </button>
        <button type="button" className={`tab${tab === 'segmentations' ? ' active' : ''}`} onClick={() => setTab('segmentations')}>
          断句 <span className="badge">{data.segmentations.length}</span>
        </button>
        <button type="button" className={`tab${tab === 'knowledge' ? ' active' : ''}`} onClick={() => setTab('knowledge')}>
          小知识 <span className="badge">{data.knowledge.length}</span>
        </button>
      </div>

      {tab === 'words' ? (
        <section className="card card-pad">
          <div className="row wrap gap-12" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div className="tabs" style={{ marginBottom: 0 }}>
              {([
                ['all', '全部'],
                ['new', '新词'],
                ['learning', '学习中'],
                ['mastered', '已掌握'],
                ['ignored', '已忽略'],
              ] as const).map(([key, label]) => (
                <button key={key} type="button" className={`tab${statusFilter === key ? ' active' : ''}`} onClick={() => setStatusFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="search-box" style={{ width: 260 }}>
              <Search size={14} />
              <input className="input" type="search" placeholder="搜索词条、词义或标签…" value={wordQuery} onChange={(e) => setWordQuery(e.target.value)} />
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>词条</th>
                  <th>词义</th>
                  <th>单词等级</th>
                  <th>状态</th>
                  <th>遇见</th>
                  <th>标签</th>
                </tr>
              </thead>
              <tbody>
                {filteredWords.map((w) => {
                  const st = STATUS_META[w.status] ?? STATUS_META.learning!;
                  return (
                    <tr key={w.id} className="lex-item" tabIndex={0} onClick={() => setWordId(w.id)} onKeyDown={(e) => { if (e.key === 'Enter') setWordId(w.id); }}>
                      <td>
                        <div className="cell-main">{w.lemma}</div>
                        <div className="cell-sub">{w.phonetic || '—'} · {w.pos || '—'}</div>
                      </td>
                      <td>{w.userDefinition || w.definition || '待 AI 释义'}</td>
                      <td>{w.level || '待 AI 标注'}</td>
                      <td><span className={`badge ${st.cls}`}>{st.label}</span></td>
                      <td>{w.encounterCount}</td>
                      <td>
                        <div className="tag-chip-list">
                          {w.tags.map((t) => (
                            <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                          ))}
                          {!w.tags.length ? <span className="small muted">—</span> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredWords.length === 0 ? (
            <div className="lib-empty">没有符合条件的词条。换个筛选条件，或去阅读器里选中单词加入词条。</div>
          ) : null}
        </section>
      ) : null}

      {tab === 'sentences' ? (
        <section>
          <div className="row wrap gap-8 sentence-subnav-row" style={{ marginBottom: 12, alignItems: 'center' }}>
            <div className="tabs sentence-subtabs">
              <button
                type="button"
                className={`tab${sentenceCategory === 'sentences' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('sentences')}
              >
                句子 <span className="badge">{data.sentences.length}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'chunks' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('chunks')}
              >
                语块 <span className="badge">{chunkEntries.length}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'cohesions' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('cohesions')}
              >
                语篇衔接 <span className="badge">{cohesionEntries.length}</span>
              </button>
            </div>
            <div className="search-box" style={{ marginLeft: 'auto', width: 280 }}>
              <Search size={14} />
              <input
                className="input"
                type="search"
                placeholder={
                  sentenceCategory === 'sentences'
                    ? '搜索句子、译文、二级笔记或标签…'
                    : sentenceCategory === 'chunks'
                      ? '搜索语块、描述或所属句子…'
                      : '搜索语篇衔接、解释或所属句子…'
                }
                value={sentenceQuery}
                onChange={(e) => setSentenceQuery(e.target.value)}
              />
            </div>
          </div>

          {sentenceCategory === 'sentences' ? (
            data.sentences.length === 0 ? (
              <div className="card card-pad lib-empty">
                还没有句子。去阅读器里选中句子右键「加入句子」，或直接添加语块 / 语篇衔接时会自动归属到对应句子。
              </div>
            ) : filteredSentences.length === 0 ? (
              <div className="card card-pad lib-empty">没有符合条件的句子。换个关键词试试。</div>
            ) : (
              <div className="col gap-12">
                {filteredSentences.map((s) => (
                  <article
                    key={s.id}
                    className="card card-pad sentence-note-card"
                    data-sentence-id={s.id}
                    onClick={() => setSentenceId(s.id)}
                  >
                    <div className="sb-quote">“{s.text}”</div>
                    {s.translation ? (
                      <div className="sentence-note-trans">{s.translation}</div>
                    ) : (
                      <div className="small muted mt-8">译文待 AI 补全，也可点开句子笔记手动填写。</div>
                    )}
                    <div className="sentence-note-children">
                      <div className="sentence-note-child-group">
                        <span className="badge badge-green">语块 {s.chunks.length}</span>
                        {s.chunks.length ? (
                          s.chunks.map((chunk) => (
                            <span className="sentence-note-child-chip" key={chunk.id}>
                              {chunk.text}
                            </span>
                          ))
                        ) : (
                          <span className="small muted">暂无</span>
                        )}
                      </div>
                      <div className="sentence-note-child-group">
                        <span className="badge badge-amber">语篇衔接 {s.cohesions.length}</span>
                        {s.cohesions.length ? (
                          s.cohesions.map((cohesion) => (
                            <span className="sentence-note-child-chip" key={cohesion.id}>
                              {cohesion.text}
                            </span>
                          ))
                        ) : (
                          <span className="small muted">暂无</span>
                        )}
                      </div>
                    </div>
                    <div
                      className="sb-meta"
                      style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
                    >
                      <span className="small muted">{s.sourceTitle ?? '来源未知'}</span>
                      {s.tags.map((t) => (
                        <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : sentenceCategory === 'chunks' ? (
            chunkEntries.length === 0 ? (
              <div className="card card-pad lib-empty">
                还没有语块。打开任意句子笔记后点击「添加语块」，或在阅读器里选中表达右键「添加语块」。
              </div>
            ) : filteredChunkEntries.length === 0 ? (
              <div className="card card-pad lib-empty">没有符合条件的语块。换个关键词试试。</div>
            ) : (
              <div className="col gap-12">
                {filteredChunkEntries.map(({ chunk, parent }) => (
                  <article
                    key={chunk.id}
                    className="card card-pad chunk-card sentence-child-card"
                    onClick={() => openChildEdit('chunk', chunk, parent)}
                  >
                    <div className="chunk-card-text">{chunk.text}</div>
                    <div className="chunk-card-desc">{chunk.description}</div>
                    <div className="sentence-parent-line">所属句子：“{parent.text}”</div>
                    <div className="sb-meta" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="badge badge-green">语块</span>
                      <span className="small muted">{chunk.sourceTitle ?? '来源未知'}</span>
                      {chunk.tags.map((t) => (
                        <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : cohesionEntries.length === 0 ? (
            <div className="card card-pad lib-empty">
              还没有语篇衔接。打开任意句子笔记后点击「添加语篇衔接」，或在阅读器里选中衔接词右键「添加语篇衔接」。
            </div>
          ) : filteredCohesionEntries.length === 0 ? (
            <div className="card card-pad lib-empty">没有符合条件的语篇衔接。换个关键词试试。</div>
          ) : (
            <div className="col gap-12">
              {filteredCohesionEntries.map(({ cohesion, parent }) => (
                <article
                  key={cohesion.id}
                  className="card card-pad cohesion-card sentence-child-card"
                  onClick={() => openChildEdit('cohesion', cohesion, parent)}
                >
                  <div className="cohesion-card-text">{cohesion.text}</div>
                  <div className="cohesion-card-desc">{cohesion.description}</div>
                  <div className="sentence-parent-line">所属句子：“{parent.text}”</div>
                  <div className="sb-meta" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="badge badge-amber">语篇衔接</span>
                    <span className="small muted">{cohesion.sourceTitle ?? '来源未知'}</span>
                    {cohesion.tags.map((t) => (
                      <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tab === 'segmentations' ? (
        <section>
          <div className="row wrap gap-8" style={{ marginBottom: 12, alignItems: 'center' }}>
            <div className="row wrap gap-6">
              <button
                type="button"
                className={`chip${segmentationTagFilter === 'all' ? ' active' : ''}`}
                onClick={() => setSegmentationTagFilter('all')}
              >
                全部
              </button>
              {segmentationTags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`chip${segmentationTagFilter === t.id ? ' active' : ''}`}
                  onClick={() => setSegmentationTagFilter(t.id)}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <div className="search-box" style={{ marginLeft: 'auto', width: 260 }}>
              <Search size={14} />
              <input
                className="input"
                type="search"
                placeholder="搜索断句、来源或标签…"
                value={segmentationQuery}
                onChange={(e) => setSegmentationQuery(e.target.value)}
              />
            </div>
          </div>
          {filteredSegmentations.length === 0 ? (
            <div className="card card-pad lib-empty">
              还没有断句分析。去阅读器里选中一句，右键点「断句分析」试试；分析结果会在这里按断句分类保存。
            </div>
          ) : (
            <div className="col gap-12">
              {filteredSegmentations.map((s) => (
                <article
                  key={s.id}
                  className="card card-pad segmentation-card"
                  onClick={() => setSegmentationId(s.id)}
                >
                  <div className="segmentation-card-text">
                    {s.parts.length
                      ? s.parts.map((part, index) => (
                          <Fragment key={`${index}-${part}`}>
                            {index > 0 ? (
                              <span className="seg-slash" aria-hidden="true">
                                {' / '}
                              </span>
                            ) : null}
                            {part}
                          </Fragment>
                        ))
                      : s.text}
                  </div>
                  <div
                    className="sb-meta"
                    style={{
                      marginTop: 10,
                      display: 'flex',
                      gap: 8,
                      flexWrap: 'wrap',
                      alignItems: 'center',
                    }}
                  >
                    <span className="badge badge-outline">断句</span>
                    <span className="small muted">{s.sourceTitle ?? '来源未知'}</span>
                    {s.tags.map((t) => (
                      <span className="tag-pill" key={t.id} title={t.path}>
                        {t.name}
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tab === 'knowledge' ? (
        <section>
          <div className="row wrap gap-8" style={{ marginBottom: 12, alignItems: 'center' }}>
            <div className="row wrap gap-6">
              <button type="button" className={`chip${knowledgeTagFilter === 'all' ? ' active' : ''}`} onClick={() => setKnowledgeTagFilter('all')}>全部</button>
              {knowledgeTags.map((t) => (
                <button key={t.id} type="button" className={`chip${knowledgeTagFilter === t.id ? ' active' : ''}`} onClick={() => setKnowledgeTagFilter(t.id)}>{t.name}</button>
              ))}
            </div>
            <div className="search-box" style={{ marginLeft: 'auto', width: 240 }}>
              <Search size={14} />
              <input className="input" type="search" placeholder="搜索小知识…" value={knowledgeQuery} onChange={(e) => setKnowledgeQuery(e.target.value)} />
            </div>
          </div>
          {filteredKnowledge.length === 0 ? (
            <div className="card card-pad lib-empty">还没有小知识。去阅读器里选中一句话，点击「记小知识」试试。</div>
          ) : (
            <div className="col gap-12">
              {filteredKnowledge.map((k) => (
                <article key={k.id} className="card card-pad knowledge-card" onClick={() => setKnowledgeId(k.id)}>
                  <div className="kb-head" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    {k.aiOptions.map((opt) => (
                      <span className="badge badge-outline" key={opt}>{opt}</span>
                    ))}
                    <span className="badge badge-ai">AI</span>
                    <span className="kb-date small muted">{k.source}</span>
                  </div>
                  <div className="kb-content mt-8" style={{ lineHeight: 1.8 }}>{k.content}</div>
                  {k.supplement ? <div className="kb-supplement mt-8"><span className="k">我的补充</span>{k.supplement}</div> : null}
                  <div className="mt-8 row wrap gap-6">
                    {k.tags.map((t) => (
                      <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                    ))}
                  </div>
                  {k.quote ? <div className="kb-quote mt-8">“{k.quote}”</div> : null}
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Word modal */}
      {word ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setWordId(null);
          }}
        >
          <div className="modal wide word-modal">
            <div className="modal-head">
              <div>
                <h3>词条详情</h3>
                <p>AI 已给出音标、词义与等级；标签来自统一标签树，可手动调整。</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setWordId(null)} aria-label="关闭"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <div className="word-modal-head">
                <div className="grow">
                  <div className="word-title-row">
                    <span className="word-modal-word">{word.lemma}</span>
                    <span className="badge badge-outline word-encounter-badge">遇见 {word.encounterCount} 次</span>
                  </div>
                  <div className="word-modal-phon">{word.phonetic || '（短语无音标）'} · {word.pos || '—'}</div>
                </div>
                <span className={`badge ${(STATUS_META[word.status] ?? STATUS_META.learning!).cls}`}>
                  {(STATUS_META[word.status] ?? STATUS_META.learning!).label}
                </span>
              </div>
              <div className="modal-section">
                <div className="modal-section-title">词义</div>
                <div className="modal-def">{word.userDefinition || word.definition || '待 AI 释义'}</div>
                {word.context ? <div className="small muted mt-8" style={{ lineHeight: 1.7 }}>语境：{word.context}</div> : null}
                {word.sourceTitle ? <div className="small muted mt-8">来源：{word.sourceTitle}</div> : null}
                {word.level ? <div className="small muted mt-8">单词等级：{word.level}</div> : null}
              </div>
              <div className="modal-section">
                <TagRow
                  tags={word.tags}
                  source={word.tagSource}
                  onEdit={() => setPicker({ kind: 'word', id: word.id, title: '为词条选择标签', selectedIds: word.tags.map((t) => t.id) })}
                />
              </div>
              <div className="modal-section">
                <div className="modal-section-title">状态</div>
                <div className="row wrap gap-8">
                  {([
                    ['learning', '学习中'],
                    ['mastered', '已掌握'],
                    ['ignored', '已忽略'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`btn btn-sm ${word.status === key ? 'btn-primary' : 'btn-ghost'}`}
                      disabled={savingStatus}
                      onClick={() => setWordStatus(key)}
                    >
                      {word.status === key ? '✓ ' : ''}{label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Sentence note modal (shared with reader) */}
      <SentenceNoteModal
        sentence={sentence}
        onClose={() => setSentenceId(null)}
        onSaveSentence={saveSentenceNote}
        onDeleteSentence={deleteSentenceNote}
        onEditTags={(target) =>
          setPicker({
            kind: 'sentence',
            id: target.id,
            title: '为句子选择标签',
            selectedIds: target.tags.map((t) => t.id),
          })
        }
        onAddChild={openSentenceChildCreate}
        onEditChild={(kind, child) => {
          if (sentence) openChildEdit(kind, child, sentence);
        }}
        onDeleteChild={deleteChildNote}
      />

      {/* Segmentation modal */}
      {segmentation ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !deletingSegmentation) setSegmentationId(null);
          }}
        >
          <div className="modal medium" style={{ maxWidth: 620 }}>
            <div className="modal-head">
              <div>
                <h3>断句详情</h3>
                <p>用 / 标出句子中各部分的切分位置；标签可手动调整。</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                disabled={deletingSegmentation}
                onClick={() => setSegmentationId(null)}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="modal-section" style={{ marginTop: 0 }}>
                <div className="modal-section-title">原句</div>
                <div className="kb-view-quote" style={{ marginTop: 0 }}>{segmentation.text}</div>
              </div>
              <div className="modal-section">
                <div className="modal-section-title">断句切分</div>
                <div className="segmentation-view-text">
                  {segmentation.parts.length
                    ? segmentation.parts.map((part, index) => (
                        <Fragment key={`${index}-${part}`}>
                          {index > 0 ? (
                            <span className="seg-slash" aria-hidden="true">
                              {' / '}
                            </span>
                          ) : null}
                          {part}
                        </Fragment>
                      ))
                    : segmentation.text}
                </div>
              </div>
              {segmentation.context && segmentation.context !== segmentation.text ? (
                <div className="modal-section">
                  <div className="modal-section-title">原文语境</div>
                  <div className="kb-view-quote" style={{ marginTop: 0 }}>{segmentation.context}</div>
                </div>
              ) : null}
              <div className="modal-section">
                <TagRow
                  tags={segmentation.tags}
                  source={segmentation.tagSource}
                  onEdit={() =>
                    setPicker({
                      kind: 'segmentation',
                      id: segmentation.id,
                      title: '为断句选择标签',
                      selectedIds: segmentation.tags.map((t) => t.id),
                    })
                  }
                />
              </div>
              {segmentation.sourceTitle ? (
                <div className="small muted mt-8">来源：{segmentation.sourceTitle}</div>
              ) : null}
              <div className="modal-foot" style={{ padding: '16px 0 0' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ color: 'var(--red)' }}
                  disabled={deletingSegmentation}
                  onClick={() => void deleteSegmentation(segmentation.id)}
                >
                  {deletingSegmentation ? '删除中…' : '删除断句'}
                </button>
                <span style={{ marginRight: 'auto' }} />
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={deletingSegmentation}
                  onClick={() => setSegmentationId(null)}
                >
                  关闭
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Knowledge modal */}
      {knowledge ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setKnowledgeId(null);
          }}
        >
          <div className="modal medium">
            <div className="modal-head">
              <div>
                <h3>小知识</h3>
                <p>复习时读一读即可，不进入 FSRS 队列；AI 内容可加自己的补充。</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setKnowledgeId(null)} aria-label="关闭"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <div className="row wrap gap-6" style={{ marginBottom: 10 }}>
                {knowledge.aiOptions.map((opt) => (
                  <span className="badge badge-outline" key={opt}>{opt}</span>
                ))}
                <span className="badge badge-ai">AI 已生成</span>
                <span className="small muted">{knowledge.source}</span>
              </div>
              {knowledge.aiBlocks.map((b, idx) => (
                <div className="kb-view-block" key={`${b.type}-${idx}`}>
                  <div className="k">{b.type} <span className="badge badge-ai">AI</span></div>
                  <div>{b.text}</div>
                </div>
              ))}
              {knowledge.supplement ? (
                <div className="kb-view-supplement">
                  <div className="k">我的补充</div>
                  <div>{knowledge.supplement}</div>
                </div>
              ) : null}
              <div className="modal-section">
                <TagRow
                  tags={knowledge.tags}
                  source={knowledge.tagSource}
                  onEdit={() => setPicker({ kind: 'knowledge', id: knowledge.id, title: '为小知识选择标签', selectedIds: knowledge.tags.map((t) => t.id) })}
                />
              </div>
              {knowledge.quote ? (
                <div className="kb-view-quote" style={{ marginTop: 12 }}>
                  <div className="k">原文摘录</div>“{knowledge.quote}”
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Shared child note modal for 语块 / 语篇衔接 */}
      <ChildNoteModal
        modal={childModal}
        context={childModalContext ?? undefined}
        onClose={() => setChildModal(null)}
        onSubmit={saveChildNote}
        onEditTags={(target) =>
          setPicker({
            kind: target.kind,
            id: target.id,
            title: target.title,
            selectedIds: target.tags.map((t) => t.id),
          })
        }
      />

      <TagPicker
        open={!!picker}
        title={picker?.title}
        subtitle="来自统一标签树 · 可多选；AI 初始推荐，可手动调整"
        selectedIds={picker?.selectedIds ?? []}
        onClose={() => setPicker(null)}
        onSave={saveTagSelection}
        onChanged={() => router.refresh()}
      />
    </>
  );
}
