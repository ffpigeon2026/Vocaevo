import { and, asc, eq, lte } from 'drizzle-orm';
import { fsrs, generatorParameters, type Card, type Grade, type State } from 'ts-fsrs';
import {
  cards,
  dictionaryItems,
  lexiconItems,
  reviews,
  sentenceItems,
  understandingItems,
} from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import type { DueCardDto } from '@/shared/dto';

const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));

export async function getDueQueue(userId: string): Promise<DueCardDto[]> {
  return withUserTx(userId, async (tx) => {
    const now = new Date();
    const [wordRows, sentenceRows, understandingRows] = await Promise.all([
      tx
        .select({
          cardId: cards.id,
          due: cards.due,
          createdAt: cards.createdAt,
          materialId: cards.materialId,
          lemma: lexiconItems.lemma,
          phonetic: lexiconItems.phonetic,
          pos: lexiconItems.pos,
          definition: lexiconItems.definition,
          userDefinition: lexiconItems.userDefinition,
          context: lexiconItems.context,
          sourceTitle: lexiconItems.sourceTitle,
        })
        .from(cards)
        .innerJoin(lexiconItems, eq(cards.materialId, lexiconItems.id))
        .where(and(eq(cards.userId, userId), eq(cards.materialType, 'word'), lte(cards.due, now)))
        .orderBy(asc(cards.due), asc(cards.createdAt)),
      tx
        .select({
          cardId: cards.id,
          due: cards.due,
          createdAt: cards.createdAt,
          materialId: sentenceItems.id,
          text: sentenceItems.text,
          translation: sentenceItems.translation,
          context: sentenceItems.context,
          sourceTitle: sentenceItems.sourceTitle,
        })
        .from(cards)
        .innerJoin(sentenceItems, eq(cards.materialId, sentenceItems.id))
        .where(
          and(
            eq(cards.userId, userId),
            eq(cards.materialType, 'sentence'),
            lte(cards.due, now),
          ),
        )
        .orderBy(asc(cards.due), asc(cards.createdAt)),
      tx
        .select({
          sentenceId: understandingItems.sentenceId,
          id: understandingItems.id,
          explanation: understandingItems.explanation,
          focus: understandingItems.focus,
          category: dictionaryItems.name,
        })
        .from(understandingItems)
        .leftJoin(dictionaryItems, eq(understandingItems.categoryId, dictionaryItems.id))
        .where(eq(understandingItems.userId, userId))
        .orderBy(asc(understandingItems.createdAt)),
    ]);
    const understandingsBySentence = new Map<
      string,
      Array<{ id: string; focus: string; category: string | null; explanation: string | null }>
    >();
    for (const row of understandingRows) {
      const list = understandingsBySentence.get(row.sentenceId) ?? [];
      list.push({
        id: row.id,
        focus: row.focus,
        category: row.category ?? null,
        explanation: row.explanation,
      });
      understandingsBySentence.set(row.sentenceId, list);
    }
    const entries: Array<{ due: Date; createdAt: Date; card: DueCardDto }> = [];
    for (const row of wordRows) {
      entries.push({
        due: row.due,
        createdAt: row.createdAt,
        card: {
          kind: 'word',
          cardId: row.cardId,
          materialId: row.materialId,
          lemma: row.lemma,
          phonetic: row.phonetic,
          pos: row.pos,
          definition: row.definition,
          userDefinition: row.userDefinition,
          context: row.context,
          sourceTitle: row.sourceTitle,
        },
      });
    }
    for (const row of sentenceRows) {
      const understandings = understandingsBySentence.get(row.materialId) ?? [];
      entries.push({
        due: row.due,
        createdAt: row.createdAt,
        card: {
          kind: 'sentence',
          cardId: row.cardId,
          materialId: row.materialId,
          text: row.text,
          translation: row.translation,
          understandings,
          context: row.context,
          sourceTitle: row.sourceTitle,
        },
      });
    }
    entries.sort(
      (a, b) =>
        a.due.getTime() - b.due.getTime() ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
    return entries.map((entry) => entry.card);
  });
}

export async function rateCard(userId: string, cardId: string, rating: number): Promise<{ due: string; state: number }> {
  if (![1, 2, 3, 4].includes(rating)) throw new Error('评分必须是 1–4');
  return withUserTx(userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(cards)
      .where(and(eq(cards.id, cardId), eq(cards.userId, userId)))
      .limit(1);
    if (!row) throw new Error('复习卡片不存在');
    const now = new Date();
    const current: Card = {
      due: row.due,
      stability: row.stability,
      difficulty: row.difficulty,
      scheduled_days: row.scheduledDays,
      learning_steps: row.learningSteps,
      reps: row.reps,
      lapses: row.lapses,
      state: row.state as State,
      last_review: row.lastReview ?? undefined,
    };
    const next = scheduler.next(current, now, rating as Grade);
    const nextCard = next.card;
    const elapsedDays = row.lastReview ? Math.max(0, (now.getTime() - row.lastReview.getTime()) / 86_400_000) : 0;
    await tx
      .update(cards)
      .set({
        state: nextCard.state,
        due: nextCard.due,
        stability: nextCard.stability,
        difficulty: nextCard.difficulty,
        elapsedDays,
        scheduledDays: nextCard.scheduled_days,
        learningSteps: nextCard.learning_steps,
        reps: nextCard.reps,
        lapses: nextCard.lapses,
        lastReview: nextCard.last_review ?? now,
        updatedAt: now,
      })
      .where(and(eq(cards.id, cardId), eq(cards.userId, userId)));
    await tx.insert(reviews).values({
      userId,
      cardId,
      rating,
      state: nextCard.state,
      due: nextCard.due,
      stability: nextCard.stability,
      difficulty: nextCard.difficulty,
      elapsedDays,
      scheduledDays: nextCard.scheduled_days,
      log: JSON.parse(JSON.stringify(next.log)) as Record<string, unknown>,
      reviewedAt: now,
    });
    return { due: nextCard.due.toISOString(), state: nextCard.state };
  });
}
