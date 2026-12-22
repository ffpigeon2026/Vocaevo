'use client';

import { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import type {
  NotebookChunkDto,
  NotebookCohesionDto,
  SentenceNoteDto,
  TagItemDto,
} from '@/shared/dto';
import type { TagSource } from '@/shared/types';

export type SentenceChildKind = 'chunk' | 'cohesion';
export type SentenceChildItem = NotebookChunkDto | NotebookCohesionDto;

export type ChildNoteDraft = {
  text: string;
  description: string;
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
  tags?: TagItemDto[];
  tagSource?: TagSource;
};

const CHILD_META: Record<
  SentenceChildKind,
  {
    label: string;
    descriptionLabel: string;
    addTitle: string;
    editTitle: string;
    addSubtitle: string;
    editSubtitle: string;
    textPlaceholder: string;
    descriptionPlaceholder: string;
  }
> = {
  chunk: {
    label: '语块',
    descriptionLabel: '语块描述',
    addTitle: '添加语块',
    editTitle: '编辑语块',
    addSubtitle: '把选中的表达整理成语块，写下它的结构和作用。它会归属到当前句子笔记，不生成复习卡片。',
    editSubtitle: '修改语块文本、描述和标签；保存后阅读器与笔记本同步更新。',
    textPlaceholder: '例如：in an incident that...',
    descriptionPlaceholder:
      '写下语块的结构、作用和用法，例如：\n【这个模块 = in an incident（定性）+ that...（评价/补充）\nin an incident（定性）：……\nthat ...（评价）：……】',
  },
  cohesion: {
    label: '语篇衔接',
    descriptionLabel: '衔接解释',
    addTitle: '添加语篇衔接',
    editTitle: '编辑语篇衔接',
    addSubtitle: '把选中的衔接词或短语整理成语篇衔接，写下它在句中的逻辑关系和解释。它会归属到当前句子笔记，不生成复习卡片。',
    editSubtitle: '修改衔接词、解释和标签；保存后阅读器与笔记本同步更新。',
    textPlaceholder: '例如：before',
    descriptionPlaceholder:
      '写下这个衔接的逻辑关系和用法，例如：\n【before 引出时间先后：先发生「the agents’ creative wishes took prominence and their exchanges became “personal”」，之后才「began prioritising self-selected goals」；可译为「在……之前 / 随后才……」】',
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
      key={`${modal.kind}-${modal.mode}-${modal.id ?? ''}-${modal.sentenceId ?? ''}-${modal.initialText}`}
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
  onEditTags,
}: Omit<ChildNoteModalProps, 'modal'> & {
  modal: ChildNoteModalState;
}) {
  const [text, setText] = useState(modal.initialText);
  const [description, setDescription] = useState(modal.initialDescription);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const meta = CHILD_META[modal.kind];
  const isEdit = modal.mode === 'edit';
  const titleId = `${modal.kind}-note-modal-title`;

  async function submit() {
    const cleanText = text.replace(/\s+/g, ' ').trim();
    const cleanDescription = description.replace(/\r\n/g, '\n').trim();
    if (!cleanText) {
      setError(`请填写${meta.label}`);
      return;
    }
    if (!cleanDescription) {
      setError(`请填写${meta.descriptionLabel}`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit({ text: cleanText, description: cleanDescription });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `保存${meta.label}失败`);
    } finally {
      setSaving(false);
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
      <div className="modal" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <div>
            <h3 id={titleId}>{isEdit ? meta.editTitle : meta.addTitle}</h3>
            <p>{isEdit ? meta.editSubtitle : meta.addSubtitle}</p>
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
          {modal.sentenceText ? (
            <div className="note-parent-sentence">
              <span className="note-parent-label">所属句子</span>
              <span>{modal.sentenceText}</span>
            </div>
          ) : context ? (
            <div className="note-parent-sentence">
              <span className="note-parent-label">原文语境</span>
              <span>{context}</span>
            </div>
          ) : null}
          <div className="field mt-12">
            <label htmlFor={`${modal.kind}-note-text`}>{meta.label}</label>
            <textarea
              id={`${modal.kind}-note-text`}
              className="textarea"
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={meta.textPlaceholder}
            />
          </div>
          <div className="field mt-12">
            <label htmlFor={`${modal.kind}-note-description`}>{meta.descriptionLabel}</label>
            <textarea
              id={`${modal.kind}-note-description`}
              className="textarea"
              rows={9}
              autoFocus
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder={meta.descriptionPlaceholder}
            />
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
            <span className="xsmall muted" style={{ marginRight: 'auto' }}>
              {modal.sentenceText
                ? `归属句子：${modal.sentenceText.length > 36 ? `${modal.sentenceText.slice(0, 36)}…` : modal.sentenceText}`
                : '保存后可在句子笔记中查看'}
            </span>
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void submit()}
            >
              {saving ? '保存中…' : isEdit ? '保存修改' : `保存${meta.label}`}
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
    input: { text: string; translation: string | null },
  ) => Promise<void>;
  onDeleteSentence?: (sentenceId: string) => Promise<void>;
  onEditTags?: (sentence: SentenceNoteDto) => void;
  onAddChild?: (kind: SentenceChildKind) => void;
  onEditChild?: (kind: SentenceChildKind, child: SentenceChildItem) => void;
  onDeleteChild?: (kind: SentenceChildKind, child: SentenceChildItem) => Promise<void>;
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
}: Omit<SentenceNoteModalProps, 'sentence'> & { sentence: SentenceNoteDto }) {
  const [text, setText] = useState(sentence.text);
  const [translation, setTranslation] = useState(sentence.translation ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busyChildId, setBusyChildId] = useState<string | null>(null);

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
      empty: '还没有语块，点击「添加语块」补充。',
    },
    {
      kind: 'cohesion',
      label: '语篇衔接',
      descriptionLabel: '衔接解释',
      items: sentence.cohesions,
      empty: '还没有语篇衔接，点击「添加语篇衔接」补充。',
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
            <p>句子是语块与语篇衔接的归属；在这里统一查看、添加和修改。</p>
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
              placeholder="暂无译文，可手动填写或等待 AI 补全。"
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
                          {child.description}
                        </div>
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
