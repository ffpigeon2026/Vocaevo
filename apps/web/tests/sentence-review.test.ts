import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { cards, contents, reviews, users } from '@/db/schema';
import {
  addSentence,
  deleteSentence,
  saveTenseAnalysis,
} from '@/modules/annotations/service';
import { getDueQueue, rateCard } from '@/modules/srs/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentA = randomUUID();
const runId = randomUUID().slice(0, 8);

describe('sentence FSRS review cards', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `sreview-a-${runId}@example.test`, name: 'Sentence Review A' },
      { id: userB, email: `sreview-b-${runId}@example.test`, name: 'Sentence Review B' },
    ]);
    await ownerDb.insert(contents).values({
      id: contentA,
      userId: userA,
      title: 'Sentence review article',
      publishedDate: '2026-12-31',
      body: 'In the wake of the storm, many people lost their homes.',
    });
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('creates a sentence review card, exposes it in the due queue, and removes it with the sentence', async () => {
    const text = 'In the wake of the storm, many people lost their homes.';
    const translation = '暴风雨过后，许多人失去了家园。';
    const explanation = 'in the wake of 表示“在……之后”。';
    const created = await addSentence(userA, {
      contentId: contentA,
      text,
      translation,
      explanation,
      focus: 'in the wake of',
      focusText: 'in the wake of',
    });
    const [card] = await ownerDb
      .select()
      .from(cards)
      .where(
        and(
          eq(cards.userId, userA),
          eq(cards.materialType, 'sentence'),
          eq(cards.materialId, created.id),
        ),
      );
    expect(card).toBeTruthy();

    const queue = await getDueQueue(userA);
    const sentenceCard = queue.find(
      (item) => item.kind === 'sentence' && item.materialId === created.id,
    );
    expect(sentenceCard).toMatchObject({
      kind: 'sentence',
      text,
      translation,
      sourceTitle: 'Sentence review article',
    });
    expect(sentenceCard?.kind === 'sentence' ? sentenceCard.understandings : []).toEqual([
      expect.objectContaining({
        focus: 'in the wake of',
        explanation,
      }),
    ]);

    // Saving the same sentence again updates content without duplicating the card.
    await addSentence(userA, {
      contentId: contentA,
      text,
      explanation: '更新后的句子解析',
    });
    const sentenceCards = await ownerDb
      .select()
      .from(cards)
      .where(
        and(
          eq(cards.userId, userA),
          eq(cards.materialType, 'sentence'),
          eq(cards.materialId, created.id),
        ),
      );
    expect(sentenceCards).toHaveLength(1);

    const rated = await rateCard(userA, card!.id, 3);
    expect(new Date(rated.due).getTime()).toBeGreaterThan(Date.now());
    expect(
      (await getDueQueue(userA)).some(
        (item) => item.kind === 'sentence' && item.materialId === created.id,
      ),
    ).toBe(false);
    expect(
      await ownerDb
        .select()
        .from(reviews)
        .where(and(eq(reviews.userId, userA), eq(reviews.cardId, card!.id))),
    ).toHaveLength(1);

    // Other tenants never see this sentence card.
    expect((await getDueQueue(userB)).some((item) => item.materialId === created.id)).toBe(false);

    await deleteSentence(userA, created.id);
    expect(
      await ownerDb
        .select()
        .from(cards)
        .where(
          and(
            eq(cards.userId, userA),
            eq(cards.materialType, 'sentence'),
            eq(cards.materialId, created.id),
          ),
        ),
    ).toEqual([]);
    expect(
      await ownerDb.select().from(reviews).where(eq(reviews.cardId, card!.id)),
    ).toEqual([]);
  });

  it('creates a sentence review card for parent sentences created by sentence child notes', async () => {
    const text = 'A parent sentence created through tense notes.';
    const tense = await saveTenseAnalysis(userA, {
      contentId: contentA,
      text,
      focus: '一般过去时',
      analysis: '时态解析',
      context: text,
    });
    const cardRows = await ownerDb
      .select()
      .from(cards)
      .where(
        and(
          eq(cards.userId, userA),
          eq(cards.materialType, 'sentence'),
          eq(cards.materialId, tense.sentenceId),
        ),
      );
    expect(cardRows).toHaveLength(1);
    expect(
      (await getDueQueue(userA)).some(
        (item) => item.kind === 'sentence' && item.materialId === tense.sentenceId,
      ),
    ).toBe(true);
    await deleteSentence(userA, tense.sentenceId);
  });
});
