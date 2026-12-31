'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  LayoutTemplate,
  Link2,
  MessageSquarePlus,
  Pencil,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { CategoryMultiSelect } from '@/components/CategoryMultiSelect';
import { Markdown } from '@/components/Markdown';
import { TagPicker, type ClientTag } from '@/components/TagPicker';
import {
  ChildNoteModal,
  ChunkAnalysisModal,
  ChunkAnalysisNoteModal,
  SegmentationNoteModal,
  SentenceUnderstandingModal,
  TenseAnalysisModal,
  TenseAnalysisNoteModal,
  type ChildNoteDraft,
  type ChildNoteModalState,
  type ChunkAnalysisDraft,
  type SentenceUnderstandingDraft,
  type SentenceChildKind,
  type TenseAnalysisDraft,
} from '@/components/SentenceNotes';
import { toast } from '@/components/toast';
import { resolveAnnotationRange } from '@/modules/reader/annotations';
import { findCohesionMatchRanges, resolveCohesionContextRange } from '@/modules/reader/cohesions';
import { findPhraseMatchRanges } from '@/modules/reader/phrases';
import { buildWordMatcher, escapeRegex, findWordMatchRanges } from '@/modules/reader/highlight';
import { findSegmentationMatchRanges } from '@/modules/reader/segmentation';
import { splitParagraphs } from '@/modules/contents/paragraphs';
import { findContainingSentence } from '@/modules/contents/sentences';
import {
  CONTENT_CATEGORY_ROOT_KEY,
  CONTENT_DIMENSION_KEYS,
  isContentDimensionRootKey,
} from '@/modules/tags/default-tree';
import type { DimensionTagGroup } from '@/modules/tags/dimensions';
import type {
  ContentImageDto,
  ReaderAnnotationDto,
  ReaderDataDto,
  ReaderWordDto,
  SentenceExplanationDto,
  SentenceChunkAnalysisDto,
  SentenceTenseAnalysisDto,
  WordPreviewDto,
} from '@/shared/dto';

const KNOWLEDGE_OPTIONS = ['文化背景', '词汇延伸', '历史常识', '科学常识', '语言表达'];
const WORD_STATUS_META: Record<string, { label: string; cls: string }> = {
  new: { label: '新词', cls: 'badge-outline' },
  learning: { label: '学习中', cls: 'badge-amber' },
  mastered: { label: '已掌握', cls: 'badge-green' },
  ignored: { label: '已忽略', cls: 'badge-outline' },
};

type SelectionAnchor = { paragraphIndex: number; startOffset: number; endOffset: number };
type WordPopoverState = {
  word: ReaderWordDto;
  left: number;
  top?: number;
  bottom?: number;
};
type WordPreviewState = {
  word: string;
  context: string;
  loading: boolean;
  saving: boolean;
  error: string;
  existing: ReaderWordDto | null;
  lookup: WordPreviewDto['lookup'];
};
type SentenceExplanationState = {
  sentence: string;
  context: string;
  focus: string;
  focusText: string;
  loading: boolean;
  error: string;
  translation: string;
  explanation: string;
};
type SegmentationPreviewState = {
  text: string;
  context: string;
  sentenceText: string;
  loading: boolean;
  error: string;
  parts: string[];
};
type TenseAnalysisState = {
  sentence: string;
  context: string;
  focus: string;
  focusText: string;
  loading: boolean;
  error: string;
  analysis: string;
};
type ChunkAnalysisState = {
  sentence: string;
  context: string;
  focus: string;
  focusText: string;
  category: string | null;
  loading: boolean;
  error: string;
  analysis: string;
};
type CohesionPopoverState = {
  cohesionId: string;
  left: number;
  top?: number;
  bottom?: number;
};
type PopupState = {
  x: number;
  y: number;
  text: string;
  context: string;
  sentenceText: string;
  anchor: SelectionAnchor | null;
};
type NoteTagTarget =
  | {
      kind: 'sentence' | 'cohesion';
      id: string;
      title: string;
      selectedIds: string[];
    }
  | null;
type KnowledgeBlock = { type: string; text: string };
type ResolvedAnnotation = { id: string; start: number; end: number };
type FocusHighlightInput = {
  id: string;
  sentenceId: string;
  text: string;
  kind: 'sentence' | 'tense' | 'chunk';
  title: string;
};
type AnnotationModalState =
  | {
      mode: 'create';
      quote: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
    }
  | { mode: 'edit'; id: string; quote: string };

function annotationAuthorInitial(name: string): string {
  const clean = name.trim();
  if (!clean) return '我';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0]!.slice(0, 1)}${words[1]!.slice(0, 1)}`.toUpperCase();
  }
  if (/^[\u3400-\u9fff]/.test(clean)) return clean.slice(0, 2);
  return clean.slice(0, 1).toUpperCase();
}

function ParagraphText({
  text,
  sentences,
  words,
  cohesions = [],
  segmentations = [],
  annotations = [],
  focusHighlights = [],
  activeCohesionId = null,
  activeAnnotationId = null,
  hoveredAnnotationId = null,
  revealedSegmentationIds = {},
  onCohesionClick,
  onSentenceClick,
  onAnnotationClick,
  onWordClick,
  onToggleSegmentation,
}: {
  text: string;
  sentences: Array<{ id: string; text: string }>;
  words: Array<{ id: string; lemma: string }>;
  cohesions?: Array<{ id: string; sentenceId?: string; text: string; context?: string | null }>;
  segmentations?: Array<{ id: string; text: string; parts: string[] }>;
  annotations?: ResolvedAnnotation[];
  focusHighlights?: FocusHighlightInput[];
  activeCohesionId?: string | null;
  activeAnnotationId?: string | null;
  hoveredAnnotationId?: string | null;
  revealedSegmentationIds?: Record<string, boolean>;
  onCohesionClick?: (cohesionId: string, event: ReactMouseEvent<HTMLElement>) => void;
  onSentenceClick?: (sentenceId: string, event: ReactMouseEvent<HTMLElement>) => void;
  onAnnotationClick?: (id: string) => void;
  onWordClick?: (lemma: string, event: ReactMouseEvent<HTMLElement>) => void;
  onToggleSegmentation?: (id: string) => void;
}) {
  const sentenceSpans = useMemo(() => {
    const inputs = sentences
      .map((sentence) => ({ id: sentence.id, text: sentence.text }))
      .filter((sentence) => sentence.text && text.includes(sentence.text))
      .sort((a, b) => b.text.length - a.text.length);
    if (!inputs.length) return [];
    const regex = new RegExp(inputs.map((sentence) => escapeRegex(sentence.text)).join('|'), 'g');
    const idByText = new Map(inputs.map((sentence) => [sentence.text, sentence.id]));
    const spans: Array<{ id: string; start: number; end: number }> = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (!match[0]) {
        regex.lastIndex += 1;
        continue;
      }
      const id = idByText.get(match[0]);
      if (id) {
        spans.push({ id, start: match.index, end: match.index + match[0].length });
      }
    }
    return spans;
  }, [text, sentences]);
  const wordMatcher = useMemo(() => buildWordMatcher(words), [words]);
  const wordSpans = useMemo(() => findWordMatchRanges(text, wordMatcher), [text, wordMatcher]);
  const cohesionSpans = useMemo(
    () =>
      findCohesionMatchRanges(
        text,
        cohesions,
        new Map(sentenceSpans.map((span) => [span.id, { start: span.start, end: span.end }])),
      ),
    [text, cohesions, sentenceSpans],
  );
  const segmentationSpans = useMemo(
    () => findSegmentationMatchRanges(text, segmentations),
    [text, segmentations],
  );
  const focusSpans = useMemo(() => {
    if (!focusHighlights.length || !sentenceSpans.length) return [];
    const spans: Array<{
      id: string;
      kind: 'sentence' | 'tense' | 'chunk';
      title: string;
      start: number;
      end: number;
    }> = [];
    for (const item of focusHighlights) {
      const sentenceSpan = sentenceSpans.find((span) => span.id === item.sentenceId);
      if (!sentenceSpan) continue;
      const sentenceSlice = text.slice(sentenceSpan.start, sentenceSpan.end);
      for (const range of findPhraseMatchRanges(sentenceSlice, [
        { id: item.id, text: item.text },
      ])) {
        spans.push({
          id: item.id,
          kind: item.kind,
          title: item.title,
          start: sentenceSpan.start + range.start,
          end: sentenceSpan.start + range.end,
        });
      }
    }
    return spans;
  }, [focusHighlights, sentenceSpans, text]);
  const activeCohesionContext = useMemo(
    () =>
      activeCohesionId
        ? (cohesions.find((cohesion) => cohesion.id === activeCohesionId)?.context ?? null)
        : null,
    [activeCohesionId, cohesions],
  );
  const activeCohesionContextRange = useMemo(() => {
    if (!activeCohesionId || !activeCohesionContext) return null;
    if (!cohesionSpans.some((span) => span.id === activeCohesionId)) return null;
    return resolveCohesionContextRange(text, activeCohesionContext);
  }, [activeCohesionId, activeCohesionContext, cohesionSpans, text]);

  if (
    !sentenceSpans.length &&
    !wordSpans.length &&
    !cohesionSpans.length &&
    !segmentationSpans.length &&
    !focusSpans.length &&
    !activeCohesionContextRange &&
    !annotations.length
  ) {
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
  for (const span of cohesionSpans) {
    boundaries.add(span.start);
    boundaries.add(span.end);
  }
  for (const span of segmentationSpans) {
    boundaries.add(span.start);
    boundaries.add(span.end);
    for (const boundary of span.boundaries) boundaries.add(boundary);
  }
  for (const span of focusSpans) {
    boundaries.add(span.start);
    boundaries.add(span.end);
  }
  if (activeCohesionContextRange) {
    boundaries.add(activeCohesionContextRange.start);
    boundaries.add(activeCohesionContextRange.end);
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
        const coveringWords = wordSpans
          .filter((span) => span.start <= start && span.end >= end)
          .sort((a, b) => a.end - a.start - (b.end - b.start));
        const coveringCohesions = cohesionSpans.filter(
          (cohesion) => cohesion.start <= start && cohesion.end >= end,
        );
        const coveringSegmentations = segmentationSpans.filter(
          (segmentation) => segmentation.start <= start && segmentation.end >= end,
        );
        const coveringFocus = focusSpans.filter(
          (focus) => focus.start <= start && focus.end >= end,
        );
        const inActiveCohesionContext =
          activeCohesionContextRange !== null &&
          activeCohesionContextRange.start <= start &&
          activeCohesionContextRange.end >= end;
        const coveringSentences = sentenceSpans.filter(
          (sentence) => sentence.start <= start && sentence.end >= end,
        );
        const coveringAnnotations = annotations.filter(
          (annotation) => annotation.start <= start && annotation.end >= end,
        );

        let node: ReactNode = segment;
        for (const word of coveringWords) {
          node = (
            <mark
              key={`${word.lemma}-${word.start}-${word.end}`}
              className="word saved"
              data-word={word.lemma}
              title={`点击查词：${word.lemma}`}
              onClick={(event) => {
                if (window.getSelection()?.toString().trim()) return;
                event.stopPropagation();
                onWordClick?.(word.lemma, event);
              }}
            >
              {node}
            </mark>
          );
        }
        for (const cohesion of coveringCohesions) {
          node = (
            <mark
              key={`${cohesion.id}-${start}`}
              className={`cohesion-mark${cohesion.id === activeCohesionId ? ' active' : ''}`}
              data-cohesion-mark={cohesion.id}
              title="语篇衔接焦点：点击查看衔接解释并高亮原文语境"
              onClick={(event) => {
                if (window.getSelection()?.toString().trim()) return;
                event.stopPropagation();
                onCohesionClick?.(cohesion.id, event);
              }}
            >
              {node}
            </mark>
          );
        }
        for (const focus of coveringFocus) {
          node = (
            <mark
              key={`${focus.id}-${start}`}
              className="focus-mark"
              data-focus-mark={focus.id}
              data-focus-kind={focus.kind}
              title={focus.title}
            >
              {node}
            </mark>
          );
        }
        for (const sentence of coveringSentences) {
          node = (
            <mark
              key={`sentence-${sentence.id}-${start}`}
              className="sentence-mark"
              data-sentence-mark={sentence.id}
              title="句子笔记：点击查看或修改"
              onClick={(event) => {
                if (window.getSelection()?.toString().trim()) return;
                event.stopPropagation();
                onSentenceClick?.(sentence.id, event);
              }}
            >
              {node}
            </mark>
          );
        }
        for (const segmentation of coveringSegmentations) {
          node = (
            <mark
              key={`segmentation-${segmentation.id}-${start}`}
              className="segmentation-mark"
              data-segmentation-mark={segmentation.id}
            >
              {node}
            </mark>
          );
        }
        for (const annotation of coveringAnnotations) {
          const highlighted =
            annotation.id === activeAnnotationId || annotation.id === hoveredAnnotationId;
          node = (
            <mark
              key={`${annotation.id}-${start}`}
              className={`annotation-mark${highlighted ? ' highlight' : ''}`}
              data-annotation-mark={annotation.id}
              title="备注：点击查看右侧备注"
              onClick={(event) => {
                event.stopPropagation();
                onAnnotationClick?.(annotation.id);
              }}
            >
              {node}
            </mark>
          );
        }
        if (inActiveCohesionContext) {
          node = (
            <mark
              className="cohesion-context-mark"
              data-cohesion-context={activeCohesionId ?? undefined}
            >
              {node}
            </mark>
          );
        }
        const slashIds = Array.from(
          new Set(
            coveringSegmentations
              .filter(
                (segmentation) =>
                  revealedSegmentationIds[segmentation.id] &&
                  segmentation.boundaries.includes(start),
              )
              .map((segmentation) => segmentation.id),
          ),
        );
        const slashText = /^\s/.test(segment) ? ' /' : ' / ';
        const slashes = slashIds.map((id) => (
          <span
            key={`segmentation-slash-${id}-${start}`}
            className="segmentation-slash"
            aria-hidden="true"
          >
            {slashText}
          </span>
        ));
        const endingSegmentations = coveringSegmentations.filter(
          (segmentation) => segmentation.end === end,
        );
        const toggles = Array.from(
          new Map(endingSegmentations.map((segmentation) => [segmentation.id, segmentation])).values(),
        ).map((segmentation) => {
          const revealed = Boolean(revealedSegmentationIds[segmentation.id]);
          return (
            <button
              key={`segmentation-toggle-${segmentation.id}-${end}`}
              type="button"
              className="segmentation-toggle"
              aria-expanded={revealed}
              title={revealed ? '收起断句切分' : '用 / 显示断句切分位置'}
              onClick={(event) => {
                event.stopPropagation();
                onToggleSegmentation?.(segmentation.id);
              }}
            >
              {revealed ? '收起断句' : '显示断句'}
            </button>
          );
        });
        return (
          <Fragment key={`${start}-${end}`}>
            {slashes}
            {node}
            {toggles}
          </Fragment>
        );
      })}
    </>
  );
}

function ArticleImages({ images }: { images?: ContentImageDto[] }) {
  if (!images?.length) return null;
  return (
    <>
      {images.map((image, index) => (
        <figure className="reader-figure" key={`${image.src}-${index}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- 抓取到的文章图片（外链或本地存储），无固定尺寸 */}
          <img src={image.src} alt={image.alt ?? ''} loading="lazy" referrerPolicy="no-referrer" />
          {image.caption ? <figcaption>{image.caption}</figcaption> : null}
        </figure>
      ))}
    </>
  );
}

export function ReaderClient({
  data,
  dimensionTags,
  userName,
}: {
  data: ReaderDataDto;
  dimensionTags: DimensionTagGroup<ClientTag>[];
  userName: string;
}) {
  const router = useRouter();
  const { content, words, sentences, cohesions, segmentations, knowledge } = data;
  const [dimensionSaving, setDimensionSaving] = useState<string | null>(null);
  const [popup, setPopup] = useState<PopupState | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [wordPopover, setWordPopover] = useState<WordPopoverState | null>(null);
  const wordPopoverRef = useRef<HTMLDivElement>(null);
  const [wordPreview, setWordPreview] = useState<WordPreviewState | null>(null);
  const [sentenceExplanation, setSentenceExplanation] = useState<SentenceExplanationState | null>(null);
  const sentenceExplanationRequestRef = useRef(0);
  const [cohesionPopover, setCohesionPopover] = useState<CohesionPopoverState | null>(null);
  const cohesionPopoverRef = useRef<HTMLDivElement>(null);
  const cohesionDragRef = useRef<{ startX: number; startY: number; baseLeft: number; baseTop: number } | null>(null);
  const activeCohesion = cohesionPopover
    ? (cohesions.find((cohesion) => cohesion.id === cohesionPopover.cohesionId) ?? null)
    : null;
  const [segmentationPreview, setSegmentationPreview] =
    useState<SegmentationPreviewState | null>(null);
  const segmentationPreviewRequestRef = useRef(0);
  const [tenseAnalysis, setTenseAnalysis] = useState<TenseAnalysisState | null>(null);
  const tenseAnalysisRequestRef = useRef(0);
  const [chunkAnalysis, setChunkAnalysis] = useState<ChunkAnalysisState | null>(null);
  const chunkAnalysisRequestRef = useRef(0);
  const [chunkModal, setChunkModal] = useState<{ sentenceId: string; itemId: string } | null>(
    null,
  );
  const [revealedSegmentations, setRevealedSegmentations] = useState<Record<string, boolean>>({});
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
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
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null);
  const [annotationModal, setAnnotationModal] = useState<AnnotationModalState | null>(null);
  const [annotationText, setAnnotationText] = useState('');
  const [annotationError, setAnnotationError] = useState('');
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const [deletingAnnotationId, setDeletingAnnotationId] = useState<string | null>(null);
  const [sentenceModalId, setSentenceModalId] = useState<string | null>(null);
  const [tenseModal, setTenseModal] = useState<{ sentenceId: string; itemId: string } | null>(null);
  const [childModal, setChildModal] = useState<ChildNoteModalState | null>(null);
  const [childModalContext, setChildModalContext] = useState<string | null>(null);
  const [notePicker, setNotePicker] = useState<NoteTagTarget>(null);
  const railRef = useRef<HTMLElement>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const [layoutTick, setLayoutTick] = useState(0);

  const annotations = useMemo(() => data.annotations ?? [], [data.annotations]);
  const paragraphs = useMemo(() => splitParagraphs(content.body), [content.body]);
  const imagesByParagraph = useMemo(() => {
    const map = new Map<number, ContentImageDto[]>();
    const max = paragraphs.length;
    for (const image of content.images ?? []) {
      const position = Math.max(0, Math.min(max, image.afterParagraph));
      const list = map.get(position) ?? [];
      list.push(image);
      map.set(position, list);
    }
    return map;
  }, [content.images, paragraphs.length]);
  const focusHighlights = useMemo<FocusHighlightInput[]>(() => {
    const list: FocusHighlightInput[] = [];
    for (const sentence of sentences) {
      const sentenceFocus =
        (sentence.focusText ?? '').trim() || (sentence.focus ?? '').trim();
      if (sentenceFocus) {
        list.push({
          id: `sentence-${sentence.id}`,
          sentenceId: sentence.id,
          text: sentenceFocus,
          kind: 'sentence',
          title: `句子理解焦点：${sentenceFocus}`,
        });
      }
      for (const item of sentence.tenseAnalyses) {
        const textValue = (item.focusText ?? '').trim();
        if (!textValue) continue;
        list.push({
          id: `tense-${item.id}`,
          sentenceId: sentence.id,
          text: textValue,
          kind: 'tense',
          title: `时态焦点：${item.focus || textValue}`,
        });
      }
      for (const item of sentence.chunkAnalyses) {
        const textValue = (item.focusText ?? '').trim() || (item.focus ?? '').trim();
        if (!textValue) continue;
        list.push({
          id: `chunk-${item.id}`,
          sentenceId: sentence.id,
          text: textValue,
          kind: 'chunk',
          title: `语块焦点：${item.focus || textValue}`,
        });
      }
    }
    return list;
  }, [sentences]);
  const activeSentence = sentenceModalId
    ? (sentences.find((sentence) => sentence.id === sentenceModalId) ?? null)
    : null;
  const tenseModalSentence = tenseModal
    ? (sentences.find((sentence) => sentence.id === tenseModal.sentenceId) ?? null)
    : null;
  const tenseModalItems = tenseModalSentence?.tenseAnalyses ?? [];
  const tenseModalItem = tenseModal
    ? (tenseModalItems.find((item) => item.id === tenseModal.itemId) ??
      tenseModalItems[0] ??
      null)
    : null;
  const chunkModalSentence = chunkModal
    ? (sentences.find((sentence) => sentence.id === chunkModal.sentenceId) ?? null)
    : null;
  const chunkModalItems = chunkModalSentence?.chunkAnalyses ?? [];
  const chunkModalItem = chunkModal
    ? (chunkModalItems.find((item) => item.id === chunkModal.itemId) ??
      chunkModalItems[0] ??
      null)
    : null;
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
  }, [showAnnotations, annotations, layoutTick, openTranslations, paragraphs]);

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

  useEffect(() => {
    if (!wordPopover) return;
    function handleMouseDown(event: MouseEvent) {
      if (wordPopoverRef.current && !wordPopoverRef.current.contains(event.target as Node)) {
        setWordPopover(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setWordPopover(null);
    }
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [wordPopover]);

  useEffect(() => {
    if (!cohesionPopover) return;
    function handleMouseDown(event: MouseEvent) {
      const target = event.target as Element | null;
      if (!target) return;
      if (cohesionPopoverRef.current?.contains(target)) return;
      if (target.closest('.cohesion-mark')) return;
      setCohesionPopover(null);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setCohesionPopover(null);
    }
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [cohesionPopover]);

  const handleWordClick = useCallback(
    (lemma: string, event: ReactMouseEvent<HTMLElement>) => {
      const word = words.find((item) => item.lemma.toLowerCase() === lemma.toLowerCase());
      if (!word) return;
      setPopup(null);
      setCohesionPopover(null);
      const rect = event.currentTarget.getBoundingClientRect();
      const width = 320;
      const margin = 12;
      const left = Math.max(
        margin,
        Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - margin),
      );
      if (rect.bottom + margin + 240 <= window.innerHeight) {
        setWordPopover({ word, left, top: rect.bottom + 10 });
      } else {
        setWordPopover({ word, left, bottom: window.innerHeight - rect.top + 10 });
      }
    },
    [words],
  );

  const handleCohesionClick = useCallback(
    (cohesionId: string) => {
      const sentence = sentences.find((item) =>
        item.cohesions.some((cohesion) => cohesion.id === cohesionId),
      );
      const cohesion = sentence?.cohesions.find((item) => item.id === cohesionId);
      if (!sentence || !cohesion) return;
      setWordPopover(null);
      setPopup(null);
      setCohesionPopover(null);
      setChildModal({
        kind: 'cohesion',
        mode: 'edit',
        id: cohesion.id,
        contentId: sentence.contentId ?? content.id,
        sentenceId: cohesion.sentenceId,
        sentenceText: sentence.text,
        initialText: cohesion.text,
        initialDescription: cohesion.description,
        initialExample: cohesion.example ?? sentence.context ?? sentence.text,
        tags: cohesion.tags,
        tagSource: cohesion.tagSource,
      });
      setChildModalContext(sentence.context ?? null);
    },
    [content.id, sentences],
  );

  const handleSentenceClick = useCallback(
    (sentenceId: string) => {
      const sentence = sentences.find((item) => item.id === sentenceId);
      if (!sentence) return;
      setPopup(null);
      setWordPopover(null);
      setCohesionPopover(null);
      // 已保存时态分析的句子：点击后打开对应的时态分析弹窗。
      if (sentence.tenseAnalyses.length > 0) {
        setSentenceModalId(null);
        setChunkModal(null);
        setTenseModal({ sentenceId: sentence.id, itemId: sentence.tenseAnalyses[0]!.id });
        return;
      }
      // 已保存语块的句子：点击后打开对应的语块弹窗。
      if (sentence.chunkAnalyses.length > 0) {
        setSentenceModalId(null);
        setTenseModal(null);
        setChunkModal({ sentenceId: sentence.id, itemId: sentence.chunkAnalyses[0]!.id });
        return;
      }
      setTenseModal(null);
      setChunkModal(null);
      setSentenceModalId(sentenceId);
    },
    [sentences],
  );

  function handleCohesionPopoverDragStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target as Element | null;
    if (target?.closest('button')) return;
    const popover = cohesionPopoverRef.current;
    if (!popover) return;
    event.preventDefault();
    const rect = popover.getBoundingClientRect();
    cohesionDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      baseLeft: rect.left,
      baseTop: rect.top,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleCohesionPopoverDragMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = cohesionDragRef.current;
    const popover = cohesionPopoverRef.current;
    if (!drag || !popover) return;
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - popover.offsetWidth - margin);
    const maxTop = Math.max(margin, window.innerHeight - popover.offsetHeight - margin);
    const left = Math.min(
      Math.max(margin, drag.baseLeft + (event.clientX - drag.startX)),
      maxLeft,
    );
    const top = Math.min(
      Math.max(margin, drag.baseTop + (event.clientY - drag.startY)),
      maxTop,
    );
    setCohesionPopover((current) =>
      current ? { ...current, left, top, bottom: undefined } : current,
    );
  }

  function handleCohesionPopoverDragEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (!cohesionDragRef.current) return;
    cohesionDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  useEffect(() => {
    if (!activeAnnotationId) return;
    function handleMouseDown(event: MouseEvent) {
      const target = event.target as Element | null;
      if (!target) return;
      if (target.closest('.annotation-card') || target.closest('.annotation-mark')) return;
      setActiveAnnotationId(null);
    }
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [activeAnnotationId]);

  function clearSelection() {
    setPopup(null);
    window.getSelection()?.removeAllRanges();
  }

  const handleAnnotationMarkClick = useCallback((id: string) => {
    setActiveAnnotationId(id);
    cardRefs.current.get(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

  const toggleSegmentation = useCallback((id: string) => {
    setRevealedSegmentations((current) => ({ ...current, [id]: !current[id] }));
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
    setCohesionPopover(null);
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
    let sentenceText = text;
    if (anchor) {
      const rawParagraph = paragraphs[anchor.paragraphIndex];
      if (rawParagraph !== undefined) {
        const found = findContainingSentence(
          rawParagraph,
          anchor.startOffset,
          anchor.endOffset,
        ).text;
        if (found) sentenceText = found;
      }
    }
    sentenceText = sentenceText.replace(/\s+/g, ' ').trim() || text;
    const x = Math.max(12, Math.min(window.innerWidth - 372, e.clientX));
    const y = Math.max(12, Math.min(window.innerHeight - 330, e.clientY + 8));
    setPopup({ x, y, text, context, sentenceText, anchor });
  }

  function applyAnnotationsVisible(next: boolean) {
    if (!next) setHoveredAnnotationId(null);
    setAnnotationsVisible(next);
  }

  function openAnnotationCreate() {
    if (!popup) return;
    if (!popup.anchor) {
      toast('备注暂只支持同一段落内的选区', 'warn');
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

  function openChildCreate(kind: SentenceChildKind) {
    if (!popup) return;
    setChildModal({
      kind,
      mode: 'create',
      contentId: content.id,
      sentenceText: popup.sentenceText || popup.text,
      initialText: popup.text,
      initialDescription: '',
      initialExample: popup.sentenceText || popup.context || popup.text,
    });
    setChildModalContext(popup.context);
    clearSelection();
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
    sentenceId: string,
    input: {
      text: string;
      translation: string | null;
      explanation: string | null;
      focus: string;
      focusText: string | null;
    },
  ) {
    await clientFetch(`/api/sentences/${sentenceId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    toast('已保存句子');
    router.refresh();
  }

  async function deleteSentenceNote(sentenceId: string) {
    await clientFetch(`/api/sentences/${sentenceId}`, { method: 'DELETE' });
    setSentenceModalId(null);
    toast('已删除句子及它的语篇衔接、断句、时态分析和语块');
    router.refresh();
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
    router.refresh();
  }

  async function deleteTenseNote(id: string) {
    await clientFetch(`/api/tense-analyses/${id}`, { method: 'DELETE' });
    setTenseModal(null);
    toast('已删除时态分析');
    router.refresh();
  }

  async function saveNoteTags(ids: string[]) {
    if (!notePicker) return;
    await clientFetch(`/api/materials/${notePicker.kind}/${notePicker.id}/tags`, {
      method: 'PATCH',
      body: JSON.stringify({ tagIds: ids }),
    });
    toast('已保存标签');
    router.refresh();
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
      setAnnotationError('请填写备注内容');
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
        toast('已添加备注（不参与复习）');
        router.refresh();
      } else {
        const updated = await clientFetch<ReaderAnnotationDto>(
          `/api/annotations/${annotationModal.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ comment }),
          },
        );
        toast('已保存备注修改');
        setActiveAnnotationId(updated.id);
        router.refresh();
      }
      setAnnotationModal(null);
      setAnnotationText('');
    } catch (err) {
      setAnnotationError(err instanceof Error ? err.message : '保存备注失败');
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
      setHoveredAnnotationId((current) => (current === id ? null : current));
      setAnnotationModal((current) =>
        current?.mode === 'edit' && current.id === id ? null : current,
      );
      toast('已删除备注');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除备注失败', 'warn');
    } finally {
      setDeletingAnnotationId(null);
    }
  }

  async function openWordPreview() {
    if (!popup) return;
    const word = popup.text;
    const context = popup.context;
    clearSelection();
    setWordPreview({
      word,
      context,
      loading: true,
      saving: false,
      error: '',
      existing: null,
      lookup: null,
    });
    try {
      const data = await clientFetch<WordPreviewDto>('/api/words/preview', {
        method: 'POST',
        body: JSON.stringify({ contentId: content.id, word, context }),
      });
      setWordPreview({
        word: data.word,
        context: data.context,
        loading: false,
        saving: false,
        error: '',
        existing: data.existing,
        lookup: data.lookup,
      });
    } catch (err) {
      setWordPreview((current) =>
        current
          ? {
              ...current,
              loading: false,
              error: err instanceof Error ? err.message : '查词失败',
            }
          : current,
      );
    }
  }

  async function requestSentenceExplanation(sentence: string, context: string, focus: string) {
    const requestId = ++sentenceExplanationRequestRef.current;
    try {
      const result = await clientFetch<SentenceExplanationDto>('/api/sentences/explain', {
        method: 'POST',
        body: JSON.stringify({ contentId: content.id, sentence, context, focus }),
      });
      if (requestId !== sentenceExplanationRequestRef.current) return;
      setSentenceExplanation({
        sentence: result.sentence || sentence,
        context,
        focus: result.focus || focus,
        focusText: result.focusText ?? '',
        loading: false,
        error: '',
        translation: result.translation,
        explanation: result.explanation,
      });
    } catch (err) {
      if (requestId !== sentenceExplanationRequestRef.current) return;
      setSentenceExplanation((current) =>
        current
          ? {
              ...current,
              loading: false,
              error: err instanceof Error ? err.message : '句子理解失败',
            }
          : current,
      );
    }
  }

  function openSentenceExplanation() {
    if (!popup) return;
    const sentence = (popup.sentenceText || popup.text).replace(/\s+/g, ' ').trim();
    const context = popup.context?.trim() || sentence;
    const focus = popup.text;
    clearSelection();
    setSentenceExplanation({
      sentence,
      context,
      focus,
      focusText: '',
      loading: true,
      error: '',
      translation: '',
      explanation: '',
    });
    void requestSentenceExplanation(sentence, context, focus);
  }

  function analyzeSentenceExplanation(focus: string) {
    if (!sentenceExplanation || sentenceExplanation.loading) return;
    const { sentence, context } = sentenceExplanation;
    setSentenceExplanation({
      ...sentenceExplanation,
      focus,
      focusText: '',
      loading: true,
      error: '',
      translation: '',
      explanation: '',
    });
    void requestSentenceExplanation(sentence, context, focus);
  }

  function retrySentenceExplanation() {
    if (!sentenceExplanation || sentenceExplanation.loading) return;
    const { sentence, context, focus } = sentenceExplanation;
    setSentenceExplanation({
      ...sentenceExplanation,
      focusText: '',
      loading: true,
      error: '',
      translation: '',
      explanation: '',
    });
    void requestSentenceExplanation(sentence, context, focus);
  }

  function closeSentenceExplanation() {
    sentenceExplanationRequestRef.current += 1;
    setSentenceExplanation(null);
  }

  async function saveSentenceExplanationToNotebook(draft: SentenceUnderstandingDraft) {
    if (!sentenceExplanation) return;
    const { sentence, context } = sentenceExplanation;
    try {
      const result = await clientFetch<{ id: string; existed: boolean }>('/api/sentences', {
        method: 'POST',
        body: JSON.stringify({
          contentId: content.id,
          text: sentence,
          context,
          focus: draft.focus,
          focusText: draft.focusText,
          translation: draft.translation,
          explanation: draft.explanation,
        }),
      });
      toast(result.existed ? '已更新笔记中的句子' : '已加入笔记');
      router.refresh();
    } catch (err) {
      throw err instanceof Error ? err : new Error('加入笔记失败');
    }
  }

  async function requestTenseAnalysis(sentence: string, context: string, focus: string) {
    const requestId = ++tenseAnalysisRequestRef.current;
    try {
      const result = await clientFetch<SentenceTenseAnalysisDto>('/api/sentences/tense', {
        method: 'POST',
        body: JSON.stringify({ contentId: content.id, sentence, context, focus }),
      });
      if (requestId !== tenseAnalysisRequestRef.current) return;
      setTenseAnalysis({
        sentence: result.sentence || sentence,
        context,
        focus: result.focus || focus,
        focusText: result.focusText ?? '',
        loading: false,
        error: '',
        analysis: result.analysis,
      });
    } catch (err) {
      if (requestId !== tenseAnalysisRequestRef.current) return;
      setTenseAnalysis((current) =>
        current
          ? {
              ...current,
              loading: false,
              error: err instanceof Error ? err.message : '时态分析失败',
            }
          : current,
      );
    }
  }

  function openTenseAnalysis() {
    if (!popup) return;
    const sentence = (popup.sentenceText || popup.text).replace(/\s+/g, ' ').trim();
    const context = popup.context?.trim() || sentence;
    clearSelection();
    setTenseAnalysis({
      sentence,
      context,
      focus: '',
      focusText: '',
      loading: false,
      error: '',
      analysis: '',
    });
  }

  function analyzeTense(focus: string) {
    if (!tenseAnalysis || tenseAnalysis.loading) return;
    const { sentence, context } = tenseAnalysis;
    setTenseAnalysis({
      ...tenseAnalysis,
      focus,
      focusText: '',
      loading: true,
      error: '',
      analysis: '',
    });
    void requestTenseAnalysis(sentence, context, focus);
  }

  function closeTenseAnalysis() {
    tenseAnalysisRequestRef.current += 1;
    setTenseAnalysis(null);
  }

  async function saveTenseAnalysisToNotebook(draft: TenseAnalysisDraft) {
    if (!tenseAnalysis) return;
    const { sentence, context, focus } = tenseAnalysis;
    try {
      const result = await clientFetch<{ id: string; existed: boolean }>('/api/tense-analyses', {
        method: 'POST',
        body: JSON.stringify({
          contentId: content.id,
          text: sentence,
          context,
          focus,
          focusText: draft.focusText,
          analysis: draft.analysis,
        }),
      });
      toast(result.existed ? '已更新该句的时态分析' : '已加入笔记「时态分析」');
      router.refresh();
    } catch (err) {
      throw err instanceof Error ? err : new Error('加入笔记失败');
    }
  }

  async function requestChunkAnalysis(sentence: string, context: string, focus: string) {
    const requestId = ++chunkAnalysisRequestRef.current;
    try {
      const result = await clientFetch<SentenceChunkAnalysisDto>('/api/sentences/chunk', {
        method: 'POST',
        body: JSON.stringify({ contentId: content.id, sentence, context, focus }),
      });
      if (requestId !== chunkAnalysisRequestRef.current) return;
      setChunkAnalysis({
        sentence: result.sentence || sentence,
        context,
        focus: result.focus || focus,
        focusText: result.focusText ?? '',
        category: result.category ?? null,
        loading: false,
        error: '',
        analysis: result.analysis,
      });
    } catch (err) {
      if (requestId !== chunkAnalysisRequestRef.current) return;
      setChunkAnalysis((current) =>
        current
          ? {
              ...current,
              loading: false,
              error: err instanceof Error ? err.message : '语块分析失败',
            }
          : current,
      );
    }
  }

  function openChunkAnalysis() {
    if (!popup) return;
    const sentence = (popup.sentenceText || popup.text).replace(/\s+/g, ' ').trim();
    const context = popup.context?.trim() || sentence;
    const focus = popup.text;
    clearSelection();
    setChunkAnalysis({
      sentence,
      context,
      focus,
      focusText: '',
      category: null,
      loading: true,
      error: '',
      analysis: '',
    });
    void requestChunkAnalysis(sentence, context, focus);
  }

  function analyzeChunk(focus: string) {
    if (!chunkAnalysis || chunkAnalysis.loading) return;
    const { sentence, context } = chunkAnalysis;
    setChunkAnalysis({
      ...chunkAnalysis,
      focus,
      focusText: '',
      category: null,
      loading: true,
      error: '',
      analysis: '',
    });
    void requestChunkAnalysis(sentence, context, focus);
  }

  function closeChunkAnalysis() {
    chunkAnalysisRequestRef.current += 1;
    setChunkAnalysis(null);
  }

  async function saveChunkToNotebook(draft: ChunkAnalysisDraft) {
    if (!chunkAnalysis) return;
    const { sentence, context, focus, category } = chunkAnalysis;
    try {
      const result = await clientFetch<{ id: string; existed: boolean }>('/api/chunk-analyses', {
        method: 'POST',
        body: JSON.stringify({
          contentId: content.id,
          text: sentence,
          context,
          focus,
          focusText: draft.focusText,
          category: draft.category ?? category,
          analysis: draft.analysis,
        }),
      });
      toast(result.existed ? '已更新该句的语块' : '已加入笔记「语块」');
      router.refresh();
    } catch (err) {
      throw err instanceof Error ? err : new Error('加入笔记失败');
    }
  }

  async function saveChunkNote(
    id: string,
    input: { focus: string; analysis: string },
  ) {
    await clientFetch(`/api/chunk-analyses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    toast('已保存语块');
    router.refresh();
  }

  async function deleteChunkNote(id: string) {
    await clientFetch(`/api/chunk-analyses/${id}`, { method: 'DELETE' });
    setChunkModal(null);
    toast('已删除语块');
    router.refresh();
  }

  async function refreshExistingWord() {
    if (!wordPreview?.existing || wordPreview.saving) return;
    const wordId = wordPreview.existing.id;
    setWordPreview({ ...wordPreview, saving: true, error: '' });
    try {
      const updated = await clientFetch<NonNullable<WordPreviewDto['existing']>>(
        `/api/words/${wordId}/refresh`,
        { method: 'POST' },
      );
      setWordPreview((current) =>
        current && current.existing
          ? { ...current, saving: false, existing: updated, error: '' }
          : current,
      );
      toast('已用 AI 更新词条释义');
      router.refresh();
    } catch (err) {
      setWordPreview((current) =>
        current
          ? {
              ...current,
              saving: false,
              error: err instanceof Error ? err.message : '重新查词失败',
            }
          : current,
      );
    }
  }

  async function addWordFromPreview() {
    if (!wordPreview || wordPreview.existing || wordPreview.loading || wordPreview.saving) return;
    setWordPreview((current) =>
      current ? { ...current, saving: true, error: '' } : current,
    );
    try {
      const result = await clientFetch<{ id: string; existed: boolean }>('/api/words', {
        method: 'POST',
        body: JSON.stringify({
          contentId: content.id,
          word: wordPreview.word,
          context: wordPreview.context,
        }),
      });
      toast(
        result.existed
          ? '词条已存在，遇见次数 +1'
          : `已加入笔记「${wordPreview.word}」，AI 已推荐标签`,
      );
      setWordPreview(null);
      router.refresh();
    } catch (err) {
      setWordPreview((current) =>
        current
          ? {
              ...current,
              saving: false,
              error: err instanceof Error ? err.message : '加入笔记失败',
            }
          : current,
      );
    }
  }

  async function requestSegmentationPreview(text: string, context: string) {
    const requestId = ++segmentationPreviewRequestRef.current;
    try {
      const result = await clientFetch<{ sentence: string; parts: string[] }>(
        '/api/segmentations/preview',
        {
          method: 'POST',
          body: JSON.stringify({ contentId: content.id, text, context }),
        },
      );
      if (requestId !== segmentationPreviewRequestRef.current) return;
      setSegmentationPreview((current) =>
        current
          ? {
              ...current,
              loading: false,
              error: '',
              parts: result.parts,
            }
          : current,
      );
    } catch (err) {
      if (requestId !== segmentationPreviewRequestRef.current) return;
      setSegmentationPreview((current) =>
        current
          ? {
              ...current,
              loading: false,
              error: err instanceof Error ? err.message : '断句分析失败',
            }
          : current,
      );
    }
  }

  function openSegmentationPreview() {
    if (!popup) return;
    const text = popup.text;
    const context = popup.context;
    const sentenceText = popup.sentenceText;
    clearSelection();
    setSegmentationPreview({
      text,
      context,
      sentenceText,
      loading: true,
      error: '',
      parts: [],
    });
    void requestSegmentationPreview(text, context);
  }

  function retrySegmentationPreview() {
    if (!segmentationPreview || segmentationPreview.loading) return;
    const { text, context } = segmentationPreview;
    setSegmentationPreview({
      ...segmentationPreview,
      loading: true,
      error: '',
      parts: [],
    });
    void requestSegmentationPreview(text, context);
  }

  function closeSegmentationPreview() {
    segmentationPreviewRequestRef.current += 1;
    setSegmentationPreview(null);
  }

  async function addSegmentationToNotebook() {
    if (!segmentationPreview) return;
    const { text, context, sentenceText } = segmentationPreview;
    try {
      const result = await clientFetch<{ id: string; existed: boolean }>('/api/segmentations', {
        method: 'POST',
        body: JSON.stringify({
          contentId: content.id,
          text,
          context,
          sentenceText,
        }),
      });
      toast(
        result.existed
          ? '这句已经做过断句分析，可在对应句子笔记中查看'
          : '已加入笔记',
      );
      router.refresh();
    } catch (err) {
      throw err instanceof Error ? err : new Error('加入笔记失败');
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

  async function changeDimension(rootKey: string, dimensionName: string, nextTagIds: string[]) {
    const currentIds = content.dimensions.find((dimension) => dimension.rootKey === rootKey)?.tagIds ?? [];
    if (
      currentIds.length === nextTagIds.length &&
      [...currentIds].sort().every((id, index) => id === [...nextTagIds].sort()[index])
    ) {
      return;
    }
    if (dimensionSaving) return;
    setDimensionSaving(rootKey);
    try {
      await clientFetch(`/api/contents/${content.id}/dimensions`, {
        method: 'PATCH',
        body: JSON.stringify({ rootKey, tagIds: nextTagIds }),
      });
      toast(nextTagIds.length ? `已更新${dimensionName}` : `已清除${dimensionName}`);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : `更新${dimensionName}失败`, 'warn');
    } finally {
      setDimensionSaving(null);
    }
  }

  return (
    <div className="reader-layout">
      <section className="reader-main">
        <div className="reader-top">
        <div className="reader-toolbar">
          <Link className="btn btn-ghost btn-sm" href="/library">
            <ArrowLeft size={14} /> 内容库
          </Link>
          <div className="tt">{content.title}</div>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            aria-pressed={annotationsVisible}
            title={annotationsVisible ? '隐藏文章右侧所有备注' : '显示文章右侧所有备注'}
            onClick={() => applyAnnotationsVisible(!annotationsVisible)}
          >
            {annotationsVisible ? <EyeOff size={14} /> : <Eye size={14} />}
            {annotationsVisible ? '隐藏备注' : '显示备注'}
            {annotations.length ? <span className="badge badge-outline">{annotations.length}</span> : null}
          </button>
        </div>
        </div>
        <div className={`reader-workspace${showAnnotations ? ' has-annotations' : ''}`}>
        <article className="reader-paper">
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
            <ArticleImages images={imagesByParagraph.get(0)} />
            {paragraphs.map((p, i) => {
              const translation = content.paragraphTranslations?.[i]?.trim() || null;
              const translationOpen = Boolean(openTranslations[i]);
              return (
                <Fragment key={i}>
                  <div className="reader-paragraph">
                    <p data-paragraph-index={i}>
                      <ParagraphText
                        text={p}
                        sentences={sentences}
                        words={words}
                        cohesions={cohesions}
                        focusHighlights={focusHighlights}
                        segmentations={segmentations}
                        annotations={showAnnotations ? annotationsByParagraph.get(i) ?? [] : []}
                        activeCohesionId={activeCohesion?.id ?? null}
                        activeAnnotationId={activeAnnotationId}
                        hoveredAnnotationId={hoveredAnnotationId}
                        revealedSegmentationIds={revealedSegmentations}
                        onCohesionClick={handleCohesionClick}
                        onSentenceClick={handleSentenceClick}
                        onAnnotationClick={handleAnnotationMarkClick}
                        onWordClick={handleWordClick}
                        onToggleSegmentation={toggleSegmentation}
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
                        本段暂无 AI 译文
                      </div>
                    ) : null}
                  </div>
                  <ArticleImages images={imagesByParagraph.get(i + 1)} />
                </Fragment>
              );
            })}
          </div>
        </article>
        {showAnnotations ? (
          <aside
            ref={railRef}
            className="annotation-rail"
            aria-label="文章备注"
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
                  onMouseEnter={() => setHoveredAnnotationId(annotation.id)}
                  onMouseLeave={() =>
                    setHoveredAnnotationId((current) =>
                      current === annotation.id ? null : current,
                    )
                  }
                >
                  <div className="annotation-card-head">
                    <span className="annotation-card-avatar" aria-hidden="true">
                      {annotationAuthorInitial(userName)}
                    </span>
                    <div className="annotation-card-head-main">
                      <div className="annotation-card-meta">
                        <span className="annotation-card-author">{userName}</span>
                        <div className="annotation-card-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="编辑备注"
                            aria-label="编辑备注"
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
                            title="删除备注"
                            aria-label="删除备注"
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
                      <div className="annotation-card-quote">“{annotation.quote}”</div>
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
                  <CategoryMultiSelect
                    id={`reader-dimension-${dimension.key}`}
                    tags={dimension.tags}
                    value={current?.tagIds ?? []}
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
        </section>

        <section className="card card-pad">
          <div className="card-title mb-8">阅读信息</div>
          <div className="reader-meta-line"><span>字数</span><b>{content.wordCount} 词</b></div>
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
          <div className="reader-side-legend" role="note" aria-label="正文高亮图例">
            <div className="reader-legend-title">高亮图例</div>
            <div className="reader-side-legend-items">
              <span className="reader-legend-item">
                <span className="legend-swatch legend-swatch-word" aria-hidden="true" />
                词条
              </span>
              <span className="reader-legend-item">
                <span className="legend-swatch legend-swatch-sentence" aria-hidden="true" />
                句子标注
              </span>
              <span className="reader-legend-item">
                <span className="legend-swatch legend-swatch-annotation" aria-hidden="true" />
                备注（悬停或选中时）
              </span>
            </div>
          </div>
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
            <div className="small muted">暂无</div>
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
                  <div>
                    <div className="small" style={{ lineHeight: 1.6 }}>“{s.text}”</div>
                    <div className="xsmall muted" style={{ marginTop: 2 }}>
                      语篇衔接 {s.cohesions.length} · 断句 {s.segmentations.length} · 时态{' '}
                      {s.tenseAnalyses.length} · 语块 {s.chunkAnalyses.length}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="small muted">暂无</div>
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
            <div className="small muted">暂无</div>
          )}
        </section>
      </aside>

      {wordPreview ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="word-preview-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !wordPreview.saving) setWordPreview(null);
          }}
        >
          <div className="modal medium" style={{ maxWidth: 580 }}>
            <div className="modal-head">
              <div>
                <h3 id="word-preview-title">
                  {wordPreview.existing ? '词条详情' : '查词结果'}
                </h3>
              </div>
              <button
                type="button"
                className="icon-btn"
                disabled={wordPreview.saving}
                onClick={() => setWordPreview(null)}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              {wordPreview.loading ? (
                <div className="word-preview-loading">
                  <span className="spinner" /> 正在查词…
                </div>
              ) : null}
              {wordPreview.error ? (
                <div className="field-error" role="alert">
                  {wordPreview.error}
                </div>
              ) : null}
              {!wordPreview.loading && wordPreview.existing ? (
                (() => {
                  const w = wordPreview.existing;
                  const statusMeta = WORD_STATUS_META[w.status] ?? WORD_STATUS_META.learning!;
                  return (
                    <div>
                      <div className="word-preview-head">
                        <div>
                          <div className="word-modal-word">{w.lemma}</div>
                          <div className="word-modal-phon">
                            {w.phonetic || '暂无音标'}
                            {w.pos ? ` · ${w.pos}` : ''}
                          </div>
                        </div>
                        <span className={`badge ${statusMeta.cls}`}>{statusMeta.label}</span>
                      </div>
                      <div className="modal-section">
                        <div className="modal-section-title">词义</div>
                        <div className="modal-def">
                          {w.userDefinition || w.definition || '暂无释义'}
                        </div>
                        {w.userDefinition && w.definition ? (
                          <div className="word-popover-sub">AI 释义：{w.definition}</div>
                        ) : null}
                        {w.note ? <div className="word-preview-note">{w.note}</div> : null}
                        {w.level ? (
                          <div className="word-popover-meta">词汇等级：{w.level}</div>
                        ) : null}
                      </div>
                      {w.confusables ? (
                        <div className="modal-section">
                          <div className="modal-section-title">易混形近词</div>
                          <div className="word-preview-text">{w.confusables}</div>
                        </div>
                      ) : null}
                      <div className="small muted">
                        遇见 {w.encounterCount} 次 · 已在词条本中
                      </div>
                    </div>
                  );
                })()
              ) : null}
              {!wordPreview.loading && wordPreview.lookup ? (
                (() => {
                  const lookup = wordPreview.lookup;
                  return (
                    <div>
                      <div className="word-preview-head">
                        <div>
                          <div className="word-modal-word">{lookup.word}</div>
                          <div className="word-modal-phon">
                            {lookup.phonetic || '暂无音标'}
                            {lookup.pos ? ` · ${lookup.pos}` : ''}
                          </div>
                        </div>
                        <span
                          className={`badge ${lookup.source === 'ai' ? 'badge-ai' : 'badge-outline'}`}
                        >
                          {lookup.source === 'ai' ? 'AI 查词' : '本地回退'}
                        </span>
                      </div>
                      <div className="modal-section">
                        <div className="modal-section-title">词义</div>
                        <div className="modal-def">{lookup.definition}</div>
                        {lookup.sense ? (
                          <div className="word-preview-text">{lookup.sense}</div>
                        ) : null}
                        {lookup.level ? (
                          <div className="word-popover-meta">词汇等级：{lookup.level}</div>
                        ) : null}
                      </div>
                      {lookup.example ? (
                        <div className="modal-section">
                          <div className="modal-section-title">例句</div>
                          <div className="word-preview-text">{lookup.example}</div>
                        </div>
                      ) : null}
                      {lookup.collocations ? (
                        <div className="modal-section">
                          <div className="modal-section-title">常见搭配</div>
                          <div className="word-preview-text">{lookup.collocations}</div>
                        </div>
                      ) : null}
                      {lookup.confusables ? (
                        <div className="modal-section">
                          <div className="modal-section-title">易混形近词</div>
                          <div className="word-preview-text">{lookup.confusables}</div>
                        </div>
                      ) : null}
                    </div>
                  );
                })()
              ) : null}
              <div className="modal-foot" style={{ padding: '16px 0 0' }}>
                <span style={{ marginRight: 'auto' }} />
                {wordPreview.existing ? (
                  <button
                    type="button"
                    className="btn btn-soft"
                    disabled={wordPreview.saving}
                    onClick={() => void refreshExistingWord()}
                  >
                    {wordPreview.saving ? '查询中…' : '重新 AI 查词'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={wordPreview.saving}
                  onClick={() => setWordPreview(null)}
                >
                  {wordPreview.existing ? '关闭' : '取消'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={
                    Boolean(wordPreview.existing) ||
                    wordPreview.loading ||
                    wordPreview.saving ||
                    Boolean(wordPreview.error) ||
                    !wordPreview.lookup
                  }
                  onClick={() => void addWordFromPreview()}
                >
                  {wordPreview.existing
                    ? '已在笔记'
                    : wordPreview.saving
                      ? '加入中…'
                      : '加入笔记'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {wordPopover ? (
        (() => {
          const w = wordPopover.word;
          const statusMeta = WORD_STATUS_META[w.status] ?? WORD_STATUS_META.learning!;
          return (
            <div
              ref={wordPopoverRef}
              className="word-popover"
              role="dialog"
              aria-label={`词条：${w.lemma}`}
              style={{
                left: wordPopover.left,
                ...(wordPopover.top !== undefined
                  ? { top: wordPopover.top }
                  : { bottom: wordPopover.bottom }),
              }}
            >
              <div className="word-popover-head">
                <div className="word-popover-heading">
                  <span className="word-popover-word">{w.lemma}</span>
                  <span className={`badge ${statusMeta.cls}`}>{statusMeta.label}</span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setWordPopover(null)}
                  aria-label="关闭"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="word-popover-phon">
                {w.phonetic || '暂无音标'}
                {w.pos ? ` · ${w.pos}` : ''}
              </div>
              <div className="word-popover-body">
                <div className="word-popover-label">词义</div>
                <div className="word-popover-def">
                  {w.userDefinition || w.definition || '暂无释义（待 AI 释义）'}
                </div>
                {w.userDefinition && w.definition ? (
                  <div className="word-popover-sub">AI 释义：{w.definition}</div>
                ) : null}
                {w.note ? (
                  <>
                    <div className="word-popover-label word-popover-label-gap">笔记</div>
                    <div className="word-popover-note">{w.note}</div>
                  </>
                ) : null}
                {w.confusables ? (
                  <>
                    <div className="word-popover-label word-popover-label-gap">易混形近词</div>
                    <div className="word-popover-note">{w.confusables}</div>
                  </>
                ) : null}
                {w.level ? <div className="word-popover-meta">词汇等级：{w.level}</div> : null}
              </div>
            </div>
          );
        })()
      ) : null}

      {activeCohesion && cohesionPopover ? (
        <div
          ref={cohesionPopoverRef}
          className="word-popover cohesion-popover"
          role="dialog"
          aria-label={`语篇衔接：${activeCohesion.text}`}
          style={{
            left: cohesionPopover.left,
            ...(cohesionPopover.top !== undefined
              ? { top: cohesionPopover.top }
              : { bottom: cohesionPopover.bottom }),
          }}
        >
          <div
            className="word-popover-head cohesion-popover-head"
            title="按住拖动悬浮窗"
            onPointerDown={handleCohesionPopoverDragStart}
            onPointerMove={handleCohesionPopoverDragMove}
            onPointerUp={handleCohesionPopoverDragEnd}
            onPointerCancel={handleCohesionPopoverDragEnd}
          >
            <div className="word-popover-heading">
              <span className="badge badge-outline">语篇衔接</span>
              <span className="cohesion-popover-text">{activeCohesion.text}</span>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setCohesionPopover(null)}
              aria-label="关闭"
            >
              <X size={15} />
            </button>
          </div>
          <div className="word-popover-body">
            <div className="note-popover-grid">
              <div className="note-popover-col">
                <div className="word-popover-label">衔接解释</div>
                <Markdown className="cohesion-popover-desc" text={activeCohesion.description} />
              </div>
              <div className="note-popover-col">
                <div className="word-popover-label">例句</div>
                <Markdown
                  className="note-popover-example"
                  text={activeCohesion.example || activeCohesion.context || '暂无例句'}
                />
              </div>
            </div>
          </div>
        </div>
      ) : null}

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
            <div className="sp-group">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => void openWordPreview()}>
                查词
              </button>
            </div>
            <div className="sp-group">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => openChildCreate('cohesion')}>
                <Link2 size={13} /> 添加语篇衔接
              </button>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={openSegmentationPreview}
              >
                <Scissors size={13} /> 断句
              </button>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={openTenseAnalysis}
              >
                <Clock size={13} /> 时态分析
              </button>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={openChunkAnalysis}
              >
                <LayoutTemplate size={13} /> 语块
              </button>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={openSentenceExplanation}
              >
                <BookOpen size={13} /> 句子理解
              </button>
            </div>
            <div className="sp-group">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openKnowledge(popup.text)}>
                <Sparkles size={13} /> 记小知识
              </button>
              <button type="button" className="btn btn-annotation btn-sm" onClick={openAnnotationCreate}>
                <MessageSquarePlus size={13} /> 添加备注
              </button>
            </div>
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

      {activeSentence ? (
        <SentenceUnderstandingModal
          key={activeSentence.id}
          mode="view"
          sentence={activeSentence.text}
          initialFocus={activeSentence.focus ?? ''}
          initialFocusText={activeSentence.focusText ?? ''}
          initialTranslation={activeSentence.translation ?? ''}
          initialExplanation={activeSentence.explanation ?? ''}
          onSave={async (draft) => {
            await saveSentenceNote(activeSentence.id, {
              text: activeSentence.text,
              translation: draft.translation || null,
              explanation: draft.explanation || null,
              focus: draft.focus,
              focusText: draft.focusText,
            });
          }}
          onDelete={async () => {
            await deleteSentenceNote(activeSentence.id);
          }}
          onClose={() => setSentenceModalId(null)}
        />
      ) : null}

      {tenseModalItem ? (
        <TenseAnalysisNoteModal
          key={tenseModalItem.id}
          item={tenseModalItem}
          items={tenseModalItems}
          onSelect={(itemId) =>
            setTenseModal((current) => (current ? { ...current, itemId } : current))
          }
          onSave={async (input) => {
            await saveTenseNote(tenseModalItem.id, input);
          }}
          onDelete={async () => {
            await deleteTenseNote(tenseModalItem.id);
          }}
          onOpenOther={
            tenseModal && tenseModalSentence && tenseModalSentence.chunkAnalyses.length > 0
              ? {
                  label: `查看语块（${tenseModalSentence.chunkAnalyses.length}）`,
                  onClick: () => {
                    const sentenceId = tenseModal.sentenceId;
                    setTenseModal(null);
                    setChunkModal({
                      sentenceId,
                      itemId: tenseModalSentence.chunkAnalyses[0]!.id,
                    });
                  },
                }
              : undefined
          }
          onClose={() => setTenseModal(null)}
        />
      ) : null}

      {chunkModalItem ? (
        <ChunkAnalysisNoteModal
          key={chunkModalItem.id}
          item={chunkModalItem}
          items={chunkModalItems}
          onSelect={(itemId) =>
            setChunkModal((current) => (current ? { ...current, itemId } : current))
          }
          onSave={async (input) => {
            await saveChunkNote(chunkModalItem.id, input);
          }}
          onDelete={async () => {
            await deleteChunkNote(chunkModalItem.id);
          }}
          onOpenOther={
            chunkModal && chunkModalSentence && chunkModalSentence.tenseAnalyses.length > 0
              ? {
                  label: `查看时态分析（${chunkModalSentence.tenseAnalyses.length}）`,
                  onClick: () => {
                    const sentenceId = chunkModal.sentenceId;
                    setChunkModal(null);
                    setTenseModal({
                      sentenceId,
                      itemId: chunkModalSentence.tenseAnalyses[0]!.id,
                    });
                  },
                }
              : undefined
          }
          onClose={() => setChunkModal(null)}
        />
      ) : null}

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
          setNotePicker({
            kind: target.kind,
            id: target.id,
            title: target.title,
            selectedIds: target.tags.map((t) => t.id),
          })
        }
      />

      <TagPicker
        open={!!notePicker}
        title={notePicker?.title}
        subtitle="来自统一标签树 · 可多选；AI 初始推荐，可手动调整"
        selectedIds={notePicker?.selectedIds ?? []}
        onClose={() => setNotePicker(null)}
        onSave={saveNoteTags}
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
                  {annotationModal.mode === 'create' ? '添加备注' : '编辑备注'}
                </h3>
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
                <label>备注文字</label>
                <blockquote className="annotation-quote-box">{annotationModal.quote}</blockquote>
              </div>
              <div className="field mt-12">
                <label htmlFor="annotation-comment">备注内容</label>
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
                />
              </div>
              {annotationError ? (
                <div className="field-error" role="alert">
                  {annotationError}
                </div>
              ) : null}
              <div className="modal-foot" style={{ padding: '16px 0 0' }}>
                <span style={{ marginRight: 'auto' }} />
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
                    ? annotationModal.mode === 'create'
                      ? '加入中…'
                      : '保存中…'
                    : annotationModal.mode === 'create'
                      ? '加入笔记'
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
                <span style={{ marginRight: 'auto' }} />
                <button type="button" className="btn btn-ghost" onClick={() => setKnowledgeOpen(false)}>取消</button>
                <button type="button" className="btn btn-primary" disabled={savingKnowledge} onClick={saveKnowledge}>
                  {savingKnowledge ? '加入中…' : '加入笔记'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {sentenceExplanation ? (
        <SentenceUnderstandingModal
          mode="create"
          sentence={sentenceExplanation.sentence}
          initialFocus={sentenceExplanation.focus}
          initialFocusText={sentenceExplanation.focusText}
          initialTranslation={sentenceExplanation.translation}
          initialExplanation={sentenceExplanation.explanation}
          loading={sentenceExplanation.loading}
          error={sentenceExplanation.error}
          onAnalyze={analyzeSentenceExplanation}
          onRetry={retrySentenceExplanation}
          onAdd={saveSentenceExplanationToNotebook}
          onClose={closeSentenceExplanation}
        />
      ) : null}

      {tenseAnalysis ? (
        <TenseAnalysisModal
          sentence={tenseAnalysis.sentence}
          initialFocus={tenseAnalysis.focus}
          initialFocusText={tenseAnalysis.focusText}
          initialAnalysis={tenseAnalysis.analysis}
          loading={tenseAnalysis.loading}
          error={tenseAnalysis.error}
          onAnalyze={analyzeTense}
          onAdd={saveTenseAnalysisToNotebook}
          onClose={closeTenseAnalysis}
        />
      ) : null}

      {chunkAnalysis ? (
        <ChunkAnalysisModal
          sentence={chunkAnalysis.sentence}
          initialFocus={chunkAnalysis.focus}
          initialFocusText={chunkAnalysis.focusText}
          initialCategory={chunkAnalysis.category ?? ''}
          initialAnalysis={chunkAnalysis.analysis}
          loading={chunkAnalysis.loading}
          error={chunkAnalysis.error}
          onAnalyze={analyzeChunk}
          onAdd={saveChunkToNotebook}
          onClose={closeChunkAnalysis}
        />
      ) : null}

      {segmentationPreview ? (
        <SegmentationNoteModal
          mode="create"
          sentence={segmentationPreview.text}
          parts={segmentationPreview.parts}
          loading={segmentationPreview.loading}
          error={segmentationPreview.error}
          onRetry={retrySegmentationPreview}
          onAdd={addSegmentationToNotebook}
          onClose={closeSegmentationPreview}
        />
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
