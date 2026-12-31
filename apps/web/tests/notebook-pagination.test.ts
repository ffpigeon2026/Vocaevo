import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import {
  knowledgeItems,
  lexiconItems,
  materialTags,
  segmentationItems,
  sentenceItems,
  tags,
  tenseItems,
  understandingItems,
  users,
} from '@/db/schema';
import {
  getNotebookUnderstanding,
  listNotebookKnowledgePage,
  listNotebookSentencePage,
  listNotebookWordsPage,
} from '@/modules/annotations/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const runId = randomUUID().slice(0, 8);
const tagId = randomUUID();
const wordIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const sentenceIds = [randomUUID(), randomUUID(), randomUUID()];
const understandingIds = [randomUUID(), randomUUID(), randomUUID()];
const segmentationIds = [randomUUID(), randomUUID(), randomUUID()];
const tenseIds = [randomUUID(), randomUUID(), randomUUID()];
const knowledgeIds = [randomUUID(), randomUUID(), randomUUID()];

describe('notebook backend pagination', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `page-a-${runId}@example.test`, name: 'Page A' },
      { id: userB, email: `page-b-${runId}@example.test`, name: 'Page B' },
    ]);
    await ownerDb.insert(tags).values({ id: tagId, userId: userA, name: '分页标签' });
    await ownerDb.insert(lexiconItems).values(
      ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].map((lemma, index) => ({
        id: wordIds[index]!,
        userId: userA,
        lemma,
        definition: index === 0 ? 'alpha 的释义' : `${lemma} 的释义`,
        status: index < 2 ? 'mastered' : 'learning',
        context: `context ${lemma}`,
      })),
    );
    await ownerDb.insert(materialTags).values({
      userId: userA,
      materialType: 'word',
      materialId: wordIds[0]!,
      tagId,
      source: 'user',
    });
    await ownerDb.insert(sentenceItems).values([
      {
        id: sentenceIds[0]!,
        userId: userA,
        text: 'First sentence for pagination.',
        translation: '第一句',
        sourceTitle: 'Pagination article',
      },
      {
        id: sentenceIds[1]!,
        userId: userA,
        text: 'Second sentence for pagination.',
        translation: '第二句',
        sourceTitle: 'Pagination article',
      },
      {
        id: sentenceIds[2]!,
        userId: userA,
        text: 'Third sentence for pagination.',
        translation: '第三句',
        sourceTitle: 'Pagination article',
      },
    ]);
    await ownerDb.insert(materialTags).values({
      userId: userA,
      materialType: 'sentence',
      materialId: sentenceIds[0]!,
      tagId,
      source: 'user',
    });
    await ownerDb.insert(understandingItems).values([
      {
        id: understandingIds[0]!,
        userId: userA,
        sentenceId: sentenceIds[0]!,
        text: 'First sentence for pagination.',
        focus: 'focus alpha',
        explanation: '解析一',
      },
      {
        id: understandingIds[1]!,
        userId: userA,
        sentenceId: sentenceIds[0]!,
        text: 'First sentence for pagination.',
        focus: 'focus beta',
        explanation: '解析二',
      },
      {
        id: understandingIds[2]!,
        userId: userA,
        sentenceId: sentenceIds[1]!,
        text: 'Second sentence for pagination.',
        focus: 'focus gamma',
        explanation: '解析三',
      },
    ]);
    await ownerDb.insert(segmentationItems).values(
      [0, 1, 2].map((index) => ({
        id: segmentationIds[index]!,
        userId: userA,
        sentenceId: sentenceIds[index]!,
        text: `${['First', 'Second', 'Third'][index]} sentence for pagination.`,
        parts: ['part one', 'part two'],
        context: 'seg context',
      })),
    );
    await ownerDb.insert(tenseItems).values(
      [0, 1, 2].map((index) => ({
        id: tenseIds[index]!,
        userId: userA,
        sentenceId: sentenceIds[index]!,
        text: `${['First', 'Second', 'Third'][index]} sentence for pagination.`,
        focus: ['一般过去时', '被动语态', '现在完成时'][index]!,
        analysis: `时态解析 ${index + 1}`,
      })),
    );
    await ownerDb.insert(knowledgeItems).values(
      [0, 1, 2].map((index) => ({
        id: knowledgeIds[index]!,
        userId: userA,
        quote: `quote ${index + 1}`,
        source: '自动生成',
        aiOptions: ['文化背景'],
        aiBlocks: [{ type: '文化背景', text: `block ${index + 1}` }],
        content: `knowledge content ${index + 1}`,
      })),
    );
    await ownerDb.insert(materialTags).values({
      userId: userA,
      materialType: 'knowledge',
      materialId: knowledgeIds[0]!,
      tagId,
      source: 'ai',
    });
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('paginates, searches and filters words on the backend', async () => {
    const first = await listNotebookWordsPage(userA, { page: 1, pageSize: 2 });
    expect(first.items).toHaveLength(2);
    expect(first).toMatchObject({ total: 5, page: 1, pageSize: 2, totalPages: 3 });
    expect(first.counts).toMatchObject({
      words: 5,
      understandings: 3,
      segmentations: 3,
      tense: 3,
      knowledge: 3,
    });

    const third = await listNotebookWordsPage(userA, { page: 3, pageSize: 2 });
    expect(third.items).toHaveLength(1);
    expect(third.page).toBe(3);

    const clamped = await listNotebookWordsPage(userA, { page: 9, pageSize: 2 });
    expect(clamped.page).toBe(3);

    const mastered = await listNotebookWordsPage(userA, {
      page: 1,
      pageSize: 15,
      status: 'mastered',
    });
    expect(mastered.total).toBe(2);
    expect(mastered.items.every((item) => item.status === 'mastered')).toBe(true);

    const byQuery = await listNotebookWordsPage(userA, {
      page: 1,
      pageSize: 15,
      query: 'alpha',
    });
    expect(byQuery.total).toBe(1);
    expect(byQuery.items[0]?.lemma).toBe('alpha');

    const byTag = await listNotebookWordsPage(userA, {
      page: 1,
      pageSize: 15,
      query: '分页标签',
    });
    expect(byTag.total).toBe(1);
    expect(byTag.items[0]?.id).toBe(wordIds[0]);

    const other = await listNotebookWordsPage(userB, { page: 1, pageSize: 15 });
    expect(other.total).toBe(0);
    expect(other.items).toEqual([]);
  });

  it('paginates and searches sentence understanding, segmentation and tense separately', async () => {
    const understandingPage = await listNotebookSentencePage(userA, {
      category: 'sentences',
      page: 1,
      pageSize: 2,
    });
    expect(understandingPage.category).toBe('sentences');
    if (understandingPage.category !== 'sentences') throw new Error('category');
    expect(understandingPage.total).toBe(3);
    expect(understandingPage.totalPages).toBe(2);
    expect(understandingPage.items[0]?.translation).toBeTruthy();

    const understandingSecondPage = await listNotebookSentencePage(userA, {
      category: 'sentences',
      page: 2,
      pageSize: 2,
    });
    if (understandingSecondPage.category !== 'sentences') throw new Error('category');
    expect(understandingSecondPage.items).toHaveLength(1);

    const understandingSearch = await listNotebookSentencePage(userA, {
      category: 'sentences',
      page: 1,
      pageSize: 15,
      query: 'gamma',
    });
    if (understandingSearch.category !== 'sentences') throw new Error('category');
    expect(understandingSearch.total).toBe(1);
    expect(understandingSearch.items[0]?.focus).toBe('focus gamma');

    const segmentationPage = await listNotebookSentencePage(userA, {
      category: 'segmentations',
      page: 1,
      pageSize: 2,
    });
    expect(segmentationPage.category).toBe('segmentations');
    if (segmentationPage.category !== 'segmentations') throw new Error('category');
    expect(segmentationPage.total).toBe(3);
    expect(segmentationPage.items[0]?.parentText).toContain('pagination');
    const segmentationSearch = await listNotebookSentencePage(userA, {
      category: 'segmentations',
      page: 1,
      pageSize: 15,
      query: 'Second',
    });
    if (segmentationSearch.category !== 'segmentations') throw new Error('category');
    expect(segmentationSearch.total).toBe(1);

    const tensePage = await listNotebookSentencePage(userA, {
      category: 'tense',
      page: 1,
      pageSize: 2,
    });
    expect(tensePage.category).toBe('tense');
    if (tensePage.category !== 'tense') throw new Error('category');
    expect(tensePage.total).toBe(3);
    const tenseSearch = await listNotebookSentencePage(userA, {
      category: 'tense',
      page: 1,
      pageSize: 15,
      query: '被动语态',
    });
    if (tenseSearch.category !== 'tense') throw new Error('category');
    expect(tenseSearch.total).toBe(1);
    expect(tenseSearch.items[0]?.focus).toBe('被动语态');

    const detail = await getNotebookUnderstanding(userA, understandingIds[0]!);
    expect(detail.item.id).toBe(understandingIds[0]);
    expect(detail.siblings.map((item) => item.id).sort()).toEqual(
      [understandingIds[0], understandingIds[1]].sort(),
    );

    const other = await listNotebookSentencePage(userB, {
      category: 'sentences',
      page: 1,
      pageSize: 15,
    });
    expect(other.total).toBe(0);
  });

  it('paginates knowledge and returns filterable tag options', async () => {
    const first = await listNotebookKnowledgePage(userA, { page: 1, pageSize: 2 });
    expect(first.items).toHaveLength(2);
    expect(first).toMatchObject({ total: 3, page: 1, pageSize: 2, totalPages: 2 });
    expect(first.tags).toEqual([{ id: tagId, name: '分页标签' }]);

    const byTag = await listNotebookKnowledgePage(userA, {
      page: 1,
      pageSize: 15,
      tagId,
    });
    expect(byTag.total).toBe(1);
    expect(byTag.items[0]?.id).toBe(knowledgeIds[0]);

    const byQuery = await listNotebookKnowledgePage(userA, {
      page: 1,
      pageSize: 15,
      query: 'content 2',
    });
    expect(byQuery.total).toBe(1);
    expect(byQuery.items[0]?.content).toBe('knowledge content 2');

    const defaultSize = await listNotebookKnowledgePage(userA, { page: 1 });
    expect(defaultSize.pageSize).toBe(15);

    const other = await listNotebookKnowledgePage(userB, { page: 1, pageSize: 15 });
    expect(other.total).toBe(0);
  });
});
