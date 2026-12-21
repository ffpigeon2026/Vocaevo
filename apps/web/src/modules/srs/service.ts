import { and, asc, eq, lte } from 'drizzle-orm';
import { fsrs, generatorParameters, type Card, type Grade, type State } from 'ts-fsrs';
import { cards, lexiconItems, reviews } from '@/db/schema';
import { withUserTx } from '@/db/tenant';

const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));

export type DueCard = {
  cardId: string;
  materialType: string;
  materialId: string;
  lemma: string;
  phonetic: string | null;
  pos: string | null;
  definition: string | null;
  userDefinition: string | null;
  context: string | null;
  sourceTitle: string | null;
};

export async function getDueQueue(userId: string): Promise<DueCard[]> {
  return withUserTx(userId, async (tx) => {
    const rows = await tx
      .select({
        cardId: cards.id,
        materialType: cards.materialType,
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
      .where(and(eq(cards.userId, userId), eq(cards.materialType, 'word'), lte(cards.due, new Date())))
      .orderBy(asc(cards.due), asc(cards.createdAt));
    return rows;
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
