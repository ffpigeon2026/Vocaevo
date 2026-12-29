'use client';

import { Fragment, useState } from 'react';
import { Pencil, Plus, Scissors, Trash2, X } from 'lucide-react';
import { Markdown } from '@/components/Markdown';
import type {
  NotebookCohesionDto,
  NotebookPatternAnalysisDto,
  NotebookSegmentationDto,
  NotebookTenseAnalysisDto,
  SentenceNoteDto,
  TagItemDto,
} from '@/shared/dto';
import type { TagSource } from '@/shared/types';

export type SentenceChildKind = 'cohesion';
export type SentenceChildItem = NotebookCohesionDto;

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
  onEdit?: () => void;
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
      {onEdit ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
          调整标签
        </button>
      ) : null}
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
    if (!window.confirm('确定删除这个句子吗？它的语篇衔接、断句、时态分析和句式框架也会一起删除。')) return;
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
          <MarkdownExplanationField
            id="sentence-note-explanation"
            label="句子理解（AI 解析）"
            value={explanation}
            onChange={setExplanation}
            rows={6}
            placeholder="保存到笔记本的句子理解内容会显示在这里…"
          />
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
                  <span className="badge badge-amber">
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

/**
 * 句子理解 / 句子解析字段：内容按 Markdown 渲染（支持编辑与预览切换）。
 * 有内容时默认显示渲染后的 Markdown，空内容时直接进入编辑。
 */
function MarkdownExplanationField({
  id,
  label,
  value,
  onChange,
  rows = 6,
  placeholder = 'AI 句子解析，支持 Markdown…',
  emptyText = '暂无句子解析',
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  emptyText?: string;
}) {
  const [mode, setMode] = useState<'edit' | 'preview'>(() => (value.trim() ? 'preview' : 'edit'));
  const editing = mode === 'edit';
  return (
    <div className="field mt-12">
      <div className="field-head">
        <label className="field-label" htmlFor={editing ? id : undefined}>
          {label}
        </label>
        <div className="md-mode-toggle" role="tablist" aria-label={`${label}编辑或预览`}>
          <button
            type="button"
            role="tab"
            aria-selected={editing}
            className={editing ? 'active' : undefined}
            onClick={() => setMode('edit')}
          >
            编辑
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!editing}
            className={!editing ? 'active' : undefined}
            onClick={() => setMode('preview')}
          >
            Markdown 预览
          </button>
        </div>
      </div>
      {editing ? (
        <textarea
          id={id}
          className="textarea"
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
      ) : (
        <div className="md-preview-panel" role="tabpanel" aria-label={`${label} Markdown 预览`}>
          {value.trim() ? (
            <Markdown text={value} />
          ) : (
            <span className="md-preview-empty">{emptyText}</span>
          )}
        </div>
      )}
      <div className="hint">
        支持 Markdown：**加粗**、*斜体*、- 列表、## 标题、`代码`、[链接](url)；可切换「编辑」修改。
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
  onClose,
}: SentenceUnderstandingModalProps) {
  const [translation, setTranslation] = useState(initialTranslation);
  const [explanation, setExplanation] = useState(initialExplanation);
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
      <div className="modal medium" style={{ maxWidth: 640 }}>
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
              <MarkdownExplanationField
                id="sentence-understanding-explanation"
                label="句子解析"
                value={explanation}
                onChange={setExplanation}
                rows={7}
              />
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
        </div>
      </div>
    </div>
  );
}

export type TenseAnalysisDraft = {
  translation: string;
  analysis: string;
  focusText: string | null;
};

type TenseAnalysisModalProps = {
  sentence: string;
  initialFocus: string;
  initialFocusText: string;
  initialTranslation: string;
  initialAnalysis: string;
  loading?: boolean;
  error?: string;
  onAnalyze: (focus: string) => void;
  onAdd: (draft: TenseAnalysisDraft) => Promise<void>;
  onClose: () => void;
};

export function TenseAnalysisModal(props: TenseAnalysisModalProps) {
  const key = `${props.sentence}|${props.loading ? 'loading' : 'ready'}|${props.initialFocus}|${props.initialFocusText}|${props.initialTranslation}|${props.initialAnalysis}`;
  return <TenseAnalysisModalInner key={key} {...props} />;
}

function TenseAnalysisModalInner({
  sentence,
  initialFocus,
  initialFocusText,
  initialTranslation,
  initialAnalysis,
  loading = false,
  error,
  onAnalyze,
  onAdd,
  onClose,
}: TenseAnalysisModalProps) {
  const [focusInput, setFocusInput] = useState(initialFocus);
  const [focusText, setFocusText] = useState(initialFocusText);
  const [translation, setTranslation] = useState(initialTranslation);
  const [analysis, setAnalysis] = useState(initialAnalysis);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [localError, setLocalError] = useState('');
  const hasResult = !loading && (initialAnalysis.trim() !== '' || initialTranslation.trim() !== '');

  function startAnalysis() {
    if (loading || busy) return;
    setLocalError('');
    setDone(false);
    onAnalyze(focusInput.trim());
  }

  async function submit() {
    if (busy || loading || done || !hasResult) return;
    const cleanTranslation = translation.trim();
    const cleanAnalysis = analysis.trim();
    if (!cleanTranslation && !cleanAnalysis) {
      setLocalError('缺少参考翻译或时态分析');
      return;
    }
    setBusy(true);
    setLocalError('');
    try {
      await onAdd({
        translation: cleanTranslation,
        analysis: cleanAnalysis,
        focusText: focusText.trim() || null,
      });
      setDone(true);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '加入笔记失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tense-analysis-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal medium" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <div>
            <h3 id="tense-analysis-modal-title">
              时态分析 <span className="badge badge-ai">AI</span>
            </h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={busy}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="modal-section" style={{ marginTop: 0 }}>
            <div className="modal-section-title">原句</div>
            <div className="sentence-explain-quote" lang="en">
              {sentence}
            </div>
          </div>
          <div className="field mt-12">
            <label htmlFor="tense-analysis-focus">时态焦点</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                id="tense-analysis-focus"
                className="input"
                value={focusInput}
                maxLength={200}
                disabled={loading || busy}
                onChange={(e) => setFocusInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    startAnalysis();
                  }
                }}
                placeholder="想聚焦的时态或结构，例如：现在完成时 / has been doing"
                style={{ flex: 1, minWidth: 0 }}
              />
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={loading || busy}
                onClick={startAnalysis}
                style={{ flex: 'none' }}
              >
                {loading ? '分析中…' : hasResult ? '重新分析' : '开始分析'}
              </button>
            </div>
            <div className="hint">
              将向 AI 提问「为什么要用：{focusInput.trim() || '这句话中的时态结构'}」，只聚焦分析该时态在句中的用法。
            </div>
          </div>
          {loading ? (
            <div className="word-preview-loading">
              <span className="spinner" /> 正在分析句子时态…
            </div>
          ) : null}
          {error ? (
            <div className="field-error" role="alert">
              {error}
            </div>
          ) : null}
          {hasResult ? (
            <>
              <div className="field mt-12">
                <label htmlFor="tense-analysis-focus-text">高亮片段（原句中的焦点部分）</label>
                <input
                  id="tense-analysis-focus-text"
                  className="input"
                  value={focusText}
                  maxLength={2000}
                  onChange={(e) => setFocusText(e.target.value)}
                  placeholder="原句中被高亮的片段，例如：had been；留空则不高亮"
                />
                <div className="hint">阅读器中会在原句里高亮这段文字，可手动修改或清空。</div>
              </div>
              <div className="field mt-12">
                <label htmlFor="tense-analysis-translation">参考翻译</label>
                <textarea
                  id="tense-analysis-translation"
                  className="textarea"
                  rows={3}
                  value={translation}
                  onChange={(e) => setTranslation(e.target.value)}
                  placeholder="参考翻译…"
                />
              </div>
              <MarkdownExplanationField
                id="tense-analysis-explanation"
                label="时态分析"
                value={analysis}
                onChange={setAnalysis}
                rows={8}
                placeholder="AI 时态分析，支持 Markdown…"
                emptyText="暂无时态分析"
              />
            </>
          ) : null}
          {localError ? (
            <div className="field-error" role="alert">
              {localError}
            </div>
          ) : null}
          <div className="modal-foot" style={{ padding: '16px 0 0' }}>
            <span style={{ marginRight: 'auto' }} />
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={onClose}
            >
              {done ? '关闭' : hasResult ? '取消' : '关闭'}
            </button>
            {hasResult ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading || busy || done}
                onClick={() => void submit()}
              >
                {done ? '已加入笔记' : busy ? '加入中…' : '加入笔记'}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

type TenseAnalysisNoteModalProps = {
  item: NotebookTenseAnalysisDto;
  /** 同一句子的全部时态分析；多于一条时在弹窗顶部显示焦点切换。 */
  items?: NotebookTenseAnalysisDto[];
  onSelect?: (id: string) => void;
  onSave: (input: {
    focus: string;
    focusText: string | null;
    translation: string | null;
    analysis: string;
  }) => Promise<void>;
  onDelete?: () => Promise<void>;
  onEditTags?: () => void;
  onOpenOther?: { label: string; onClick: () => void };
  onClose: () => void;
};

export function TenseAnalysisNoteModal({
  item,
  items,
  onSelect,
  onSave,
  onDelete,
  onEditTags,
  onOpenOther,
  onClose,
}: TenseAnalysisNoteModalProps) {
  const [focus, setFocus] = useState(item.focus);
  const [focusText, setFocusText] = useState(item.focusText ?? '');
  const [translation, setTranslation] = useState(item.translation ?? '');
  const [analysis, setAnalysis] = useState(item.analysis);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (busy || deleting) return;
    const cleanAnalysis = analysis.trim();
    if (!cleanAnalysis) {
      setError('请填写时态分析');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave({
        focus: focus.trim(),
        focusText: focusText.trim() || null,
        translation: translation.trim() || null,
        analysis: cleanAnalysis,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!onDelete || busy || deleting) return;
    if (!window.confirm('确定删除这条时态分析吗？')) return;
    setDeleting(true);
    setError('');
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
      setDeleting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tense-analysis-note-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy && !deleting) onClose();
      }}
    >
      <div className="modal medium" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <div>
            <h3 id="tense-analysis-note-modal-title">
              时态分析 <span className="badge badge-ai">AI</span>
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
          <div className="modal-section" style={{ marginTop: 0 }}>
            <div className="modal-section-title">原句</div>
            <div className="sentence-explain-quote" lang="en">
              {item.text}
            </div>
            {items && items.length > 1 && onSelect ? (
              <div className="row wrap gap-6" style={{ marginTop: 10 }}>
                {items.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`chip${entry.id === item.id ? ' active' : ''}`}
                    onClick={() => onSelect(entry.id)}
                  >
                    {entry.focus || '未指定焦点'}
                  </button>
                ))}
              </div>
            ) : null}
            {onOpenOther ? (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={onOpenOther.onClick}
                >
                  {onOpenOther.label}
                </button>
              </div>
            ) : null}
          </div>
          <div className="field mt-12">
            <label htmlFor="tense-analysis-note-focus">时态焦点</label>
            <input
              id="tense-analysis-note-focus"
              className="input"
              value={focus}
              maxLength={200}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="时态/结构焦点…"
            />
          </div>
          <div className="field mt-12">
            <label htmlFor="tense-analysis-note-focus-text">高亮片段（原句中的焦点部分）</label>
            <input
              id="tense-analysis-note-focus-text"
              className="input"
              value={focusText}
              maxLength={2000}
              onChange={(e) => setFocusText(e.target.value)}
              placeholder="原句中被高亮的片段；留空则不高亮"
            />
          </div>
          <div className="field mt-12">
            <label htmlFor="tense-analysis-note-translation">参考翻译</label>
            <textarea
              id="tense-analysis-note-translation"
              className="textarea"
              rows={3}
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              placeholder="参考翻译…"
            />
          </div>
          <MarkdownExplanationField
            id="tense-analysis-note-analysis"
            label="分析内容"
            value={analysis}
            onChange={setAnalysis}
            rows={8}
            placeholder="时态分析，支持 Markdown…"
            emptyText="暂无时态分析"
          />
          <div className="modal-section">
            <NoteTagRow
              tags={item.tags}
              source={item.tagSource}
              onEdit={onEditTags ? () => onEditTags() : undefined}
            />
          </div>
          {item.sourceTitle ? (
            <div className="small muted mt-8">来源：{item.sourceTitle}</div>
          ) : null}
          {error ? (
            <div className="field-error" role="alert">
              {error}
            </div>
          ) : null}
          <div className="modal-foot" style={{ padding: '16px 0 0' }}>
            {onDelete ? (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: 'var(--red)' }}
                disabled={busy || deleting}
                onClick={() => void remove()}
              >
                {deleting ? '删除中…' : '删除时态分析'}
              </button>
            ) : null}
            <span style={{ marginRight: 'auto' }} />
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy || deleting}
              onClick={onClose}
            >
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || deleting}
              onClick={() => void save()}
            >
              {busy ? '保存中…' : '保存修改'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export type PatternAnalysisDraft = {
  translation: string;
  analysis: string;
  focusText: string | null;
};

type PatternAnalysisModalProps = {
  sentence: string;
  initialFocus: string;
  initialFocusText: string;
  initialTranslation: string;
  initialAnalysis: string;
  loading?: boolean;
  error?: string;
  onAnalyze: (focus: string) => void;
  onAdd: (draft: PatternAnalysisDraft) => Promise<void>;
  onClose: () => void;
};

export function PatternAnalysisModal(props: PatternAnalysisModalProps) {
  const key = `${props.sentence}|${props.loading ? 'loading' : 'ready'}|${props.initialFocus}|${props.initialFocusText}|${props.initialTranslation}|${props.initialAnalysis}`;
  return <PatternAnalysisModalInner key={key} {...props} />;
}

function PatternAnalysisModalInner({
  sentence,
  initialFocus,
  initialFocusText,
  initialTranslation,
  initialAnalysis,
  loading = false,
  error,
  onAnalyze,
  onAdd,
  onClose,
}: PatternAnalysisModalProps) {
  const [focusInput, setFocusInput] = useState(initialFocus);
  const [focusText, setFocusText] = useState(initialFocusText);
  const [translation, setTranslation] = useState(initialTranslation);
  const [analysis, setAnalysis] = useState(initialAnalysis);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [localError, setLocalError] = useState('');
  const hasResult = !loading && (initialAnalysis.trim() !== '' || initialTranslation.trim() !== '');

  function startAnalysis() {
    if (loading || busy) return;
    setLocalError('');
    setDone(false);
    onAnalyze(focusInput.trim());
  }

  async function submit() {
    if (busy || loading || done || !hasResult) return;
    const cleanTranslation = translation.trim();
    const cleanAnalysis = analysis.trim();
    if (!cleanTranslation && !cleanAnalysis) {
      setLocalError('缺少参考翻译或句式框架分析');
      return;
    }
    setBusy(true);
    setLocalError('');
    try {
      await onAdd({
        translation: cleanTranslation,
        analysis: cleanAnalysis,
        focusText: focusText.trim() || null,
      });
      setDone(true);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '加入笔记失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pattern-analysis-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal medium" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <div>
            <h3 id="pattern-analysis-modal-title">
              句式框架 <span className="badge badge-ai">AI</span>
            </h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={busy}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="modal-section" style={{ marginTop: 0 }}>
            <div className="modal-section-title">原句</div>
            <div className="sentence-explain-quote" lang="en">
              {sentence}
            </div>
          </div>
          <div className="field mt-12">
            <label htmlFor="pattern-analysis-focus">句式焦点</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                id="pattern-analysis-focus"
                className="input"
                value={focusInput}
                maxLength={200}
                disabled={loading || busy}
                onChange={(e) => setFocusInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    startAnalysis();
                  }
                }}
                placeholder="想聚焦的句式或结构，例如：定语从句 / 强调句 / it is ... that ..."
                style={{ flex: 1, minWidth: 0 }}
              />
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={loading || busy}
                onClick={startAnalysis}
                style={{ flex: 'none' }}
              >
                {loading ? '分析中…' : hasResult ? '重新分析' : '开始分析'}
              </button>
            </div>
            <div className="hint">
              将向 AI 提问「句式框架：{focusInput.trim() || '这句话的句式框架'}」，只聚焦分析该句式在句中的用法。
            </div>
          </div>
          {loading ? (
            <div className="word-preview-loading">
              <span className="spinner" /> 正在分析句子句式框架…
            </div>
          ) : null}
          {error ? (
            <div className="field-error" role="alert">
              {error}
            </div>
          ) : null}
          {hasResult ? (
            <>
              <div className="field mt-12">
                <label htmlFor="pattern-analysis-focus-text">高亮片段（原句中的焦点部分）</label>
                <input
                  id="pattern-analysis-focus-text"
                  className="input"
                  value={focusText}
                  maxLength={2000}
                  onChange={(e) => setFocusText(e.target.value)}
                  placeholder="原句中被高亮的片段，例如：in an incident that；留空则不高亮"
                />
                <div className="hint">阅读器中会在原句里高亮这段文字，可手动修改或清空。</div>
              </div>
              <div className="field mt-12">
                <label htmlFor="pattern-analysis-translation">参考翻译</label>
                <textarea
                  id="pattern-analysis-translation"
                  className="textarea"
                  rows={3}
                  value={translation}
                  onChange={(e) => setTranslation(e.target.value)}
                  placeholder="参考翻译…"
                />
              </div>
              <MarkdownExplanationField
                id="pattern-analysis-explanation"
                label="句式框架分析"
                value={analysis}
                onChange={setAnalysis}
                rows={8}
                placeholder="AI 句式框架分析，支持 Markdown…"
                emptyText="暂无句式框架分析"
              />
            </>
          ) : null}
          {localError ? (
            <div className="field-error" role="alert">
              {localError}
            </div>
          ) : null}
          <div className="modal-foot" style={{ padding: '16px 0 0' }}>
            <span style={{ marginRight: 'auto' }} />
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={onClose}
            >
              {done ? '关闭' : hasResult ? '取消' : '关闭'}
            </button>
            {hasResult ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading || busy || done}
                onClick={() => void submit()}
              >
                {done ? '已加入笔记' : busy ? '加入中…' : '加入笔记'}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

type PatternAnalysisNoteModalProps = {
  item: NotebookPatternAnalysisDto;
  items?: NotebookPatternAnalysisDto[];
  onSelect?: (id: string) => void;
  onSave: (input: {
    focus: string;
    focusText: string | null;
    translation: string | null;
    analysis: string;
  }) => Promise<void>;
  onDelete?: () => Promise<void>;
  onEditTags?: () => void;
  onOpenOther?: { label: string; onClick: () => void };
  onClose: () => void;
};

export function PatternAnalysisNoteModal({
  item,
  items,
  onSelect,
  onSave,
  onDelete,
  onEditTags,
  onOpenOther,
  onClose,
}: PatternAnalysisNoteModalProps) {
  const [focus, setFocus] = useState(item.focus);
  const [focusText, setFocusText] = useState(item.focusText ?? '');
  const [translation, setTranslation] = useState(item.translation ?? '');
  const [analysis, setAnalysis] = useState(item.analysis);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (busy || deleting) return;
    const cleanAnalysis = analysis.trim();
    if (!cleanAnalysis) {
      setError('请填写句式框架分析');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave({
        focus: focus.trim(),
        focusText: focusText.trim() || null,
        translation: translation.trim() || null,
        analysis: cleanAnalysis,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!onDelete || busy || deleting) return;
    if (!window.confirm('确定删除这条句式框架分析吗？')) return;
    setDeleting(true);
    setError('');
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
      setDeleting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pattern-analysis-note-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy && !deleting) onClose();
      }}
    >
      <div className="modal medium" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <div>
            <h3 id="pattern-analysis-note-modal-title">
              句式框架 <span className="badge badge-ai">AI</span>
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
          <div className="modal-section" style={{ marginTop: 0 }}>
            <div className="modal-section-title">原句</div>
            <div className="sentence-explain-quote" lang="en">
              {item.text}
            </div>
            {items && items.length > 1 && onSelect ? (
              <div className="row wrap gap-6" style={{ marginTop: 10 }}>
                {items.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`chip${entry.id === item.id ? ' active' : ''}`}
                    onClick={() => onSelect(entry.id)}
                  >
                    {entry.focus || '未指定焦点'}
                  </button>
                ))}
              </div>
            ) : null}
            {onOpenOther ? (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={onOpenOther.onClick}
                >
                  {onOpenOther.label}
                </button>
              </div>
            ) : null}
          </div>
          <div className="field mt-12">
            <label htmlFor="pattern-analysis-note-focus">句式焦点</label>
            <input
              id="pattern-analysis-note-focus"
              className="input"
              value={focus}
              maxLength={200}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="句式/结构焦点…"
            />
          </div>
          <div className="field mt-12">
            <label htmlFor="pattern-analysis-note-focus-text">高亮片段（原句中的焦点部分）</label>
            <input
              id="pattern-analysis-note-focus-text"
              className="input"
              value={focusText}
              maxLength={2000}
              onChange={(e) => setFocusText(e.target.value)}
              placeholder="原句中被高亮的片段；留空则不高亮"
            />
          </div>
          <div className="field mt-12">
            <label htmlFor="pattern-analysis-note-translation">参考翻译</label>
            <textarea
              id="pattern-analysis-note-translation"
              className="textarea"
              rows={3}
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              placeholder="参考翻译…"
            />
          </div>
          <MarkdownExplanationField
            id="pattern-analysis-note-analysis"
            label="分析内容"
            value={analysis}
            onChange={setAnalysis}
            rows={8}
            placeholder="句式框架分析，支持 Markdown…"
            emptyText="暂无句式框架分析"
          />
          <div className="modal-section">
            <NoteTagRow
              tags={item.tags}
              source={item.tagSource}
              onEdit={onEditTags ? () => onEditTags() : undefined}
            />
          </div>
          {item.sourceTitle ? (
            <div className="small muted mt-8">来源：{item.sourceTitle}</div>
          ) : null}
          {error ? (
            <div className="field-error" role="alert">
              {error}
            </div>
          ) : null}
          <div className="modal-foot" style={{ padding: '16px 0 0' }}>
            {onDelete ? (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: 'var(--red)' }}
                disabled={busy || deleting}
                onClick={() => void remove()}
              >
                {deleting ? '删除中…' : '删除句式框架'}
              </button>
            ) : null}
            <span style={{ marginRight: 'auto' }} />
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy || deleting}
              onClick={onClose}
            >
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || deleting}
              onClick={() => void save()}
            >
              {busy ? '保存中…' : '保存修改'}
            </button>
          </div>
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
  onAdd?: () => Promise<void>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
};

export function SegmentationNoteModal({
  mode,
  sentence,
  parts,
  loading = false,
  error,
  onRetry,
  onAdd,
  onDelete,
  onClose,
}: SegmentationNoteModalProps) {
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
      await onAdd();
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
      <div className="modal medium" style={{ maxWidth: 640 }}>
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
          {!loading && parts.length ? (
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
                {parts.map((part, index) => (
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
            {isCreate && !loading && parts.length ? (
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
        </div>
      </div>
    </div>
  );
}