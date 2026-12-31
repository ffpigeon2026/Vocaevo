import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { createEmptyCard } from 'ts-fsrs';
import {
  cards,
  cohesionItems,
  contentAnnotations,
  contents,
  dictionaryItems,
  knowledgeItems,
  lexiconItems,
  materialTags,
  chunkItems,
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
  listChunkCategoryItemsTx,
  matchChunkCategory,
  resolveChunkCategoryTx,
} from '@/modules/dictionaries/init';
import {
  generateKnowledge,
  analyzeSentenceChunkDetailed,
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
  suggestCohesionTagPaths,
  suggestKnowledgeTagPaths,
  suggestSegmentationTagPaths,
  suggestSentenceTagPaths,
  suggestWordTagPaths,
} from '@/modules/tags/suggest';
import type {
  ReaderAnnotationDto,
  ReaderWordDto,
  SentenceExplanationDto,
  SentenceChunkAnalysisDto,
  SentenceTenseAnalysisDto,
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
const sentenceChunkCache = new Map<string, { result: SentenceChunkAnalysisDto; expiresAt: number }>();
const SENTENCE_CHUNK_TTL_MS = 10 * 60 * 1000;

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

function cacheSentenceChunk(key: string, result: SentenceChunkAnalysisDto): void {
  if (sentenceChunkCache.size >= 200) {
    const oldest = sentenceChunkCache.keys().next().value;
    if (oldest) sentenceChunkCache.delete(oldest);
  }
  sentenceChunkCache.set(key, {
    result,
    expiresAt: Date.now() + SENTENCE_CHUNK_TTL_MS,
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
  sentenceId: understandingItems.sentenceId,
  text: understandingItems.text,
  focus: understandingItems.focus,
  focusText: understandingItems.focusText,
  explanation: understandingItems.explanation,
};

async function findUnderstanding(tx: Tx, userId: string, sentenceId: string) {
  const [row] = await tx
    .select(understandingSelect)
    .from(understandingItems)
    .where(
      and(
        eq(understandingItems.userId, userId),
        eq(understandingItems.sentenceId, sentenceId),
      ),
    )
    .orderBy(asc(understandingItems.createdAt))
    .limit(1);
  return row ?? null;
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
  },
): Promise<{
  id: string;
  translation: string | null;
  explanation: string | null;
  focus: string;
  focusText: string | null;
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

  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');

  const existing = await withUserTx(userId, async (tx) => {
    const [row] = await tx
      .select({
        id: sentenceItems.id,
        translation: sentenceItems.translation,
      })
      .from(sentenceItems)
      .where(
        and(
          eq(sentenceItems.userId, userId),
          eq(sentenceItems.contentId, input.contentId),
          eq(sentenceItems.text, text),
        ),
      )
      .limit(1);
    if (!row) return null;
    const understanding = await findUnderstanding(tx, userId, row.id);
    return { ...row, understanding };
  });
  if (existing) {
    const existingUnderstanding = existing.understanding;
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
    const understandingTouched =
      providedExplanation !== undefined ||
      providedFocus !== undefined ||
      providedFocusText !== undefined;
    await withUserTx(userId, async (tx) => {
      if (nextTranslation !== existing.translation) {
        await tx
          .update(sentenceItems)
          .set({
            translation: nextTranslation,
            updatedAt: new Date(),
          })
          .where(and(eq(sentenceItems.id, existing.id), eq(sentenceItems.userId, userId)));
      }
      if (existingUnderstanding) {
        if (
          nextExplanation !== existingUnderstanding.explanation ||
          nextFocus !== existingUnderstanding.focus ||
          nextFocusText !== existingUnderstanding.focusText
        ) {
          await tx
            .update(understandingItems)
            .set({
              explanation: nextExplanation,
              focus: nextFocus,
              focusText: nextFocusText,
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
        await tx.insert(understandingItems).values({
          userId,
          contentId: input.contentId,
          sentenceId: existing.id,
          text,
          focus: nextFocus,
          focusText: nextFocusText,
          explanation: nextExplanation,
          context: input.context?.trim() || text,
          sourceTitle: content.title,
        });
      }
    });
    return {
      id: existing.id,
      translation: nextTranslation,
      explanation: nextExplanation,
      focus: nextFocus,
      focusText: nextFocusText,
      existed: true,
    };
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
  const shouldCreateUnderstanding =
    explanation !== null || focus !== '' || focusText !== null;
  return withUserTx(userId, async (tx) => {
    const context = input.context?.trim() || text;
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
    if (shouldCreateUnderstanding) {
      await tx.insert(understandingItems).values({
        userId,
        contentId: input.contentId,
        sentenceId: item.id,
        text,
        focus,
        focusText,
        explanation,
        context,
        sourceTitle: content.title,
      });
    }
    const paths = suggestSentenceTagPaths(text);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'sentence', item.id, tagId, 'ai');
    }
    return {
      id: item.id,
      translation,
      explanation,
      focus,
      focusText,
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
 * Resolves the sentence note that owns a cohesion. Prefers an explicit
 * sentenceId (notebook editing), otherwise reuses an identical sentence note
 * for the article or creates one from the containing sentence text/context.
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
  if (existing) return existing;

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
    input.focusText === undefined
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
      explanation !== undefined || focus !== undefined || focusText !== undefined;
    if (understanding) {
      if (understandingTouched || (text !== undefined && text !== understanding.text)) {
        await tx
          .update(understandingItems)
          .set({
            ...(text !== undefined ? { text } : {}),
            ...(explanation !== undefined ? { explanation } : {}),
            ...(focus !== undefined ? { focus } : {}),
            ...(focusText !== undefined ? { focusText } : {}),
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

export async function deleteSentence(userId: string, id: string): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(sentenceItems)
      .where(and(eq(sentenceItems.id, id), eq(sentenceItems.userId, userId)))
      .returning({ id: sentenceItems.id });
    if (!deleted) throw new Error('句子不存在');
    return { id: deleted.id };
  });
}

function normalizeExample(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const example = raw.replace(/\r\n/g, '\n').trim();
  if (example.length > 5000) throw new Error('例句太长，最多 5000 个字符');
  return example || null;
}

function normalizeCohesionText(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('请填写衔接焦点');
  if (text.length > 500) throw new Error('衔接焦点太长，最多 500 个字符');
  return text;
}

function normalizeCohesionDescription(raw: string): string {
  const description = raw.replace(/\r\n/g, '\n').trim();
  if (!description) throw new Error('请填写衔接解释');
  if (description.length > 5000) throw new Error('衔接解释太长，最多 5000 个字符');
  return description;
}

const cohesionSelect = {
  id: cohesionItems.id,
  sentenceId: cohesionItems.sentenceId,
  text: cohesionItems.text,
  description: cohesionItems.description,
  example: cohesionItems.example,
  context: cohesionItems.context,
};

export async function addCohesion(
  userId: string,
  input: {
    contentId: string;
    text: string;
    description: string;
    example?: string;
    context?: string;
    sentenceId?: string;
    sentenceText?: string;
  },
): Promise<{
  id: string;
  sentenceId: string;
  text: string;
  description: string;
  example: string | null;
  context: string | null;
}> {
  const text = normalizeCohesionText(input.text);
  const description = normalizeCohesionDescription(input.description);
  const example = normalizeExample(input.example);
  const context = input.context?.replace(/\s+/g, ' ').trim().slice(0, 2000) || text;
  return withUserTx(userId, async (tx) => {
    const content = await findContent(tx, userId, input.contentId);
    if (!content) throw new Error('文章不存在');
    const sentence = await ensureParentSentence(tx, userId, content, {
      sentenceId: input.sentenceId,
      sentenceText: input.sentenceText,
      context: input.context,
      childText: text,
    });
    const [item] = await tx
      .insert(cohesionItems)
      .values({
        userId,
        contentId: input.contentId,
        sentenceId: sentence.id,
        text,
        description,
        example,
        context,
        sourceTitle: content.title,
      })
      .returning(cohesionSelect);
    if (!item) throw new Error('保存语篇衔接失败');
    const paths = suggestCohesionTagPaths(text);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'cohesion', item.id, tagId, 'ai');
    }
    return item;
  });
}

export async function updateCohesion(
  userId: string,
  id: string,
  input: { text?: string; description?: string; example?: string },
): Promise<{
  id: string;
  sentenceId: string;
  text: string;
  description: string;
  example: string | null;
  context: string | null;
}> {
  if (input.text === undefined && input.description === undefined && input.example === undefined) {
    throw new Error('没有可保存的修改');
  }
  const text = input.text === undefined ? undefined : normalizeCohesionText(input.text);
  const description =
    input.description === undefined ? undefined : normalizeCohesionDescription(input.description);
  const example = input.example === undefined ? undefined : normalizeExample(input.example);
  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: cohesionItems.id })
      .from(cohesionItems)
      .where(and(eq(cohesionItems.id, id), eq(cohesionItems.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('语篇衔接不存在');
    const [row] = await tx
      .update(cohesionItems)
      .set({
        ...(text !== undefined ? { text } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(example !== undefined ? { example } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(cohesionItems.id, id), eq(cohesionItems.userId, userId)))
      .returning(cohesionSelect);
    if (!row) throw new Error('语篇衔接不存在');
    return row;
  });
}

export async function deleteCohesion(userId: string, id: string): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(cohesionItems)
      .where(and(eq(cohesionItems.id, id), eq(cohesionItems.userId, userId)))
      .returning({ id: cohesionItems.id });
    if (!deleted) throw new Error('语篇衔接不存在');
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
  const prompt = await resolvePrompt(userId, 'sentence_explain');
  const cacheKey = `${prompt.version}|${userId}|${input.contentId}|${sentence}|${context}|${focus}`;
  const cached = sentenceExplanationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const { explanation, failure } = await explainSentenceDetailed(sentence, context, focus, prompt);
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
  const result: SentenceExplanationDto = {
    sentence,
    focus,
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

/**
 * Directly asks the LLM to explain a selected sentence chunk in context and
 * classify it with one entry of the 语块细分类 dictionary. Cached briefly so
 * re-adding the same analysis does not call the model twice.
 */
export async function analyzeSentenceChunk(
  userId: string,
  input: { contentId: string; sentence: string; context?: string; focus?: string },
): Promise<SentenceChunkAnalysisDto> {
  const sentence = input.sentence.replace(/\s+/g, ' ').trim();
  if (!sentence) throw new Error('请选择要分析语块的句子');
  if (sentence.length > 2000) throw new Error('句子太长，最多 2000 个字符');
  const focus = (input.focus ?? '').replace(/\s+/g, ' ').trim();
  if (focus.length > 500) throw new Error('语块焦点太长，最多 500 个字符');
  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');
  const context = (input.context?.replace(/\s+/g, ' ').trim() || sentence).slice(0, 2000);
  const categoryItems = await withUserTx(userId, (tx) =>
    listChunkCategoryItemsTx(tx, userId),
  );
  const categoryNames = categoryItems.map((item) => item.name);
  const prompt = await resolvePrompt(userId, 'sentence_chunk');
  const cacheKey = `${prompt.version}|${userId}|${input.contentId}|${sentence}|${context}|${focus}|${categoryNames.join(',')}`;
  const cached = sentenceChunkCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const { chunk, failure } = await analyzeSentenceChunkDetailed(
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
        event: 'sentence_chunk_analysis_failed',
        message: `语块分析 AI 调用失败：${failure.message}`,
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
  if (!chunk) throw new Error('AI 未能生成语块分析，请稍后重试');
  const category = matchChunkCategory(chunk.category, categoryItems);
  const result: SentenceChunkAnalysisDto = {
    sentence,
    focus,
    focusText: chunk.focusText ?? normalizeFocusText(focus, sentence),
    category: category?.name ?? null,
    analysis: chunk.analysis,
  };
  cacheSentenceChunk(cacheKey, result);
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

const chunkItemSelect = {
  id: chunkItems.id,
  contentId: chunkItems.contentId,
  sentenceId: chunkItems.sentenceId,
  text: chunkItems.text,
  focus: chunkItems.focus,
  focusText: chunkItems.focusText,
  categoryId: chunkItems.categoryId,
  analysis: chunkItems.analysis,
  context: chunkItems.context,
  sourceTitle: chunkItems.sourceTitle,
};

function normalizeChunkFocus(raw: string | null | undefined): string {
  const focus = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (focus.length > 500) throw new Error('语块焦点太长，最多 500 个字符');
  return focus;
}

function normalizeChunkAnalysis(raw: string): string {
  const clean = raw.replace(/\r\n/g, '\n').trim();
  if (!clean) throw new Error('请填写语块分析');
  if (clean.length > 10000) throw new Error('语块分析太长，最多 10000 个字符');
  return clean;
}

/**
 * Saves a focused sentence-chunk analysis as an independent notebook entry.
 * Repeating the same sentence + focus updates the existing entry instead of
 * duplicating it.
 */
export async function saveChunkAnalysis(
  userId: string,
  input: {
    contentId: string;
    text: string;
    focus?: string;
    focusText?: string | null;
    category?: string | null;
    analysis: string;
    context?: string;
  },
) {
  const text = input.text.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('请选择要保存语块的句子');
  if (text.length > 2000) throw new Error('句子太长，最多 2000 个字符');
  const focus = normalizeChunkFocus(input.focus);
  const focusText =
    normalizeFocusText(input.focusText, text) ?? normalizeFocusText(focus, text);
  const analysis = normalizeChunkAnalysis(input.analysis);
  const content = await withUserTx(userId, async (tx) => findContent(tx, userId, input.contentId));
  if (!content) throw new Error('文章不存在');
  const context = input.context?.replace(/\s+/g, ' ').trim().slice(0, 2000) || text;

  return withUserTx(userId, async (tx) => {
    const resolvedCategory =
      input.category === undefined
        ? null
        : await resolveChunkCategoryTx(tx, userId, input.category);
    const [existing] = await tx
      .select(chunkItemSelect)
      .from(chunkItems)
      .where(
        and(
          eq(chunkItems.userId, userId),
          eq(chunkItems.contentId, input.contentId),
          eq(chunkItems.text, text),
          eq(chunkItems.focus, focus),
        ),
      )
      .limit(1);
    if (existing) {
      const categoryId =
        input.category === undefined
          ? existing.categoryId
          : (resolvedCategory?.id ?? null);
      if (
        existing.analysis !== analysis ||
        existing.focusText !== focusText ||
        existing.categoryId !== categoryId ||
        (existing.context ?? '') !== context
      ) {
        await tx
          .update(chunkItems)
          .set({ analysis, focusText, categoryId, context, updatedAt: new Date() })
          .where(and(eq(chunkItems.id, existing.id), eq(chunkItems.userId, userId)));
      }
      return { ...existing, analysis, focusText, categoryId, context, existed: true };
    }

    const sentence = await ensureParentSentence(tx, userId, content, {
      sentenceText: text,
      context,
      childText: text,
    });
    const [item] = await tx
      .insert(chunkItems)
      .values({
        userId,
        contentId: input.contentId,
        sentenceId: sentence.id,
        text,
        focus,
        focusText,
        categoryId: resolvedCategory?.id ?? null,
        analysis,
        context,
        sourceTitle: content.title,
      })
      .returning(chunkItemSelect);
    if (!item) throw new Error('保存语块失败');
    const paths = suggestSentenceTagPaths(text);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'chunk', item.id, tagId, 'ai');
    }
    return { ...item, existed: false };
  });
}

export async function updateChunkAnalysis(
  userId: string,
  id: string,
  input: {
    focus?: string;
    focusText?: string | null;
    category?: string | null;
    analysis?: string;
  },
) {
  if (
    input.focus === undefined &&
    input.focusText === undefined &&
    input.category === undefined &&
    input.analysis === undefined
  ) {
    throw new Error('没有可保存的修改');
  }
  const focus = input.focus === undefined ? undefined : normalizeChunkFocus(input.focus);
  const analysis =
    input.analysis === undefined ? undefined : normalizeChunkAnalysis(input.analysis);
  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: chunkItems.id, text: chunkItems.text })
      .from(chunkItems)
      .where(and(eq(chunkItems.id, id), eq(chunkItems.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('语块分析不存在');
    const focusText =
      input.focusText !== undefined
        ? normalizeFocusText(input.focusText, existing.text)
        : focus !== undefined
          ? normalizeFocusText(focus, existing.text)
          : undefined;
    const category =
      input.category === undefined
        ? undefined
        : await resolveChunkCategoryTx(tx, userId, input.category);
    const [row] = await tx
      .update(chunkItems)
      .set({
        ...(focus !== undefined ? { focus } : {}),
        ...(focusText !== undefined ? { focusText } : {}),
        ...(category !== undefined ? { categoryId: category?.id ?? null } : {}),
        ...(analysis !== undefined ? { analysis } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(chunkItems.id, id), eq(chunkItems.userId, userId)))
      .returning(chunkItemSelect);
    if (!row) throw new Error('语块分析不存在');
    return row;
  });
}

export async function deleteChunkAnalysis(userId: string, id: string): Promise<{ id: string }> {
  return withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(chunkItems)
      .where(and(eq(chunkItems.id, id), eq(chunkItems.userId, userId)))
      .returning({ id: chunkItems.id });
    if (!deleted) throw new Error('语块分析不存在');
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
  cohesions: Array<typeof cohesionItems.$inferSelect>,
  segmentations: Array<typeof segmentationItems.$inferSelect>,
  tenseAnalyses: Array<typeof tenseItems.$inferSelect>,
  chunkAnalyses: Array<typeof chunkItems.$inferSelect>,
) {
  const [
    sentenceTags,
    cohesionTags,
    segmentationTags,
    tenseTags,
    chunkTags,
    categoryRows,
    understandingRows,
  ] =
    await Promise.all([
      materialTagsMap(tx, userId, 'sentence'),
      materialTagsMap(tx, userId, 'cohesion'),
      materialTagsMap(tx, userId, 'segmentation'),
      materialTagsMap(tx, userId, 'tense'),
      materialTagsMap(tx, userId, 'chunk'),
      tx
        .select({ id: dictionaryItems.id, name: dictionaryItems.name })
        .from(dictionaryItems)
        .where(eq(dictionaryItems.userId, userId)),
      tx
        .select()
        .from(understandingItems)
        .where(eq(understandingItems.userId, userId))
        .orderBy(asc(understandingItems.createdAt)),
    ]);
  const categoryNames = new Map(categoryRows.map((row) => [row.id, row.name]));
  const understandingBySentence = new Map<string, (typeof understandingRows)[number]>();
  for (const row of understandingRows) {
    if (!understandingBySentence.has(row.sentenceId)) {
      understandingBySentence.set(row.sentenceId, row);
    }
  }
  const cohesionDtos = cohesions.map((c) => ({
    ...c,
    tags: cohesionTags.get(c.id)?.tags ?? [],
    tagSource: cohesionTags.get(c.id)?.source ?? ('ai' as TagSource),
  }));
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
  const chunkDtos = chunkAnalyses.map((item) => ({
    ...item,
    categoryId: item.categoryId ?? null,
    category: item.categoryId ? (categoryNames.get(item.categoryId) ?? null) : null,
    tags: chunkTags.get(item.id)?.tags ?? [],
    tagSource: chunkTags.get(item.id)?.source ?? ('ai' as TagSource),
  }));
  const cohesionsBySentence = new Map<string, typeof cohesionDtos>();
  for (const cohesion of cohesionDtos) {
    const list = cohesionsBySentence.get(cohesion.sentenceId) ?? [];
    list.push(cohesion);
    cohesionsBySentence.set(cohesion.sentenceId, list);
  }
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
  const chunkBySentence = new Map<string, typeof chunkDtos>();
  for (const item of chunkDtos) {
    const list = chunkBySentence.get(item.sentenceId) ?? [];
    list.push(item);
    chunkBySentence.set(item.sentenceId, list);
  }
  return {
    sentences: sentences.map((s) => {
      const understanding = understandingBySentence.get(s.id);
      return {
        ...s,
        explanation: understanding?.explanation ?? null,
        focus: understanding?.focus ?? '',
        focusText: understanding?.focusText ?? null,
        tags: sentenceTags.get(s.id)?.tags ?? [],
        tagSource: sentenceTags.get(s.id)?.source ?? ('ai' as TagSource),
        cohesions: cohesionsBySentence.get(s.id) ?? [],
        segmentations: segmentationsBySentence.get(s.id) ?? [],
        tenseAnalyses: tenseBySentence.get(s.id) ?? [],
        chunkAnalyses: chunkBySentence.get(s.id) ?? [],
      };
    }),
    cohesions: cohesionDtos,
    segmentations: segmentationDtos,
    tenseAnalyses: tenseDtos,
    chunkAnalyses: chunkDtos,
  };
}

export async function listSentenceNotesForContent(userId: string, contentId: string) {
  return withUserTx(userId, async (tx) => {
    const [sentences, cohesions, segmentations, tenseAnalyses, chunkAnalyses] =
      await Promise.all([
        tx
          .select()
          .from(sentenceItems)
          .where(and(eq(sentenceItems.userId, userId), eq(sentenceItems.contentId, contentId)))
          .orderBy(desc(sentenceItems.createdAt)),
        tx
          .select()
          .from(cohesionItems)
          .where(and(eq(cohesionItems.userId, userId), eq(cohesionItems.contentId, contentId)))
          .orderBy(desc(cohesionItems.createdAt)),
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
        tx
          .select()
          .from(chunkItems)
          .where(and(eq(chunkItems.userId, userId), eq(chunkItems.contentId, contentId)))
          .orderBy(desc(chunkItems.createdAt)),
      ]);
    const tree = await buildSentenceNotes(
      tx,
      userId,
      sentences,
      cohesions,
      segmentations,
      tenseAnalyses,
      chunkAnalyses,
    );
    return tree.sentences;
  });
}

export async function listNotebook(userId: string) {
  return withUserTx(userId, async (tx) => {
    const [words, sentences, cohesions, segmentations, tenseAnalyses, chunkAnalyses, knowledge] =
      await Promise.all([
        tx.select().from(lexiconItems).where(eq(lexiconItems.userId, userId)).orderBy(desc(lexiconItems.updatedAt)),
        tx.select().from(sentenceItems).where(eq(sentenceItems.userId, userId)).orderBy(desc(sentenceItems.createdAt)),
        tx.select().from(cohesionItems).where(eq(cohesionItems.userId, userId)).orderBy(desc(cohesionItems.createdAt)),
        tx.select().from(segmentationItems).where(eq(segmentationItems.userId, userId)).orderBy(desc(segmentationItems.createdAt)),
        tx.select().from(tenseItems).where(eq(tenseItems.userId, userId)).orderBy(desc(tenseItems.createdAt)),
        tx.select().from(chunkItems).where(eq(chunkItems.userId, userId)).orderBy(desc(chunkItems.createdAt)),
        tx.select().from(knowledgeItems).where(eq(knowledgeItems.userId, userId)).orderBy(desc(knowledgeItems.createdAt)),
      ]);
    const tree = await buildSentenceNotes(
      tx,
      userId,
      sentences,
      cohesions,
      segmentations,
      tenseAnalyses,
      chunkAnalyses,
    );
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
      cohesions: tree.cohesions,
      segmentations: tree.segmentations,
      tenseAnalyses: tree.tenseAnalyses,
      chunkAnalyses: tree.chunkAnalyses,
      knowledge: knowledge.map((k) => ({
        ...k,
        tags: knowledgeTags.get(k.id)?.tags ?? [],
        tagSource: knowledgeTags.get(k.id)?.source ?? ('ai' as TagSource),
      })),
    };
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
