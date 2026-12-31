'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { Pagination } from '@/components/Pagination';
import {
  SegmentationNoteModal,
  SentenceUnderstandingModal,
  TenseAnalysisNoteModal,
} from '@/components/SentenceNotes';
import { Markdown } from '@/components/Markdown';
import { TagPicker } from '@/components/TagPicker';
import { toast } from '@/components/toast';
import type {
  NotebookCountsDto,
  NotebookKnowledgeDto,
  NotebookKnowledgePageDto,
  NotebookSegmentationEntryDto,
  NotebookSegmentationPageDto,
  NotebookTenseAnalysisDto,
  NotebookTensePageDto,
  NotebookUnderstandingDetailDto,
  NotebookUnderstandingPageDto,
  NotebookWordDto,
  NotebookWordPageDto,
  TagItemDto,
} from '@/shared/dto';

const PAGE_SIZE = 15;

const STATUS_META: Record<string, { label: string; cls: string }> = {
  new: { label: '新词', cls: 'badge-outline' },
  learning: { label: '学习中', cls: 'badge-amber' },
  mastered: { label: '已掌握', cls: 'badge-green' },
  ignored: { label: '已忽略', cls: 'badge-outline' },
};

type PickerTarget =
  | {
      kind: 'word' | 'knowledge' | 'segmentation' | 'tense';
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

export function NotebookClient({
  initialWords,
  initialUnderstandings,
  initialSegmentations,
  initialTense,
  initialKnowledge,
}: {
  initialWords: NotebookWordPageDto;
  initialUnderstandings: NotebookUnderstandingPageDto;
  initialSegmentations: NotebookSegmentationPageDto;
  initialTense: NotebookTensePageDto;
  initialKnowledge: NotebookKnowledgePageDto;
}) {
  const [tab, setTab] = useState<'words' | 'sentences' | 'knowledge'>('words');
  const [wordQuery, setWordQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sentenceQuery, setSentenceQuery] = useState('');
  const [sentenceCategory, setSentenceCategory] = useState<
    'sentences' | 'segmentations' | 'tense'
  >('sentences');
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [knowledgeTagFilter, setKnowledgeTagFilter] = useState('all');

  const [wordsData, setWordsData] = useState(initialWords);
  const [understandingsData, setUnderstandingsData] = useState(initialUnderstandings);
  const [segmentationsData, setSegmentationsData] = useState(initialSegmentations);
  const [tenseData, setTenseData] = useState(initialTense);
  const [knowledgeData, setKnowledgeData] = useState(initialKnowledge);
  const [counts, setCounts] = useState<NotebookCountsDto>(initialWords.counts);
  const [wordPage, setWordPage] = useState(1);
  const [understandingPage, setUnderstandingPage] = useState(1);
  const [segmentationPage, setSegmentationPage] = useState(1);
  const [tensePage, setTensePage] = useState(1);
  const [knowledgePage, setKnowledgePage] = useState(1);
  const [loadingWords, setLoadingWords] = useState(false);
  const [loadingUnderstandings, setLoadingUnderstandings] = useState(false);
  const [loadingSegmentations, setLoadingSegmentations] = useState(false);
  const [loadingTense, setLoadingTense] = useState(false);
  const [loadingKnowledge, setLoadingKnowledge] = useState(false);

  const [wordView, setWordView] = useState<NotebookWordDto | null>(null);
  const [understandingView, setUnderstandingView] =
    useState<NotebookUnderstandingDetailDto | null>(null);
  const [segmentationView, setSegmentationView] =
    useState<NotebookSegmentationEntryDto | null>(null);
  const [tenseView, setTenseView] = useState<NotebookTenseAnalysisDto | null>(null);
  const [knowledgeView, setKnowledgeView] = useState<NotebookKnowledgeDto | null>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const [savingStatus, setSavingStatus] = useState(false);

  const loadWords = useCallback(async (page: number, status: string, query: string) => {
    setLoadingWords(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
        status,
        q: query,
      });
      const data = await clientFetch<NotebookWordPageDto>(
        `/api/notebook/words?${params.toString()}`,
      );
      setWordsData(data);
      setCounts(data.counts);
      if (data.page !== page) setWordPage(data.page);
      return data;
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载词条失败', 'warn');
      return null;
    } finally {
      setLoadingWords(false);
    }
  }, []);

  const loadUnderstandings = useCallback(async (page: number, query: string) => {
    setLoadingUnderstandings(true);
    try {
      const params = new URLSearchParams({
        category: 'sentences',
        page: String(page),
        pageSize: String(PAGE_SIZE),
        q: query,
      });
      const data = await clientFetch<NotebookUnderstandingPageDto>(
        `/api/notebook/sentences?${params.toString()}`,
      );
      setUnderstandingsData(data);
      setCounts(data.counts);
      if (data.page !== page) setUnderstandingPage(data.page);
      return data;
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载句子理解失败', 'warn');
      return null;
    } finally {
      setLoadingUnderstandings(false);
    }
  }, []);

  const loadSegmentations = useCallback(async (page: number, query: string) => {
    setLoadingSegmentations(true);
    try {
      const params = new URLSearchParams({
        category: 'segmentations',
        page: String(page),
        pageSize: String(PAGE_SIZE),
        q: query,
      });
      const data = await clientFetch<NotebookSegmentationPageDto>(
        `/api/notebook/sentences?${params.toString()}`,
      );
      setSegmentationsData(data);
      setCounts(data.counts);
      if (data.page !== page) setSegmentationPage(data.page);
      return data;
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载断句失败', 'warn');
      return null;
    } finally {
      setLoadingSegmentations(false);
    }
  }, []);

  const loadTense = useCallback(async (page: number, query: string) => {
    setLoadingTense(true);
    try {
      const params = new URLSearchParams({
        category: 'tense',
        page: String(page),
        pageSize: String(PAGE_SIZE),
        q: query,
      });
      const data = await clientFetch<NotebookTensePageDto>(
        `/api/notebook/sentences?${params.toString()}`,
      );
      setTenseData(data);
      setCounts(data.counts);
      if (data.page !== page) setTensePage(data.page);
      return data;
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载时态分析失败', 'warn');
      return null;
    } finally {
      setLoadingTense(false);
    }
  }, []);

  const loadKnowledge = useCallback(async (page: number, query: string, tagId: string) => {
    setLoadingKnowledge(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
        q: query,
      });
      if (tagId && tagId !== 'all') params.set('tagId', tagId);
      const data = await clientFetch<NotebookKnowledgePageDto>(
        `/api/notebook/knowledge?${params.toString()}`,
      );
      setKnowledgeData(data);
      setCounts(data.counts);
      if (data.page !== page) setKnowledgePage(data.page);
      return data;
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载小知识失败', 'warn');
      return null;
    } finally {
      setLoadingKnowledge(false);
    }
  }, []);

  const wordsMounted = useRef(false);
  useEffect(() => {
    if (!wordsMounted.current) {
      wordsMounted.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void loadWords(wordPage, statusFilter, wordQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [wordPage, statusFilter, wordQuery, loadWords]);

  const knowledgeMounted = useRef(false);
  useEffect(() => {
    if (!knowledgeMounted.current) {
      knowledgeMounted.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void loadKnowledge(knowledgePage, knowledgeQuery, knowledgeTagFilter);
    }, 200);
    return () => clearTimeout(timer);
  }, [knowledgePage, knowledgeQuery, knowledgeTagFilter, loadKnowledge]);

  const understandingMounted = useRef(false);
  useEffect(() => {
    if (sentenceCategory !== 'sentences') return;
    if (!understandingMounted.current) {
      understandingMounted.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void loadUnderstandings(understandingPage, sentenceQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [sentenceCategory, understandingPage, sentenceQuery, loadUnderstandings]);

  useEffect(() => {
    if (sentenceCategory !== 'segmentations') return;
    const timer = setTimeout(() => {
      void loadSegmentations(segmentationPage, sentenceQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [sentenceCategory, segmentationPage, sentenceQuery, loadSegmentations]);

  useEffect(() => {
    if (sentenceCategory !== 'tense') return;
    const timer = setTimeout(() => {
      void loadTense(tensePage, sentenceQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [sentenceCategory, tensePage, sentenceQuery, loadTense]);

  async function refreshAll() {
    await Promise.all([
      loadWords(wordPage, statusFilter, wordQuery),
      loadUnderstandings(understandingPage, sentenceQuery),
      loadSegmentations(segmentationPage, sentenceQuery),
      loadTense(tensePage, sentenceQuery),
      loadKnowledge(knowledgePage, knowledgeQuery, knowledgeTagFilter),
    ]);
  }

  async function saveTagSelection(ids: string[]) {
    if (!picker) return;
    const target = picker;
    await clientFetch(`/api/materials/${target.kind}/${target.id}/tags`, {
      method: 'PATCH',
      body: JSON.stringify({ tagIds: ids }),
    });
    toast('已保存标签');
    if (target.kind === 'word') {
      const data = await loadWords(wordPage, statusFilter, wordQuery);
      if (data && wordView) {
        setWordView(data.items.find((item) => item.id === wordView.id) ?? wordView);
      }
    } else if (target.kind === 'knowledge') {
      const data = await loadKnowledge(knowledgePage, knowledgeQuery, knowledgeTagFilter);
      if (data && knowledgeView) {
        setKnowledgeView(data.items.find((item) => item.id === knowledgeView.id) ?? knowledgeView);
      }
    } else if (target.kind === 'segmentation') {
      const data = await loadSegmentations(segmentationPage, sentenceQuery);
      if (data && segmentationView) {
        setSegmentationView(
          data.items.find((item) => item.id === segmentationView.id) ?? segmentationView,
        );
      }
    } else if (target.kind === 'tense') {
      const data = await loadTense(tensePage, sentenceQuery);
      if (data && tenseView) {
        setTenseView(data.items.find((item) => item.id === tenseView.id) ?? tenseView);
      }
    }
  }

  async function setWordStatus(next: string) {
    if (!wordView) return;
    setSavingStatus(true);
    try {
      await clientFetch(`/api/words/${wordView.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      toast('已更新词条状态');
      setWordView((current) => (current ? { ...current, status: next } : current));
      const data = await loadWords(wordPage, statusFilter, wordQuery);
      if (data) {
        setWordView(data.items.find((item) => item.id === wordView.id) ?? wordView);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '更新失败', 'warn');
    } finally {
      setSavingStatus(false);
    }
  }

  function openWord(item: NotebookWordDto) {
    setWordView(item);
  }

  function closeWord() {
    setWordView(null);
  }

  function openKnowledgeItem(item: NotebookKnowledgeDto) {
    setKnowledgeView(item);
  }

  function closeKnowledgeItem() {
    setKnowledgeView(null);
  }

  async function openUnderstanding(id: string) {
    try {
      const data = await clientFetch<NotebookUnderstandingDetailDto>(
        `/api/understandings/${id}`,
      );
      setUnderstandingView(data);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载句子理解失败', 'warn');
    }
  }

  async function saveUnderstandingNote(
    id: string,
    input: {
      translation: string | null;
      explanation: string | null;
      focus: string;
      focusText: string | null;
    },
  ) {
    await clientFetch(`/api/understandings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    toast('已保存句子理解');
    await loadUnderstandings(understandingPage, sentenceQuery);
  }

  async function deleteUnderstandingNote(id: string) {
    await clientFetch(`/api/understandings/${id}`, { method: 'DELETE' });
    setUnderstandingView(null);
    toast('已删除句子理解');
    await loadUnderstandings(understandingPage, sentenceQuery);
  }

  async function deleteSegmentationForSentence(segmentation: NotebookSegmentationEntryDto) {
    await clientFetch(`/api/segmentations/${segmentation.id}`, { method: 'DELETE' });
    setSegmentationView(null);
    toast('已删除断句');
    await loadSegmentations(segmentationPage, sentenceQuery);
  }

  async function saveTenseNote(
    id: string,
    input: { focus: string; focusText: string | null; analysis: string },
  ) {
    await clientFetch(`/api/tense-analyses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    toast('已保存时态分析');
    const data = await loadTense(tensePage, sentenceQuery);
    if (data && tenseView) {
      setTenseView(data.items.find((item) => item.id === tenseView.id) ?? tenseView);
    }
  }

  async function deleteTenseNote(id: string) {
    await clientFetch(`/api/tense-analyses/${id}`, { method: 'DELETE' });
    setTenseView(null);
    toast('已删除时态分析');
    await loadTense(tensePage, sentenceQuery);
  }

  async function refreshAfterTagChange() {
    await refreshAll();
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
          词条 <span className="badge">{counts.words}</span>
        </button>
        <button type="button" className={`tab${tab === 'sentences' ? ' active' : ''}`} onClick={() => setTab('sentences')}>
          句子 <span className="badge">{counts.sentences}</span>
        </button>
        <button type="button" className={`tab${tab === 'knowledge' ? ' active' : ''}`} onClick={() => setTab('knowledge')}>
          小知识 <span className="badge">{counts.knowledge}</span>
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
                <button key={key} type="button" className={`tab${statusFilter === key ? ' active' : ''}`} onClick={() => { setStatusFilter(key); setWordPage(1); }}>
                  {label}
                </button>
              ))}
            </div>
            <div className="search-box" style={{ width: 260 }}>
              <Search size={14} />
              <input className="input" type="search" placeholder="搜索词条、词义或标签…" value={wordQuery} onChange={(e) => { setWordQuery(e.target.value); setWordPage(1); }} />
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
                {wordsData.items.map((w) => {
                  const st = STATUS_META[w.status] ?? STATUS_META.learning!;
                  return (
                    <tr key={w.id} className="lex-item" tabIndex={0} onClick={() => openWord(w)} onKeyDown={(e) => { if (e.key === 'Enter') openWord(w); }}>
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
          {wordsData.items.length === 0 ? (
            <div className="lib-empty">
              {wordQuery.trim() || statusFilter !== 'all' ? '没有符合条件的内容' : '暂无内容'}
            </div>
          ) : null}
          {wordsData.total > 0 ? (
            <Pagination
              page={wordsData.page}
              totalPages={wordsData.totalPages}
              total={wordsData.total}
              pageSize={wordsData.pageSize}
              loading={loadingWords}
              onPageChange={setWordPage}
            />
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
                句子理解 <span className="badge">{counts.understandings}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'segmentations' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('segmentations')}
              >
                断句 <span className="badge">{counts.segmentations}</span>
              </button>
              <button
                type="button"
                className={`tab${sentenceCategory === 'tense' ? ' active' : ''}`}
                onClick={() => setSentenceCategory('tense')}
              >
                时态分析 <span className="badge">{counts.tense}</span>
              </button>
            </div>
            <div className="search-box" style={{ marginLeft: 'auto', width: 280 }}>
              <Search size={14} />
              <input
                className="input"
                type="search"
                placeholder={
                  sentenceCategory === 'sentences'
                    ? '搜索句子理解、细分类、焦点、译文或解析…'
                    : sentenceCategory === 'tense'
                        ? '搜索时态分析、焦点、原句或解析…'
                        : '搜索断句、切分或所属句子…'
                }
                value={sentenceQuery}
                onChange={(e) => {
                  setSentenceQuery(e.target.value);
                  setUnderstandingPage(1);
                  setSegmentationPage(1);
                  setTensePage(1);
                }}
              />
            </div>
          </div>

          {sentenceCategory === 'sentences' ? (
            <>
              {understandingsData.items.length === 0 ? (
                <div className="card card-pad lib-empty">
                  {sentenceQuery.trim() ? '没有符合条件的内容' : '暂无内容'}
                </div>
              ) : (
                <div className="col gap-12">
                {understandingsData.items.map((item) => (
                  <article
                    key={item.id}
                    className="card card-pad sentence-note-card sentence-child-card"
                    onClick={() => void openUnderstanding(item.id)}
                  >
                    <div className="sentence-note-quote">{item.text}</div>
                    {item.translation ? (
                      <div className="sentence-note-trans">
                        <div className="k">译文</div>
                        {item.translation}
                      </div>
                    ) : null}
                    {item.focus ? (
                      <div className="sentence-note-explain">
                        <div className="k">理解焦点</div>
                        <div>焦点：{item.focus}</div>
                      </div>
                    ) : null}
                    {item.explanation ? (
                      <div className="sentence-note-explain">
                        <div className="k">句子理解</div>
                        <Markdown text={item.explanation} />
                      </div>
                    ) : null}
                    <div className="sb-meta" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="badge badge-green">句子理解</span>
                      <span className="badge badge-outline">分类：{item.category ?? '未分类'}</span>
                      <span className="small muted">{item.sourceTitle ?? '来源未知'}</span>
                      {item.tags.map((t) => (
                        <span className="tag-pill" key={t.id} title={t.path}>{t.name}</span>
                      ))}
                    </div>
                  </article>
                ))}
                </div>
              )}
              {understandingsData.total > 0 ? (
                <Pagination
                  page={understandingsData.page}
                  totalPages={understandingsData.totalPages}
                  total={understandingsData.total}
                  pageSize={understandingsData.pageSize}
                  loading={loadingUnderstandings}
                  onPageChange={setUnderstandingPage}
                />
              ) : null}
            </>
          ) : null}
          {sentenceCategory === 'segmentations' ? (
            <>
              {segmentationsData.items.length === 0 ? (
                <div className="card card-pad lib-empty">
                  {sentenceQuery.trim() ? '没有符合条件的内容' : '暂无内容'}
                </div>
              ) : (
                <div className="col gap-12">
                {segmentationsData.items.map((segmentation) => (
                  <article
                    key={segmentation.id}
                    className="card card-pad segmentation-card sentence-child-card"
                    onClick={() => setSegmentationView(segmentation)}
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
                    <div className="sentence-parent-line">所属句子：“{segmentation.parentText}”</div>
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
              )}
              {segmentationsData.total > 0 ? (
                <Pagination
                  page={segmentationsData.page}
                  totalPages={segmentationsData.totalPages}
                  total={segmentationsData.total}
                  pageSize={segmentationsData.pageSize}
                  loading={loadingSegmentations}
                  onPageChange={setSegmentationPage}
                />
              ) : null}
            </>
          ) : null}
          {sentenceCategory === 'tense' ? (
            <>
              {tenseData.items.length === 0 ? (
                <div className="card card-pad lib-empty">
                  {sentenceQuery.trim() ? '没有符合条件的内容' : '暂无内容'}
                </div>
              ) : (
                <div className="col gap-12">
                {tenseData.items.map((item) => (
                  <article
                    key={item.id}
                    className="card card-pad sentence-child-card"
                    onClick={() => setTenseView(item)}
                  >
                    <div className="sentence-note-quote">{item.text}</div>
                    {item.focus ? (
                      <div className="sentence-note-explain">
                        <div className="k">时态焦点</div>
                        <div>为什么要用：{item.focus}</div>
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
              )}
              {tenseData.total > 0 ? (
                <Pagination
                  page={tenseData.page}
                  totalPages={tenseData.totalPages}
                  total={tenseData.total}
                  pageSize={tenseData.pageSize}
                  loading={loadingTense}
                  onPageChange={setTensePage}
                />
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}

      {tab === 'knowledge' ? (
        <section>
          <div className="row wrap gap-8" style={{ marginBottom: 12, alignItems: 'center' }}>
            <div className="row wrap gap-6">
              <button type="button" className={`chip${knowledgeTagFilter === 'all' ? ' active' : ''}`} onClick={() => { setKnowledgeTagFilter('all'); setKnowledgePage(1); }}>全部</button>
              {knowledgeData.tags.map((t) => (
                <button key={t.id} type="button" className={`chip${knowledgeTagFilter === t.id ? ' active' : ''}`} onClick={() => { setKnowledgeTagFilter(t.id); setKnowledgePage(1); }}>{t.name}</button>
              ))}
            </div>
            <div className="search-box" style={{ marginLeft: 'auto', width: 240 }}>
              <Search size={14} />
              <input className="input" type="search" placeholder="搜索小知识…" value={knowledgeQuery} onChange={(e) => { setKnowledgeQuery(e.target.value); setKnowledgePage(1); }} />
            </div>
          </div>
          {knowledgeData.items.length === 0 ? (
            <div className="card card-pad lib-empty">
              {knowledgeQuery.trim() || knowledgeTagFilter !== 'all' ? '没有符合条件的内容' : '暂无内容'}
            </div>
          ) : (
            <div className="col gap-12">
              {knowledgeData.items.map((k) => (
                <article key={k.id} className="card card-pad knowledge-card" onClick={() => openKnowledgeItem(k)}>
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
          {knowledgeData.total > 0 ? (
            <Pagination
              page={knowledgeData.page}
              totalPages={knowledgeData.totalPages}
              total={knowledgeData.total}
              pageSize={knowledgeData.pageSize}
              loading={loadingKnowledge}
              onPageChange={setKnowledgePage}
            />
          ) : null}
        </section>
      ) : null}

      {/* Word modal */}
      {wordView ? (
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
                    <span className="word-modal-word">{wordView.lemma}</span>
                    <span className="badge badge-outline word-encounter-badge">遇见 {wordView.encounterCount} 次</span>
                  </div>
                  <div className="word-modal-phon">{wordView.phonetic || '（短语无音标）'} · {wordView.pos || '—'}</div>
                </div>
                <span className={`badge ${(STATUS_META[wordView.status] ?? STATUS_META.learning!).cls}`}>
                  {(STATUS_META[wordView.status] ?? STATUS_META.learning!).label}
                </span>
              </div>
              <div className="modal-section">
                <div className="modal-section-title">词义</div>
                <div className="modal-def">{wordView.userDefinition || wordView.definition || '待 AI 释义'}</div>
                {wordView.context ? <div className="small muted mt-8" style={{ lineHeight: 1.7 }}>语境：{wordView.context}</div> : null}
                {wordView.sourceTitle ? <div className="small muted mt-8">来源：{wordView.sourceTitle}</div> : null}
                {wordView.level ? <div className="small muted mt-8">单词等级：{wordView.level}</div> : null}
              </div>
              {wordView.confusables ? (
                <div className="modal-section">
                  <div className="modal-section-title">易混形近词</div>
                  <div className="word-preview-text">{wordView.confusables}</div>
                </div>
              ) : null}
              <div className="modal-section">
                <TagRow
                  tags={wordView.tags}
                  source={wordView.tagSource}
                  onEdit={() => setPicker({ kind: 'word', id: wordView.id, title: '为词条选择标签', selectedIds: wordView.tags.map((t) => t.id) })}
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
                      className={`btn btn-sm ${wordView.status === key ? 'btn-primary' : 'btn-ghost'}`}
                      disabled={savingStatus}
                      onClick={() => setWordStatus(key)}
                    >
                      {wordView.status === key ? '✓ ' : ''}{label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {understandingView ? (
        <SentenceUnderstandingModal
          key={`${understandingView.item.sentenceId}-${understandingView.item.id}`}
          mode="view"
          sentence={understandingView.item.text}
          initialFocus={understandingView.item.focus}
          initialFocusText={understandingView.item.focusText ?? ''}
          initialTranslation={understandingView.item.translation ?? ''}
          initialExplanation={understandingView.item.explanation ?? ''}
          initialCategory={understandingView.item.category ?? null}
          items={understandingView.siblings}
          onSelectItem={(itemId) => { const sibling = understandingView.siblings.find((item) => item.id === itemId); if (sibling) setUnderstandingView({ ...understandingView, item: sibling }); }}
          onSave={async (draft) => {
            await saveUnderstandingNote(understandingView.item.id, {
              translation: draft.translation || null,
              explanation: draft.explanation || null,
              focus: draft.focus,
              focusText: draft.focusText,
            });
          }}
          onDelete={async () => {
            await deleteUnderstandingNote(understandingView.item.id);
          }}
          deleteLabel="删除句子理解"
          onClose={() => setUnderstandingView(null)}
        />
      ) : null}

      {segmentationView ? (
        <SegmentationNoteModal
          mode="view"
          sentence={segmentationView.text}
          parts={segmentationView.parts}
          onDelete={async () => {
            await deleteSegmentationForSentence(segmentationView);
          }}
          onClose={() => setSegmentationView(null)}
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
          onClose={() => setTenseView(null)}
        />
      ) : null}

      {/* Knowledge modal */}
      {knowledgeView ? (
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
                {knowledgeView.aiOptions.map((opt) => (
                  <span className="badge badge-outline" key={opt}>{opt}</span>
                ))}
                <span className="badge badge-ai">AI 已生成</span>
                <span className="small muted">{knowledgeView.source}</span>
              </div>
              {knowledgeView.aiBlocks.map((b, idx) => (
                <div className="kb-view-block" key={`${b.type}-${idx}`}>
                  <div className="k">{b.type} <span className="badge badge-ai">AI</span></div>
                  <div>{b.text}</div>
                </div>
              ))}
              {knowledgeView.supplement ? (
                <div className="kb-view-supplement">
                  <div className="k">我的补充</div>
                  <div>{knowledgeView.supplement}</div>
                </div>
              ) : null}
              <div className="modal-section">
                <TagRow
                  tags={knowledgeView.tags}
                  source={knowledgeView.tagSource}
                  onEdit={() => setPicker({ kind: 'knowledge', id: knowledgeView.id, title: '为小知识选择标签', selectedIds: knowledgeView.tags.map((t) => t.id) })}
                />
              </div>
              {knowledgeView.quote ? (
                <div className="kb-view-quote" style={{ marginTop: 12 }}>
                  <div className="k">原文摘录</div>“{knowledgeView.quote}”
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <TagPicker
        open={!!picker}
        title={picker?.title}
        subtitle="来自统一标签树 · 可多选；AI 初始推荐，可手动调整"
        selectedIds={picker?.selectedIds ?? []}
        onClose={() => setPicker(null)}
        onSave={saveTagSelection}
        onChanged={() => void refreshAfterTagChange()}
      />
    </>
  );
}
