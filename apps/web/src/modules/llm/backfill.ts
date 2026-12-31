import { and, asc, eq, isNull, like, or } from 'drizzle-orm';
import { contents, lexiconItems, sentenceItems } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import { splitParagraphs } from '@/modules/contents/paragraphs';
import { writeRuntimeLog } from '@/modules/logs/service';
import { resolvePrompt } from '@/modules/prompts/service';
import {
  lookupWordDetailed,
  translateParagraphsDetailed,
  translateSentenceDetailed,
  type LlmFailure,
} from './gateway';

const PENDING_WORD_LEVEL = '待 AI 标注';
const LOCAL_DEFINITION_MARKER = '本地演示释义';
const WORD_BATCH_SIZE = 3;
const SENTENCE_BATCH_SIZE = 4;

export type AiBackfillPending = {
  words: number;
  sentences: number;
  contents: number;
  paragraphs: number;
};

export type AiBackfillProcessed = {
  words: number;
  sentences: number;
  contents: number;
  paragraphs: number;
};

export type AiBackfillStatus = {
  configured: boolean;
  pending: AiBackfillPending;
  /** Pending word entries + sentences + articles (each article counts once). */
  total: number;
};

export type AiBackfillBatchResult = AiBackfillStatus & {
  processed: AiBackfillProcessed;
  failed: boolean;
};

function pendingWordWhere(userId: string) {
  return and(
    eq(lexiconItems.userId, userId),
    or(
      eq(lexiconItems.level, PENDING_WORD_LEVEL),
      like(lexiconItems.definition, `%${LOCAL_DEFINITION_MARKER}%`),
      isNull(lexiconItems.definition),
      eq(lexiconItems.definition, ''),
    ),
  );
}

function pendingSentenceWhere(userId: string) {
  return and(
    eq(sentenceItems.userId, userId),
    or(isNull(sentenceItems.translation), eq(sentenceItems.translation, '')),
  );
}

export function pendingParagraphIndexes(
  row: Pick<typeof contents.$inferSelect, 'body' | 'sourceUrl' | 'paragraphTranslations'>,
): number[] {
  const paragraphs = splitParagraphs(row.body);
  const translations = Array.isArray(row.paragraphTranslations) ? row.paragraphTranslations : [];
  // Only scraped articles (or articles that already have some translations) are auto-translated.
  const shouldTranslate = Boolean(row.sourceUrl) || translations.some((translation) => Boolean(translation?.trim()));
  if (!shouldTranslate) return [];
  return paragraphs
    .map((_, index) => index)
    .filter((index) => !translations[index]?.trim());
}

export async function getAiBackfillStatus(userId: string): Promise<AiBackfillStatus> {
  const pending = await withUserTx(userId, async (tx) => {
    const words = await tx.select({ id: lexiconItems.id }).from(lexiconItems).where(pendingWordWhere(userId));
    const sentences = await tx
      .select({ id: sentenceItems.id })
      .from(sentenceItems)
      .where(pendingSentenceWhere(userId));
    const contentRows = await tx
      .select({
        id: contents.id,
        body: contents.body,
        sourceUrl: contents.sourceUrl,
        paragraphTranslations: contents.paragraphTranslations,
      })
      .from(contents)
      .where(eq(contents.userId, userId));

    let contentCount = 0;
    let paragraphCount = 0;
    for (const row of contentRows) {
      const missing = pendingParagraphIndexes(row);
      if (missing.length) {
        contentCount++;
        paragraphCount += missing.length;
      }
    }
    return {
      words: words.length,
      sentences: sentences.length,
      contents: contentCount,
      paragraphs: paragraphCount,
    } satisfies AiBackfillPending;
  });
  const configured = Boolean(process.env.DEEPSEEK_API_KEY);
  return { configured, pending, total: pending.words + pending.sentences + pending.contents };
}

const activeUsers = new Set<string>();

function failureDetails(failure: LlmFailure | null, fallbackReason: string): Record<string, unknown> {
  return {
    reasonCode: failure?.code ?? 'empty_result',
    reasonMessage: failure?.message ?? fallbackReason,
    httpStatus: failure?.status ?? null,
  };
}

/**
 * Processes one small batch of items waiting for AI completion (pending word
 * lookups, sentence translations, or scraped-article paragraph translations).
 * Returns null when a batch for this user is already running.
 */
export async function runAiBackfillBatch(userId: string): Promise<AiBackfillBatchResult | null> {
  const configured = Boolean(process.env.DEEPSEEK_API_KEY);
  const processed = { words: 0, sentences: 0, contents: 0, paragraphs: 0 };
  if (!configured) {
    const status = await getAiBackfillStatus(userId);
    return { ...status, configured: false, processed, failed: false };
  }
  if (activeUsers.has(userId)) return null;
  activeUsers.add(userId);
  try {
    let failed = false;
    const words = await withUserTx(userId, (tx) =>
      tx
        .select({
          id: lexiconItems.id,
          lemma: lexiconItems.lemma,
          phonetic: lexiconItems.phonetic,
          pos: lexiconItems.pos,
          definition: lexiconItems.definition,
          level: lexiconItems.level,
          context: lexiconItems.context,
          sourceTitle: lexiconItems.sourceTitle,
        })
        .from(lexiconItems)
        .where(pendingWordWhere(userId))
        .orderBy(asc(lexiconItems.createdAt))
        .limit(WORD_BATCH_SIZE),
    );

    if (words.length) {
      const prompt = await resolvePrompt(userId, 'word_lookup');
      const updates: Array<{
        id: string;
        phonetic: string | null;
        pos: string | null;
        definition: string;
        confusables: string | null;
        level: string;
      }> = [];
      for (const word of words) {
        const { lookup, failure } = await lookupWordDetailed(
          word.lemma,
          word.context?.trim() || word.sourceTitle?.trim() || word.lemma,
          prompt,
        );
        if (failure || lookup.source !== 'ai') {
          failed = true;
          const reason = failure?.message ?? 'AI 未返回有效结果';
          await writeRuntimeLog(userId, {
            level: 'error',
            category: 'ai_backfill',
            event: 'ai_backfill.word_failed',
            message: `词条「${word.lemma}」AI 补全失败：${reason}`,
            details: {
              kind: 'word',
              itemId: word.id,
              lemma: word.lemma,
              ...failureDetails(failure, reason),
            },
          });
          break;
        }
        updates.push({
          id: word.id,
          phonetic: lookup.phonetic.trim() || word.phonetic,
          pos: lookup.pos.trim() || word.pos,
          definition: lookup.definition.trim() || word.definition || lookup.definition,
          confusables: lookup.confusables.trim() || null,
          level: lookup.level.trim() || '通用',
        });
      }
      if (updates.length) {
        await withUserTx(userId, async (tx) => {
          for (const update of updates) {
            await tx
              .update(lexiconItems)
              .set({
                phonetic: update.phonetic,
                pos: update.pos,
                definition: update.definition,
                confusables: update.confusables,
                level: update.level,
                updatedAt: new Date(),
              })
              .where(and(eq(lexiconItems.id, update.id), eq(lexiconItems.userId, userId)));
          }
        });
        processed.words = updates.length;
      }
    } else {
      const sentences = await withUserTx(userId, (tx) =>
        tx
          .select({ id: sentenceItems.id, text: sentenceItems.text })
          .from(sentenceItems)
          .where(pendingSentenceWhere(userId))
          .orderBy(asc(sentenceItems.createdAt))
          .limit(SENTENCE_BATCH_SIZE),
      );

      if (sentences.length) {
        const prompt = await resolvePrompt(userId, 'sentence_translate');
        const updates: Array<{ id: string; translation: string }> = [];
        for (const sentence of sentences) {
          const { translation, failure } = await translateSentenceDetailed(sentence.text, prompt);
          if (failure || !translation) {
            failed = true;
            const reason = failure?.message ?? 'AI 未返回译文';
            await writeRuntimeLog(userId, {
              level: 'error',
              category: 'ai_backfill',
              event: 'ai_backfill.sentence_failed',
              message: `句子 AI 翻译失败：${reason}`,
              details: {
                kind: 'sentence',
                itemId: sentence.id,
                text: sentence.text.slice(0, 180),
                ...failureDetails(failure, reason),
              },
            });
            break;
          }
          updates.push({ id: sentence.id, translation });
        }
        if (updates.length) {
          await withUserTx(userId, async (tx) => {
            for (const update of updates) {
              await tx
                .update(sentenceItems)
                .set({ translation: update.translation, updatedAt: new Date() })
                .where(and(eq(sentenceItems.id, update.id), eq(sentenceItems.userId, userId)));
            }
          });
          processed.sentences = updates.length;
        }
      } else {
        const contentRows = await withUserTx(userId, (tx) =>
          tx
            .select({
              id: contents.id,
              title: contents.title,
              body: contents.body,
              sourceUrl: contents.sourceUrl,
              paragraphTranslations: contents.paragraphTranslations,
            })
            .from(contents)
            .where(eq(contents.userId, userId))
            .orderBy(asc(contents.createdAt)),
        );
        const target = contentRows.find((row) => pendingParagraphIndexes(row).length > 0);
        if (target) {
          const paragraphs = splitParagraphs(target.body);
          const existing = Array.isArray(target.paragraphTranslations) ? target.paragraphTranslations : [];
          const missingIndexes = pendingParagraphIndexes(target);
          const missingTexts = missingIndexes.map((index) => paragraphs[index]!);
          const prompt = await resolvePrompt(userId, 'paragraph_translate');
          const { translations, failures } = await translateParagraphsDetailed(missingTexts, prompt);
          const merged: Array<string | null> = paragraphs.map((_, index) =>
            existing[index]?.trim() ? existing[index]! : null,
          );
          let added = 0;
          missingIndexes.forEach((paragraphIndex, offset) => {
            const translation = translations[offset]?.trim();
            if (translation) {
              merged[paragraphIndex] = translation;
              added++;
            }
          });
          const firstFailure = failures[0] ?? null;
          if (added === 0) {
            failed = true;
            const reason = firstFailure?.message ?? 'AI 未返回可用译文';
            await writeRuntimeLog(userId, {
              level: 'error',
              category: 'ai_backfill',
              event: 'ai_backfill.article_failed',
              message: `文章「${target.title}」段落 AI 翻译失败：${reason}`,
              details: {
                kind: 'article',
                contentId: target.id,
                title: target.title,
                missingParagraphs: missingIndexes.length,
                translatedParagraphs: 0,
                failureCount: failures.length,
                ...failureDetails(firstFailure, reason),
              },
            });
          } else if (failures.length) {
            const reason = firstFailure?.message ?? 'AI 未返回可用译文';
            await writeRuntimeLog(userId, {
              level: 'warn',
              category: 'ai_backfill',
              event: 'ai_backfill.article_partial',
              message: `文章「${target.title}」部分段落 AI 翻译失败：${reason}`,
              details: {
                kind: 'article',
                contentId: target.id,
                title: target.title,
                missingParagraphs: missingIndexes.length,
                translatedParagraphs: added,
                failureCount: failures.length,
                ...failureDetails(firstFailure, reason),
              },
            });
          }
          if (added > 0) {
            await withUserTx(userId, async (tx) => {
              await tx
                .update(contents)
                .set({ paragraphTranslations: merged, updatedAt: new Date() })
                .where(and(eq(contents.id, target.id), eq(contents.userId, userId)));
            });
            processed.contents = 1;
            processed.paragraphs = added;
          }
        }
      }
    }

    const status = await getAiBackfillStatus(userId);
    const processedTotal = processed.words + processed.sentences + processed.contents;
    if (processedTotal > 0 && status.total === 0) {
      await writeRuntimeLog(userId, {
        level: 'info',
        category: 'ai_backfill',
        event: 'ai_backfill.completed',
        message: `AI 待补全队列已处理完（最后一批：词条 ${processed.words} 个、句子 ${processed.sentences} 个、文章 ${processed.contents} 篇 / ${processed.paragraphs} 段）`,
        details: { lastBatch: processed },
      });
    }
    return { ...status, configured: true, processed, failed };
  } finally {
    activeUsers.delete(userId);
  }
}
