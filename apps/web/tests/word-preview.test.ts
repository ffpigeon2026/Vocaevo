import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '@/db/schema';
import { cards, contents, lexiconItems, reviews, users } from '@/db/schema';
import { addWord, previewWord, refreshWord } from '@/modules/annotations/service';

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

  it('returns lookup data without saving a lexicon item or review cards, then reuses the saved word when added', async () => {
    const preview = await previewWord(userA, {
      contentId: contentA,
      word: '  plateau ',
      context,
    });
    expect(preview.word).toBe('plateau');
    expect(preview.existing).toBeNull();
    expect(preview.lookup).toMatchObject({ word: 'plateau', source: 'demo' });
    expect(preview.lookup?.definition).toContain('平台期');
    expect(preview.lookup?.confusables).toContain('plate');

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

  it('does not cache fallback lookups, retries AI next time, and can refresh a saved fallback word', async () => {
    const previousApiKey = process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = 'test-key';
    let mode: 'fail' | 'ok' = 'fail';
    const aiLookup = {
      word: 'probe',
      phonetic: '/prəʊb/',
      pos: 'n.',
      definition: 'AI 探测；探针',
      confusables: 'prove（证明）vs probe（探针）：拼写相近',
      level: 'CET6',
      sense: '语境中的探测',
      example: 'The probe recovered.',
      collocations: 'space probe',
    };
    const fetchMock = vi.fn(async () => {
      if (mode === 'fail') {
        return new Response(JSON.stringify({ error: { message: 'temporary outage' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(aiLookup) } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const extraContentId = randomUUID();
    try {
      await ownerDb.insert(contents).values({
        id: extraContentId,
        userId: userA,
        title: 'Cache article',
        publishedDate: '2026-12-28',
        body: 'A probe failed then recovered.',
      });

      // AI failure returns the local fallback but must not be cached.
      const first = await previewWord(userA, {
        contentId: extraContentId,
        word: 'probe',
        context: 'A probe failed then recovered.',
      });
      expect(first.lookup).toMatchObject({ source: 'demo' });
      expect(first.lookup?.definition).toContain('本地演示释义');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      mode = 'ok';
      const second = await previewWord(userA, {
        contentId: extraContentId,
        word: 'probe',
        context: 'A probe failed then recovered.',
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(second.lookup).toMatchObject({
        source: 'ai',
        definition: 'AI 探测；探针',
        confusables: 'prove（证明）vs probe（探针）：拼写相近',
        level: 'CET6',
      });

      // Saving while AI is down marks the word pending instead of locking in
      // the fallback definition, and refreshWord repairs it later.
      mode = 'fail';
      const savedDuringOutage = await addWord(userA, {
        contentId: extraContentId,
        word: 'probe outage',
        context: 'A probe outage happened.',
      });
      const [pendingRow] = await ownerDb
        .select()
        .from(lexiconItems)
        .where(eq(lexiconItems.id, savedDuringOutage.id));
      expect(pendingRow?.level).toBe('待 AI 标注');
      expect(pendingRow?.definition).toContain('本地演示释义');

      mode = 'ok';
      const refreshed = await refreshWord(userA, savedDuringOutage.id);
      expect(refreshed).toMatchObject({
        id: savedDuringOutage.id,
        lemma: 'probe outage',
        definition: 'AI 探测；探针',
        confusables: 'prove（证明）vs probe（探针）：拼写相近',
        level: 'CET6',
        status: 'learning',
      });
      await expect(refreshWord(userB, savedDuringOutage.id)).rejects.toThrow('词条不存在');
    } finally {
      vi.unstubAllGlobals();
      if (previousApiKey === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = previousApiKey;
    }
  });
});
