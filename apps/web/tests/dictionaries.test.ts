import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '@/db/schema';
import { contents, users } from '@/db/schema';
import {
  addSentence,
  explainSentence,
  listNotebook,
} from '@/modules/annotations/service';
import {
  createDictionary,
  createDictionaryItem,
  deleteDictionary,
  deleteDictionaryItem,
  listDictionaries,
  updateDictionary,
  updateDictionaryItem,
} from '@/modules/dictionaries/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentA = randomUUID();
const runId = randomUUID().slice(0, 8);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('dictionary management service (DB + RLS)', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `dict-a-${runId}@example.test`, name: 'Dict A' },
      { id: userB, email: `dict-b-${runId}@example.test`, name: 'Dict B' },
    ]);
    await ownerDb.insert(contents).values({
      id: contentA,
      userId: userA,
      title: 'Understanding category test',
      source: 'test',
      publishedDate: '2026-12-31',
      body: 'In the wake of the storm, many people lost their homes.',
    });
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('initializes the built-in sentence understanding category dictionary for each user', async () => {
    const list = await listDictionaries(userA);
    const builtin = list.find((item) => item.key === 'understanding_category');
    expect(builtin).toBeTruthy();
    expect(builtin?.name).toBe('句子理解分类');
    expect(builtin?.builtin).toBe(true);
    expect(builtin?.items.map((item) => item.name)).toEqual([
      '词汇搭配',
      '固定表达',
      '句型框架',
      '交际功能',
      '篇章组织',
      '其他',
    ]);
    // Repeated calls stay idempotent.
    expect((await listDictionaries(userA)).filter((item) => item.key === 'understanding_category')).toHaveLength(1);
  });

  it('supports dictionary and dictionary item CRUD with tenant isolation', async () => {
    await createDictionary(userA, { name: '阅读主题', description: '阅读文章主题' });
    const created = (await listDictionaries(userA)).find((item) => item.name === '阅读主题');
    expect(created?.builtin).toBe(false);
    expect(created?.items).toEqual([]);
    await expect(createDictionary(userA, { name: '阅读主题' })).rejects.toThrow('已存在同名字典');

    await createDictionaryItem(userA, created!.id, {
      name: '科技',
      description: '科技类文章',
    });
    await expect(
      createDictionaryItem(userA, created!.id, { name: '科技' }),
    ).rejects.toThrow('同名字典项');
    const withItem = (await listDictionaries(userA)).find((item) => item.id === created!.id);
    const item = withItem?.items[0];
    expect(item?.name).toBe('科技');

    await updateDictionary(userA, created!.id, { name: '文章主题', description: '更新说明' });
    await updateDictionaryItem(userA, created!.id, item!.id, {
      name: '科技生活',
      description: '科技与生活',
    });
    const updated = (await listDictionaries(userA)).find((item) => item.id === created!.id);
    expect(updated?.name).toBe('文章主题');
    expect(updated?.items[0]?.name).toBe('科技生活');

    // Another tenant cannot see or modify user A's dictionary.
    expect((await listDictionaries(userB)).some((item) => item.id === created!.id)).toBe(false);
    await expect(deleteDictionary(userB, created!.id)).rejects.toThrow('字典不存在');
    await expect(
      updateDictionaryItem(userB, created!.id, item!.id, { name: 'hacked' }),
    ).rejects.toThrow('字典项不存在');

    // The built-in dictionary cannot be deleted.
    const builtin = (await listDictionaries(userA)).find((entry) => entry.key === 'understanding_category');
    await expect(deleteDictionary(userA, builtin!.id)).rejects.toThrow('内置字典不能删除');

    await deleteDictionaryItem(userA, created!.id, item!.id);
    await deleteDictionary(userA, created!.id);
    expect((await listDictionaries(userA)).some((item) => item.id === created!.id)).toBe(false);
  });

  it('passes dictionary categories to the AI and returns the matched category', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  category: '固定表达',
                  translation: '暴风雨过后，许多人失去了家园。',
                  explanation: 'in the wake of 表示“在……之后”。',
                  focusText: 'in the wake of',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await explainSentence(userA, {
      contentId: contentA,
      sentence: 'In the wake of the storm, many people lost their homes.',
      context: 'In the wake of the storm, many people lost their homes.',
      focus: 'in the wake of',
    });

    expect(result.category).toBe('固定表达');
    expect(result.focusText).toBe('In the wake of');
    expect(sentMessages[0]?.content).toContain('词汇搭配、固定表达、句型框架');
    expect(sentMessages[1]?.content).toContain('句子理解分类候选：');
  });

  it('stores the understanding category and keeps it in sync with the dictionary item', async () => {
    const text = 'In the wake of the storm, many people lost their homes.';
    const saved = await addSentence(userA, {
      contentId: contentA,
      text,
      focus: 'in the wake of',
      category: '固定表达',
      translation: '暴风雨过后，许多人失去了家园。',
      explanation: '语块分析',
      context: text,
    });
    expect(saved.understandingId).toBeTruthy();
    expect(saved.category).toBe('固定表达');

    const first = await listNotebook(userA);
    const entry = first.understandings.find((item) => item.id === saved.understandingId);
    expect(entry?.category).toBe('固定表达');
    expect(entry?.focusText).toBe('In the wake of');

    const builtin = (await listDictionaries(userA)).find((item) => item.key === 'understanding_category');
    const category = builtin?.items.find((item) => item.name === '固定表达');
    await updateDictionaryItem(userA, builtin!.id, category!.id, { name: '固定短语' });
    const renamed = await listNotebook(userA);
    expect(
      renamed.understandings.find((item) => item.id === saved.understandingId)?.category,
    ).toBe('固定短语');

    await deleteDictionaryItem(userA, builtin!.id, category!.id);
    const cleared = await listNotebook(userA);
    expect(
      cleared.understandings.find((item) => item.id === saved.understandingId)?.category,
    ).toBeNull();
  });
});
