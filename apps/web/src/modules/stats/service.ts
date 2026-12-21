import { and, count, desc, eq, lte, sql } from 'drizzle-orm';
import {
  cards,
  contents,
  knowledgeItems,
  lexiconItems,
  materialTags,
  reviews,
  sentenceItems,
  tags,
} from '@/db/schema';
import { withUserTx } from '@/db/tenant';

export type Overview = {
  contents: number;
  words: number;
  masteredWords: number;
  sentences: number;
  knowledge: number;
  tags: number;
  dueCards: number;
  reviewsCompleted: number;
  reviewedCards: number;
  wordsByStatus: Record<string, number>;
};

export async function getOverview(userId: string): Promise<Overview> {
  return withUserTx(userId, async (tx) => {
    const [
      [contentCount],
      [wordCount],
      [sentenceCount],
      [knowledgeCount],
      [tagCount],
      [dueCount],
      [reviewCount],
      [reviewedCardCount],
      statuses,
    ] = await Promise.all([
      tx.select({ value: count() }).from(contents).where(eq(contents.userId, userId)),
      tx.select({ value: count() }).from(lexiconItems).where(eq(lexiconItems.userId, userId)),
      tx.select({ value: count() }).from(sentenceItems).where(eq(sentenceItems.userId, userId)),
      tx.select({ value: count() }).from(knowledgeItems).where(eq(knowledgeItems.userId, userId)),
      tx.select({ value: count() }).from(tags).where(eq(tags.userId, userId)),
      tx
        .select({ value: count() })
        .from(cards)
        .where(and(eq(cards.userId, userId), lte(cards.due, new Date()))),
      tx.select({ value: count() }).from(reviews).where(eq(reviews.userId, userId)),
      tx
        .select({ value: sql<number>`count(distinct ${cards.materialId})::int` })
        .from(cards)
        .where(and(eq(cards.userId, userId), sql`${cards.reps} > 0`)),
      tx
        .select({ status: lexiconItems.status, value: count() })
        .from(lexiconItems)
        .where(eq(lexiconItems.userId, userId))
        .groupBy(lexiconItems.status),
    ]);
    const wordsByStatus: Record<string, number> = {};
    for (const row of statuses) wordsByStatus[row.status] = Number(row.value);
    const words = Number(wordCount?.value ?? 0);
    const masteredWords = wordsByStatus.mastered ?? 0;
    return {
      contents: Number(contentCount?.value ?? 0),
      words,
      masteredWords,
      sentences: Number(sentenceCount?.value ?? 0),
      knowledge: Number(knowledgeCount?.value ?? 0),
      tags: Number(tagCount?.value ?? 0),
      dueCards: Number(dueCount?.value ?? 0),
      reviewsCompleted: Number(reviewCount?.value ?? 0),
      reviewedCards: Number(reviewedCardCount?.value ?? 0),
      wordsByStatus,
    };
  });
}

export type TagUsageRow = {
  tagId: string;
  name: string;
  rootKey: string | null;
  usage: number;
  materialTypes: string[];
};

export async function getTagUsage(userId: string): Promise<TagUsageRow[]> {
  return withUserTx(userId, async (tx) => {
    const rows = await tx
      .select({
        tagId: materialTags.tagId,
        name: tags.name,
        rootKey: tags.rootKey,
        usage: sql<number>`count(*)::int`,
        materialTypes: sql<string[]>`array_agg(distinct ${materialTags.materialType})`,
      })
      .from(materialTags)
      .innerJoin(tags, eq(materialTags.tagId, tags.id))
      .where(eq(materialTags.userId, userId))
      .groupBy(materialTags.tagId, tags.name, tags.rootKey)
      .orderBy(desc(sql`count(*)`));
    return rows.map((r) => ({ ...r, usage: Number(r.usage), materialTypes: r.materialTypes ?? [] }));
  });
}

export async function getRecentContents(userId: string, limit = 3) {
  return withUserTx(userId, async (tx) =>
    tx
      .select({
        id: contents.id,
        title: contents.title,
        source: contents.source,
        publishedDate: contents.publishedDate,
        progress: contents.progress,
        wordCount: contents.wordCount,
      })
      .from(contents)
      .where(eq(contents.userId, userId))
      .orderBy(desc(contents.publishedDate), desc(contents.createdAt))
      .limit(limit),
  );
}
