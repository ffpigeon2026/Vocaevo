'use client';

import { Fragment, useState } from 'react';
import { X } from 'lucide-react';
import { Markdown } from '@/components/Markdown';
import type {
  NotebookUnderstandingDto,
  NotebookTenseAnalysisDto,
  TagItemDto,
} from '@/shared/dto';
import type { TagSource } from '@/shared/types';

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
  focus: string;
  focusText: string | null;
  translation: string;
  explanation: string;
  category: string | null;
};

type SentenceUnderstandingModalProps = {
  mode: 'create' | 'view';
  sentence: string;
  initialFocus: string;
  initialFocusText: string;
  initialTranslation: string;
  initialExplanation: string;
  initialCategory?: string | null;
  items?: NotebookUnderstandingDto[];
  onSelectItem?: (id: string) => void;
  loading?: boolean;
  error?: string;
  onAnalyze?: (focus: string) => void;
  onRetry?: () => void;
  onAdd?: (draft: SentenceUnderstandingDraft) => Promise<void>;
  onSave?: (draft: SentenceUnderstandingDraft) => Promise<void>;
  onDelete?: () => Promise<void>;
  deleteLabel?: string;
  onOpenOther?: { label: string; onClick: () => void };
  onClose: () => void;
};

export function SentenceUnderstandingModal(props: SentenceUnderstandingModalProps) {
  const key = `${props.mode}|${props.sentence}|${props.loading ? 'loading' : 'ready'}|${props.initialFocus}|${props.initialFocusText}|${props.initialTranslation}|${props.initialExplanation}|${props.initialCategory ?? ''}|${props.items?.find((item) => item.focus === props.initialFocus)?.id ?? ''}`;
  return <SentenceUnderstandingModalInner key={key} {...props} />;
}

function SentenceUnderstandingModalInner({
  mode,
  sentence,
  initialFocus,
  initialFocusText,
  initialTranslation,
  initialExplanation,
  initialCategory = null,
  items,
  onSelectItem,
  loading = false,
  error,
  onAnalyze,
  onRetry,
  onAdd,
  onSave,
  onDelete,
  deleteLabel = '删除句子理解',
  onOpenOther,
  onClose,
}: SentenceUnderstandingModalProps) {
  const [focusInput, setFocusInput] = useState(initialFocus);
  const [translation, setTranslation] = useState(initialTranslation);
  const [explanation, setExplanation] = useState(initialExplanation);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [done, setDone] = useState(false);
  const [localError, setLocalError] = useState('');
  const isCreate = mode === 'create';
  const selectedItemId =
    items?.find((item) => item.focus === initialFocus)?.id ??
    items?.find((item) => item.focusText === initialFocusText)?.id ??
    null;
  const hasResult =
    !loading &&
    (Boolean(initialTranslation.trim()) ||
      Boolean(initialExplanation.trim()) ||
      Boolean(initialCategory));

  function startAnalysis() {
    if (loading || busy || !onAnalyze) return;
    setLocalError('');
    setDone(false);
    onAnalyze(focusInput.trim());
  }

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
      const draft: SentenceUnderstandingDraft = {
        focus: focusInput.trim(),
        focusText: initialFocusText.trim() || null,
        translation: cleanTranslation,
        explanation: cleanExplanation,
        category: initialCategory,
      };
      if (isCreate) {
        if (!onAdd) return;
        await onAdd(draft);
        setDone(true);
        onClose();
      } else {
        if (!onSave) return;
        await onSave(draft);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!onDelete || busy || deleting) return;
    if (!window.confirm(`确定${deleteLabel}吗？`)) return;
    setDeleting(true);
    setLocalError('');
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '删除失败');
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
            {items && items.length > 1 && onSelectItem ? (
              <div className="row wrap gap-6" style={{ marginTop: 10 }}>
                {items.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`chip${entry.id === selectedItemId ? ' active' : ''}`}
                    onClick={() => onSelectItem(entry.id)}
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
            <label htmlFor="sentence-understanding-focus">理解焦点</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                id="sentence-understanding-focus"
                className="input"
                value={focusInput}
                maxLength={500}
                disabled={loading || busy}
                onChange={(e) => setFocusInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && onAnalyze) {
                    e.preventDefault();
                    startAnalysis();
                  }
                }}
                placeholder="想聚焦理解的词、短语或结构；留空由 AI 自动选择"
                style={{ flex: 1, minWidth: 0 }}
              />
              {onAnalyze ? (
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  disabled={loading || busy}
                  onClick={startAnalysis}
                  style={{ flex: 'none' }}
                >
                  {loading ? '分析中…' : hasResult ? '重新分析' : '开始分析'}
                </button>
              ) : null}
            </div>
            <div className="hint">
              {focusInput.trim()
                ? `AI 将围绕「${focusInput.trim()}」解释这个句子。`
                : '留空时由 AI 自动选择句中最值得关注的理解焦点。'}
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
          {!loading && (hasResult || !isCreate) ? (
            <>
              {hasResult || initialCategory ? (
                <div className="field mt-12">
                  <label>句子理解分类</label>
                  <div>
                    <span className={`badge ${initialCategory ? 'badge-outline' : 'badge-amber'}`}>
                      {initialCategory || '未分类'}
                    </span>
                  </div>
                </div>
              ) : null}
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
                {deleting ? '删除中…' : deleteLabel}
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
  analysis: string;
  focusText: string | null;
};

type TenseAnalysisModalProps = {
  sentence: string;
  initialFocus: string;
  initialFocusText: string;
  initialAnalysis: string;
  loading?: boolean;
  error?: string;
  onAnalyze: (focus: string) => void;
  onAdd: (draft: TenseAnalysisDraft) => Promise<void>;
  onClose: () => void;
};

export function TenseAnalysisModal(props: TenseAnalysisModalProps) {
  const key = `${props.sentence}|${props.loading ? 'loading' : 'ready'}|${props.initialFocus}|${props.initialFocusText}|${props.initialAnalysis}`;
  return <TenseAnalysisModalInner key={key} {...props} />;
}

function TenseAnalysisModalInner({
  sentence,
  initialFocus,
  initialFocusText,
  initialAnalysis,
  loading = false,
  error,
  onAnalyze,
  onAdd,
  onClose,
}: TenseAnalysisModalProps) {
  const [focusInput, setFocusInput] = useState(initialFocus);
  const [focusText, setFocusText] = useState(initialFocusText);
  const [analysis, setAnalysis] = useState(initialAnalysis);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [localError, setLocalError] = useState('');
  const hasResult = !loading && initialAnalysis.trim() !== '';

  function startAnalysis() {
    if (loading || busy) return;
    setLocalError('');
    setDone(false);
    onAnalyze(focusInput.trim());
  }

  async function submit() {
    if (busy || loading || done || !hasResult) return;
    const cleanAnalysis = analysis.trim();
    if (!cleanAnalysis) {
      setLocalError('请填写时态分析');
      return;
    }
    setBusy(true);
    setLocalError('');
    try {
      await onAdd({
        analysis: cleanAnalysis,
        focusText: focusText.trim() || null,
      });
      setDone(true);
      onClose();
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
      onClose();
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
