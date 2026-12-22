'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ExternalLink,
  Eye,
  EyeOff,
  MessageSquarePlus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { CategorySelect } from '@/components/CategorySelect';
import { TagPicker, type ClientTag } from '@/components/TagPicker';
import { toast } from '@/components/toast';
import { resolveAnnotationRange, type AnnotationRange } from '@/modules/reader/annotations';
import { buildWordMatcher, escapeRegex, findWordMatchRanges } from '@/modules/reader/highlight';
import { splitParagraphs } from '@/modules/contents/paragraphs';
import {
  CONTENT_CATEGORY_ROOT_KEY,
  CONTENT_DIMENSION_KEYS,
  isContentDimensionRootKey,
} from '@/modules/tags/default-tree';
import type { DimensionTagGroup } from '@/modules/tags/dimensions';
import type { ReaderAnnotationDto, ReaderDataDto } from '@/shared/dto';

const KNOWLEDGE_OPTIONS = ['文化背景', '词汇延伸', '历史常识', '科学常识', '语言表达'];

type SelectionAnchor = { paragraphIndex: number; startOffset: number; endOffset: number };
type PopupState = {
  x: number;
  y: number;
  text: string;
  context: string;
  anchor: SelectionAnchor | null;
};
type KnowledgeBlock = { type: string; text: string };
type ResolvedAnnotation = { id: string; start: number; end: number };
type AnnotationModalState =
  | {
      mode: 'create';
      quote: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
    }
  | { mode: 'edit'; id: string; quote: string };

function ParagraphText({
  text,
  sentences,
  words,
  annotations = [],
  activeAnnotationId = null,
  onAnnotationClick,
}: {
  text: string;
  sentences: Array<{ id: string; text: string }>;
  words: Array<{ id: string; lemma: string }>;
  annotations?: ResolvedAnnotation[];
  activeAnnotationId?: string | null;
  onAnnotationClick?: (id: string) => void;
}) {
  const sentenceSpans = useMemo(() => {
    const sentenceMarks = sentences
      .map((s) => s.text)
      .filter((s) => s && text.includes(s))
      .sort((a, b) => b.length - a.length);
    if (!sentenceMarks.length) return [] as AnnotationRange[];
    const regex = new RegExp(sentenceMarks.map(escapeRegex).join('|'), 'g');
    const spans: AnnotationRange[] = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (!match[0]) {
        regex.lastIndex += 1;
        continue;
      }
      spans.push({ start: match.index, end: match.index + match[0].length });
    }
    return spans;
  }, [text, sentences]);
  const wordMatcher = useMemo(() => buildWordMatcher(words), [words]);
  const wordSpans = useMemo(() => findWordMatchRanges(text, wordMatcher), [text, wordMatcher]);

  if (!sentenceSpans.length && !wordSpans.length && !annotations.length) {
    return <>{text}</>;
  }

  const boundaries = new Set<number>([0, text.length]);
  for (const span of sentenceSpans) {
    boundaries.add(span.start);
    boundaries.add(span.end);
  }
  for (const span of wordSpans) {
    boundaries.add(span.start);
    boundaries.add(span.end);
  }
  for (const annotation of annotations) {
    boundaries.add(annotation.start);
    boundaries.add(annotation.end);
  }
  const points = Array.from(boundaries)
    .filter((point) => point >= 0 && point <= text.length)
    .sort((a, b) => a - b);

  return (
    <>
      {points.slice(0, -1).map((start, index) => {
        const end = points[index + 1]!;
        if (end <= start) return null;
        const segment = text.slice(start, end);
        const word = wordSpans.find((span) => span.start <= start && span.end >= end);
        const inSentence = sentenceSpans.some((span) => span.start <= start && span.end >= end);
        const coveringAnnotations = annotations.filter(
          (annotation) => annotation.start <= start && annotation.end >= end,
        );

        let node: ReactNode = word ? (
          <mark className="word saved" title={`已加入词条：${word.lemma}`}>
            {segment}
          </mark>
        ) : (
          segment
        );
        if (inSentence) {
          node = <mark className="sentence-mark">{node}</mark>;
        }
        for (const annotation of coveringAnnotations) {
          const active = annotation.id === activeAnnotationId;
          node = (
            <mark
              key={`${annotation.id}-${start}`}
              className={`annotation-mark${active ? ' active' : ''}`}
              data-annotation-mark={annotation.id}
              title="批注：点击查看右侧批注"
              onClick={(event) => {
                event.stopPropagation();
                onAnnotationClick?.(annotation.id);
              }}
            >
              {node}
            </mark>
          );
        }
        return <Fragment key={`${start}-${end}`}>{node}</Fragment>;
      })}
    </>
  );
}

export function ReaderClient({
  data,
  dimensionTags,
}: {
  data: ReaderDataDto;
  dimensionTags: DimensionTagGroup<ClientTag>[];
}) {
  const router = useRouter();
  const { content, words, sentences, knowledge } = data;
  const [dimensionSaving, setDimensionSaving] = useState<string | null>(null);
  const [popup, setPopup] = useState<PopupState | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [paperSize, setPaperSize] = useState<'small' | 'normal' | 'large'>('normal');
  const [sepia, setSepia] = useState(false);
  const [openTranslations, setOpenTranslations] = useState<Record<number, boolean>>({});

  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [quote, setQuote] = useState('');
  const [selectedOptions, setSelectedOptions] = useState<Record<string, boolean>>({ 文化背景: true });
  const [blocks, setBlocks] = useState<KnowledgeBlock[]>([]);
  const [supplement, setSupplement] = useState('');
  const [generating, setGenerating] = useState(false);
  const [savingKnowledge, setSavingKnowledge] = useState(false);
  const [modalError, setModalError] = useState('');

  const [annotationsVisible, setAnnotationsVisible] = useState(true);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [annotationModal, setAnnotationModal] = useState<AnnotationModalState | null>(null);
  const [annotationText, setAnnotationText] = useState('');
  const [annotationError, setAnnotationError] = useState('');
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const [deletingAnnotationId, setDeletingAnnotationId] = useState<string | null>(null);
  const railRef = useRef<HTMLElement>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const [layoutTick, setLayoutTick] = useState(0);

  const annotations = useMemo(() => data.annotations ?? [], [data.annotations]);
  const paragraphs = useMemo(() => splitParagraphs(content.body), [content.body]);
  const showAnnotations = annotationsVisible && annotations.length > 0;
  const annotationsByParagraph = useMemo(() => {
    const map = new Map<number, ResolvedAnnotation[]>();
    for (const annotation of annotations) {
      const paragraph = paragraphs[annotation.paragraphIndex];
      if (paragraph === undefined) continue;
      const range = resolveAnnotationRange(paragraph, annotation);
      if (!range) continue;
      const list = map.get(annotation.paragraphIndex) ?? [];
      list.push({ id: annotation.id, start: range.start, end: range.end });
      map.set(annotation.paragraphIndex, list);
    }
    return map;
  }, [annotations, paragraphs]);
  const hasTranslationTools =
    Boolean(content.sourceUrl) || content.paragraphTranslations.some((translation) => Boolean(translation?.trim()));

  useEffect(() => {
    if (!showAnnotations) return;
    const bump = () => setLayoutTick((tick) => tick + 1);
    window.addEventListener('resize', bump);
    let observer: ResizeObserver | null = null;
    const workspace = railRef.current?.parentElement;
    if (typeof ResizeObserver !== 'undefined' && workspace) {
      observer = new ResizeObserver(bump);
      observer.observe(workspace);
    }
    return () => {
      window.removeEventListener('resize', bump);
      observer?.disconnect();
    };
  }, [showAnnotations]);

  useLayoutEffect(() => {
    if (!showAnnotations) return;
    const rail = railRef.current;
    const workspace = rail?.parentElement;
    if (!rail || !workspace) return;
    const railRect = rail.getBoundingClientRect();
    const ordered = [...annotations].sort(
      (a, b) =>
        a.paragraphIndex - b.paragraphIndex ||
        a.startOffset - b.startOffset ||
        a.id.localeCompare(b.id),
    );
    let cursor = 14;
    let maxBottom = 0;
    for (const annotation of ordered) {
      const mark = workspace.querySelector<HTMLElement>(
        `[data-annotation-mark="${annotation.id}"]`,
      );
      const card = cardRefs.current.get(annotation.id);
      let desired = cursor;
      let anchorY: number | null = null;
      if (mark) {
        const rect = mark.getBoundingClientRect();
        anchorY = rect.top - railRect.top + Math.min(rect.height / 2, 12);
        desired = Math.max(14, anchorY - 28);
      }
      const height = card?.getBoundingClientRect().height ?? 84;
      const top = Math.max(desired, cursor);
      if (card) card.style.top = `${top}px`;
      cursor = top + height + 12;
      maxBottom = Math.max(maxBottom, top + height);

      const link = workspace.querySelector<SVGGElement>(
        `[data-annotation-link="${annotation.id}"]`,
      );
      if (link) {
        const path = link.querySelector('path');
        const circle = link.querySelector('circle');
        if (anchorY === null || !path || !circle) {
          link.style.display = 'none';
        } else {
          link.style.display = '';
          const cardY = top + 18;
          path.setAttribute(
            'd',
            `M 0 ${anchorY} C 8 ${anchorY}, 10 ${cardY}, 24 ${cardY}`,
          );
          circle.setAttribute('cy', String(anchorY));
        }
      }
    }
    rail.style.minHeight = `${maxBottom + 16}px`;
  }, [showAnnotations, annotations, layoutTick, paperSize, openTranslations, paragraphs]);

  useEffect(() => {
    if (!popup) return;
    function handleClickOutside(event: MouseEvent) {
      if (popupRef.current && !popupRef.current.contains(event.target as Node)) {
        setPopup(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [popup]);

  function clearSelection() {
    setPopup(null);
    window.getSelection()?.removeAllRanges();
  }

  const handleAnnotationMarkClick = useCallback((id: string) => {
    setActiveAnnotationId(id);
    cardRefs.current.get(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

  function captureSelectionAnchor(paragraphEl: HTMLElement | null): SelectionAnchor | null {
    if (!paragraphEl) return null;
    const index = Number(paragraphEl.dataset.paragraphIndex);
    if (!Number.isInteger(index) || index < 0 || index >= paragraphs.length) return null;
    const raw = paragraphs[index]!;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const startNode = range.startContainer;
    const endNode = range.endContainer;
    const startElement =
      startNode.nodeType === 3 ? startNode.parentElement : (startNode as Element);
    const endElement = endNode.nodeType === 3 ? endNode.parentElement : (endNode as Element);
    if (!startElement || !endElement) return null;
    if (
      startElement.closest('p[data-paragraph-index]') !== paragraphEl ||
      endElement.closest('p[data-paragraph-index]') !== paragraphEl
    ) {
      return null;
    }
    const prefix = document.createRange();
    prefix.selectNodeContents(paragraphEl);
    prefix.setEnd(range.startContainer, range.startOffset);
    const startOffset = prefix.toString().length;
    const selected = range.toString();
    const endOffset = startOffset + selected.length;
    if (startOffset < 0 || endOffset > raw.length || startOffset >= endOffset) return null;
    if (raw.slice(startOffset, endOffset) !== selected) return null;
    return { paragraphIndex: index, startOffset, endOffset };
  }

  function handleContextMenu(e: React.MouseEvent<HTMLDivElement>) {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      setPopup(null);
      return;
    }
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 500) {
      setPopup(null);
      return;
    }
    e.preventDefault();
    const target = e.target as HTMLElement;
    const paragraph = target.closest('p');
    let context = text;
    if (paragraph) {
      const clone = paragraph.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.para-translate-btn').forEach((node) => node.remove());
      context = clone.textContent?.replace(/\s+/g, ' ').trim() || text;
    }
    const anchor = captureSelectionAnchor(
      paragraph && paragraph.matches('p[data-paragraph-index]') ? paragraph : null,
    );
    const x = Math.max(12, Math.min(window.innerWidth - 322, e.clientX));
    const y = Math.max(12, Math.min(window.innerHeight - 250, e.clientY + 8));
    setPopup({ x, y, text, context, anchor });
  }

  function applyAnnotationsVisible(next: boolean) {
    setAnnotationsVisible(next);
  }

  function openAnnotationCreate() {
    if (!popup) return;
    if (!popup.anchor) {
      toast('批注暂只支持同一段落内的选区', 'warn');
      return;
    }
    setAnnotationModal({
      mode: 'create',
      quote: popup.text,
      paragraphIndex: popup.anchor.paragraphIndex,
      startOffset: popup.anchor.startOffset,
      endOffset: popup.anchor.endOffset,
    });
    setAnnotationText('');
    setAnnotationError('');
    clearSelection();
  }

  function openAnnotationEdit(annotation: ReaderAnnotationDto) {
    setAnnotationModal({ mode: 'edit', id: annotation.id, quote: annotation.quote });
    setAnnotationText(annotation.comment);
    setAnnotationError('');
    setActiveAnnotationId(annotation.id);
  }

  async function saveAnnotation() {
    if (!annotationModal) return;
    const comment = annotationText.replace(/\r\n/g, '\n').trim();
    if (!comment) {
      setAnnotationError('请填写批注内容');
      return;
    }
    setSavingAnnotation(true);
    setAnnotationError('');
    try {
      if (annotationModal.mode === 'create') {
        const created = await clientFetch<ReaderAnnotationDto>('/api/annotations', {
          method: 'POST',
          body: JSON.stringify({
            contentId: content.id,
            paragraphIndex: annotationModal.paragraphIndex,
            startOffset: annotationModal.startOffset,
            endOffset: annotationModal.endOffset,
            comment,
          }),
        });
        setActiveAnnotationId(created.id);
        applyAnnotationsVisible(true);
        toast('已添加批注（仅作备注，不参与复习）');
        router.refresh();
      } else {
        const updated = await clientFetch<ReaderAnnotationDto>(
          `/api/annotations/${annotationModal.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ comment }),
          },
        );
        toast('已保存批注修改');
        setActiveAnnotationId(updated.id);
        router.refresh();
      }
      setAnnotationModal(null);
      setAnnotationText('');
    } catch (err) {
      setAnnotationError(err instanceof Error ? err.message : '保存批注失败');
    } finally {
      setSavingAnnotation(false);
    }
  }

  async function deleteAnnotation(id: string) {
    if (deletingAnnotationId) return;
    setDeletingAnnotationId(id);
    try {
      await clientFetch(`/api/annotations/${id}`, { method: 'DELETE' });
      setActiveAnnotationId((current) => (current === id ? null : current));
      setAnnotationModal((current) =>
        current?.mode === 'edit' && current.id === id ? null : current,
      );
      toast('已删除批注');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除批注失败', 'warn');
    } finally {
      setDeletingAnnotationId(null);
    }
  }

  async function addWord() {
    if (!popup) return;
    setPending(true);
    try {
      const result = await clientFetch<{ id: string; existed: boolean }>('/api/words', {
        method: 'POST',
        body: JSON.stringify({ contentId: content.id, word: popup.text, context: popup.context }),
      });
      toast(result.existed ? '词条已存在，遇见次数 +1' : `已加入词条「${popup.text}」，AI 已推荐标签`);
      clearSelection();
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : '加入词条失败', 'warn');
    } finally {
      setPending(false);
    }
  }

  async function addSentence() {
    if (!popup) return;
    setPending(true);
    try {
      await clientFetch<{ id: string; translation: string | null }>('/api/sentences', {
        method: 'POST',
        body: JSON.stringify({ contentId: content.id, text: popup.text, context: popup.context }),
      });
      toast('已加入句子，AI 已推荐标签');
      clearSelection();
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : '加入句子失败', 'warn');
    } finally {
      setPending(false);
    }
  }

  function openKnowledge(quoteText: string) {
    setQuote(quoteText);
    setSelectedOptions({ 文化背景: true });
    setBlocks([]);
    setSupplement('');
    setModalError('');
    setKnowledgeOpen(true);
    clearSelection();
  }

  async function generateKnowledge() {
    const options = Object.keys(selectedOptions).filter((k) => selectedOptions[k]);
    if (!options.length) {
      setModalError('请至少选择一个 AI 要点');
      return;
    }
    setGenerating(true);
    setModalError('');
    try {
      const result = await clientFetch<{ blocks: KnowledgeBlock[] }>('/api/knowledge/generate', {
        method: 'POST',
        body: JSON.stringify({ options, context: quote.trim() || content.title }),
      });
      setBlocks(result.blocks);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'AI 生成失败');
    } finally {
      setGenerating(false);
    }
  }

  async function saveKnowledge() {
    const options = Object.keys(selectedOptions).filter((k) => selectedOptions[k]);
    if (!blocks.length && !supplement.trim()) {
      setModalError('请先生成 AI 内容，或填写「我的补充」');
      return;
    }
    setSavingKnowledge(true);
    setModalError('');
    try {
      await clientFetch('/api/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          contentId: content.id,
          quote: quote.trim(),
          source: content.title,
          aiOptions: options,
          aiBlocks: blocks,
          supplement: supplement.trim(),
        }),
      });
      toast('已记下小知识，AI 已推荐标签');
      setKnowledgeOpen(false);
      router.refresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingKnowledge(false);
    }
  }

  async function saveArticleTags(ids: string[]) {
    await clientFetch(`/api/materials/content/${content.id}/tags`, {
      method: 'PATCH',
      body: JSON.stringify({ tagIds: ids }),
    });
    toast('已保存文章标签');
    router.refresh();
  }

  async function changeDimension(rootKey: string, dimensionName: string, nextTagId: string) {
    const current = content.dimensions.find((dimension) => dimension.rootKey === rootKey)?.tagId ?? '';
    if (current === nextTagId || dimensionSaving) return;
    setDimensionSaving(rootKey);
    try {
      await clientFetch(`/api/contents/${content.id}/dimensions`, {
        method: 'PATCH',
        body: JSON.stringify({ rootKey, tagId: nextTagId || null }),
      });
      toast(nextTagId ? `已更新${dimensionName}` : `已清除${dimensionName}`);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : `更新${dimensionName}失败`, 'warn');
    } finally {
      setDimensionSaving(null);
    }
  }

  const paperClass = `reader-paper${paperSize === 'small' ? ' small' : paperSize === 'large' ? ' large' : ''}${sepia ? ' sepia' : ''}`;

  return (
    <div className="reader-layout">
      <section className="reader-main">
        <div className="reader-toolbar">
          <Link className="btn btn-ghost btn-sm" href="/library">
            <ArrowLeft size={14} /> 内容库
          </Link>
          <div className="tt">{content.title}</div>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setSepia((v) => !v)}>
            {sepia ? '默认底色' : '护眼底色'}
          </button>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setPaperSize((p) => (p === 'normal' ? 'small' : p === 'small' ? 'large' : 'normal'))}>
            {paperSize === 'normal' ? 'A-' : paperSize === 'small' ? 'A+' : 'A 默认'}
          </button>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            aria-pressed={annotationsVisible}
            title={annotationsVisible ? '隐藏文章右侧所有批注' : '显示文章右侧所有批注'}
            onClick={() => applyAnnotationsVisible(!annotationsVisible)}
          >
            {annotationsVisible ? <EyeOff size={14} /> : <Eye size={14} />}
            {annotationsVisible ? '隐藏批注' : '显示批注'}
            {annotations.length ? <span className="badge badge-outline">{annotations.length}</span> : null}
          </button>
        </div>
        <div className="reader-progress">
          <span style={{ width: `${content.progress}%` }} />
        </div>
        <div className={`reader-workspace${showAnnotations ? ' has-annotations' : ''}`}>
        <article className={paperClass}>
          <div className="kicker">{content.source} · 精读</div>
          <h1>{content.title}</h1>
          <div className="byline">
            <span>{content.publishedDate}</span>
            <span>·</span>
            <span>{content.wordCount} 词</span>
            <span>·</span>
            <span className="badge badge-ai">AI 难度 {content.cefr ?? 'B2'}</span>
          </div>
          <div className="article-body" onContextMenu={handleContextMenu}>
            {paragraphs.map((p, i) => {
              const translation = content.paragraphTranslations?.[i]?.trim() || null;
              const translationOpen = Boolean(openTranslations[i]);
              return (
                <div className="reader-paragraph" key={i}>
                  <p data-paragraph-index={i}>
                    <ParagraphText
                      text={p}
                      sentences={sentences}
                      words={words}
                      annotations={showAnnotations ? annotationsByParagraph.get(i) ?? [] : []}
                      activeAnnotationId={activeAnnotationId}
                      onAnnotationClick={handleAnnotationMarkClick}
                    />
                    {hasTranslationTools ? (
                      <button
                        type="button"
                        className="para-translate-btn"
                        aria-expanded={translationOpen}
                        onClick={() => setOpenTranslations((prev) => ({ ...prev, [i]: !prev[i] }))}
                      >
                        {translationOpen ? '收起翻译' : '查看翻译'}
                      </button>
                    ) : null}
                  </p>
                  {translationOpen && translation ? (
                    <div className="para-translation" lang="zh-CN">
                      {translation}
                    </div>
                  ) : null}
                  {translationOpen && !translation ? (
                    <div className="para-translation para-translation-empty" lang="zh-CN">
                      本段暂无 AI 译文：请确认已配置 DEEPSEEK_API_KEY，刷新页面后会自动补全。
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="small muted mt-16" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
            提示：拖选单词或短语后右键点「加入词条」，已加入的词会在正文中高亮；拖选句子后右键点「加入句子」，句子会在正文中高亮；选中任意文字右键还可「记小知识」或「添加批注」。批注显示在文章右侧，仅作备注，不参与复习。
          </div>
        </article>
        {showAnnotations ? (
          <aside
            ref={railRef}
            className="annotation-rail"
            aria-label="文章批注"
          >
            <svg className="annotation-links" aria-hidden="true">
              {annotations.map((annotation) => (
                <g
                  key={annotation.id}
                  data-annotation-link={annotation.id}
                  className={activeAnnotationId === annotation.id ? 'active' : undefined}
                >
                  <path d="" />
                  <circle cx="0" r="2.4" />
                </g>
              ))}
            </svg>
            {annotations.map((annotation) => {
              const active = activeAnnotationId === annotation.id;
              return (
                <div
                  key={annotation.id}
                  ref={(el) => {
                    if (el) cardRefs.current.set(annotation.id, el);
                    else cardRefs.current.delete(annotation.id);
                  }}
                  className={`annotation-card${active ? ' active' : ''}`}
                  data-annotation-card={annotation.id}
                  onClick={() => setActiveAnnotationId(annotation.id)}
                >
                  <div className="annotation-card-head">
                    <span className="annotation-card-quote">“{annotation.quote}”</span>
                    <div className="annotation-card-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        title="编辑批注"
                        aria-label="编辑批注"
                        onClick={(event) => {
                          event.stopPropagation();
                          openAnnotationEdit(annotation);
                        }}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="删除批注"
                        aria-label="删除批注"
                        disabled={deletingAnnotationId === annotation.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          void deleteAnnotation(annotation.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="annotation-card-comment">{annotation.comment}</div>
                </div>
              );
            })}
          </aside>
        ) : null}
        </div>
      </section>

      <aside className="reader-side">
        <section className="card card-pad" id="article-tags-card">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 13.5 }}>文章标签</h2>
            <span className={`badge ${content.tagSource === 'user' ? 'badge-amber' : 'badge-ai'}`}>
              {content.tagSource === 'user' ? '已手动调整' : 'AI 推荐'}
            </span>
          </div>
          <div className="field" style={{ marginBottom: 10 }}>
            {dimensionTags.map((dimension) => {
              const current = content.dimensions.find((item) => item.rootKey === dimension.key);
              return (
                <div key={dimension.key} style={{ marginBottom: 8 }}>
                  <label htmlFor={`reader-dimension-${dimension.key}`} className="small muted">
                    {dimension.name}
                  </label>
                  <CategorySelect
                    id={`reader-dimension-${dimension.key}`}
                    tags={dimension.tags}
                    value={current?.tagId ?? ''}
                    onChange={(value) => void changeDimension(dimension.key, dimension.name, value)}
                    disabled={dimensionSaving === dimension.key}
                    emptyLabel={dimension.key === CONTENT_CATEGORY_ROOT_KEY ? '未分类' : '未设置'}
                  />
                </div>
              );
            })}
          </div>
          <div className="tag-chip-list" style={{ marginBottom: 10 }}>
            {content.tags.length ? (
              content.tags
                .filter((tag) => !isContentDimensionRootKey(tag.rootKey))
                .map((tag) => (
                <span key={tag.id} className="tag-pill" title={tag.path}>
                  {tag.name}
                </span>
                ))
            ) : (
              <span className="small muted">未选择标签</span>
            )}
          </div>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => setTagPickerOpen(true)}>
            调整标签
          </button>
          <div className="xsmall muted mt-8" style={{ lineHeight: 1.6 }}>
            支持多维度分类：内容分类（如新闻类型）、来源网站（如 Silicon Republic）等维度各自单选、互不影响；「阅读题材」等其他标签来自统一标签树，用于多维分析。AI 推荐可随时手动调整。
          </div>
        </section>

        <section className="card card-pad">
          <div className="card-title mb-8">阅读信息</div>
          <div className="reader-meta-line"><span>字数</span><b>{content.wordCount} 词</b></div>
          <div className="reader-meta-line"><span>阅读进度</span><b>{content.progress}%</b></div>
          <div className="reader-meta-line"><span>来源</span><b>{content.source}</b></div>
          <div className="reader-meta-line">
            <span>原文链接</span>
            {content.sourceUrl ? (
              <a className="link" href={content.sourceUrl} target="_blank" rel="noreferrer noopener" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                查看原文 <ExternalLink size={12} />
              </a>
            ) : (
              <b>手动粘贴</b>
            )}
          </div>
          <div className="reader-meta-line">
            <span>原页快照</span>
            {content.snapshotKey ? (
              <button
                type="button"
                className="link"
                onClick={() => setSnapshotOpen(true)}
                style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 650 }}
              >
                查看快照 →
              </button>
            ) : (
              <b style={{ color: 'var(--ink-3)', fontWeight: 500 }}>暂无快照</b>
            )}
          </div>
          <div className="reader-meta-line"><span>可见性</span><b>仅自己可见</b></div>
        </section>

        <section className="card card-pad">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 13.5 }}>本文词条</h2>
            <span className="badge badge-outline">{data.counts.words}</span>
          </div>
          {words.length ? (
            <div className="saved-word-list">
              {words.map((w) => (
                <div className="saved-word" key={w.id}>
                  <span className="w">{w.lemma}</span>
                  <span className="d">{w.definition ?? '待 AI 释义'}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="small muted">还没有词条，在正文里拖选单词后右键试试。</div>
          )}
        </section>

        <section className="card card-pad">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 13.5 }}>本文句子</h2>
            <span className="badge badge-outline">{data.counts.sentences}</span>
          </div>
          {sentences.length ? (
            <div className="saved-sentence-list">
              {sentences.map((s) => (
                <div className="saved-sentence" key={s.id}>
                  <div className="small" style={{ lineHeight: 1.6 }}>“{s.text}”</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="small muted">还没有句子，拖选一句正文后右键试试。</div>
          )}
        </section>

        <section className="card card-pad">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 13.5 }}>本文小知识</h2>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openKnowledge('')}>
              <Plus size={13} /> 记一条
            </button>
          </div>
          {knowledge.length ? (
            <div className="col gap-12">
              {knowledge.map((k) => (
                <div key={k.id}>
                  <div className="small" style={{ lineHeight: 1.65 }}>{k.content.slice(0, 100)}{k.content.length > 100 ? '…' : ''}</div>
                  {k.supplement ? <div className="xsmall muted mt-8">我的补充：{k.supplement}</div> : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="small muted">还没有小知识，选中一句话右键点「记小知识」。</div>
          )}
        </section>
      </aside>

      {popup ? (
        <div ref={popupRef} className="selection-pop" style={{ left: popup.x, top: popup.y }} role="dialog" aria-label="选区操作">
          <div className="sp-head">
            <span className="sp-title">已选中 {popup.text.length > 24 ? `${popup.text.slice(0, 24)}…` : popup.text}</span>
            <button type="button" className="icon-btn" onClick={clearSelection} aria-label="关闭">
              <X size={14} />
            </button>
          </div>
          <div className="sp-quote">{popup.text}</div>
          <div className="sp-foot">
            <button type="button" className="btn btn-soft btn-sm" disabled={pending} onClick={addWord}>加入词条</button>
            <button type="button" className="btn btn-soft btn-sm" disabled={pending} onClick={addSentence}>加入句子</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => openKnowledge(popup.text)}>
              <Sparkles size={13} /> 记小知识
            </button>
            <button type="button" className="btn btn-amber btn-sm" disabled={pending} onClick={openAnnotationCreate}>
              <MessageSquarePlus size={13} /> 添加批注
            </button>
          </div>
        </div>
      ) : null}

      <TagPicker
        open={tagPickerOpen}
        title="调整文章标签"
        subtitle="来自统一标签树 · 可多选；多维度分类请在「文章标签」卡片中单独调整"
        excludeRootKeys={[...CONTENT_DIMENSION_KEYS]}
        selectedIds={content.tags.filter((t) => !isContentDimensionRootKey(t.rootKey)).map((t) => t.id)}
        onClose={() => setTagPickerOpen(false)}
        onSave={saveArticleTags}
        onChanged={() => router.refresh()}
      />

      {annotationModal ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="annotation-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingAnnotation) setAnnotationModal(null);
          }}
        >
          <div className="modal" style={{ maxWidth: 520 }}>
            <div className="modal-head">
              <div>
                <h3 id="annotation-modal-title">
                  {annotationModal.mode === 'create' ? '添加批注' : '编辑批注'}
                </h3>
                <p>批注只是给这段文字写一条备注，不会生成卡片，也不需要复习。</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                disabled={savingAnnotation}
                onClick={() => setAnnotationModal(null)}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>批注文字</label>
                <blockquote className="annotation-quote-box">{annotationModal.quote}</blockquote>
              </div>
              <div className="field mt-12">
                <label htmlFor="annotation-comment">批注内容</label>
                <textarea
                  id="annotation-comment"
                  className="textarea"
                  rows={4}
                  autoFocus
                  value={annotationText}
                  onChange={(e) => setAnnotationText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void saveAnnotation();
                    }
                  }}
                  placeholder="写下你的想法、疑问或联想…（Ctrl/⌘ + Enter 保存）"
                />
              </div>
              {annotationError ? (
                <div className="field-error" role="alert">
                  {annotationError}
                </div>
              ) : null}
              <div className="modal-foot" style={{ padding: '16px 0 0' }}>
                <span className="xsmall muted" style={{ marginRight: 'auto' }}>
                  保存后显示在文章右侧，可随时编辑或删除
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={savingAnnotation}
                  onClick={() => setAnnotationModal(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={savingAnnotation}
                  onClick={() => void saveAnnotation()}
                >
                  {savingAnnotation
                    ? '保存中…'
                    : annotationModal.mode === 'create'
                      ? '保存批注'
                      : '保存修改'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {knowledgeOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kb-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setKnowledgeOpen(false);
          }}
        >
          <div className="modal medium">
            <div className="modal-head">
              <div>
                <h3 id="kb-modal-title">记一条小知识</h3>
                <p>选择预设要点让 AI 生成内容，你只需要补充自己的理解。</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setKnowledgeOpen(false)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="kb-quote">原文摘录 / 主题</label>
                <textarea
                  id="kb-quote"
                  className="textarea"
                  rows={2}
                  value={quote}
                  onChange={(e) => setQuote(e.target.value)}
                  placeholder="选中的句子，或你想记的主题…"
                />
              </div>
              <div className="field mt-12">
                <label>AI 预设要点（可多选）</label>
                <div className="row wrap gap-6">
                  {KNOWLEDGE_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`chip${selectedOptions[opt] ? ' active' : ''}`}
                      onClick={() => setSelectedOptions((prev) => ({ ...prev, [opt]: !prev[opt] }))}
                    >
                      {selectedOptions[opt] ? '✓ ' : '+ '}{opt}
                    </button>
                  ))}
                </div>
              </div>
              <div className="row gap-8 mt-12">
                <button type="button" className="btn btn-primary btn-sm" disabled={generating} onClick={generateKnowledge}>
                  <Sparkles size={13} /> {generating ? 'AI 生成中…' : blocks.length ? '重新生成' : '让 AI 生成'}
                </button>
                <span className="xsmall muted">AI 结果会标注 AI，可继续修改你的补充</span>
              </div>
              {blocks.length ? (
                <div className="col gap-8 mt-12">
                  {blocks.map((b, idx) => (
                    <div className="kb-view-block" key={`${b.type}-${idx}`}>
                      <div className="k">{b.type} <span className="badge badge-ai">AI</span></div>
                      <div>{b.text}</div>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="field mt-12">
                <label htmlFor="kb-supplement">我的补充（可选）</label>
                <textarea
                  id="kb-supplement"
                  className="textarea"
                  rows={3}
                  value={supplement}
                  onChange={(e) => setSupplement(e.target.value)}
                  placeholder="写下自己的理解、联想或记忆钩子…"
                />
              </div>
              {modalError ? <div className="field-error" role="alert">{modalError}</div> : null}
              <div className="modal-foot" style={{ padding: '16px 0 0' }}>
                <span className="xsmall muted" style={{ marginRight: 'auto' }}>保存后可在笔记本中查看并编辑标签</span>
                <button type="button" className="btn btn-ghost" onClick={() => setKnowledgeOpen(false)}>取消</button>
                <button type="button" className="btn btn-primary" disabled={savingKnowledge} onClick={saveKnowledge}>
                  {savingKnowledge ? '保存中…' : '保存小知识'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {snapshotOpen && content.snapshotKey ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="snapshot-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSnapshotOpen(false);
          }}
        >
          <div className="modal wide" style={{ maxWidth: 1100, width: 'calc(100vw - 48px)' }}>
            <div className="modal-head">
              <div>
                <h3 id="snapshot-title">原页快照</h3>
                <p>导入时保存的清洗后页面；在沙箱 iframe 中只读展示，不执行脚本。</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSnapshotOpen(false)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ paddingTop: 8 }}>
              <iframe
                title="原页快照"
                src={`/api/contents/${content.id}/snapshot`}
                sandbox=""
                style={{ width: '100%', height: '68vh', border: '1px solid var(--line)', borderRadius: 10, background: '#fff' }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
