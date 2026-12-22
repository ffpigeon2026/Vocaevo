import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '@/db/schema';
import { contents, lexiconItems, sentenceItems, users } from '@/db/schema';
import { getAiBackfillStatus, pendingParagraphIndexes, runAiBackfillBatch } from '@/modules/llm/backfill';
import { listRuntimeLogs } from '@/modules/logs/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userId = randomUUID();
const otherUserId = randomUUID();
const runId = randomUUID().slice(0, 8);
let contentId = '';

function llmResponse(payload: unknown): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeAll(async () => {
  await ownerDb.delete(users).where(inArray(users.id, [userId, otherUserId]));
  await ownerDb.insert(users).values([
    { id: userId, email: `backfill-${runId}@example.test`, name: 'Backfill User' },
    { id: otherUserId, email: `backfill-other-${runId}@example.test`, name: 'Other User' },
  ]);
  await ownerDb.insert(lexiconItems).values({
    userId,
    lemma: 'serendipity',
    definition: 'serendipity（本地演示释义；配置 DEEPSEEK_API_KEY 后由 AI 按语境生成）',
    level: '待 AI 标注',
    context: 'Discovering new words is a kind of serendipity.',
    sourceTitle: 'Pending article',
  });
  await ownerDb.insert(sentenceItems).values({
    userId,
    text: 'This sentence has no translation yet.',
  });
  const [content] = await ownerDb
    .insert(contents)
    .values({
      userId,
      title: 'Pending translations',
      source: 'Silicon Republic',
      sourceUrl: 'https://example.com/pending-article',
      publishedDate: '2026-12-22',
      body: 'First paragraph of the article.\n\nSecond paragraph of the article.',
    })
    .returning({ id: contents.id });
  contentId = content!.id;
  // Manual articles without a source URL are not auto-translated.
  await ownerDb.insert(contents).values({
    userId,
    title: 'Manual paste without translation',
    source: '手动粘贴',
    publishedDate: '2026-12-22',
    body: 'Manual paragraph one.\n\nManual paragraph two.',
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await ownerDb.delete(users).where(inArray(users.id, [userId, otherUserId]));
  await ownerSql.end();
});

describe('AI backfill for items waiting for the LLM', () => {
  it('detects pending scraped paragraphs and ignores manual articles', () => {
    expect(
      pendingParagraphIndexes({
        body: 'One.\n\nTwo.',
        sourceUrl: 'https://example.com/a',
        paragraphTranslations: [],
      }),
    ).toEqual([0, 1]);
    expect(
      pendingParagraphIndexes({
        body: 'One.\n\nTwo.',
        sourceUrl: 'https://example.com/a',
        paragraphTranslations: ['译文一', null],
      }),
    ).toEqual([1]);
    expect(
      pendingParagraphIndexes({
        body: 'One.\n\nTwo.',
        sourceUrl: null,
        paragraphTranslations: [],
      }),
    ).toEqual([]);
  });

  it('backfills pending words, sentence translations and scraped paragraph translations', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      const system = body.messages[0]?.content ?? '';
      const user = body.messages[1]?.content ?? '';
      if (system.includes('learner dictionary')) {
        return llmResponse({
          word: 'serendipity',
          phonetic: '/ˌserənˈdɪpəti/',
          pos: 'n.',
          definition: '意外发现珍奇事物的能力；机缘巧合',
          level: 'CET6 · 雅思',
          sense: '语境中指偶遇新词的好运。',
          example: 'Finding the book was pure serendipity.',
          collocations: 'a moment of serendipity',
        });
      }
      if (system.includes('Translate the English sentence')) {
        return llmResponse({ translation: '这句话还没有译文。' });
      }
      if (system.includes('professional English-to-Chinese translator')) {
        const payload = JSON.parse(user) as { paragraphs: string[] };
        return llmResponse({ translations: payload.paragraphs.map((p) => `中文：${p}`) });
      }
      throw new Error('unexpected LLM prompt');
    });
    vi.stubGlobal('fetch', fetchMock);

    vi.stubEnv('DEEPSEEK_API_KEY', '');
    const unconfigured = await getAiBackfillStatus(userId);
    expect(unconfigured).toMatchObject({
      configured: false,
      pending: { words: 1, sentences: 1, contents: 1, paragraphs: 2 },
      total: 3,
    });
    const skipped = await runAiBackfillBatch(userId);
    expect(skipped?.processed).toEqual({ words: 0, sentences: 0, contents: 0, paragraphs: 0 });
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const configured = await getAiBackfillStatus(userId);
    expect(configured).toMatchObject({
      configured: true,
      pending: { words: 1, sentences: 1, contents: 1, paragraphs: 2 },
      total: 3,
    });

    const wordBatch = await runAiBackfillBatch(userId);
    expect(wordBatch?.processed).toEqual({ words: 1, sentences: 0, contents: 0, paragraphs: 0 });
    expect(wordBatch?.pending).toEqual({ words: 0, sentences: 1, contents: 1, paragraphs: 2 });

    const sentenceBatch = await runAiBackfillBatch(userId);
    expect(sentenceBatch?.processed).toEqual({ words: 0, sentences: 1, contents: 0, paragraphs: 0 });
    expect(sentenceBatch?.pending).toEqual({ words: 0, sentences: 0, contents: 1, paragraphs: 2 });

    const contentBatch = await runAiBackfillBatch(userId);
    expect(contentBatch?.processed).toEqual({ words: 0, sentences: 0, contents: 1, paragraphs: 2 });
    expect(contentBatch?.total).toBe(0);
    expect(contentBatch?.pending).toEqual({ words: 0, sentences: 0, contents: 0, paragraphs: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [word] = await ownerDb.select().from(lexiconItems).where(eq(lexiconItems.userId, userId));
    expect(word?.definition).toBe('意外发现珍奇事物的能力；机缘巧合');
    expect(word?.level).toBe('CET6 · 雅思');
    expect(word?.phonetic).toBe('/ˌserənˈdɪpəti/');

    const [sentence] = await ownerDb.select().from(sentenceItems).where(eq(sentenceItems.userId, userId));
    expect(sentence?.translation).toBe('这句话还没有译文。');

    const [content] = await ownerDb.select().from(contents).where(eq(contents.id, contentId));
    expect(content?.paragraphTranslations).toEqual([
      '中文：First paragraph of the article.',
      '中文：Second paragraph of the article.',
    ]);
  });

  it('records the AI failure reason in tenant-private runtime logs', async () => {
    await ownerDb.insert(lexiconItems).values({
      userId,
      lemma: 'obfuscate',
      definition: 'obfuscate（本地演示释义；配置 DEEPSEEK_API_KEY 后由 AI 按语境生成）',
      level: '待 AI 标注',
      context: 'The report tried to obfuscate the numbers.',
    });
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('DEEPSEEK_API_KEY', 'bad-key');

    const result = await runAiBackfillBatch(userId);

    expect(result?.failed).toBe(true);
    expect(result?.processed).toEqual({ words: 0, sentences: 0, contents: 0, paragraphs: 0 });
    expect(result?.pending.words).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const logs = await listRuntimeLogs(userId, 20);
    const failure = logs.find((log) => log.event === 'ai_backfill.word_failed');
    expect(failure).toBeTruthy();
    expect(failure?.level).toBe('error');
    expect(failure?.category).toBe('ai_backfill');
    expect(failure?.message).toContain('obfuscate');
    expect(failure?.message).toContain('HTTP 401');
    expect(failure?.message).toContain('Invalid API key');
    expect(failure?.details).toMatchObject({
      kind: 'word',
      lemma: 'obfuscate',
      reasonCode: 'http_error',
      httpStatus: 401,
    });
    // Other tenants cannot see this log.
    expect((await listRuntimeLogs(otherUserId, 20)).find((log) => log.id === failure?.id)).toBeUndefined();
  });
});
