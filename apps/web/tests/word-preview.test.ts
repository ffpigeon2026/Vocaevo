import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { cards, contents, lexiconItems, reviews, users } from '@/db/schema';
import { addWord, previewWord } from '@/modules/annotations/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentA = randomUUID();
const runId = randomUUID().slice(0, 8);
const context = 'Most learners hit a plateau a few months in, when progress becomes invisible.';

describe('word preview before adding to lexicon', () => {
  const originalApiKey = process.env.DEEPSEEK_API_KEY;

  beforeAll(async () => {
    delete process.env.DEEPSEEK_API_KEY;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `preview-a-${runId}@example.test`, name: 'Preview A' },
      { id: userB, email: `preview-b-${runId}@example.test`, name: 'Preview B' },
    ]);
    await ownerDb.insert(contents).values({
      id: contentA,
      userId: userA,
      title: 'Preview article',
      publishedDate: '2026-12-28',
      body: `${context}\n\nFluency grows with deliberate practice over time.`,
    });
  });

  afterAll(async () => {
    if (originalApiKey !== undefined) process.env.DEEPSEEK_API_KEY = originalApiKey;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('returns lookup data without saving a lexicon item or review cards, then reuses it when added', async () => {
    const preview = await previewWord(userA, {
      contentId: contentA,
      word: '  plateau ',
      context,
    });
    expect(preview.word).toBe('plateau');
    expect(preview.existing).toBeNull();
    expect(preview.lookup).toMatchObject({ word: 'plateau', source: 'demo' });
    expect(preview.lookup?.definition).toContain('平台期');

    const lexiconBefore = await ownerDb
      .select()
      .from(lexiconItems)
      .where(and(eq(lexiconItems.userId, userA), eq(lexiconItems.contentId, contentA)));
    expect(lexiconBefore).toEqual([]);
    const cardsBefore = await ownerDb
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userA), eq(cards.materialType, 'word')));
    expect(cardsBefore).toEqual([]);
    const reviewsBefore = await ownerDb.select().from(reviews).where(eq(reviews.userId, userA));
    expect(reviewsBefore).toEqual([]);

    const added = await addWord(userA, {
      contentId: contentA,
      word: 'plateau',
      context,
    });
    expect(added.existed).toBe(false);

    const previewAfter = await previewWord(userA, {
      contentId: contentA,
      word: 'plateau',
      context,
    });
    expect(previewAfter.existing).toMatchObject({
      id: added.id,
      lemma: 'plateau',
      encounterCount: 1,
    });
    expect(previewAfter.lookup).toBeNull();
  });

  it('validates input, content ownership and length', async () => {
    await expect(
      previewWord(userA, { contentId: contentA, word: '   ' }),
    ).rejects.toThrow('请选择要查看的单词或短语');
    await expect(
      previewWord(userA, { contentId: contentA, word: 'x'.repeat(101) }),
    ).rejects.toThrow('词条太长');
    await expect(
      previewWord(userB, { contentId: contentA, word: 'plateau' }),
    ).rejects.toThrow('文章不存在');
  });
});
