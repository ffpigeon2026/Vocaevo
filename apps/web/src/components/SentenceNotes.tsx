'use client';

import { Fragment, useState } from 'react';
import { Pencil, Plus, Scissors, Trash2, X } from 'lucide-react';
import { Markdown } from '@/components/Markdown';
import { PromptTestPanel } from '@/components/PromptTestPanel';
import type {
  NotebookChunkDto,
  NotebookCohesionDto,
  NotebookSegmentationDto,
  SentenceNoteDto,
  TagItemDto,
} from '@/shared/dto';
import type { TagSource } from '@/shared/types';

export type SentenceChildKind = 'chunk' | 'cohesion';
export type SentenceChildItem = NotebookChunkDto | NotebookCohesionDto;

export type ChildNoteDraft = {
  text: string;
  description: string;
  example: string;
};

export type ChildNoteModalState = {
  kind: SentenceChildKind;
  mode: 'create' | 'edit';
  id?: string;
  contentId?: string | null;
  sentenceId?: string;
  sentenceText?: string;
  initialText: string;
  initialDescription: string;
  initialExample?: string;
  tags?: TagItemDto[];
  tagSource?: TagSource;
};

const CHILD_META: Record<
  SentenceChildKind,
  {
    label: string;
    textLabel: string;
    descriptionLabel: string;
    addTitle: string;
    editTitle: string;
  }
> = {
  chunk: {
    label: '语块',
    textLabel: '语块',
    descriptionLabel: '语块描述',
    addTitle: '添加语块',
    editTitle: '编辑语块',
  },
  cohesion: {
    label: '语篇衔接',
    textLabel: '衔接词',
    descriptionLabel: '衔接解释',
    addTitle: '添加语篇衔接',
    editTitle: '编辑语篇衔接',
  },
};

export function childKindLabel(kind: SentenceChildKind): string {
  return CHILD_META[kind].label;
}

type ChildNoteModalProps = {
  modal: ChildNoteModalState | null;
  context?: string | null;
  onClose: () => void;
  onSubmit: (draft: ChildNoteDraft) => Promise<void>;
  onDelete?: () => Promise<void>;
  onEditTags?: (target: {
    kind: SentenceChildKind;
    id: string;
    title: string;
    tags: TagItemDto[];
  }) => void;
};

export function ChildNoteModal(props: ChildNoteModalProps) {
  if (!props.modal) return null;
  const modal = props.modal;
  return (
    <ChildNoteModalInner
      key={`${modal.kind}-${modal.mode}-${modal.id ?? ''}-${modal.sentenceId ?? ''}-${modal.initialText}-${modal.initialExample ?? ''}`}
      {...props}
      modal={modal}
    />
  );
}

function ChildNoteModalInner({
  modal,
  context,
  onClose,
  onSubmit,
  onDelete,
  onEditTags,
}: Omit<ChildNoteModalProps, 'modal'> & {
  modal: ChildNoteModalState;
}) {
  const [text, setText] = useState(modal.initialText);
  const [description, setDescription] = useState(modal.initialDescription);
  const [example, setExample] = useState(modal.initialExample ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const meta = CHILD_META[modal.kind];
  const isEdit = modal.mode === 'edit';
  const titleId = `${modal.kind}-note-modal-title`;

  async function submit() {
    const cleanText = text.replace(/\s+/g, ' ').trim();
    const cleanDescription = description.replace(/\r\n/g, '\n').trim();
    const cleanExample = example.replace(/\r\n/g, '\n').trim();
    if (!cleanText) {
      setError(`请填写${meta.textLabel}`);
      return;
    }
    if (!cleanDescription) {
      setError(`请填写${meta.descriptionLabel}`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit({ text: cleanText, description: cleanDescription, example: cleanExample });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `保存${meta.label}失败`);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!onDelete) return;
    if (!window.confirm(`确定删除这个${meta.label}吗？`)) return;
    setDeleting(true);
    setError('');
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `删除${meta.label}失败`);
      setDeleting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: 920 }}>
        <div className="modal-head">
          <div>
            <h3 id={titleId}>{isEdit ? meta.editTitle : meta.addTitle}</h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={saving}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {modal.sentenceText || context ? (
            <div className="note-parent-sentence">
              <span className="note-parent-label">所属句子</span>
              <span>{modal.sentenceText || context}</span>
            </div>
          ) : null}
          <div className="note-editor-grid">
            <div className="note-editor-col">
              <div className="field">
                <label htmlFor={`${modal.kind}-note-text`}>{meta.textLabel}</label>
                <textarea
                  id={`${modal.kind}-note-text`}
                  className="textarea"
                  rows={3}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${modal.kind}-note-description`}>
                  {meta.descriptionLabel}
                </label>
                <textarea
                  id={`${modal.kind}-note-description`}
                  className="textarea"
                  rows={10}
                  autoFocus
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void submit();
                    }
                  }}
                />
              </div>
            </div>
            <div className="note-editor-col">
              <div className="field">
                <label htmlFor={`${modal.kind}-note-example`}>
                  例句
                </label>
                <textarea
                  id={`${modal.kind}-note-example`}
                  className="textarea"
                  rows={14}
                  value={example}
                  onChange={(e) => setExample(e.target.value)}
                />
              </div>
            </div>
          </div>
          {isEdit && modal.tags && onEditTags ? (
            <div className="modal-section">
              <NoteTagRow
                tags={modal.tags}
                source={modal.tagSource ?? 'ai'}
                onEdit={() => {
                  if (!modal.id) return;
                  onEditTags({
                    kind: modal.kind,
                    id: modal.id,
                    title: `为${meta.label}选择标签`,
                    tags: modal.tags ?? [],
                  });
                }}
              />
            </div>
          ) : null}
          {error ? (
            <div className="field-error" role="alert">
              {error}
            </div>
          ) : null}
          <div className="modal-foot" style={{ padding: '16px 0 0' }}>
            {isEdit && onDelete ? (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: 'var(--red)' }}
                disabled={saving || deleting}
                onClick={() => void remove()}
              >
                {deleting ? '删除中…' : '删除'}
              </button>
            ) : null}
            <span style={{ marginRight: 'auto' }} />
            <button type="button" className="btn btn-ghost" disabled={saving || deleting} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || deleting}
              onClick={() => void submit()}
            >
              {saving ? '保存中…' : isEdit ? '保存修改' : '加入笔记'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NoteTagRow({
  tags,
  source,
  onEdit,
}: {
  tags: TagItemDto[];
  source: TagSource;
  onEdit: () => void;
}) {
  return (
    <div className="row wrap gap-8" style={{ alignItems: 'center' }}>
      <span className="xsmall muted">标签</span>
      <span className={`badge ${source === 'user' ? 'badge-amber' : 'badge-ai'}`}>
        {source === 'user' ? '已手动调整' : 'AI 推荐'}
      </span>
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
      <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
        调整标签
      </button>
    </div>
  );
}

type SentenceNoteModalProps = {
  sentence: SentenceNoteDto | null;
  onClose: () => void;
  onSaveSentence: (
    sentenceId: string,
    input: { text: string; translation: string | null; explanation: string | null },
  ) => Promise<void>;
  onDeleteSentence?: (sentenceId: string) => Promise<void>;
  onEditTags?: (sentence: SentenceNoteDto) => void;
  onAddChild?: (kind: SentenceChildKind) => void;
  onEditChild?: (kind: SentenceChildKind, child: SentenceChildItem) => void;
  onDeleteChild?: (kind: SentenceChildKind, child: SentenceChildItem) => Promise<void>;
  onAnalyzeSegmentation?: () => Promise<void>;
  onDeleteSegmentation?: (segmentation: NotebookSegmentationDto) => Promise<void>;
};

export function SentenceNoteModal(props: SentenceNoteModalProps) {
  if (!props.sentence) return null;
  return (
    <SentenceNoteModalInner
      key={props.sentence.id}
      {...props}
      sentence={props.sentence}
    />
  );
}

function SentenceNoteModalInner({
  sentence,
  onClose,
  onSaveSentence,
  onDeleteSentence,
  onEditTags,
  onAddChild,
  onEditChild,
  onDeleteChild,
  onAnalyzeSegmentation,
  onDeleteSegmentation,
}: Omit<SentenceNoteModalProps, 'sentence'> & { sentence: SentenceNoteDto }) {
  const [text, setText] = useState(sentence.text);
  const [translation, setTranslation] = useState(sentence.translation ?? '');
  const [explanation, setExplanation] = useState(sentence.explanation ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busyChildId, setBusyChildId] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [busySegmentationId, setBusySegmentationId] = useState<string | null>(null);

  async function save() {
    const cleanText = text.replace(/\s+/g, ' ').trim();
    if (!cleanText) {
      setError('请填写句子');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSaveSentence(sentence.id, {
        text: cleanText,
        translation: translation.replace(/\r\n/g, '\n').trim() || null,
        explanation: explanation.replace(/\r\n/g, '\n').trim() || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存句子失败');
    } finally {
      setSaving(false);
    }
  }

  async function removeSentence() {
    if (!onDeleteSentence) return;
    if (!window.confirm('确定删除这个句子吗？它的语块和语篇衔接也会一起删除。')) return;
    setDeleting(true);
    setError('');
    try {
      await onDeleteSentence(sentence.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除句子失败');
      setDeleting(false);
    }
  }

  async function removeChild(kind: SentenceChildKind, child: SentenceChildItem) {
    if (!onDeleteChild) return;
    const label = childKindLabel(kind);
    if (!window.confirm(`确定删除这个${label}吗？`)) return;
    setBusyChildId(child.id);
    setError('');
    try {
      await onDeleteChild(kind, child);
    } catch (err) {
      setError(err instanceof Error ? err.message : `删除${label}失败`);
    } finally {
      setBusyChildId(null);
    }
  }

  async function analyzeSegmentation() {
    if (!onAnalyzeSegmentation) return;
    setAnalyzing(true);
    setError('');
    try {
      await onAnalyzeSegmentation();
    } catch (err) {
      setError(err instanceof Error ? err.message : '断句分析失败');
    } finally {
      setAnalyzing(false);
    }
  }

  async function removeSegmentation(segmentation: NotebookSegmentationDto) {
    if (!onDeleteSegmentation) return;
    if (!window.confirm('确定删除这条断句分析吗？')) return;
    setBusySegmentationId(segmentation.id);
    setError('');
    try {
      await onDeleteSegmentation(segmentation);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除断句失败');
    } finally {
      setBusySegmentationId(null);
    }
  }

  const childSections: Array<{
    kind: SentenceChildKind;
    label: string;
    descriptionLabel: string;
    items: SentenceChildItem[];
    empty: string;
  }> = [
    {
      kind: 'chunk',
      label: '语块',
      descriptionLabel: '语块描述',
      items: sentence.chunks,
      empty: '暂无',
    },
    {
      kind: 'cohesion',
      label: '语篇衔接',
      descriptionLabel: '衔接解释',
      items: sentence.cohesions,
      empty: '暂无',
    },
  ];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sentence-note-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving && !deleting) onClose();
      }}
    >
      <div className="modal medium" style={{ maxWidth: 720 }}>
        <div className="modal-head">
          <div>
            <h3 id="sentence-note-modal-title">句子笔记</h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={saving || deleting}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label htmlFor="sentence-note-text">句子</label>
            <textarea
              id="sentence-note-text"
              className="textarea"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <div className="field mt-12">
            <label htmlFor="sentence-note-translation">译文</label>
            <textarea
              id="sentence-note-translation"
              className="textarea"
              rows={3}
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
            />
          </div>
          <div className="field mt-12">
            <label htmlFor="sentence-note-explanation">句子理解（AI 解析）</label>
            <textarea
              id="sentence-note-explanation"
              className="textarea"
              rows={6}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="保存到笔记本的句子理解内容会显示在这里…"
            />
          </div>
          {sentence.sourceTitle ? (
            <div className="small muted mt-8">来源：{sentence.sourceTitle}</div>
          ) : null}
          <div className="modal-section">
            <NoteTagRow
              tags={sentence.tags}
              source={sentence.tagSource}
              onEdit={() => onEditTags?.(sentence)}
            />
          </div>

          {childSections.map((section) => (
            <div className="modal-section sentence-child-section" key={section.kind}>
              <div className="sentence-child-head">
                <div className="modal-section-title" style={{ marginBottom: 0 }}>
                  <span>二级分类 · {section.label}</span>
                  <span className={`badge ${section.kind === 'chunk' ? 'badge-green' : 'badge-amber'}`}>
                    {section.items.length}
                  </span>
                </div>
                {onAddChild ? (
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() => onAddChild(section.kind)}
                  >
                    <Plus size={13} /> 添加{section.label}
                  </button>
                ) : null}
              </div>
              {section.items.length ? (
                <div className="sentence-child-list">
                  {section.items.map((child) => (
                    <div className="sentence-child-row" key={child.id} data-child-id={child.id}>
                      <div className="sentence-child-main">
                        <div className="sentence-child-text">{child.text}</div>
                        <div className="sentence-child-desc">
                          <span className="k">{section.descriptionLabel}</span>
                          <Markdown className="sentence-child-md" text={child.description} />
                        </div>
                        {child.example ? (
                          <div className="sentence-child-desc sentence-child-example">
                            <span className="k">例句</span>
                            <Markdown className="sentence-child-md" text={child.example} />
                          </div>
                        ) : null}
                      </div>
                      <div className="sentence-child-actions">
                        {onEditChild ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busyChildId === child.id || saving || deleting}
                            onClick={() => onEditChild(section.kind, child)}
                          >
                            <Pencil size={12} /> 编辑
                          </button>
                        ) : null}
                        {onDeleteChild ? (
                          <button
                            type="button"
                            className="icon-btn danger"
                            title={`删除${section.label}`}
                            aria-label={`删除${section.label}`}
                            disabled={busyChildId === child.id || saving || deleting}
                            onClick={() => void removeChild(section.kind, child)}
                          >
                            <Trash2 size={13} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="small muted sentence-child-empty">{section.empty}</div>
              )}
            </div>
          ))}

          <div className="modal-section sentence-child-section">
            <div className="sentence-child-head">
              <div className="modal-section-title" style={{ marginBottom: 0 }}>
                <span>二级分类 · 断句</span>
                <span className="badge badge-outline">{sentence.segmentations.length}</span>
              </div>
              {sentence.segmentations.length === 0 && onAnalyzeSegmentation ? (
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  disabled={analyzing || saving || deleting}
                  onClick={() => void analyzeSegmentation()}
                >
                  <Scissors size={13} /> {analyzing ? '分析中…' : '断句分析'}
                </button>
              ) : null}
            </div>
            {sentence.segmentations.length ? (
              <div className="sentence-child-list">
                {sentence.segmentations.map((segmentation) => (
                  <div
                    className="sentence-child-row"
                    key={segmentation.id}
                    data-segmentation-id={segmentation.id}
                  >
                    <div className="sentence-child-main">
                      <div className="sentence-segmentation-text">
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
                      <div className="sentence-child-desc">
                        <span className="k">原句</span>
                        {segmentation.text}
                      </div>
                    </div>
                    {onDeleteSegmentation ? (
                      <div className="sentence-child-actions">
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="删除断句"
                          aria-label="删除断句"
                          disabled={
                            busySegmentationId === segmentation.id || saving || deleting || analyzing
                          }
                          onClick={() => void removeSegmentation(segmentation)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="small muted sentence-child-empty">
                暂无
              </div>
            )}
          </div>

          {error ? (
            <div className="field-error" role="alert">
              {error}
            </div>
          ) : null}
          <div className="modal-foot" style={{ padding: '16px 0 0' }}>
            {onDeleteSentence ? (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: 'var(--red)' }}
                disabled={saving || deleting}
                onClick={() => void removeSentence()}
              >
                {deleting ? '删除中…' : '删除句子'}
              </button>
            ) : null}
            <span style={{ marginRight: 'auto' }} />
            <button
              type="button"
              className="btn btn-ghost"
              disabled={saving || deleting}
              onClick={onClose}
            >
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || deleting}
              onClick={() => void save()}
            >
              {saving ? '保存中…' : '保存句子'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export type SentenceUnderstandingDraft = {
  translation: string;
  explanation: string;
};

type SentenceUnderstandingModalProps = {
  mode: 'create' | 'view';
  sentence: string;
  initialTranslation: string;
  initialExplanation: string;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onAdd?: (draft: SentenceUnderstandingDraft) => Promise<void>;
  onSave?: (draft: SentenceUnderstandingDraft) => Promise<void>;
  onDelete?: () => Promise<void>;
  onTestPrompt?: (promptVersionId: string) => Promise<SentenceUnderstandingDraft>;
  onClose: () => void;
};

export function SentenceUnderstandingModal(props: SentenceUnderstandingModalProps) {
  const key = `${props.mode}|${props.sentence}|${props.loading ? 'loading' : 'ready'}|${props.initialTranslation}|${props.initialExplanation}`;
  return <SentenceUnderstandingModalInner key={key} {...props} />;
}

function SentenceUnderstandingModalInner({
  mode,
  sentence,
  initialTranslation,
  initialExplanation,
  loading = false,
  error,
  onRetry,
  onAdd,
  onSave,
  onDelete,
  onTestPrompt,
  onClose,
}: SentenceUnderstandingModalProps) {
  const [translation, setTranslation] = useState(initialTranslation);
  const [explanation, setExplanation] = useState(initialExplanation);
  const [promptVersionId, setPromptVersionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [done, setDone] = useState(false);
  const [localError, setLocalError] = useState('');
  const isCreate = mode === 'create';

  async function submit() {
    if (busy || deleting || (isCreate && (loading || done))) return;
    const cleanTranslation = translation.trim();
    const cleanExplanation = explanation.trim();
    if (isCreate && !cleanTranslation && !cleanExplanation) {
      setLocalError('缺少参考翻译或句子解析');
      return;
    }
    setBusy(true);
    setLocalError('');
    try {
      if (isCreate) {
        if (!onAdd) return;
        await onAdd({ translation: cleanTranslation, explanation: cleanExplanation });
        setDone(true);
      } else {
        if (!onSave) return;
        await onSave({ translation: cleanTranslation, explanation: cleanExplanation });
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!onDelete || busy || deleting) return;
    if (!window.confirm('确定删除这个句子笔记吗？')) return;
    setDeleting(true);
    setLocalError('');
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '删除句子失败');
      setDeleting(false);
    }
  }

  async function runPromptTest(versionId: string) {
    if (!onTestPrompt) throw new Error('当前弹窗不支持提示词测试');
    const draft = await onTestPrompt(versionId);
    setTranslation(draft.translation);
    setExplanation(draft.explanation);
    setDone(false);
    setLocalError('');
  }

  const content = (
    <>
      <div className="modal-section" style={{ marginTop: 0 }}>
        <div className="modal-section-title">原句</div>
        <div className="sentence-explain-quote" lang="en">
          {sentence}
        </div>
      </div>
      {isCreate && loading ? (
        <div className="word-preview-loading">
          <span className="spinner" /> 正在请 AI 解释句子…
        </div>
      ) : null}
      {error ? (
        <div className="field-error" role="alert">
          {error}
        </div>
      ) : null}
      {!loading ? (
        <>
          <div className="field mt-12">
            <label htmlFor="sentence-understanding-translation">参考翻译</label>
            <textarea
              id="sentence-understanding-translation"
              className="textarea"
              rows={3}
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              placeholder="参考翻译…"
            />
          </div>
          <div className="field mt-12">
            <label htmlFor="sentence-understanding-explanation">句子解析</label>
            <textarea
              id="sentence-understanding-explanation"
              className="textarea"
              rows={7}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="AI 句子解析，支持 Markdown…"
            />
          </div>
        </>
      ) : null}
      {localError ? (
        <div className="field-error" role="alert">
          {localError}
        </div>
      ) : null}
      <div className="modal-foot" style={{ padding: '16px 0 0' }}>
        {!isCreate && onDelete ? (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ color: 'var(--red)' }}
            disabled={busy || deleting}
            onClick={() => void remove()}
          >
            {deleting ? '删除中…' : '删除句子'}
          </button>
        ) : null}
        <span style={{ marginRight: 'auto' }} />
        {isCreate && error && onRetry ? (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onRetry}>
            重试
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy || deleting}
          onClick={onClose}
        >
          {isCreate && !done ? '取消' : '关闭'}
        </button>
        {isCreate ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || busy || done}
            onClick={() => void submit()}
          >
            {done ? '已加入笔记' : busy ? '加入中…' : '加入笔记'}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || deleting}
            onClick={() => void submit()}
          >
            {busy ? '保存中…' : '保存修改'}
          </button>
        )}
      </div>
    </>
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sentence-understanding-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy && !deleting) onClose();
      }}
    >
      <div
        className="modal"
        style={{
          maxWidth: onTestPrompt ? 980 : 640,
          width: onTestPrompt ? 'min(980px, calc(100vw - 48px))' : undefined,
        }}
      >
        <div className="modal-head">
          <div>
            <h3 id="sentence-understanding-modal-title">
              句子理解 <span className="badge badge-ai">AI</span>
            </h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={busy || deleting}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {onTestPrompt ? (
            <div className="note-modal-split">
              <div>{content}</div>
              <PromptTestPanel
                promptKey="sentence_explain"
                selectedVersionId={promptVersionId}
                onSelectVersion={setPromptVersionId}
                onTest={runPromptTest}
                testLabel="重新调用 AI 测试"
                disabled={loading || busy || deleting}
              />
            </div>
          ) : (
            content
          )}
        </div>
      </div>
    </div>
  );
}

type SegmentationNoteModalProps = {
  mode: 'create' | 'view';
  sentence: string;
  parts: string[];
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onAdd?: (promptVersionId?: string) => Promise<void>;
  onDelete?: () => Promise<void>;
  onTestPrompt?: (promptVersionId: string) => Promise<{ parts: string[] }>;
  onClose: () => void;
};

export function SegmentationNoteModal(props: SegmentationNoteModalProps) {
  const key = `${props.mode}|${props.sentence}|${props.loading ? 'loading' : 'ready'}|${props.parts.join('|')}`;
  return <SegmentationNoteModalInner key={key} {...props} />;
}

function SegmentationNoteModalInner({
  mode,
  sentence,
  parts,
  loading = false,
  error,
  onRetry,
  onAdd,
  onDelete,
  onTestPrompt,
  onClose,
}: SegmentationNoteModalProps) {
  const [displayParts, setDisplayParts] = useState(parts);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [testedVersionId, setTestedVersionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [done, setDone] = useState(false);
  const [localError, setLocalError] = useState('');
  const isCreate = mode === 'create';

  async function add() {
    if (!onAdd || busy || deleting || loading || done) return;
    setBusy(true);
    setLocalError('');
    try {
      await onAdd(testedVersionId ?? undefined);
      setDone(true);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '加入笔记失败');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!onDelete || busy || deleting) return;
    if (!window.confirm('确定删除这条断句分析吗？')) return;
    setDeleting(true);
    setLocalError('');
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '删除断句失败');
      setDeleting(false);
    }
  }

  async function runPromptTest(versionId: string) {
    if (!onTestPrompt) throw new Error('当前弹窗不支持提示词测试');
    const result = await onTestPrompt(versionId);
    setDisplayParts(result.parts);
    setTestedVersionId(versionId);
    setDone(false);
    setLocalError('');
  }

  const content = (
    <>
      <div className="modal-section" style={{ marginTop: 0 }}>
        <div className="modal-section-title">原句</div>
        <div className="sentence-explain-quote" lang="en">
          {sentence}
        </div>
      </div>
      {isCreate && loading ? (
        <div className="word-preview-loading">
          <span className="spinner" /> 正在分析断句…
        </div>
      ) : null}
      {error ? (
        <div className="field-error" role="alert">
          {error}
        </div>
      ) : null}
      {localError ? (
        <div className="field-error" role="alert">
          {localError}
        </div>
      ) : null}
      {!loading && displayParts.length ? (
        <div className="modal-section">
          <div className="modal-section-title">断句结果</div>
          <div
            style={{
              marginTop: 8,
              fontFamily: 'var(--font-read)',
              fontSize: 16,
              lineHeight: 1.8,
              color: 'var(--ink)',
              wordBreak: 'break-word',
            }}
          >
            {displayParts.map((part, index) => (
              <Fragment key={`${index}-${part}`}>
                {index > 0 ? (
                  <span className="seg-slash" aria-hidden="true">
                    {' / '}
                  </span>
                ) : null}
                {part}
              </Fragment>
            ))}
          </div>
        </div>
      ) : null}
      <div className="modal-foot" style={{ padding: '16px 0 0' }}>
        {!isCreate && onDelete ? (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ color: 'var(--red)' }}
            disabled={busy || deleting}
            onClick={() => void remove()}
          >
            {deleting ? '删除中…' : '删除断句'}
          </button>
        ) : null}
        <span style={{ marginRight: 'auto' }} />
        {error && onRetry ? (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onRetry}>
            重试
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy || deleting}
          onClick={onClose}
        >
          {isCreate && !done ? '取消' : '关闭'}
        </button>
        {isCreate && !loading && displayParts.length ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || done}
            onClick={() => void add()}
          >
            {done ? '已加入笔记' : busy ? '加入中…' : '加入笔记'}
          </button>
        ) : null}
      </div>
    </>
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="segmentation-note-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy && !deleting) onClose();
      }}
    >
      <div
        className="modal"
        style={{
          maxWidth: onTestPrompt ? 980 : 640,
          width: onTestPrompt ? 'min(980px, calc(100vw - 48px))' : undefined,
        }}
      >
        <div className="modal-head">
          <div>
            <h3 id="segmentation-note-modal-title">
              断句分析 <span className="badge badge-ai">AI</span>
            </h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={busy || deleting}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {onTestPrompt ? (
            <div className="note-modal-split">
              <div>{content}</div>
              <PromptTestPanel
                promptKey="sentence_segmentation"
                selectedVersionId={selectedVersionId}
                onSelectVersion={setSelectedVersionId}
                onTest={runPromptTest}
                testLabel="重新调用 AI 测试"
                disabled={loading || busy || deleting}
              />
            </div>
          ) : (
            content
          )}
        </div>
      </div>
    </div>
  );
}