import type { TagSource } from './types';

export type TagItemDto = {
  id: string;
  name: string;
  parentId: string | null;
  rootKey: string | null;
  path: string;
  source: TagSource;
};

export type AiBlockDto = { type: string; text: string };

export type ContentImageDto = {
  src: string;
  alt: string | null;
  caption: string | null;
  afterParagraph: number;
};

export type ContentDto = {
  id: string;
  title: string;
  source: string;
  sourceUrl: string | null;
  publishedDate: string;
  wordCount: number;
  cefr: string | null;
  snapshotKey: string | null;
  body: string;
  paragraphTranslations: Array<string | null>;
  images: ContentImageDto[];
  tags: TagItemDto[];
  tagSource: TagSource;
  topic: string | null;
  categoryId: string | null;
  categoryIds: string[];
  category: string | null;
  categoryPath: string[];
  categories: ContentDimensionSelectionDto[];
  dimensions: ContentDimensionDto[];
};

export type ContentDimensionSelectionDto = {
  tagId: string;
  path: string[];
  label: string | null;
};

export type ContentDimensionDto = {
  rootKey: string;
  name: string;
  tagId: string | null;
  tagIds: string[];
  items: ContentDimensionSelectionDto[];
  path: string[];
  label: string | null;
};

export type ReaderWordDto = {
  id: string;
  lemma: string;
  definition: string | null;
  confusables: string | null;
  phonetic: string | null;
  pos: string | null;
  status: string;
  level: string | null;
  userDefinition: string | null;
  note: string | null;
  encounterCount: number;
};

export type WordLookupDto = {
  word: string;
  phonetic: string;
  pos: string;
  definition: string;
  confusables: string;
  level: string;
  sense: string;
  example: string;
  collocations: string;
  source: 'ai' | 'demo';
};

export type WordPreviewDto = {
  word: string;
  context: string;
  existing: ReaderWordDto | null;
  lookup: WordLookupDto | null;
};

export type DueWordCardDto = {
  kind: 'word';
  cardId: string;
  materialId: string;
  lemma: string;
  phonetic: string | null;
  pos: string | null;
  definition: string | null;
  userDefinition: string | null;
  context: string | null;
  sourceTitle: string | null;
};

export type DueSentenceCardDto = {
  kind: 'sentence';
  cardId: string;
  materialId: string;
  text: string;
  translation: string | null;
  understandings: Array<{
    id: string;
    focus: string;
    category: string | null;
    explanation: string | null;
  }>;
  context: string | null;
  sourceTitle: string | null;
};

export type DueCardDto = DueWordCardDto | DueSentenceCardDto;

export type SentenceExplanationDto = {
  sentence: string;
  focus: string;
  category: string | null;
  translation: string;
  explanation: string;
  focusText: string | null;
};

export type SentenceTenseAnalysisDto = {
  sentence: string;
  focus: string;
  focusText: string | null;
  analysis: string;
};

export type ReaderSegmentationDto = {
  id: string;
  sentenceId: string;
  text: string;
  parts: string[];
};

export type ReaderKnowledgeDto = {
  id: string;
  quote: string | null;
  source: string;
  aiOptions: string[];
  aiBlocks: AiBlockDto[];
  supplement: string | null;
  content: string;
};

export type ReaderAnnotationDto = {
  id: string;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  quote: string;
  comment: string;
};

export type ReaderDataDto = {
  content: ContentDto;
  words: ReaderWordDto[];
  sentences: SentenceNoteDto[];
  segmentations: ReaderSegmentationDto[];
  knowledge: ReaderKnowledgeDto[];
  annotations: ReaderAnnotationDto[];
  counts: {
    words: number;
    sentences: number;
    segmentations: number;
    knowledge: number;
    annotations: number;
  };
};

export type NotebookWordDto = {
  id: string;
  lemma: string;
  phonetic: string | null;
  pos: string | null;
  definition: string | null;
  confusables: string | null;
  level: string | null;
  status: string;
  userDefinition: string | null;
  note: string | null;
  context: string | null;
  sourceTitle: string | null;
  encounterCount: number;
  tags: TagItemDto[];
  tagSource: TagSource;
};

export type SentenceNoteDto = {
  id: string;
  contentId: string | null;
  text: string;
  translation: string | null;
  sourceTitle: string | null;
  context: string | null;
  tags: TagItemDto[];
  tagSource: TagSource;
  understandings: NotebookUnderstandingDto[];
  segmentations: NotebookSegmentationDto[];
  tenseAnalyses: NotebookTenseAnalysisDto[];
};

export type NotebookSentenceDto = SentenceNoteDto;

export type NotebookSegmentationDto = {
  id: string;
  contentId: string | null;
  sentenceId: string;
  text: string;
  parts: string[];
  context: string | null;
  sourceTitle: string | null;
  tags: TagItemDto[];
  tagSource: TagSource;
};

export type NotebookTenseAnalysisDto = {
  id: string;
  contentId: string | null;
  sentenceId: string;
  text: string;
  focus: string;
  focusText: string | null;
  analysis: string;
  context: string | null;
  sourceTitle: string | null;
  tags: TagItemDto[];
  tagSource: TagSource;
};

export type NotebookUnderstandingDto = {
  id: string;
  contentId: string | null;
  sentenceId: string;
  text: string;
  translation: string | null;
  focus: string;
  focusText: string | null;
  categoryId: string | null;
  category: string | null;
  explanation: string | null;
  context: string | null;
  sourceTitle: string | null;
  tags: TagItemDto[];
  tagSource: TagSource;
};

export type NotebookKnowledgeDto = {
  id: string;
  quote: string | null;
  source: string;
  aiOptions: string[];
  aiBlocks: AiBlockDto[];
  supplement: string | null;
  content: string;
  tags: TagItemDto[];
  tagSource: TagSource;
};

export type NotebookDataDto = {
  words: NotebookWordDto[];
  sentences: NotebookSentenceDto[];
  understandings: NotebookUnderstandingDto[];
  segmentations: NotebookSegmentationDto[];
  tenseAnalyses: NotebookTenseAnalysisDto[];
  knowledge: NotebookKnowledgeDto[];
};

export type PaginatedDto<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type NotebookCountsDto = {
  words: number;
  sentences: number;
  understandings: number;
  segmentations: number;
  tense: number;
  knowledge: number;
};

export type NotebookWordPageDto = PaginatedDto<NotebookWordDto> & {
  counts: NotebookCountsDto;
};

export type NotebookSegmentationEntryDto = NotebookSegmentationDto & {
  parentText: string;
};

export type NotebookUnderstandingPageDto = PaginatedDto<NotebookUnderstandingDto> & {
  category: 'sentences';
  counts: NotebookCountsDto;
};

export type NotebookSegmentationPageDto = PaginatedDto<NotebookSegmentationEntryDto> & {
  category: 'segmentations';
  counts: NotebookCountsDto;
};

export type NotebookTensePageDto = PaginatedDto<NotebookTenseAnalysisDto> & {
  category: 'tense';
  counts: NotebookCountsDto;
};

export type NotebookKnowledgeTagDto = {
  id: string;
  name: string;
};

export type NotebookKnowledgePageDto = PaginatedDto<NotebookKnowledgeDto> & {
  counts: NotebookCountsDto;
  tags: NotebookKnowledgeTagDto[];
};

export type NotebookUnderstandingDetailDto = {
  item: NotebookUnderstandingDto;
  siblings: NotebookUnderstandingDto[];
};
