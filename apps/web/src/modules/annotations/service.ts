import { and, asc, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { createEmptyCard } from 'ts-fsrs';
import {
  cards,
  contentAnnotations,
  contents,
  dictionaryItems,
  knowledgeItems,
  lexiconItems,
  materialTags,
  segmentationItems,
  sentenceItems,
  tags,
  tenseItems,
  understandingItems,
} from '@/db/schema';
import { withUserTx, type Tx } from '@/db/tenant';
import { splitParagraphs } from '@/modules/contents/paragraphs';
import { deriveSentenceFromContext } from '@/modules/contents/sentences';
import {
  listUnderstandingCategoryItemsTx,
  matchUnderstandingCategory,
  resolveUnderstandingCategoryTx,
} from '@/modules/dictionaries/init';
import {
  generateKnowledge,
  analyzeSentenceTenseDetailed,
  explainSentenceDetailed,
  lookupWordDetailed,
  segmentSentenceDetailed,
  translateSentenceDetailed,
  type GeneratedKnowledge,
  type LlmFailure,
  type WordLookup,
} from '@/modules/llm/gateway';
import { writeRuntimeLog } from '@/modules/logs/service';

const WORD_PENDING_LEVEL = '待 AI 标注';
const WORD_LOCAL_FALLBACK_MARKER = '本地演示释义';
import { resolvePrompt } from '@/modules/prompts/service';
import {
  isValidSegmentation,
  normalizeSegmentationText,
} from '@/modules/segmentation/text';
import { addMaterialTag, suggestedMaterialTags } from '@/modules/tags/service';
import {
  suggestKnowledgeTagPaths,
  suggestSegmentationTagPaths,
  suggestSentenceTagPaths,
  suggestWordTagPaths,
} from '@/modules/tags/suggest';
import type {
  ReaderAnnotationDto,
  ReaderWordDto,
  SentenceExplanationDto,
  SentenceTenseAnalysisDto,
  NotebookCountsDto,
  NotebookKnowledgeDto,
  NotebookKnowledgePageDto,
  NotebookSegmentationEntryDto,
  NotebookSegmentationPageDto,
  NotebookTensePageDto,
  NotebookUnderstandingDetailDto,
  NotebookUnderstandingDto,
  NotebookUnderstandingPageDto,
  NotebookWordDto,
  NotebookWordPageDto,
} from '@/shared/dto';
import { normalizeFocusText } from '@/shared/focus-text';
import type { LexiconStatus, MaterialType, TagSource } from '@/shared/types';

export const KNOWLEDGE_OPTIONS = ['文化背景', '词汇延伸', '历史常识', '科学常识', '语言表达'] as const;

export type MaterialTagItem = {
  id: string;
  name: string;
  parentId: string | null;
  rootKey: string | null;
  path: string;
  source: TagSource;
};

async function materialTagsMap(
  tx: Tx,
  userId: string,
  materialType: MaterialType,
): Promise<Map<string, { tags: MaterialTagItem[]; source: TagSource }>> {
  const allTags = await tx.select().from(tags).where(eq(tags.userId, userId));
  const byId = new Map(allTags.map((t) => [t.id, t]));
  const rows = await tx
    .select({ materialId: materialTags.materialId, tagId: materialTags.tagId, source: materialTags.source })
    .from(materialTags)
    .where(and(eq(materialTags.userId, userId), eq(materialTags.materialType, materialType)));
  const grouped = new Map<string, Array<{ id: string; source: TagSource }>>();
  for (const row of rows) {
    const list = grouped.get(row.materialId) ?? [];
    list.push({ id: row.tagId, source: row.source === 'user' ? 'user' : 'ai' });
    grouped.set(row.materialId, list);
  }
  function pathOf(id: string): string {
    const parts: string[] = [];
    let cur = byId.get(id);
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      parts.unshift(cur.name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return parts.join(' / ');
  }
  const result = new Map<string, { tags: MaterialTagItem[]; source: TagSource }>();
  for (const [materialId, list] of grouped) {
    const dtos = list
      .map(({ id, source }) => {
        const node = byId.get(id);
        if (!node) return null;
        return {
          id: node.id,
          name: node.name,
          parentId: node.parentId ?? null,
          rootKey: node.rootKey ?? null,
          path: pathOf(node.id),
          source,
        } satisfies MaterialTagItem;
      })
      .filter((x): x is MaterialTagItem => x !== null);
    result.set(materialId, {
      tags: dtos,
      source: list.some((t) => t.source === 'user') ? 'user' : 'ai',
    });
  }
  return result;
}

async function findContent(tx: Tx, userId: string, id: string) {
  const [row] = await tx
    .select()
    .from(contents)
    .where(and(eq(contents.id, id), eq(contents.userId, userId)))
    .limit(1);
  return row ?? null;
}

const previewLookupCache = new Map<string, { lookup: WordLookup; expiresAt: number }>();
const PREVIEW_LOOKUP_TTL_MS = 10 * 60 * 1000;
const sentenceExplanationCache = new Map<string, { result: SentenceExplanationDto; expiresAt: number }>();
const SENTENCE_EXPLANATION_TTL_MS = 10 * 60 * 1000;
const sentenceTenseCache = new Map<string, { result: SentenceTenseAnalysisDto; expiresAt: number }>();
const SENTENCE_TENSE_TTL_MS = 10 * 60 * 1000;

function cacheSentenceExplanation(key: string, result: SentenceExplanationDto): void {
  if (sentenceExplanationCache.size >= 200) {
    const oldest = sentenceExplanationCache.keys().next().value;
    if (oldest) sentenceExplanationCache.delete(oldest);
  }
  sentenceExplanationCache.set(key, {
    result,
    expiresAt: Date.now() + SENTENCE_EXPLANATION_TTL_MS,
  });
}

function cacheSentenceTense(key: string, result: SentenceTenseAnalysisDto): void {
  if (sentenceTenseCache.size >= 200) {
    const oldest = sentenceTenseCache.keys().next().value;
    if (oldest) sentenceTenseCache.delete(oldest);
  }
  sentenceTenseCache.set(key, {
    result,
    expiresAt: Date.now() + SENTENCE_TENSE_TTL_MS,
  });
}

function previewCacheKey(
  userId: string,
  contentId: string,
  word: string,
  context: string,
  promptVersion: string,
): string {
  return `${promptVersion}|${userId}|${contentId}|${word.toLowerCase()}|${context}`;
}

function cacheWordPreview(key: string, lookup: WordLookup): void {
  if (previewLookupCache.size >= 300) {
    const oldest = previewLookupCache.keys().next().value;
    if (oldest) previewLookupCache.delete(oldest);
  }
  previewLookupCache.set(key, { lookup, expiresAt: Date.now() + PREVIEW_LOOKUP_TTL_MS });
}

function isPendingLexiconWord(row: {
  level: string | null;
  definition: string | null;
}): boolean {
  return (
    row.level === WORD_PENDING_LEVEL ||
    !row.definition ||
    row.definition.includes(WORD_LOCAL_FALLBACK_MARKER)
  );
}

function toReaderWord(row: typeof lexiconItems.$inferSelect): ReaderWordDto {
  return {
    id: row.id,
    lemma: row.lemma,
    definition: row.definition,
    confusables: row.confusables,
    phonetic: row.phonetic,
    pos: row.pos,
    status: row.status,
    level: row.level,
    userDefinition: row.userDefinition,
    note: row.note,
    encounterCount: row.encounterCount,
  };
}

export type WordPreviewResult = {
  word: string;
  context: string;
  existing: ReaderWordDto | null;
  lookup: WordLookup | null;
};

/**
 * Looks up a word/phrase for preview without writing to the lexicon or
 * creating review cards. The lookup is cached briefly so clicking 加入词条
 * right after viewing reuses the same result instead of calling the LLM twice.
 */
export async function previewWord(
  userId: string,
  input: { contentId: string; word: string; context?: string },
): Promise<WordPreviewResult> {
  const clean = input.word.replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('请选择要查看的单词或短语');
  if (clean.length > 100) throw new Error('词条太长，最多 100 个字符');
  const found = await withUserTx(userId, async (tx) => {
    const content = await findContent(tx, userId, input.contentId);
    if (!content) throw new Error('文章不存在');
    const [existing] = await tx
      .select()
      .from(lexiconItems)
      .where(
        and(
          eq(lexiconItems.userId, userId),
          eq(lexiconItems.contentId, input.contentId),
          sql`lower(${lexiconItems.lemma}) = lower(${clean})`,
        ),
      )
      .limit(1);
    return { content, existing: existing ?? null };
  });
  const context = input.context?.trim() || found.content.body.slice(0, 200);
  if (found.existing) {
    let row = found.existing;
    // A word saved while the AI API was failing may still carry the local
    // fallback definition. Retry it transparently now that the API is back.
    if (isPendingLexiconWord(row)) {
      const prompt = await resolvePrompt(userId, 'word_lookup');
      const { lookup, failure } = await lookupWordDetailed(clean, context, prompt);
      if (!failure && lookup.source === 'ai') {
        const updated = await withUserTx(userId, async (tx) => {
          const [next] = await tx
            .update(lexiconItems)
            .set({
              phonetic: lookup.phonetic || row.phonetic,
              pos: lookup.pos || row.pos,
              definition: lookup.definition,
              confusables: lookup.confusables.trim() || row.confusables,
              level: lookup.level || '通用',
              updatedAt: new Date(),
            })
            .where(and(eq(lexiconItems.id, row.id), eq(lexiconItems.userId, userId)))
            .returning();
          return next ?? null;
        });
        if (updated) row = updated;
      }
    }
    return {
      word: clean,
      context,
      existing: toReaderWord(row),
      lookup: null,
    };
  }

  const prompt = await resolvePrompt(userId, 'word_lookup');
  const key = previewCacheKey(userId, input.contentId, clean, context, prompt.version);
  const cached = previewLookupCache.get(key);
  if (cached && cached.expiresAt > Date.now() && cached.lookup.source === 'ai') {
    return { word: clean, context, existing: null, lookup: cached.lookup };
  }
  const { lookup, failure } = await lookupWordDetailed(clean, context, prompt);
  if (failure && failure.code !== 'missing_api_key') {
    await writeRuntimeLog(userId, {
      level: 'warn',
      category: 'ai',
      event: 'word_lookup_failed',
      message: `词条「${clean}」AI 查词失败，已使用本地回退：${failure.message}`,
      details: {
        word: clean,
        contentId: input.contentId,
        reasonCode: failure.code,
        reasonMessage: failure.message,
        httpStatus: failure.status ?? null,
      },
    });
  }
  // Only cache successful AI lookups. Fallback/demo results must be retried
  // on the next lookup so a transient AI outage never sticks.
  if (!failure && lookup.source === 'ai') {
    cacheWordPreview(key, lookup);
  }
  return { word: clean, context, existing: null, lookup };
}

export async function addWord(
  userId: string,
  input: { contentId: string; word: string; context?: string },
): Promise<{ id: string; existed: boolean }> {
  const clean = input.word.replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('请选择要加入词条的单词或短语');
  if (clean.length > 100) throw new Error('词条太长，最多 100 个字符');
  const existing = await withUserTx(userId, async (tx) => {
    const content = await findContent(tx, userId, input.contentId);
    if (!content) throw new Error('文章不存在');
    const [found] = await tx
      .select({ id: lexiconItems.id })
      .from(lexiconItems)
      .where(
        and(
          eq(lexiconItems.userId, userId),
          eq(lexiconItems.contentId, input.contentId),
          sql`lower(${lexiconItems.lemma}) = lower(${clean})`,
        ),
      )
      .limit(1);
    if (found) {
      await tx
        .update(lexiconItems)
        .set({ encounterCount: sql`${lexiconItems.encounterCount} + 1`, lastSeenAt: new Date(), updatedAt: new Date() })
        .where(and(eq(lexiconItems.id, found.id), eq(lexiconItems.userId, userId)));
      return { id: found.id, content };
    }
    return null;
  });
  if (existing) return { id: existing.id, existed: true };

  const [content] = await withUserTx(userId, async (tx) => {
    const row = await findContent(tx, userId, input.contentId);
    return row ? [row] : [];
  });
  if (!content) throw new Error('文章不存在');
  const context = input.context?.trim() || content.body.slice(0, 200);
  const prompt = await resolvePrompt(userId, 'word_lookup');
  const cacheKey = previewCacheKey(userId, input.contentId, clean, context, prompt.version);
  const cachedPreview = previewLookupCache.get(cacheKey);
  let lookedUp: WordLookup;
  let lookupFailure: LlmFailure | null = null;
  if (
    cachedPreview &&
    cachedPreview.expiresAt > Date.now() &&
    cachedPreview.lookup.source === 'ai'
  ) {
    lookedUp = cachedPreview.lookup;
    previewLookupCache.delete(cacheKey);
  } else {
    const result = await lookupWordDetailed(clean, context, prompt);
    lookedUp = result.lookup;
    lookupFailure = result.failure;
  }
  if (lookupFailure && lookupFailure.code !== 'missing_api_key') {
    await writeRuntimeLog(userId, {
      level: 'warn',
      category: 'ai',
      event: 'word_lookup_failed',
      message: `词条「${clean}」AI 查词失败，已使用本地回退：${lookupFailure.message}`,
      details: {
        word: clean,
        contentId: input.contentId,
        reasonCode: lookupFailure.code,
        reasonMessage: lookupFailure.message,
        httpStatus: lookupFailure.status ?? null,
      },
    });
  }
  const now = new Date();
  // When an API key is configured but the lookup degraded to a fallback
  // definition, mark the word as pending so AI backfill (or opening it again)
  // refreshes it once the API recovers. Missing-key demo mode keeps fallback.
  const pendingFallback =
    lookedUp.source !== 'ai' &&
    (!lookupFailure || lookupFailure.code !== 'missing_api_key');
  return withUserTx(userId, async (tx) => {
    const [item] = await tx
      .insert(lexiconItems)
      .values({
        userId,
        contentId: input.contentId,
        lemma: clean,
        phonetic: lookedUp.phonetic,
        pos: lookedUp.pos,
        definition: lookedUp.definition,
        confusables: lookedUp.confusables.trim() || null,
        level: pendingFallback ? WORD_PENDING_LEVEL : lookedUp.level,
        status: 'learning',
        context,
        sourceTitle: content.title,
        encounterCount: 1,
        firstSeenAt: now,
        lastSeenAt: now,
      })
      .returning({ id: lexiconItems.id });
    if (!item) throw new Error('保存词条失败');
    const empty = createEmptyCard(now);
    await tx.insert(cards).values({
      userId,
      materialType: 'word',
      materialId: item.id,
      state: empty.state,
      due: empty.due,
      stability: empty.stability,
      difficulty: empty.difficulty,
      scheduledDays: empty.scheduled_days,
      learningSteps: empty.learning_steps,
      reps: empty.reps,
      lapses: empty.lapses,
      lastReview: empty.last_review ?? null,
    });
    const paths = suggestWordTagPaths(clean);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'word', item.id, tagId, 'ai');
    }
    return { id: item.id, existed: false };
  });
}

/**
 * Re-runs the AI lookup for an already saved word and updates its generated
 * fields (keeping user notes and status untouched). Used by the "重新 AI 查词"
 * action so a word saved during an AI outage can be repaired.
 */
export async function refreshWord(userId: string, id: string): Promise<ReaderWordDto> {
  const row = await withUserTx(userId, async (tx) => {
    const [found] = await tx
      .select()
      .from(lexiconItems)
      .where(and(eq(lexiconItems.id, id), eq(lexiconItems.userId, userId)))
      .limit(1);
    return found ?? null;
  });
  if (!row) throw new Error('词条不存在');
  const prompt = await resolvePrompt(userId, 'word_lookup');
  const context = row.context?.trim() || row.sourceTitle?.trim() || row.lemma;
  const { lookup, failure } = await lookupWordDetailed(row.lemma, context, prompt);
  if (failure || lookup.source !== 'ai') {
    if (failure && failure.code !== 'missing_api_key') {
      await writeRuntimeLog(userId, {
        level: 'warn',
        category: 'ai',
        event: 'word_refresh_failed',
        message: `词条「${row.lemma}」重新查询 AI 释义失败：${failure.message}`,
        details: {
          wordId: row.id,
          word: row.lemma,
          reasonCode: failure.code,
          reasonMessage: failure.message,
          httpStatus: failure.status ?? null,
        },
      });
    }
    throw new Error(
      failure
        ? `AI 查词失败：${failure.message}`
        : 'AI 未返回有效释义，请稍后重试',
    );
  }
  const updated = await withUserTx(userId, async (tx) => {
    const [next] = await tx
      .update(lexiconItems)
      .set({
        phonetic: lookup.phonetic || row.phonetic,
        pos: lookup.pos || row.pos,
        definition: lookup.definition,
        confusables: lookup.confusables.trim() || row.confusables,
        level: lookup.level || row.level || '通用',
        updatedAt: new Date(),
      })
      .where(and(eq(lexiconItems.id, id), eq(lexiconItems.userId, userId)))
      .returning();
    return next ?? null;
  });
  if (!updated) throw new Error('词条不存在');
  if (row.contentId) {
    const key = previewCacheKey(
      userId,
      row.contentId,
      row.lemma,
      context,
      prompt.version,
    );
    previewLookupCache.delete(key);
  }
  return toReaderWord(updated);
}

const understandingSelect = {
  id: understandingItems.id,
  contentId: understandingItems.contentId,
  sentenceId: understandingItems.sentenceId,
  text: understandingItems.text,
  focus: understandingItems.focus,
  focusText: understandingItems.focusText,
  categoryId: understandingItems.categoryId,
  explanation: understandingItems.explanation,
  context: understandingItems.context,
  sourceTitle: understandingItems.sourceTitle,
};

async function findUnderstanding(
  tx: Tx,
  userId: string,
  sentenceId: string,
  focus?: string,
) {
  const conditions = [
    eq(understandingItems.userId, userId),
    eq(understandingItems.sentenceId, sentenceId),
  ];
  if (focus !== undefined) conditions.push(eq(understandingItems.focus, focus));
  const [row] = await tx
    .select(understandingSelect)
    .from(understandingItems)
    .where(and(...conditions))
    .orderBy(asc(understandingItems.createdAt))
    .limit(1);
  return row ?? null;
}

async function ensureSentenceCard(tx: Tx, userId: string, sentenceId: string): Promise<void> {
  const empty = createEmptyCard(new Date());
  await tx
    .insert(cards)
    .values({
      userId,
      materialType: 'sentence',
      materialId: sentenceId,
      state: empty.state,
      due: empty.due,
      stability: empty.stability,
      difficulty: empty.difficulty,
      scheduledDays: empty.scheduled_days,
      learningSteps: empty.learning_steps,
      reps: empty.reps,
      lapses: empty.lapses,
      lastReview: empty.last_review ?? null,
    })
    .onConflictDoNothing();
}

export async function addSentence(
  userId: string,
  input: {
    contentId: string;
    text: string;
    context?: string;
    translation?: string | null;
    explanation?: string | null;
    focus?: string;
    focusText?: string | null;
    category?: string | null;
  },
): Promise<{
  id: string;
  understandingId: string | null;
  translation: string | null;
  explanation: string | null;
  focus: string;
  focusText: string | null;
  category: string | null;
  existed: boolean;
}> {
  const text = input.text.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('请选择要加入的句子');
  if (text.length > 500) throw new Error('句子太长，最多 500 个字符');

  let providedTranslation: string | null | undefined;
  if (input.translation !== undefined) {
    if (input.translation === null) {
      providedTranslation = null;
    } else {
      const clean = input.translation.replace(/\r\n/g, '\n').trim();
      if (clean.length > 5000) throw new Error('译文太长，最多 5000 个字符');
      providedTranslation = clean || null;
    }
  }
  const providedExplanation = normalizeSentenceExplanation(input.explanation);
  const providedFocus = input.focus === undefined ? undefined : normalizeSentenceFocus(input.focus);
  const focusSnippet = providedFocus ? normalizeFocusText(providedFocus, text) : null;
  let providedFocusText: string | null | undefined;
  if (focusSnippet) providedFocusText = focusSnippet;
  else if (input.focusText !== undefined) providedFocusText = normalizeFocusText(input.focusText, text);
  else if (providedFocus !== undefined) providedFocusText = null;
  else providedFocusText = undefined;
  const categoryProvided = input.category !== undefined;

  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');

  const existing = await withUserTx(userId, async (tx) => {
    const [row] = await tx
      .select({ id: sentenceItems.id, translation: sentenceItems.translation })
      .from(sentenceItems)
      .where(
        and(
          eq(sentenceItems.userId, userId),
          eq(sentenceItems.contentId, input.contentId),
          eq(sentenceItems.text, text),
        ),
      )
      .limit(1);
    return row ?? null;
  });
  if (existing) {
    return withUserTx(userId, async (tx) => {
      const resolvedCategory = categoryProvided
        ? await resolveUnderstandingCategoryTx(tx, userId, input.category ?? null)
        : undefined;
      const existingUnderstanding = await findUnderstanding(tx, userId, existing.id, providedFocus);
      const nextTranslation =
        providedTranslation !== undefined ? providedTranslation : existing.translation;
      const nextExplanation =
        providedExplanation !== undefined
          ? providedExplanation
          : (existingUnderstanding?.explanation ?? null);
      const nextFocus =
        providedFocus !== undefined ? providedFocus : (existingUnderstanding?.focus ?? '');
      const nextFocusText =
        providedFocusText !== undefined
          ? providedFocusText
          : (existingUnderstanding?.focusText ?? null);
      const nextCategoryId = categoryProvided
        ? (resolvedCategory?.id ?? null)
        : (existingUnderstanding?.categoryId ?? null);
      const understandingTouched =
        providedExplanation !== undefined ||
        providedFocus !== undefined ||
        providedFocusText !== undefined ||
        categoryProvided;
      if (nextTranslation !== existing.translation) {
        await tx
          .update(sentenceItems)
          .set({ translation: nextTranslation, updatedAt: new Date() })
          .where(and(eq(sentenceItems.id, existing.id), eq(sentenceItems.userId, userId)));
      }
      let understandingId = existingUnderstanding?.id ?? null;
      if (existingUnderstanding) {
        if (
          nextExplanation !== existingUnderstanding.explanation ||
          nextFocus !== existingUnderstanding.focus ||
          nextFocusText !== existingUnderstanding.focusText ||
          nextCategoryId !== existingUnderstanding.categoryId
        ) {
          await tx
            .update(understandingItems)
            .set({
              explanation: nextExplanation,
              focus: nextFocus,
              focusText: nextFocusText,
              categoryId: nextCategoryId,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(understandingItems.id, existingUnderstanding.id),
                eq(understandingItems.userId, userId),
              ),
            );
        }
      } else if (understandingTouched) {
        const [inserted] = await tx
          .insert(understandingItems)
          .values({
            userId,
            contentId: input.contentId,
            sentenceId: existing.id,
            text,
            focus: nextFocus,
            focusText: nextFocusText,
            categoryId: nextCategoryId,
            explanation: nextExplanation,
            context: input.context?.trim() || text,
            sourceTitle: content.title,
          })
          .returning({ id: understandingItems.id });
        understandingId = inserted?.id ?? null;
      }
      await ensureSentenceCard(tx, userId, existing.id);
      return {
        id: existing.id,
        understandingId,
        translation: nextTranslation,
        explanation: nextExplanation,
        focus: nextFocus,
        focusText: nextFocusText,
        category: resolvedCategory?.name ?? null,
        existed: true,
      };
    });
  }

  let translation: string | null;
  if (providedTranslation !== undefined) {
    translation = providedTranslation;
  } else {
    const prompt = await resolvePrompt(userId, 'sentence_translate');
    const { translation: translated, failure: translationFailure } =
      await translateSentenceDetailed(text, prompt);
    if (translationFailure && translationFailure.code !== 'missing_api_key') {
      await writeRuntimeLog(userId, {
        level: 'warn',
        category: 'ai',
        event: 'sentence_translation_failed',
        message: `句子 AI 翻译失败：${translationFailure.message}`,
        details: {
          contentId: input.contentId,
          text: text.slice(0, 180),
          reasonCode: translationFailure.code,
          reasonMessage: translationFailure.message,
          httpStatus: translationFailure.status ?? null,
        },
      });
    }
    translation = translated;
  }

  const explanation = providedExplanation ?? null;
  const focus = providedFocus ?? '';
  const focusText = providedFocusText ?? null;
  return withUserTx(userId, async (tx) => {
    const context = input.context?.trim() || text;
    const resolvedCategory = categoryProvided
      ? await resolveUnderstandingCategoryTx(tx, userId, input.category ?? null)
      : null;
    const shouldCreateUnderstanding =
      explanation !== null ||
      focus !== '' ||
      focusText !== null ||
      resolvedCategory !== null;
    const [item] = await tx
      .insert(sentenceItems)
      .values({
        userId,
        contentId: input.contentId,
        text,
        translation,
        context,
        sourceTitle: content.title,
      })
      .returning({ id: sentenceItems.id });
    if (!item) throw new Error('保存句子失败');
    await ensureSentenceCard(tx, userId, item.id);
    let understandingId: string | null = null;
    if (shouldCreateUnderstanding) {
      const [understanding] = await tx
        .insert(understandingItems)
        .values({
          userId,
          contentId: input.contentId,
          sentenceId: item.id,
          text,
          focus,
          focusText,
          categoryId: resolvedCategory?.id ?? null,
          explanation,
          context,
          sourceTitle: content.title,
        })
        .returning({ id: understandingItems.id });
      understandingId = understanding?.id ?? null;
    }
    const paths = suggestSentenceTagPaths(text);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'sentence', item.id, tagId, 'ai');
    }
    return {
      id: item.id,
      understandingId,
      translation,
      explanation,
      focus,
      focusText,
      category: resolvedCategory?.name ?? null,
      existed: false,
    };
  });
}

function normalizeSentenceText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function normalizeSentenceExplanation(
  raw: string | null | undefined,
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const clean = raw.replace(/\r\n/g, '\n').trim();
  if (clean.length > 10000) throw new Error('句子理解太长，最多 10000 个字符');
  return clean || null;
}

function normalizeSentenceFocus(raw: string | null | undefined): string {
  const focus = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (focus.length > 500) throw new Error('理解焦点太长，最多 500 个字符');
  return focus;
}

/**
 * Resolves the sentence note that owns a sentence child note. Prefers an
 * explicit sentenceId (notebook editing), otherwise reuses an identical
 * sentence note for the article or creates one from the containing
 * sentence text/context.
 */
async function ensureParentSentence(
  tx: Tx,
  userId: string,
  content: typeof contents.$inferSelect,
  input: {
    sentenceId?: string;
    sentenceText?: string;
    context?: string | null;
    childText: string;
  },
): Promise<{ id: string; text: string }> {
  if (input.sentenceId) {
    const [owned] = await tx
      .select({ id: sentenceItems.id, text: sentenceItems.text })
      .from(sentenceItems)
      .where(
        and(
          eq(sentenceItems.id, input.sentenceId),
          eq(sentenceItems.userId, userId),
          eq(sentenceItems.contentId, content.id),
        ),
      )
      .limit(1);
    if (!owned) throw new Error('所属句子不存在');
    await ensureSentenceCard(tx, userId, owned.id);
    return owned;
  }

  const context = input.context?.replace(/\s+/g, ' ').trim().slice(0, 2000) ?? '';
  let sentenceText = normalizeSentenceText(input.sentenceText ?? '');
  if (!sentenceText) {
    sentenceText = normalizeSentenceText(deriveSentenceFromContext(context, input.childText));
  }
  if (!sentenceText) sentenceText = normalizeSentenceText(input.childText);
  if (!sentenceText) throw new Error('无法确定所属句子');
  sentenceText = sentenceText.slice(0, 2000).trim();

  const [existing] = await tx
    .select({ id: sentenceItems.id, text: sentenceItems.text })
    .from(sentenceItems)
    .where(
      and(
        eq(sentenceItems.userId, userId),
        eq(sentenceItems.contentId, content.id),
        eq(sentenceItems.text, sentenceText),
      ),
    )
    .limit(1);
  if (existing) {
    await ensureSentenceCard(tx, userId, existing.id);
    return existing;
  }

  const [created] = await tx
    .insert(sentenceItems)
    .values({
      userId,
      contentId: content.id,
      text: sentenceText,
      translation: null,
      context: context || sentenceText,
      sourceTitle: content.title,
    })
    .returning({ id: sentenceItems.id, text: sentenceItems.text });
  if (!created) throw new Error('保存所属句子失败');
  await ensureSentenceCard(tx, userId, created.id);
  const paths = suggestSentenceTagPaths(sentenceText);
  const tagIds = await suggestedMaterialTags(tx, userId, paths);
  for (const tagId of tagIds) {
    await addMaterialTag(tx, userId, 'sentence', created.id, tagId, 'ai');
  }
  return created;
}

export async function updateSentence(
  userId: string,
  id: string,
  input: {
    text?: string;
    translation?: string | null;
    explanation?: string | null;
    focus?: string;
    focusText?: string | null;
    category?: string | null;
  },
): Promise<{
  id: string;
  text: string;
  translation: string | null;
  explanation: string | null;
  focus: string;
  focusText: string | null;
}> {
  if (
    input.text === undefined &&
    input.translation === undefined &&
    input.explanation === undefined &&
    input.focus === undefined &&
    input.focusText === undefined &&
    input.category === undefined
  ) {
    throw new Error('没有可保存的修改');
  }
  const text = input.text === undefined ? undefined : input.text.replace(/\s+/g, ' ').trim();
  if (text !== undefined) {
    if (!text) throw new Error('请填写句子');
    if (text.length > 500) throw new Error('句子太长，最多 500 个字符');
  }
  let translation: string | null | undefined;
  if (input.translation !== undefined) {
    if (input.translation === null) {
      translation = null;
    } else {
      const clean = input.translation.replace(/\r\n/g, '\n').trim();
      if (clean.length > 5000) throw new Error('译文太长，最多 5000 个字符');
      translation = clean || null;
    }
  }
  const explanation = normalizeSentenceExplanation(input.explanation);
  const focus = input.focus === undefined ? undefined : normalizeSentenceFocus(input.focus);
  const categoryProvided = input.category !== undefined;
  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({
        id: sentenceItems.id,
        text: sentenceItems.text,
        translation: sentenceItems.translation,
        contentId: sentenceItems.contentId,
        context: sentenceItems.context,
        sourceTitle: sentenceItems.sourceTitle,
      })
      .from(sentenceItems)
      .where(and(eq(sentenceItems.id, id), eq(sentenceItems.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('句子不存在');
    const understanding = await findUnderstanding(tx, userId, existing.id);
    const resolvedCategory = categoryProvided
      ? await resolveUnderstandingCategoryTx(tx, userId, input.category ?? null)
      : undefined;
    const targetText = text ?? existing.text;
    const focusSnippet = focus ? normalizeFocusText(focus, targetText) : null;
    let focusText: string | null | undefined;
    if (focusSnippet) focusText = focusSnippet;
    else if (input.focusText !== undefined) focusText = normalizeFocusText(input.focusText, targetText);
    else if (focus !== undefined) focusText = null;
    else focusText = undefined;
    if (text !== undefined || translation !== undefined) {
      await tx
        .update(sentenceItems)
        .set({
          ...(text !== undefined ? { text } : {}),
          ...(translation !== undefined ? { translation } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(sentenceItems.id, id), eq(sentenceItems.userId, userId)));
    }
    const understandingTouched =
      explanation !== undefined ||
      focus !== undefined ||
      focusText !== undefined ||
      categoryProvided;
    if (understanding) {
      if (understandingTouched || (text !== undefined && text !== understanding.text)) {
        await tx
          .update(understandingItems)
          .set({
            ...(text !== undefined ? { text } : {}),
            ...(explanation !== undefined ? { explanation } : {}),
            ...(focus !== undefined ? { focus } : {}),
            ...(focusText !== undefined ? { focusText } : {}),
            ...(categoryProvided ? { categoryId: resolvedCategory?.id ?? null } : {}),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(understandingItems.id, understanding.id),
              eq(understandingItems.userId, userId),
            ),
          );
      }
    } else if (understandingTouched) {
      await tx.insert(understandingItems).values({
        userId,
        contentId: existing.contentId,
        sentenceId: existing.id,
        text: targetText,
        focus: focus ?? '',
        focusText: focusText ?? null,
        categoryId: resolvedCategory?.id ?? null,
        explanation: explanation ?? null,
        context: existing.context,
        sourceTitle: existing.sourceTitle,
      });
    }
    return {
      id: existing.id,
      text: targetText,
      translation: translation !== undefined ? translation : existing.translation,
      explanation:
        explanation !== undefined
          ? explanation
          : (understanding?.explanation ?? null),
      focus: focus !== undefined ? focus : (understanding?.focus ?? ''),
      focusText:
        focusText !== undefined ? focusText : (understanding?.focusText ?? null),
    };
  });
}

export async function updateUnderstanding(
  userId: string,
  id: string,
  input: {
    translation?: string | null;
    explanation?: string | null;
    focus?: string;
    focusText?: string | null;
    category?: string | null;
  },
): Promise<{
  id: string;
  sentenceId: string;
  translation: string | null;
  explanation: string | null;
  focus: string;
  focusText: string | null;
  categoryId: string | null;
  category: string | null;
}> {
  if (
    input.translation === undefined &&
    input.explanation === undefined &&
    input.focus === undefined &&
    input.focusText === undefined &&
    input.category === undefined
  ) {
    throw new Error('没有可保存的修改');
  }
  let translation: string | null | undefined;
  if (input.translation !== undefined) {
    if (input.translation === null) {
      translation = null;
    } else {
      const clean = input.translation.replace(/\r\n/g, '\n').trim();
      if (clean.length > 5000) throw new Error('译文太长，最多 5000 个字符');
      translation = clean || null;
    }
  }
  const explanation = normalizeSentenceExplanation(input.explanation);
  const focus = input.focus === undefined ? undefined : normalizeSentenceFocus(input.focus);
  const categoryProvided = input.category !== undefined;
  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select(understandingSelect)
      .from(understandingItems)
      .where(and(eq(understandingItems.id, id), eq(understandingItems.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('句子理解不存在');
    const [sentence] = await tx
      .select({
        id: sentenceItems.id,
        text: sentenceItems.text,
        translation: sentenceItems.translation,
      })
      .from(sentenceItems)
      .where(
        and(eq(sentenceItems.id, existing.sentenceId), eq(sentenceItems.userId, userId)),
      )
      .limit(1);
    if (!sentence) throw new Error('句子不存在');
    const focusSnippet =
      focus !== undefined ? normalizeFocusText(focus, sentence.text) : null;
    const focusText =
      input.focusText !== undefined
        ? normalizeFocusText(input.focusText, sentence.text)
        : focus !== undefined
          ? focusSnippet
          : undefined;
    const resolvedCategory = categoryProvided
      ? await resolveUnderstandingCategoryTx(tx, userId, input.category ?? null)
      : undefined;
    const nextCategoryId = categoryProvided
      ? (resolvedCategory?.id ?? null)
      : existing.categoryId;
    await tx
      .update(understandingItems)
      .set({
        ...(focus !== undefined ? { focus } : {}),
        ...(focusText !== undefined ? { focusText } : {}),
        ...(explanation !== undefined ? { explanation } : {}),
        ...(categoryProvided ? { categoryId: nextCategoryId } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(understandingItems.id, id), eq(understandingItems.userId, userId)));
    if (translation !== undefined && translation !== sentence.translation) {
      await tx
        .update(sentenceItems)
        .set({ translation, updatedAt: new Date() })
        .where(and(eq(sentenceItems.id, sentence.id), eq(sentenceItems.userId, userId)));
    }
    return {
      id: existing.id,
      sentenceId: existing.sentenceId,
      translation: translation !== undefined ? translation : sentence.translation,
      explanation: explanation !== undefined ? explanation : existing.explanation,
      focus: focus !== undefined ? focus : existing.focus,
      focusText: focusText !== undefined ? focusText : existing.focusText,
      categoryId: nextCategoryId ?? null,
      category: categoryProvided ? (resolvedCategory?.name ?? null) : null,
    };
  });
}

export async function deleteUnderstanding(userId: string, id: string): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(understandingItems)
      .where(and(eq(understandingItems.id, id), eq(understandingItems.userId, userId)))
      .returning({ id: understandingItems.id });
    if (!deleted) throw new Error('句子理解不存在');
    return { id: deleted.id };
  });
}

export async function deleteSentence(userId: string, id: string): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(sentenceItems)
      .where(and(eq(sentenceItems.id, id), eq(sentenceItems.userId, userId)))
      .returning({ id: sentenceItems.id });
    if (!deleted) throw new Error('句子不存在');
    await tx
      .delete(cards)
      .where(
        and(
          eq(cards.userId, userId),
          eq(cards.materialType, 'sentence'),
          eq(cards.materialId, id),
        ),
      );
    return { id: deleted.id };
  });
}

const segmentationSelect = {
  id: segmentationItems.id,
  contentId: segmentationItems.contentId,
  sentenceId: segmentationItems.sentenceId,
  text: segmentationItems.text,
  parts: segmentationItems.parts,
  context: segmentationItems.context,
  sourceTitle: segmentationItems.sourceTitle,
};

const segmentationPreviewCache = new Map<
  string,
  { parts: string[]; expiresAt: number }
>();
const SEGMENTATION_PREVIEW_TTL_MS = 10 * 60 * 1000;

function segmentationPreviewCacheKey(
  promptVersion: string,
  userId: string,
  contentId: string,
  text: string,
): string {
  return `${promptVersion}|${userId}|${contentId}|${text}`;
}

function cacheSegmentationPreview(key: string, parts: string[]): void {
  if (segmentationPreviewCache.size >= 200) {
    const oldest = segmentationPreviewCache.keys().next().value;
    if (oldest) segmentationPreviewCache.delete(oldest);
  }
  segmentationPreviewCache.set(key, {
    parts,
    expiresAt: Date.now() + SEGMENTATION_PREVIEW_TTL_MS,
  });
}

/**
 * Runs 断句 analysis for preview in the context menu modal without saving it
 * yet. The result is cached briefly so clicking 加入笔记 does not call the LLM
 * a second time.
 */
export async function previewSentenceSegmentation(
  userId: string,
  input: { contentId: string; text: string; context?: string },
): Promise<{ sentence: string; parts: string[] }> {
  const text = normalizeSegmentationText(input.text);
  if (!text) throw new Error('请选择要断句的句子');
  if (text.length > 500) throw new Error('句子太长，最多 500 个字符');
  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');

  const prompt = await resolvePrompt(userId, 'sentence_segmentation');
  const cacheKey = segmentationPreviewCacheKey(prompt.version, userId, input.contentId, text);
  const cached = segmentationPreviewCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { sentence: text, parts: cached.parts };
  }

  const { parts: analyzedParts, failure } = await segmentSentenceDetailed(text, prompt);
  if (failure && failure.code !== 'missing_api_key') {
    await writeRuntimeLog(userId, {
      level: 'warn',
      category: 'ai',
      event: 'sentence_segmentation_failed',
      message: `句子断句分析失败，已使用本地断句：${failure.message}`,
      details: {
        contentId: input.contentId,
        text: text.slice(0, 180),
        reasonCode: failure.code,
        reasonMessage: failure.message,
        httpStatus: failure.status ?? null,
      },
    });
  }
  const parts = analyzedParts.map((part) => normalizeSegmentationText(part)).filter(Boolean);
  if (!isValidSegmentation(text, parts)) {
    throw new Error('断句结果无效，请稍后重试');
  }
  cacheSegmentationPreview(cacheKey, parts);
  return { sentence: text, parts };
}

/**
 * Runs 断句 analysis for a selected sentence, stores the resulting parts and
 * adds the record to the notebook's 断句 category. Repeating the same selection
 * on the same article returns the existing analysis instead of duplicating it.
 */
export async function analyzeSentenceSegmentation(
  userId: string,
  input: {
    contentId: string;
    text: string;
    context?: string;
    sentenceId?: string;
    sentenceText?: string;
  },
): Promise<{
  id: string;
  contentId: string | null;
  sentenceId: string;
  text: string;
  parts: string[];
  context: string | null;
  sourceTitle: string | null;
  existed: boolean;
}> {
  const text = normalizeSegmentationText(input.text);
  if (!text) throw new Error('请选择要断句的句子');
  if (text.length > 500) throw new Error('句子太长，最多 500 个字符');
  const found = await withUserTx(userId, async (tx) => {
    const content = await findContent(tx, userId, input.contentId);
    if (!content) return null;
    const [existing] = await tx
      .select(segmentationSelect)
      .from(segmentationItems)
      .where(
        and(
          eq(segmentationItems.userId, userId),
          eq(segmentationItems.contentId, input.contentId),
          eq(segmentationItems.text, text),
        ),
      )
      .limit(1);
    return { content, existing: existing ?? null };
  });
  if (!found) throw new Error('文章不存在');
  if (found.existing) {
    return { ...found.existing, existed: true };
  }

  const prompt = await resolvePrompt(userId, 'sentence_segmentation');
  const previewKey = segmentationPreviewCacheKey(prompt.version, userId, input.contentId, text);
  const cachedPreview = segmentationPreviewCache.get(previewKey);
  let analyzedParts: string[];
  let failure: LlmFailure | null = null;
  if (cachedPreview && cachedPreview.expiresAt > Date.now()) {
    analyzedParts = cachedPreview.parts;
    segmentationPreviewCache.delete(previewKey);
  } else {
    const result = await segmentSentenceDetailed(text, prompt);
    analyzedParts = result.parts;
    failure = result.failure;
  }
  if (failure && failure.code !== 'missing_api_key') {
    await writeRuntimeLog(userId, {
      level: 'warn',
      category: 'ai',
      event: 'sentence_segmentation_failed',
      message: `句子断句分析失败，已使用本地断句：${failure.message}`,
      details: {
        contentId: input.contentId,
        text: text.slice(0, 180),
        reasonCode: failure.code,
        reasonMessage: failure.message,
        httpStatus: failure.status ?? null,
      },
    });
  }
  const parts = analyzedParts.map((part) => normalizeSegmentationText(part)).filter(Boolean);
  if (!isValidSegmentation(text, parts)) {
    throw new Error('断句结果无效，请稍后重试');
  }
  const context = input.context?.replace(/\s+/g, ' ').trim().slice(0, 2000) || text;

  return withUserTx(userId, async (tx) => {
    const sentence = await ensureParentSentence(tx, userId, found.content, {
      sentenceId: input.sentenceId,
      sentenceText: input.sentenceText,
      context: input.context,
      childText: text,
    });
    const [item] = await tx
      .insert(segmentationItems)
      .values({
        userId,
        contentId: input.contentId,
        sentenceId: sentence.id,
        text,
        parts,
        context,
        sourceTitle: found.content.title,
      })
      .returning(segmentationSelect);
    if (!item) throw new Error('保存断句失败');
    const paths = suggestSegmentationTagPaths(text);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'segmentation', item.id, tagId, 'ai');
    }
    return { ...item, existed: false };
  });
}

export async function deleteSegmentation(
  userId: string,
  id: string,
): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(segmentationItems)
      .where(and(eq(segmentationItems.id, id), eq(segmentationItems.userId, userId)))
      .returning({ id: segmentationItems.id });
    if (!deleted) throw new Error('断句记录不存在');
    return { id: deleted.id };
  });
}

export async function generateKnowledgeDraft(
  userId: string,
  options: string[],
  context: string,
): Promise<{ blocks: GeneratedKnowledge; suggestedTagIds: string[] }> {
  const selected = options.filter((o) => (KNOWLEDGE_OPTIONS as readonly string[]).includes(o));
  if (!selected.length) throw new Error('请至少选择一个 AI 生成选项');
  const ctx = context.trim().slice(0, 800);
  if (!ctx) throw new Error('请填写原文摘录或主题');
  const prompt = await resolvePrompt(userId, 'knowledge_generate');
  const blocks = await generateKnowledge(selected, ctx, prompt);
  const suggestedTagIds = await withUserTx(userId, async (tx) => {
    const paths = suggestKnowledgeTagPaths(selected, ctx);
    return suggestedMaterialTags(tx, userId, paths);
  });
  return { blocks, suggestedTagIds };
}

/**
 * Directly asks the LLM to explain a selected sentence. The result is kept in
 * a short-lived per-user memory cache so reopening the same sentence does not
 * trigger another model call. Nothing is persisted to the notebook.
 */
export async function explainSentence(
  userId: string,
  input: { contentId: string; sentence: string; context?: string; focus?: string },
): Promise<SentenceExplanationDto> {
  const sentence = input.sentence.replace(/\s+/g, ' ').trim();
  if (!sentence) throw new Error('请选择要理解的句子');
  if (sentence.length > 2000) throw new Error('句子太长，最多 2000 个字符');
  const focus = normalizeSentenceFocus(input.focus);
  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');
  const context = (input.context?.replace(/\s+/g, ' ').trim() || sentence).slice(0, 2000);
  const categoryItems = await withUserTx(userId, (tx) =>
    listUnderstandingCategoryItemsTx(tx, userId),
  );
  const categoryNames = categoryItems.map((item) => item.name);
  const prompt = await resolvePrompt(userId, 'sentence_explain');
  const cacheKey = `${prompt.version}|${userId}|${input.contentId}|${sentence}|${context}|${focus}|${categoryNames.join(',')}`;
  const cached = sentenceExplanationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const { explanation, failure } = await explainSentenceDetailed(
    sentence,
    context,
    focus,
    prompt,
    categoryNames,
  );
  if (failure) {
    if (failure.code !== 'missing_api_key') {
      await writeRuntimeLog(userId, {
        level: 'warn',
        category: 'ai',
        event: 'sentence_explanation_failed',
        message: `句子理解 AI 调用失败：${failure.message}`,
        details: {
          contentId: input.contentId,
          text: sentence.slice(0, 180),
          reasonCode: failure.code,
          reasonMessage: failure.message,
          httpStatus: failure.status ?? null,
        },
      });
    }
    throw new Error(failure.message);
  }
  if (!explanation) throw new Error('AI 未能生成句子解释，请稍后重试');
  const category = matchUnderstandingCategory(explanation.category, categoryItems);
  const result: SentenceExplanationDto = {
    sentence,
    focus,
    category: category?.name ?? null,
    translation: explanation.translation,
    explanation: explanation.explanation,
    focusText: explanation.focusText,
  };
  cacheSentenceExplanation(cacheKey, result);
  return result;
}

/**
 * Directly asks the LLM to analyze the tense structures of a selected sentence.
 * The result is kept in a short-lived per-user memory cache so reopening the
 * same sentence does not trigger another model call. Nothing is persisted to
 * the notebook until the user adds it.
 */
export async function analyzeSentenceTense(
  userId: string,
  input: { contentId: string; sentence: string; context?: string; focus?: string },
): Promise<SentenceTenseAnalysisDto> {
  const sentence = input.sentence.replace(/\s+/g, ' ').trim();
  if (!sentence) throw new Error('请选择要分析时态的句子');
  if (sentence.length > 2000) throw new Error('句子太长，最多 2000 个字符');
  const focus = (input.focus ?? '').replace(/\s+/g, ' ').trim();
  if (focus.length > 200) throw new Error('时态焦点太长，最多 200 个字符');
  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');
  const context = (input.context?.replace(/\s+/g, ' ').trim() || sentence).slice(0, 2000);
  const prompt = await resolvePrompt(userId, 'sentence_tense');
  const cacheKey = `${prompt.version}|${userId}|${input.contentId}|${sentence}|${context}|${focus}`;
  const cached = sentenceTenseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const { tense, failure } = await analyzeSentenceTenseDetailed(sentence, context, focus, prompt);
  if (failure) {
    if (failure.code !== 'missing_api_key') {
      await writeRuntimeLog(userId, {
        level: 'warn',
        category: 'ai',
        event: 'sentence_tense_analysis_failed',
        message: `句子时态分析 AI 调用失败：${failure.message}`,
        details: {
          contentId: input.contentId,
          text: sentence.slice(0, 180),
          reasonCode: failure.code,
          reasonMessage: failure.message,
          httpStatus: failure.status ?? null,
        },
      });
    }
    throw new Error(failure.message);
  }
  if (!tense) throw new Error('AI 未能生成时态分析，请稍后重试');
  const result: SentenceTenseAnalysisDto = {
    sentence,
    focus,
    focusText: tense.focusText,
    analysis: tense.analysis,
  };
  cacheSentenceTense(cacheKey, result);
  return result;
}

const tenseItemSelect = {
  id: tenseItems.id,
  contentId: tenseItems.contentId,
  sentenceId: tenseItems.sentenceId,
  text: tenseItems.text,
  focus: tenseItems.focus,
  focusText: tenseItems.focusText,
  analysis: tenseItems.analysis,
  context: tenseItems.context,
  sourceTitle: tenseItems.sourceTitle,
};

function normalizeTenseFocus(raw: string | null | undefined): string {
  const focus = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (focus.length > 200) throw new Error('时态焦点太长，最多 200 个字符');
  return focus;
}

function normalizeTenseAnalysis(raw: string): string {
  const clean = raw.replace(/\r\n/g, '\n').trim();
  if (!clean) throw new Error('请填写时态分析');
  if (clean.length > 10000) throw new Error('时态分析太长，最多 10000 个字符');
  return clean;
}

/**
 * Saves a focused tense analysis as an independent notebook entry. Repeating
 * the same sentence + focus updates the existing entry instead of duplicating.
 */
export async function saveTenseAnalysis(
  userId: string,
  input: {
    contentId: string;
    text: string;
    focus?: string;
    focusText?: string | null;
    analysis: string;
    context?: string;
  },
) {
  const text = input.text.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('请选择要保存时态分析的句子');
  if (text.length > 2000) throw new Error('句子太长，最多 2000 个字符');
  const focus = normalizeTenseFocus(input.focus);
  const focusText = normalizeFocusText(input.focusText, text);
  const analysis = normalizeTenseAnalysis(input.analysis);
  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');
  const context = input.context?.replace(/\s+/g, ' ').trim().slice(0, 2000) || text;

  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select(tenseItemSelect)
      .from(tenseItems)
      .where(
        and(
          eq(tenseItems.userId, userId),
          eq(tenseItems.contentId, input.contentId),
          eq(tenseItems.text, text),
          eq(tenseItems.focus, focus),
        ),
      )
      .limit(1);
    if (existing) {
      if (
        existing.analysis !== analysis ||
        existing.focusText !== focusText ||
        (existing.context ?? '') !== context
      ) {
        await tx
          .update(tenseItems)
          .set({ analysis, focusText, context, updatedAt: new Date() })
          .where(and(eq(tenseItems.id, existing.id), eq(tenseItems.userId, userId)));
      }
      return { ...existing, analysis, focusText, context, existed: true };
    }

    const sentence = await ensureParentSentence(tx, userId, content, {
      sentenceText: text,
      context,
      childText: text,
    });
    const [item] = await tx
      .insert(tenseItems)
      .values({
        userId,
        contentId: input.contentId,
        sentenceId: sentence.id,
        text,
        focus,
        focusText,
        analysis,
        context,
        sourceTitle: content.title,
      })
      .returning(tenseItemSelect);
    if (!item) throw new Error('保存时态分析失败');
    const paths = suggestSentenceTagPaths(text);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'tense', item.id, tagId, 'ai');
    }
    return { ...item, existed: false };
  });
}

export async function updateTenseAnalysis(
  userId: string,
  id: string,
  input: { focus?: string; focusText?: string | null; analysis?: string },
) {
  if (
    input.focus === undefined &&
    input.focusText === undefined &&
    input.analysis === undefined
  ) {
    throw new Error('没有可保存的修改');
  }
  const focus = input.focus === undefined ? undefined : normalizeTenseFocus(input.focus);
  const analysis =
    input.analysis === undefined ? undefined : normalizeTenseAnalysis(input.analysis);
  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: tenseItems.id, text: tenseItems.text })
      .from(tenseItems)
      .where(and(eq(tenseItems.id, id), eq(tenseItems.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('时态分析不存在');
    const focusText =
      input.focusText === undefined ? undefined : normalizeFocusText(input.focusText, existing.text);
    const [row] = await tx
      .update(tenseItems)
      .set({
        ...(focus !== undefined ? { focus } : {}),
        ...(focusText !== undefined ? { focusText } : {}),
        ...(analysis !== undefined ? { analysis } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(tenseItems.id, id), eq(tenseItems.userId, userId)))
      .returning(tenseItemSelect);
    if (!row) throw new Error('时态分析不存在');
    return row;
  });
}

export async function deleteTenseAnalysis(userId: string, id: string): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(tenseItems)
      .where(and(eq(tenseItems.id, id), eq(tenseItems.userId, userId)))
      .returning({ id: tenseItems.id });
    if (!deleted) throw new Error('时态分析不存在');
    return { id: deleted.id };
  });
}

export async function saveKnowledge(
  userId: string,
  input: {
    contentId?: string | null;
    quote?: string;
    source?: string;
    aiOptions: string[];
    aiBlocks: GeneratedKnowledge;
    supplement?: string;
    tagIds?: string[];
    tagSource?: TagSource;
  },
): Promise<{ id: string }> {
  const blocks = input.aiBlocks.filter((b) => b.type && b.text);
  const supplement = input.supplement?.trim() ?? '';
  if (!blocks.length && !supplement) throw new Error('没有可保存的内容：请先生成 AI 内容或填写补充');
  const options = input.aiOptions.filter((o) => (KNOWLEDGE_OPTIONS as readonly string[]).includes(o));
  const quote = input.quote?.trim() ?? '';
  const content = blocks.map((b) => b.text).join(' ');
  return withUserTx(userId, async (tx) => {
    if (input.contentId) {
      const contentRow = await findContent(tx, userId, input.contentId);
      if (!contentRow) throw new Error('文章不存在');
    }
    let sourceTitle = input.source?.trim() || '笔记本';
    if (input.contentId && (!input.source || input.source.trim() === '')) {
      const row = await findContent(tx, userId, input.contentId);
      sourceTitle = row?.title ?? sourceTitle;
    }
    const [item] = await tx
      .insert(knowledgeItems)
      .values({
        userId,
        contentId: input.contentId ?? null,
        quote,
        source: sourceTitle,
        aiOptions: options,
        aiBlocks: blocks,
        supplement,
        content,
      })
      .returning({ id: knowledgeItems.id });
    if (!item) throw new Error('保存小知识失败');
    let tagIds = input.tagIds;
    let source: TagSource = input.tagSource ?? 'ai';
    if (!tagIds) {
      const paths = suggestKnowledgeTagPaths(options, `${quote} ${content}`);
      tagIds = await suggestedMaterialTags(tx, userId, paths);
      source = 'ai';
    }
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'knowledge', item.id, tagId, source);
    }
    return { id: item.id };
  });
}

export async function updateWord(
  userId: string,
  id: string,
  input: { status?: LexiconStatus; userDefinition?: string; note?: string },
): Promise<void> {
  const status = input.status;
  if (status && !['new', 'learning', 'mastered', 'ignored'].includes(status)) throw new Error('无效的词条状态');
  await withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: lexiconItems.id })
      .from(lexiconItems)
      .where(and(eq(lexiconItems.id, id), eq(lexiconItems.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('词条不存在');
    await tx
      .update(lexiconItems)
      .set({
        ...(status ? { status } : {}),
        ...(input.userDefinition !== undefined ? { userDefinition: input.userDefinition } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(lexiconItems.id, id), eq(lexiconItems.userId, userId)));
  });
}

export async function updateKnowledge(
  userId: string,
  id: string,
  input: { supplement?: string; quote?: string },
): Promise<void> {
  await withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: knowledgeItems.id })
      .from(knowledgeItems)
      .where(and(eq(knowledgeItems.id, id), eq(knowledgeItems.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('小知识不存在');
    await tx
      .update(knowledgeItems)
      .set({
        ...(input.supplement !== undefined ? { supplement: input.supplement } : {}),
        ...(input.quote !== undefined ? { quote: input.quote } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(knowledgeItems.id, id), eq(knowledgeItems.userId, userId)));
  });
}

async function buildSentenceNotes(
  tx: Tx,
  userId: string,
  sentences: Array<typeof sentenceItems.$inferSelect>,
  segmentations: Array<typeof segmentationItems.$inferSelect>,
  tenseAnalyses: Array<typeof tenseItems.$inferSelect>,
) {
  const [sentenceTags, segmentationTags, tenseTags, categoryRows, understandingRows] =
    await Promise.all([
      materialTagsMap(tx, userId, 'sentence'),
      materialTagsMap(tx, userId, 'segmentation'),
      materialTagsMap(tx, userId, 'tense'),
      tx
        .select({ id: dictionaryItems.id, name: dictionaryItems.name })
        .from(dictionaryItems)
        .where(eq(dictionaryItems.userId, userId)),
      tx
        .select()
        .from(understandingItems)
        .where(eq(understandingItems.userId, userId))
        .orderBy(desc(understandingItems.createdAt)),
    ]);
  const categoryNames = new Map(categoryRows.map((row) => [row.id, row.name]));
  const sentenceById = new Map(sentences.map((sentence) => [sentence.id, sentence]));
  const understandingDtos = understandingRows
    .filter((row) => sentenceById.has(row.sentenceId))
    .map((item) => {
      const sentence = sentenceById.get(item.sentenceId);
      const parentTags = sentenceTags.get(item.sentenceId);
      return {
        id: item.id,
        contentId: item.contentId,
        sentenceId: item.sentenceId,
        text: item.text,
        translation: sentence?.translation ?? null,
        focus: item.focus,
        focusText: item.focusText,
        categoryId: item.categoryId ?? null,
        category: item.categoryId ? (categoryNames.get(item.categoryId) ?? null) : null,
        explanation: item.explanation,
        context: item.context,
        sourceTitle: item.sourceTitle,
        tags: parentTags?.tags ?? [],
        tagSource: parentTags?.source ?? ('ai' as TagSource),
      };
    });
  const understandingBySentence = new Map<string, typeof understandingDtos>();
  for (const item of understandingDtos) {
    const list = understandingBySentence.get(item.sentenceId) ?? [];
    list.push(item);
    understandingBySentence.set(item.sentenceId, list);
  }
  const segmentationDtos = segmentations.map((s) => ({
    ...s,
    tags: segmentationTags.get(s.id)?.tags ?? [],
    tagSource: segmentationTags.get(s.id)?.source ?? ('ai' as TagSource),
  }));
  const tenseDtos = tenseAnalyses.map((item) => ({
    ...item,
    tags: tenseTags.get(item.id)?.tags ?? [],
    tagSource: tenseTags.get(item.id)?.source ?? ('ai' as TagSource),
  }));
  const segmentationsBySentence = new Map<string, typeof segmentationDtos>();
  for (const segmentation of segmentationDtos) {
    const list = segmentationsBySentence.get(segmentation.sentenceId) ?? [];
    list.push(segmentation);
    segmentationsBySentence.set(segmentation.sentenceId, list);
  }
  const tenseBySentence = new Map<string, typeof tenseDtos>();
  for (const item of tenseDtos) {
    const list = tenseBySentence.get(item.sentenceId) ?? [];
    list.push(item);
    tenseBySentence.set(item.sentenceId, list);
  }
  return {
    sentences: sentences.map((s) => ({
      ...s,
      tags: sentenceTags.get(s.id)?.tags ?? [],
      tagSource: sentenceTags.get(s.id)?.source ?? ('ai' as TagSource),
      understandings: understandingBySentence.get(s.id) ?? [],
      segmentations: segmentationsBySentence.get(s.id) ?? [],
      tenseAnalyses: tenseBySentence.get(s.id) ?? [],
    })),
    understandings: understandingDtos,
    segmentations: segmentationDtos,
    tenseAnalyses: tenseDtos,
  };
}

export async function listSentenceNotesForContent(userId: string, contentId: string) {
  return withUserTx(userId, async (tx) => {
    const [sentences, segmentations, tenseAnalyses] = await Promise.all([
      tx
        .select()
        .from(sentenceItems)
        .where(and(eq(sentenceItems.userId, userId), eq(sentenceItems.contentId, contentId)))
        .orderBy(desc(sentenceItems.createdAt)),
      tx
        .select()
        .from(segmentationItems)
        .where(and(eq(segmentationItems.userId, userId), eq(segmentationItems.contentId, contentId)))
        .orderBy(desc(segmentationItems.createdAt)),
      tx
        .select()
        .from(tenseItems)
        .where(and(eq(tenseItems.userId, userId), eq(tenseItems.contentId, contentId)))
        .orderBy(desc(tenseItems.createdAt)),
    ]);
    const tree = await buildSentenceNotes(tx, userId, sentences, segmentations, tenseAnalyses);
    return tree.sentences;
  });
}

export async function listNotebook(userId: string) {
  return withUserTx(userId, async (tx) => {
    const [words, sentences, segmentations, tenseAnalyses, knowledge] = await Promise.all([
      tx.select().from(lexiconItems).where(eq(lexiconItems.userId, userId)).orderBy(desc(lexiconItems.updatedAt)),
      tx.select().from(sentenceItems).where(eq(sentenceItems.userId, userId)).orderBy(desc(sentenceItems.createdAt)),
      tx.select().from(segmentationItems).where(eq(segmentationItems.userId, userId)).orderBy(desc(segmentationItems.createdAt)),
      tx.select().from(tenseItems).where(eq(tenseItems.userId, userId)).orderBy(desc(tenseItems.createdAt)),
      tx.select().from(knowledgeItems).where(eq(knowledgeItems.userId, userId)).orderBy(desc(knowledgeItems.createdAt)),
    ]);
    const tree = await buildSentenceNotes(tx, userId, sentences, segmentations, tenseAnalyses);
    const [wordTags, knowledgeTags] = await Promise.all([
      materialTagsMap(tx, userId, 'word'),
      materialTagsMap(tx, userId, 'knowledge'),
    ]);
    return {
      words: words.map((w) => ({
        ...w,
        tags: wordTags.get(w.id)?.tags ?? [],
        tagSource: wordTags.get(w.id)?.source ?? ('ai' as TagSource),
      })),
      sentences: tree.sentences,
      understandings: tree.understandings,
      segmentations: tree.segmentations,
      tenseAnalyses: tree.tenseAnalyses,
      knowledge: knowledge.map((k) => ({
        ...k,
        tags: knowledgeTags.get(k.id)?.tags ?? [],
        tagSource: knowledgeTags.get(k.id)?.source ?? ('ai' as TagSource),
      })),
    };
  });
}

const DEFAULT_NOTEBOOK_PAGE_SIZE = 15;
const MAX_NOTEBOOK_PAGE_SIZE = 100;

function normalizeNotebookPage(input: { page?: number; pageSize?: number }) {
  const page = Number.isFinite(input.page)
    ? Math.max(1, Math.trunc(input.page!))
    : 1;
  const rawPageSize = Number.isFinite(input.pageSize)
    ? Math.trunc(input.pageSize!)
    : DEFAULT_NOTEBOOK_PAGE_SIZE;
  const pageSize = Math.min(MAX_NOTEBOOK_PAGE_SIZE, Math.max(1, rawPageSize));
  return { page, pageSize };
}

function notebookPageMeta(total: number, page: number, pageSize: number) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    total,
    page: Math.min(page, totalPages),
    pageSize,
    totalPages,
  };
}

function searchPattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

async function notebookCounts(tx: Tx, userId: string): Promise<NotebookCountsDto> {
  const [words, sentences, understandings, segmentations, tense, knowledge] = await Promise.all([
    tx.select({ value: count() }).from(lexiconItems).where(eq(lexiconItems.userId, userId)),
    tx.select({ value: count() }).from(sentenceItems).where(eq(sentenceItems.userId, userId)),
    tx
      .select({ value: count() })
      .from(understandingItems)
      .where(eq(understandingItems.userId, userId)),
    tx
      .select({ value: count() })
      .from(segmentationItems)
      .where(eq(segmentationItems.userId, userId)),
    tx.select({ value: count() }).from(tenseItems).where(eq(tenseItems.userId, userId)),
    tx.select({ value: count() }).from(knowledgeItems).where(eq(knowledgeItems.userId, userId)),
  ]);
  const value = (row: Array<{ value: number }> | undefined) => Number(row?.[0]?.value ?? 0);
  return {
    words: value(words),
    sentences: value(sentences),
    understandings: value(understandings),
    segmentations: value(segmentations),
    tense: value(tense),
    knowledge: value(knowledge),
  };
}

function mapUnderstandingRow(
  row: typeof understandingItems.$inferSelect,
  translation: string | null,
  categoryName: string | null,
  tagInfo: { tags: MaterialTagItem[]; source: TagSource } | undefined,
): NotebookUnderstandingDto {
  return {
    id: row.id,
    contentId: row.contentId,
    sentenceId: row.sentenceId,
    text: row.text,
    translation,
    focus: row.focus,
    focusText: row.focusText,
    categoryId: row.categoryId ?? null,
    category: categoryName ?? null,
    explanation: row.explanation,
    context: row.context,
    sourceTitle: row.sourceTitle,
    tags: tagInfo?.tags ?? [],
    tagSource: tagInfo?.source ?? 'ai',
  };
}

export async function listNotebookWordsPage(
  userId: string,
  input: { page?: number; pageSize?: number; status?: string; query?: string },
): Promise<NotebookWordPageDto> {
  const { page, pageSize } = normalizeNotebookPage(input);
  return withUserTx(userId, async (tx) => {
    const q = (input.query ?? '').trim().toLowerCase();
    const pattern = searchPattern(q);
    const conditions = [eq(lexiconItems.userId, userId)];
    if (
      input.status &&
      input.status !== 'all' &&
      ['new', 'learning', 'mastered', 'ignored'].includes(input.status)
    ) {
      conditions.push(eq(lexiconItems.status, input.status));
    }
    if (q) {
      const search = or(
        ilike(lexiconItems.lemma, pattern),
        ilike(lexiconItems.definition, pattern),
        ilike(lexiconItems.confusables, pattern),
        sql<boolean>`exists (select 1 from "material_tags" mt join "tags" tg on tg.id = mt.tag_id where mt.material_type = 'word' and mt.material_id = ${lexiconItems.id} and tg.name ilike ${pattern})`,
      );
      if (search) conditions.push(search);
    }
    const where = and(...conditions);
    const [[totalRow], counts] = await Promise.all([
      tx.select({ value: count() }).from(lexiconItems).where(where),
      notebookCounts(tx, userId),
    ]);
    const meta = notebookPageMeta(Number(totalRow?.value ?? 0), page, pageSize);
    const rows = await tx
      .select()
      .from(lexiconItems)
      .where(where)
      .orderBy(desc(lexiconItems.updatedAt))
      .limit(meta.pageSize)
      .offset((meta.page - 1) * meta.pageSize);
    const wordTags = await materialTagsMap(tx, userId, 'word');
    const items: NotebookWordDto[] = rows.map((word) => ({
      ...word,
      tags: wordTags.get(word.id)?.tags ?? [],
      tagSource: wordTags.get(word.id)?.source ?? ('ai' as TagSource),
    }));
    return { items, ...meta, counts };
  });
}

export async function listNotebookKnowledgePage(
  userId: string,
  input: { page?: number; pageSize?: number; query?: string; tagId?: string },
): Promise<NotebookKnowledgePageDto> {
  const { page, pageSize } = normalizeNotebookPage(input);
  return withUserTx(userId, async (tx) => {
    const q = (input.query ?? '').trim().toLowerCase();
    const pattern = searchPattern(q);
    const conditions = [eq(knowledgeItems.userId, userId)];
    if (input.tagId && input.tagId !== 'all') {
      conditions.push(
        sql<boolean>`exists (select 1 from "material_tags" mt where mt.material_type = 'knowledge' and mt.material_id = ${knowledgeItems.id} and mt.tag_id = ${input.tagId})`,
      );
    }
    if (q) {
      const search = or(
        ilike(knowledgeItems.content, pattern),
        ilike(knowledgeItems.quote, pattern),
        ilike(knowledgeItems.supplement, pattern),
        ilike(knowledgeItems.source, pattern),
        sql<boolean>`${knowledgeItems.aiOptions}::text ilike ${pattern}`,
        sql<boolean>`exists (select 1 from "material_tags" mt join "tags" tg on tg.id = mt.tag_id where mt.material_type = 'knowledge' and mt.material_id = ${knowledgeItems.id} and tg.name ilike ${pattern})`,
      );
      if (search) conditions.push(search);
    }
    const where = and(...conditions);
    const [[totalRow], counts, tagRows] = await Promise.all([
      tx.select({ value: count() }).from(knowledgeItems).where(where),
      notebookCounts(tx, userId),
      tx
        .selectDistinct({ id: tags.id, name: tags.name })
        .from(materialTags)
        .innerJoin(tags, eq(materialTags.tagId, tags.id))
        .where(
          and(eq(materialTags.userId, userId), eq(materialTags.materialType, 'knowledge')),
        )
        .orderBy(asc(tags.name)),
    ]);
    const meta = notebookPageMeta(Number(totalRow?.value ?? 0), page, pageSize);
    const rows = await tx
      .select()
      .from(knowledgeItems)
      .where(where)
      .orderBy(desc(knowledgeItems.createdAt))
      .limit(meta.pageSize)
      .offset((meta.page - 1) * meta.pageSize);
    const knowledgeTags = await materialTagsMap(tx, userId, 'knowledge');
    const items: NotebookKnowledgeDto[] = rows.map((item) => ({
      ...item,
      tags: knowledgeTags.get(item.id)?.tags ?? [],
      tagSource: knowledgeTags.get(item.id)?.source ?? ('ai' as TagSource),
    }));
    return { items, ...meta, counts, tags: tagRows };
  });
}

export async function listNotebookSentencePage(
  userId: string,
  input: {
    category?: string;
    page?: number;
    pageSize?: number;
    query?: string;
  },
): Promise<NotebookUnderstandingPageDto | NotebookSegmentationPageDto | NotebookTensePageDto> {
  const { page, pageSize } = normalizeNotebookPage(input);
  const category = input.category === 'segmentations' || input.category === 'tense'
    ? input.category
    : 'sentences';
  return withUserTx(userId, async (tx) => {
    const q = (input.query ?? '').trim().toLowerCase();
    const pattern = searchPattern(q);
    const counts = await notebookCounts(tx, userId);
    if (category === 'segmentations') {
      const conditions = [eq(segmentationItems.userId, userId)];
      if (q) {
        const search = or(
          ilike(segmentationItems.text, pattern),
          sql<boolean>`${segmentationItems.parts}::text ilike ${pattern}`,
          ilike(segmentationItems.context, pattern),
          ilike(segmentationItems.sourceTitle, pattern),
          ilike(sentenceItems.text, pattern),
          sql<boolean>`exists (select 1 from "material_tags" mt join "tags" tg on tg.id = mt.tag_id where mt.material_type = 'segmentation' and mt.material_id = ${segmentationItems.id} and tg.name ilike ${pattern})`,
        );
        if (search) conditions.push(search);
      }
      const where = and(...conditions);
      const [totalRow] = await tx
        .select({ value: count() })
        .from(segmentationItems)
        .innerJoin(sentenceItems, eq(segmentationItems.sentenceId, sentenceItems.id))
        .where(where);
      const meta = notebookPageMeta(Number(totalRow?.value ?? 0), page, pageSize);
      const rows = await tx
        .select({ row: segmentationItems, parentText: sentenceItems.text })
        .from(segmentationItems)
        .innerJoin(sentenceItems, eq(segmentationItems.sentenceId, sentenceItems.id))
        .where(where)
        .orderBy(desc(segmentationItems.createdAt))
        .limit(meta.pageSize)
        .offset((meta.page - 1) * meta.pageSize);
      const segmentationTags = await materialTagsMap(tx, userId, 'segmentation');
      const items: NotebookSegmentationEntryDto[] = rows.map(({ row, parentText }) => ({
        ...row,
        parentText,
        tags: segmentationTags.get(row.id)?.tags ?? [],
        tagSource: segmentationTags.get(row.id)?.source ?? ('ai' as TagSource),
      }));
      return { category: 'segmentations', items, ...meta, counts };
    }
    if (category === 'tense') {
      const conditions = [eq(tenseItems.userId, userId)];
      if (q) {
        const search = or(
          ilike(tenseItems.text, pattern),
          ilike(tenseItems.focus, pattern),
          ilike(tenseItems.analysis, pattern),
          ilike(tenseItems.sourceTitle, pattern),
          sql<boolean>`exists (select 1 from "material_tags" mt join "tags" tg on tg.id = mt.tag_id where mt.material_type = 'tense' and mt.material_id = ${tenseItems.id} and tg.name ilike ${pattern})`,
        );
        if (search) conditions.push(search);
      }
      const where = and(...conditions);
      const [totalRow] = await tx
        .select({ value: count() })
        .from(tenseItems)
        .where(where);
      const meta = notebookPageMeta(Number(totalRow?.value ?? 0), page, pageSize);
      const rows = await tx
        .select()
        .from(tenseItems)
        .where(where)
        .orderBy(desc(tenseItems.createdAt))
        .limit(meta.pageSize)
        .offset((meta.page - 1) * meta.pageSize);
      const tenseTags = await materialTagsMap(tx, userId, 'tense');
      const items = rows.map((item) => ({
        ...item,
        tags: tenseTags.get(item.id)?.tags ?? [],
        tagSource: tenseTags.get(item.id)?.source ?? ('ai' as TagSource),
      }));
      return { category: 'tense', items, ...meta, counts };
    }
    const conditions = [eq(understandingItems.userId, userId)];
    if (q) {
      const search = or(
        ilike(understandingItems.text, pattern),
        ilike(understandingItems.focus, pattern),
        ilike(understandingItems.explanation, pattern),
        ilike(sentenceItems.translation, pattern),
        ilike(dictionaryItems.name, pattern),
        ilike(understandingItems.sourceTitle, pattern),
        sql<boolean>`exists (select 1 from "material_tags" mt join "tags" tg on tg.id = mt.tag_id where mt.material_type = 'sentence' and mt.material_id = ${understandingItems.sentenceId} and tg.name ilike ${pattern})`,
      );
      if (search) conditions.push(search);
    }
    const where = and(...conditions);
    const understandingFrom = () =>
      tx
        .select({
          row: understandingItems,
          translation: sentenceItems.translation,
          categoryName: dictionaryItems.name,
        })
        .from(understandingItems)
        .innerJoin(sentenceItems, eq(understandingItems.sentenceId, sentenceItems.id))
        .leftJoin(dictionaryItems, eq(understandingItems.categoryId, dictionaryItems.id));
    const [totalRow] = await tx
      .select({ value: count() })
      .from(understandingItems)
      .innerJoin(sentenceItems, eq(understandingItems.sentenceId, sentenceItems.id))
      .leftJoin(dictionaryItems, eq(understandingItems.categoryId, dictionaryItems.id))
      .where(where);
    const meta = notebookPageMeta(Number(totalRow?.value ?? 0), page, pageSize);
    const rows = await understandingFrom()
      .where(where)
      .orderBy(desc(understandingItems.createdAt))
      .limit(meta.pageSize)
      .offset((meta.page - 1) * meta.pageSize);
    const sentenceTags = await materialTagsMap(tx, userId, 'sentence');
    const items = rows.map((row) =>
      mapUnderstandingRow(
        row.row,
        row.translation,
        row.categoryName,
        sentenceTags.get(row.row.sentenceId),
      ),
    );
    return { category: 'sentences', items, ...meta, counts };
  });
}

export async function getNotebookUnderstanding(
  userId: string,
  id: string,
): Promise<NotebookUnderstandingDetailDto> {
  return withUserTx(userId, async (tx) => {
    const [target] = await tx
      .select({
        row: understandingItems,
        translation: sentenceItems.translation,
        categoryName: dictionaryItems.name,
      })
      .from(understandingItems)
      .innerJoin(sentenceItems, eq(understandingItems.sentenceId, sentenceItems.id))
      .leftJoin(dictionaryItems, eq(understandingItems.categoryId, dictionaryItems.id))
      .where(and(eq(understandingItems.id, id), eq(understandingItems.userId, userId)))
      .limit(1);
    if (!target) throw new Error('句子理解不存在');
    const rows = await tx
      .select({
        row: understandingItems,
        translation: sentenceItems.translation,
        categoryName: dictionaryItems.name,
      })
      .from(understandingItems)
      .innerJoin(sentenceItems, eq(understandingItems.sentenceId, sentenceItems.id))
      .leftJoin(dictionaryItems, eq(understandingItems.categoryId, dictionaryItems.id))
      .where(
        and(
          eq(understandingItems.userId, userId),
          eq(understandingItems.sentenceId, target.row.sentenceId),
        ),
      )
      .orderBy(asc(understandingItems.createdAt));
    const sentenceTags = await materialTagsMap(tx, userId, 'sentence');
    const siblings = rows.map((row) =>
      mapUnderstandingRow(
        row.row,
        row.translation,
        row.categoryName,
        sentenceTags.get(row.row.sentenceId),
      ),
    );
    const item =
      siblings.find((sibling) => sibling.id === id) ??
      mapUnderstandingRow(
        target.row,
        target.translation,
        target.categoryName,
        sentenceTags.get(target.row.sentenceId),
      );
    return { item, siblings };
  });
}

export async function readerKnowledgeForReview(userId: string) {
  return withUserTx(userId, async (tx) =>
    tx.select().from(knowledgeItems).where(eq(knowledgeItems.userId, userId)).orderBy(desc(knowledgeItems.createdAt)).limit(5),
  );
}

// ---------------------------------------------------------------------------
// Word-style reader annotations（批注）: plain margin notes anchored to a
// selection in one paragraph. They are not vocabulary/sentences/knowledge and
// never create FSRS cards or enter the review queue.
// ---------------------------------------------------------------------------

const annotationSelect = {
  id: contentAnnotations.id,
  paragraphIndex: contentAnnotations.paragraphIndex,
  startOffset: contentAnnotations.startOffset,
  endOffset: contentAnnotations.endOffset,
  quote: contentAnnotations.quote,
  comment: contentAnnotations.comment,
};

function normalizeAnnotationComment(raw: string): string {
  const comment = raw.replace(/\r\n/g, '\n').trim();
  if (!comment) throw new Error('请填写批注内容');
  if (comment.length > 2000) throw new Error('批注内容太长，最多 2000 个字符');
  return comment;
}

export async function listContentAnnotations(
  userId: string,
  contentId: string,
): Promise<ReaderAnnotationDto[]> {
  return withUserTx(userId, async (tx) =>
    tx
      .select(annotationSelect)
      .from(contentAnnotations)
      .where(and(eq(contentAnnotations.userId, userId), eq(contentAnnotations.contentId, contentId)))
      .orderBy(
        asc(contentAnnotations.paragraphIndex),
        asc(contentAnnotations.startOffset),
        asc(contentAnnotations.createdAt),
      ),
  );
}

export async function createContentAnnotation(
  userId: string,
  input: {
    contentId: string;
    paragraphIndex: number;
    startOffset: number;
    endOffset: number;
    comment: string;
  },
): Promise<ReaderAnnotationDto> {
  const comment = normalizeAnnotationComment(input.comment);
  return withUserTx(userId, async (tx) => {
    const content = await findContent(tx, userId, input.contentId);
    if (!content) throw new Error('文章不存在');
    const paragraphs = splitParagraphs(content.body);
    const paragraph = paragraphs[input.paragraphIndex];
    if (paragraph === undefined) throw new Error('批注所在段落不存在，请刷新页面后重试');
    const { startOffset, endOffset } = input;
    if (
      !Number.isInteger(startOffset) ||
      !Number.isInteger(endOffset) ||
      startOffset < 0 ||
      endOffset > paragraph.length ||
      startOffset >= endOffset
    ) {
      throw new Error('批注选区无效，请重新选择文字');
    }
    const quote = paragraph.slice(startOffset, endOffset);
    if (!quote.trim()) throw new Error('请选择要批注的文字');
    if (quote.length > 500) throw new Error('批注选区太长，最多 500 个字符');
    const [row] = await tx
      .insert(contentAnnotations)
      .values({
        userId,
        contentId: input.contentId,
        paragraphIndex: input.paragraphIndex,
        startOffset,
        endOffset,
        quote,
        comment,
      })
      .returning(annotationSelect);
    if (!row) throw new Error('保存批注失败');
    return row;
  });
}

export async function updateContentAnnotation(
  userId: string,
  id: string,
  input: { comment: string },
): Promise<ReaderAnnotationDto> {
  const comment = normalizeAnnotationComment(input.comment);
  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: contentAnnotations.id })
      .from(contentAnnotations)
      .where(and(eq(contentAnnotations.id, id), eq(contentAnnotations.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('批注不存在');
    const [row] = await tx
      .update(contentAnnotations)
      .set({ comment, updatedAt: new Date() })
      .where(and(eq(contentAnnotations.id, id), eq(contentAnnotations.userId, userId)))
      .returning(annotationSelect);
    if (!row) throw new Error('批注不存在');
    return row;
  });
}

export async function deleteContentAnnotation(
  userId: string,
  id: string,
): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(contentAnnotations)
      .where(and(eq(contentAnnotations.id, id), eq(contentAnnotations.userId, userId)))
      .returning({ id: contentAnnotations.id });
    if (!deleted) throw new Error('批注不存在');
    return { id: deleted.id };
  });
}
