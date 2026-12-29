'use client';

import { Fragment, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import {
  ChildNoteModal,
  PatternAnalysisNoteModal,
  SegmentationNoteModal,
  SentenceUnderstandingModal,
  TenseAnalysisNoteModal,
  type ChildNoteDraft,
  type ChildNoteModalState,
  type SentenceChildKind,
} from '@/components/SentenceNotes';
import { Markdown } from '@/components/Markdown';
import { hasSentenceUnderstanding } from '@/shared/sentence-understanding';
import { TagPicker } from '@/components/TagPicker';
import { toast } from '@/components/toast';
import type {
  NotebookCohesionDto,
  NotebookDataDto,
  NotebookSegmentationDto,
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
      kind: 'word' | 'sentence' | 'knowledge' | 'cohesion' | 'segmentation' | 'tense' | 'pattern';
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
  const [tab, setTab] = useState<'words' | 'sentences' | 'knowledge'>('words');
  const [wordQuery, setWordQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sentenceQuery, setSentenceQuery] = useState('');
  const [sentenceCategory, setSentenceCategory] = useState<
    'sentences' | 'cohesions' | 'segmentations' | 'tense' | 'pattern'
  >('sentences');
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [knowledgeTagFilter, setKnowledgeTagFilter] = useState('all');
  const [wordId, setWordId] = useState<string | null>(null);
  const [sentenceId, setSentenceId] = useState<string | null>(null);
  const [segmentationViewId, setSegmentationViewId] = useState<string | null>(null);
  const [tenseViewId, setTenseViewId] = useState<string | null>(null);
  const [patternViewId, setPatternViewId] = useState<string | null>(null);
  const [knowledgeId, setKnowledgeId] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [childModal, setChildModal] = useState<ChildNoteModalState | null>(null);
  const [childModalContext, setChildModalContext] = useState<string | null>(null);

  const word = data.words.find((w) => w.id === wordId) ?? null;
  const sentence = data.sentences.find((s) => s.id === sentenceId) ?? null;
  const knowledge = data.knowledge.find((k) => k.id === knowledgeId) ?? null;

  const cohesionEntries = useMemo(
    () =>
      data.sentences.flatMap((parent) =>
        parent.cohesions.map((cohesion) => ({ cohesion, parent })),
      ),
    [data.sentences],
  );
  const segmentationEntries = useMemo(
    () =>
      data.sentences.flatMap((parent) =>
        parent.segmentations.map((segmentation) => ({ segmentation, parent })),
      ),
    [data.sentences],
  );
  const segmentationView =
    segmentationEntries.find(({ segmentation }) => segmentation.id === segmentationViewId) ??
    null;
  const tenseView = data.tenseAnalyses.find((item) => item.id === tenseViewId) ?? null;
  const patternView = data.patternAnalyses.find((item) => item.id === patternViewId) ?? null;

  const filteredWords = useMemo(() => {
    const q = wordQuery.trim().toLowerCase();
    return data.words.filter((w) => {
      if (statusFilter !== 'all' && w.status !== statusFilter) return false;
      if (!q) return true;
      return `${w.lemma} ${w.definition ?? ''} ${w.tags.map((t) => t.name).join(' ')}`.toLowerCase().includes(q);
    });
  }, [data.words, statusFilter, wordQuery]);

  const sentenceUnderstandings = useMemo(
    () => data.sentences.filter(hasSentenceUnderstanding),
    [data.sentences],
  );

  const filteredSentences = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    if (!q) return sentenceUnderstandings;
    return sentenceUnderstandings.filter((sentence) =>
      `${sentence.text} ${sentence.translation ?? ''} ${sentence.explanation ?? ''} ${sentence.sourceTitle ?? ''} ${sentence.tags.map((tag) => tag.name).join(' ')}`
        .toLowerCase()
        .includes(q),
    );
  }, [sentenceUnderstandings, sentenceQuery]);

  const filteredCohesionEntries = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    return cohesionEntries.filter(({ cohesion, parent }) => {
      if (!q) return true;
      return `${cohesion.text} ${cohesion.description} ${cohesion.context ?? ''} ${parent.text} ${cohesion.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [cohesionEntries, sentenceQuery]);

  const filteredSegmentationEntries = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    return segmentationEntries.filter(({ segmentation, parent }) => {
      if (!q) return true;
      return `${segmentation.text} ${segmentation.parts.join(' ')} ${segmentation.context ?? ''} ${parent.text} ${segmentation.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [segmentationEntries, sentenceQuery]);

  const filteredTenseEntries = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    if (!q) return data.tenseAnalyses;
    return data.tenseAnalyses.filter((item) =>
      `${item.text} ${item.focus} ${item.translation ?? ''} ${item.analysis} ${item.sourceTitle ?? ''} ${item.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q),
    );
  }, [data.tenseAnalyses, sentenceQuery]);

  const filteredPatternEntries = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    if (!q) return data.patternAnalyses;
    return data.patternAnalyses.filter((item) =>
      `${item.text} ${item.focus} ${item.translation ?? ''} ${item.analysis} ${item.sourceTitle ?? ''} ${item.tags.map((t) => t.name).join(' ')}`
        .toLowerCase()
        .includes(q),
    );
  }, [data.patternAnalyses, sentenceQuery]);

  const knowledgeTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const k of data.knowledge) for (const t of k.tags) map.set(t.id, t.name);
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [data.knowledge]);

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

  function openWord(id: string) {
    setWordId(id);
  }

  function closeWord() {
    setWordId(null);
  }

  function openKnowledgeItem(id: string) {
    setKnowledgeId(id);
  }

  function closeKnowledgeItem() {
    setKnowledgeId(null);
  }

  function openChildEdit(
    kind: SentenceChildKind,
    child: NotebookCohesionDto,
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
      initialExample: child.example ?? parent.context ?? parent.text,
      tags: child.tags,
      tagSource: child.tagSource,
    });
    setChildModalContext(parent.context ?? null);
  }

  async function saveChildNote(draft: ChildNoteDraft) {
    if (!childModal) return;
    const endpoint = '/api/cohesions';
    if (childModal.mode === 'create') {
      if (!childModal.contentId) throw new Error('缺少所属文章');
      await clientFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          contentId: childModal.contentId,
          text: draft.text,
          description: draft.description,
          example: draft.example,
          context: childModalContext ?? undefined,
          sentenceId: childModal.sentenceId,
          sentenceText: childModal.sentenceText,
        }),
      });
      toast('已添加语篇衔接，已归属到句子笔记');
    } else {
      if (!childModal.id) throw new Error('缺少要修改的笔记');
      await clientFetch(`${endpoint}/${childModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          text: draft.text,
          description: draft.description,
          example: draft.example,
        }),
      });
      toast('已保存语篇衔接');
    }
    router.refresh();
  }

  async function deleteChildNote(_kind: SentenceChildKind, child: { id: string }) {
    await clientFetch(`/api/cohesions/${child.id}`, { method: 'DELETE' });
    toast('已删除语篇衔接');
    router.refresh();
  }

  async function saveSentenceNote(
    id: string,
    input: { text: string; translation: string | null; explanation: string | null },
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
    toast('已删除句子及它的语篇衔接、断句、时态分析和句式框架');
    router.refresh();
  }

  async function deleteSegmentationForSentence(segmentation: NotebookSegmentationDto) {
    await clientFetch(`/api/segmentations/${segmentation.id}`, { method: 'DELETE' });
    toast('已删除断句');
    router.refresh();
  }

  async function saveTenseNote(
    id: string,
    input: { focus: string; focusText: string | null; translation: string | null; analysis: string },
  ) {
    await clientFetch(`/api/tense-analyses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    toast('已保存时态分析');
    router.refresh();
  }

  async function deleteTenseNote(id: string) {
    await clientFetch(`/api/tense-analyses/${id}`, { method: 'DELETE' });
    setTenseViewId(null);
    toast('已删除时态分析');
    router.refresh();
  }

  async function savePatternNote(
    id: string,
    input: { focus: string; focusText: string | null; translation: string | null; analysis: string },
  ) {
    await clientFetch(`/api/pattern-analyses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    toast('已保存句式框架');
    router.refresh();
  }

  async function deletePatternNote(id: string) {
    await clientFetch(`/api/pattern-analyses/${id}`, { method: 'DELETE' });
    setPatternViewId(null);
    toast('已删除句式框架');
    router.refresh();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">笔记本 · Notebook</div>
          <h1>词条、句子和小知识，都收在一个本子里。</h1>
        </div>
      </div>

      <div className="tabs mb-16">
        <button type="button" className={`tab${tab === 'words' ? ' active' : ''}`} onClick={() => setTab('words')}>
          词条 <span className="badge">{data.words.length}</span>
        </button>
        <button type="button" className={`tab${tab === 'sentences' ? ' active' : ''}`} onClick={() => setTab('sentences')}>
          句子 <span className="badge">{data.sentences.length}</span>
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
                    <tr key={w.id} className="lex-item" tabIndex={0} onClick={() => openWord(w.id)} onKeyDown={(e) => { if (e.key === 'Enter') openWord(w.id); }}>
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
            <div className="lib-empty">暂无内容</div>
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
                句子理解 <span className="badge">{sentenceUnderstandings.length}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'cohesions' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('cohesions')}
              >
                语篇衔接 <span className="badge">{cohesionEntries.length}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'segmentations' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('segmentations')}
              >
                断句 <span className="badge">{segmentationEntries.length}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'tense' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('tense')}
              >
                时态分析 <span className="badge">{data.tenseAnalyses.length}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'pattern' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('pattern')}
              >
                句式框架 <span className="badge">{data.patternAnalyses.length}</span>
              </button>
            </div>
            <div className="search-box" style={{ marginLeft: 'auto', width: 280 }}>
              <Search size={14} />
              <input
                className="input"
                type="search"
                placeholder={
                  sentenceCategory === 'sentences'
                    ? '搜索句子理解、译文或解析…'
                    : sentenceCategory === 'cohesions'
                      ? '搜索语篇衔接、解释或所属句子…'
                      : sentenceCategory === 'tense'
                        ? '搜索时态分析、焦点、原句或解析…'
                        : sentenceCategory === 'pattern'
                          ? '搜索句式框架、焦点、原句或解析…'
                          : '搜索断句、切分或所属句子…'
                }
                value={sentenceQuery}
                onChange={(e) => setSentenceQuery(e.target.value)}
              />
            </div>
          </div>

          {sentenceCategory === 'sentences' ? (
            sentenceUnderstandings.length === 0 ? (
              <div className="card card-pad lib-empty">暂无内容</div>
            ) : filteredSentences.length === 0 ? (
              <div className="card card-pad lib-empty">没有符合条件的内容</div>
            ) : (
              <div className="col gap-12">
                {filteredSentences.map((s) => (
                  <article
                    key={s.id}
                    className="card card-pad sentence-note-card"
                    onClick={() => setSentenceId(s.id)}
                  >
                    <div className="sentence-note-quote">{s.text}</div>
                    {s.translation ? (
                      <div className="sentence-note-trans">
                        <div className="k">译文</div>
                        {s.translation}
                      </div>
                    ) : null}
                    {s.explanation ? (
                      <div className="sentence-note-explain">
                        <div className="k">句子理解</div>
                        <Markdown text={s.explanation} />
                      </div>
                    ) : null}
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
                      <span className="badge badge-green">句子理解</span>
                      <span className="small muted">{s.sourceTitle ?? '来源未知'}</span>
                      <span className="small muted">
                        语篇衔接 {s.cohesions.length} · 断句 {s.segmentations.length} · 时态{' '}
                        {s.tenseAnalyses.length} · 句式 {s.patternAnalyses.length}
                      </span>
                      {s.tags.map((t) => (
                        <span className="tag-pill" key={t.id} title={t.path}>
                          {t.name}
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : sentenceCategory === 'cohesions' ? (
            cohesionEntries.length === 0 ? (
              <div className="card card-pad lib-empty">
                暂无内容
              </div>
            ) : filteredCohesionEntries.length === 0 ? (
              <div className="card card-pad lib-empty">没有符合条件的内容</div>
            ) : (
              <div className="col gap-12">
                {filteredCohesionEntries.map(({ cohesion, parent }) => (
                  <article
                    key={cohesion.id}
                    className="card card-pad cohesion-card sentence-child-card"
                    onClick={() => openChildEdit('cohesion', cohesion, parent)}
                  >
                  <div className="cohesion-card-text">{cohesion.text}</div>
                  <Markdown className="cohesion-card-desc" text={cohesion.description} />
                    <div className="sentence-parent-line">所属句子：“{parent.text}”</div>
                    <div className="sb-meta" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="badge badge-amber">语篇衔接</span>
                      <span className="small muted">{cohesion.sourceTitle ?? '来源未知'}</span>
                      <button
                        type="button"
                        className="link"
                        style={{ border: 0, background: 'transparent', padding: 0, fontFamily: 'inherit', fontSize: 'inherit', cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSentenceId(parent.id);
                        }}
                      >
                        句子理解
                      </button>
                      {cohesion.tags.map((t) => (
                        <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : sentenceCategory === 'segmentations' ? (
            segmentationEntries.length === 0 ? (
              <div className="card card-pad lib-empty">
                暂无内容
              </div>
            ) : filteredSegmentationEntries.length === 0 ? (
              <div className="card card-pad lib-empty">没有符合条件的内容</div>
            ) : (
              <div className="col gap-12">
                {filteredSegmentationEntries.map(({ segmentation, parent }) => (
                  <article
                    key={segmentation.id}
                    className="card card-pad segmentation-card sentence-child-card"
                    onClick={() => setSegmentationViewId(segmentation.id)}
                  >
                    <div className="segmentation-card-text">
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
                    <div className="sentence-parent-line">所属句子：“{parent.text}”</div>
                    <div className="sb-meta" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="badge badge-outline">断句</span>
                      <span className="small muted">{segmentation.sourceTitle ?? '来源未知'}</span>
                      {segmentation.tags.map((t) => (
                        <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : sentenceCategory === 'tense' ? (
            data.tenseAnalyses.length === 0 ? (
              <div className="card card-pad lib-empty">暂无内容</div>
            ) : filteredTenseEntries.length === 0 ? (
              <div className="card card-pad lib-empty">没有符合条件的内容</div>
            ) : (
              <div className="col gap-12">
                {filteredTenseEntries.map((item) => (
                  <article
                    key={item.id}
                    className="card card-pad sentence-child-card"
                    onClick={() => setTenseViewId(item.id)}
                  >
                    <div className="sentence-note-quote">{item.text}</div>
                    {item.focus ? (
                      <div className="sentence-note-explain">
                        <div className="k">时态焦点</div>
                        <div>为什么要用：{item.focus}</div>
                      </div>
                    ) : null}
                    {item.translation ? (
                      <div className="sentence-note-trans">
                        <div className="k">译文</div>
                        {item.translation}
                      </div>
                    ) : null}
                    <div className="sentence-note-explain">
                      <div className="k">时态分析</div>
                      <Markdown text={item.analysis} />
                    </div>
                    <div className="sb-meta" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="badge badge-amber">时态分析</span>
                      <span className="small muted">{item.sourceTitle ?? '来源未知'}</span>
                      {item.tags.map((t) => (
                        <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : data.patternAnalyses.length === 0 ? (
            <div className="card card-pad lib-empty">暂无内容</div>
          ) : filteredPatternEntries.length === 0 ? (
            <div className="card card-pad lib-empty">没有符合条件的内容</div>
          ) : (
            <div className="col gap-12">
              {filteredPatternEntries.map((item) => (
                <article
                  key={item.id}
                  className="card card-pad sentence-child-card"
                  onClick={() => setPatternViewId(item.id)}
                >
                  <div className="sentence-note-quote">{item.text}</div>
                  {item.focus ? (
                    <div className="sentence-note-explain">
                      <div className="k">句式焦点</div>
                      <div>句式框架：{item.focus}</div>
                    </div>
                  ) : null}
                  {item.translation ? (
                    <div className="sentence-note-trans">
                      <div className="k">译文</div>
                      {item.translation}
                    </div>
                  ) : null}
                  <div className="sentence-note-explain">
                    <div className="k">句式框架分析</div>
                    <Markdown text={item.analysis} />
                  </div>
                  <div className="sb-meta" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="badge badge-green">句式框架</span>
                    <span className="small muted">{item.sourceTitle ?? '来源未知'}</span>
                    {item.tags.map((t) => (
                      <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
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
            <div className="card card-pad lib-empty">暂无内容</div>
          ) : (
            <div className="col gap-12">
              {filteredKnowledge.map((k) => (
                <article key={k.id} className="card card-pad knowledge-card" onClick={() => openKnowledgeItem(k.id)}>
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
            if (e.target === e.currentTarget) closeWord();
          }}
        >
          <div className="modal wide word-modal">
            <div className="modal-head">
              <div>
                <h3>词条详情</h3>
              </div>
              <button type="button" className="icon-btn" onClick={closeWord} aria-label="关闭"><X size={16} /></button>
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

      {sentence ? (
        <SentenceUnderstandingModal
          key={sentence.id}
          mode="view"
          sentence={sentence.text}
          initialTranslation={sentence.translation ?? ''}
          initialExplanation={sentence.explanation ?? ''}
          onSave={async (draft) => {
            await saveSentenceNote(sentence.id, {
              text: sentence.text,
              translation: draft.translation || null,
              explanation: draft.explanation || null,
            });
          }}
          onDelete={async () => {
            await deleteSentenceNote(sentence.id);
          }}
          onClose={() => setSentenceId(null)}
        />
      ) : null}

      {segmentationView ? (
        <SegmentationNoteModal
          mode="view"
          sentence={segmentationView.segmentation.text}
          parts={segmentationView.segmentation.parts}
          onDelete={async () => {
            await deleteSegmentationForSentence(segmentationView.segmentation);
            setSegmentationViewId(null);
          }}
          onClose={() => setSegmentationViewId(null)}
        />
      ) : null}

      {tenseView ? (
        <TenseAnalysisNoteModal
          key={tenseView.id}
          item={tenseView}
          onSave={async (input) => {
            await saveTenseNote(tenseView.id, input);
          }}
          onDelete={async () => {
            await deleteTenseNote(tenseView.id);
          }}
          onEditTags={() =>
            setPicker({
              kind: 'tense',
              id: tenseView.id,
              title: '为时态分析选择标签',
              selectedIds: tenseView.tags.map((t) => t.id),
            })
          }
          onClose={() => setTenseViewId(null)}
        />
      ) : null}

      {patternView ? (
        <PatternAnalysisNoteModal
          key={patternView.id}
          item={patternView}
          onSave={async (input) => {
            await savePatternNote(patternView.id, input);
          }}
          onDelete={async () => {
            await deletePatternNote(patternView.id);
          }}
          onEditTags={() =>
            setPicker({
              kind: 'pattern',
              id: patternView.id,
              title: '为句式框架选择标签',
              selectedIds: patternView.tags.map((t) => t.id),
            })
          }
          onClose={() => setPatternViewId(null)}
        />
      ) : null}

      {/* Knowledge modal */}
      {knowledge ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeKnowledgeItem();
          }}
        >
          <div className="modal medium">
            <div className="modal-head">
              <div>
                <h3>小知识</h3>
              </div>
              <button type="button" className="icon-btn" onClick={closeKnowledgeItem} aria-label="关闭"><X size={16} /></button>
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

      {/* Child note modal for 语篇衔接 */}
      <ChildNoteModal
        modal={childModal}
        context={childModalContext ?? undefined}
        onClose={() => setChildModal(null)}
        onSubmit={saveChildNote}
        onDelete={
          childModal?.mode === 'edit' && childModal.id
            ? async () => {
                if (!childModal.id) return;
                await deleteChildNote(childModal.kind, { id: childModal.id });
              }
            : undefined
        }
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
