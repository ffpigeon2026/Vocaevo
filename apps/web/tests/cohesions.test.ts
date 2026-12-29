import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { cards, cohesionItems, contents, reviews, users } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import {
  addCohesion,
  deleteCohesion,
  listNotebook,
  updateCohesion,
} from '@/modules/annotations/service';
import { getReaderData } from '@/modules/contents/service';
import {
  findCohesionMatchRanges,
  resolveCohesionContextRange,
} from '@/modules/reader/cohesions';
import { initializeDefaultTagTree } from '@/modules/tags/init';
import { getMaterialTags, listTags, setMaterialTags } from '@/modules/tags/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentA = randomUUID();
const contentB = randomUUID();
const runId = randomUUID().slice(0, 8);

const SENTENCE =
  'Over time, the agents’ creative wishes took prominence and their exchanges became “personal”, before they eventually began prioritising self-selected goals, the company said.';
const SECOND_PARAGRAPH =
  'Before lunch, the team reviewed the report before anyone else arrived.';
const body = `${SENTENCE}\n\n${SECOND_PARAGRAPH}`;

const COHESION_TEXT = 'before';
const COHESION_EXAMPLE = SENTENCE;
const COHESION_DESCRIPTION = [
  'before 引出时间先后与阶段推进：',
  '前半句先说明 agents 的 creative wishes 和 exchanges 变得“personal”，',
  'before 再引出随后才发生的「began prioritising self-selected goals」；可译为「随后才 / 在……之前」。',
].join('\n');

describe('reader discourse cohesion highlighting', () => {
  it('matches the connector inside its original context only, whole word and case-insensitive', () => {
    const ranges = findCohesionMatchRanges(SENTENCE, [
      { id: 'cohesion-1', text: 'before', context: SENTENCE },
    ]);
    expect(ranges).toHaveLength(1);
    expect(SENTENCE.slice(ranges[0]!.start, ranges[0]!.end)).toBe('before');

    expect(
      findCohesionMatchRanges(SECOND_PARAGRAPH, [
        { id: 'cohesion-1', text: 'before', context: SENTENCE },
      ]),
    ).toEqual([]);

    const withoutContext = findCohesionMatchRanges(SECOND_PARAGRAPH, [
      { id: 'cohesion-2', text: 'before' },
    ]);
    expect(withoutContext.map((range) => range.start)).toHaveLength(2);
    expect(
      withoutContext.map((range) => SECOND_PARAGRAPH.slice(range.start, range.end).toLowerCase()),
    ).toEqual(['before', 'before']);
  });

  it('respects word boundaries and skips connectors that no longer occur', () => {
    expect(
      findCohesionMatchRanges('The beforehand plan was approved.', [
        { id: 'cohesion-1', text: 'before' },
      ]),
    ).toEqual([]);
    expect(
      findCohesionMatchRanges(SENTENCE, [
        { id: 'missing', text: 'however', context: SENTENCE },
      ]),
    ).toEqual([]);
  });

  it('restricts highlighting to the owning sentence range when provided', () => {
    const text = 'Before lunch, the team reviewed the report before anyone else arrived.';
    const sentenceStart = text.indexOf('before anyone');
    const ranges = findCohesionMatchRanges(
      text,
      [{ id: 'cohesion-1', text: 'before', sentenceId: 's2' }],
      new Map([['s2', { start: sentenceStart, end: text.length }]]),
    );
    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toMatchObject({ id: 'cohesion-1', start: sentenceStart });
  });

  it('resolves the original context back to its paragraph range', () => {
    expect(resolveCohesionContextRange(SENTENCE, ` ${SENTENCE} `)).toEqual({
      start: 0,
      end: SENTENCE.length,
    });
    expect(resolveCohesionContextRange(SENTENCE, 'not in this paragraph')).toBeNull();
    expect(resolveCohesionContextRange(SENTENCE, null)).toBeNull();
  });
});

describe('notebook discourse cohesion (service + RLS)', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `cohesion-a-${runId}@example.test`, name: 'Cohesion A' },
      { id: userB, email: `cohesion-b-${runId}@example.test`, name: 'Cohesion B' },
    ]);
    await ownerDb.insert(contents).values([
      {
        id: contentA,
        userId: userA,
        title: 'Cohesion report',
        publishedDate: '2026-12-18',
        body,
      },
      {
        id: contentB,
        userId: userB,
        title: 'Other tenant article',
        publishedDate: '2026-12-18',
        body,
      },
    ]);
    await withUserTx(userA, (tx) => initializeDefaultTagTree(tx, userA));
    await withUserTx(userB, (tx) => initializeDefaultTagTree(tx, userB));
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('creates a cohesion with explanation and AI-recommended tags, and lists it in reader and notebook', async () => {
    const created = await addCohesion(userA, {
      contentId: contentA,
      text: `  ${COHESION_TEXT}  `,
      description: `  ${COHESION_DESCRIPTION}  `,
      example: `  ${COHESION_EXAMPLE}  `,
      context: SENTENCE,
    });
    expect(created).toMatchObject({
      text: COHESION_TEXT,
      description: COHESION_DESCRIPTION,
      example: COHESION_EXAMPLE,
      context: SENTENCE,
    });
    expect(created.sentenceId).toBeTruthy();

    const reader = await getReaderData(userA, contentA);
    expect(reader?.cohesions).toHaveLength(1);
    expect(reader?.cohesions[0]).toMatchObject({
      id: created.id,
      text: COHESION_TEXT,
      description: COHESION_DESCRIPTION,
      example: COHESION_EXAMPLE,
      context: SENTENCE,
    });
    expect(reader?.sentences).toHaveLength(1);
    expect(reader?.sentences[0]).toMatchObject({
      id: created.sentenceId,
      text: SENTENCE,
      cohesions: [{ id: created.id, sentenceId: created.sentenceId }],
    });
    expect(reader?.counts.cohesions).toBe(1);

    const notebook = await listNotebook(userA);
    expect(notebook.cohesions).toHaveLength(1);
    expect(notebook.sentences).toHaveLength(1);
    expect(notebook.sentences[0]?.cohesions.map((cohesion) => cohesion.id)).toEqual([created.id]);
    const listed = notebook.cohesions[0]!;
    expect(listed).toMatchObject({
      id: created.id,
      text: COHESION_TEXT,
      description: COHESION_DESCRIPTION,
      example: COHESION_EXAMPLE,
      context: SENTENCE,
      sourceTitle: 'Cohesion report',
      tagSource: 'ai',
    });
    expect(listed.tags.map((t) => t.name)).toContain('语法');

    // Cohesions are notes, not FSRS materials: no cards or reviews are created.
    const cardRows = await ownerDb
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userA), eq(cards.materialType, 'cohesion')));
    expect(cardRows).toHaveLength(0);
    const reviewRows = await ownerDb.select().from(reviews).where(eq(reviews.userId, userA));
    expect(reviewRows).toHaveLength(0);

    await deleteCohesion(userA, created.id);
  });

  it('updates text and explanation, validates input, and supports manual tag editing', async () => {
    const created = await addCohesion(userA, {
      contentId: contentA,
      text: COHESION_TEXT,
      description: COHESION_DESCRIPTION,
      context: SENTENCE,
    });

    const updatedDescription = await updateCohesion(userA, created.id, {
      description: '新的衔接解释',
    });
    expect(updatedDescription).toMatchObject({
      text: COHESION_TEXT,
      description: '新的衔接解释',
    });

    const updatedBoth = await updateCohesion(userA, created.id, {
      text: '  before they eventually  ',
      description: '  第一行\n第二行  ',
    });
    expect(updatedBoth).toMatchObject({
      text: 'before they eventually',
      description: '第一行\n第二行',
    });

    const tags = await listTags(userA);
    const target = tags.find((t) => t.name === '语法')!;
    await setMaterialTags(userA, 'cohesion', created.id, [target.id], 'user');
    const materialTags = await getMaterialTags(userA, 'cohesion', created.id);
    expect(materialTags.source).toBe('user');
    expect(materialTags.tags.map((t) => t.id)).toEqual([target.id]);

    await expect(updateCohesion(userA, created.id, {})).rejects.toThrow('没有可保存的修改');
    await expect(updateCohesion(userA, created.id, { text: '   ' })).rejects.toThrow('请填写衔接焦点');
    await expect(updateCohesion(userA, created.id, { description: '   ' })).rejects.toThrow('请填写衔接解释');
    await expect(
      addCohesion(userA, { contentId: contentA, text: 'x'.repeat(501), description: '解释' }),
    ).rejects.toThrow('衔接焦点太长');
    await expect(
      addCohesion(userA, { contentId: contentA, text: 'before', description: 'x'.repeat(5001) }),
    ).rejects.toThrow('衔接解释太长');
    await expect(
      addCohesion(userA, { contentId: randomUUID(), text: 'before', description: '解释' }),
    ).rejects.toThrow('文章不存在');
    await expect(updateCohesion(userA, randomUUID(), { description: '解释' })).rejects.toThrow(
      '语篇衔接不存在',
    );

    await deleteCohesion(userA, created.id);
    await expect(deleteCohesion(userA, created.id)).rejects.toThrow('语篇衔接不存在');
  });

  it('enforces tenant isolation through the service and RLS', async () => {
    const created = await addCohesion(userA, {
      contentId: contentA,
      text: COHESION_TEXT,
      description: 'A 的语篇衔接',
      context: SENTENCE,
    });

    expect((await listNotebook(userB)).cohesions).toEqual([]);
    await expect(
      addCohesion(userB, {
        contentId: contentA,
        text: '越权衔接',
        description: '越权解释',
      }),
    ).rejects.toThrow('文章不存在');
    await expect(
      updateCohesion(userB, created.id, { description: '越权修改' }),
    ).rejects.toThrow('语篇衔接不存在');
    await expect(deleteCohesion(userB, created.id)).rejects.toThrow('语篇衔接不存在');
    expect(await getMaterialTags(userB, 'cohesion', created.id)).toMatchObject({ tags: [] });

    const visibleToB = await withUserTx(userB, (tx) =>
      tx.select().from(cohesionItems).where(eq(cohesionItems.id, created.id)),
    );
    expect(visibleToB).toEqual([]);

    // Direct forged insert for another tenant must fail the RLS WITH CHECK policy.
    await expect(
      withUserTx(userB, (tx) =>
        tx.insert(cohesionItems).values({
          userId: userA,
          contentId: contentA,
          sentenceId: created.sentenceId,
          text: 'forged',
          description: 'forged',
        }),
      ),
    ).rejects.toThrow();

    const [stillThere] = await ownerDb
      .select()
      .from(cohesionItems)
      .where(and(eq(cohesionItems.id, created.id), eq(cohesionItems.userId, userA)));
    expect(stillThere?.description).toBe('A 的语篇衔接');

    await deleteCohesion(userA, created.id);
  });

  it('keeps unrelated notebook materials loading when cohesions are present', async () => {
    await addCohesion(userA, {
      contentId: contentA,
      text: COHESION_TEXT,
      description: COHESION_DESCRIPTION,
      context: SENTENCE,
    });
    const notebook = await listNotebook(userA);
    expect(notebook.cohesions.some((c) => c.text === COHESION_TEXT)).toBe(true);
    expect(Array.isArray(notebook.words)).toBe(true);
    expect(Array.isArray(notebook.sentences)).toBe(true);
    expect(Array.isArray(notebook.segmentations)).toBe(true);
    expect(Array.isArray(notebook.knowledge)).toBe(true);
    for (const cohesion of notebook.cohesions) {
      await deleteCohesion(userA, cohesion.id);
    }
  });
});
