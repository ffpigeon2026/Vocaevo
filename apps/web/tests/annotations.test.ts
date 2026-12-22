import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { cards, contentAnnotations, contents, reviews, users } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import {
  createContentAnnotation,
  deleteContentAnnotation,
  listContentAnnotations,
  updateContentAnnotation,
} from '@/modules/annotations/service';
import { resolveAnnotationRange } from '@/modules/reader/annotations';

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

const paragraphOne = 'Most learners hit a plateau a few months in, when progress becomes invisible.';
const paragraphTwo = 'Adults can still learn new sounds when they get feedback on their pronunciation.';
const body = `${paragraphOne}\n\n${paragraphTwo}`;

describe('annotation range resolution', () => {
  it('uses stored offsets while the paragraph is unchanged', () => {
    const start = paragraphOne.indexOf('plateau');
    const end = start + 'plateau'.length;
    expect(
      resolveAnnotationRange(paragraphOne, { startOffset: start, endOffset: end, quote: 'plateau' }),
    ).toEqual({ start, end });
  });

  it('falls back to the quote when stored offsets no longer match', () => {
    const start = paragraphOne.indexOf('a few months in');
    const end = start + 'a few months in'.length;
    expect(
      resolveAnnotationRange(paragraphOne, {
        startOffset: start + 2,
        endOffset: end + 2,
        quote: 'a few months in',
      }),
    ).toEqual({ start, end });
  });

  it('returns null when the quote can no longer be found', () => {
    expect(
      resolveAnnotationRange(paragraphOne, {
        startOffset: 999,
        endOffset: 1000,
        quote: 'removed sentence',
      }),
    ).toBeNull();
    expect(resolveAnnotationRange('', { startOffset: 0, endOffset: 1, quote: 'x' })).toBeNull();
  });
});

describe('reader annotations (service + RLS)', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `ann-a-${runId}@example.test`, name: 'Annotation A' },
      { id: userB, email: `ann-b-${runId}@example.test`, name: 'Annotation B' },
    ]);
    await ownerDb.insert(contents).values([
      {
        id: contentA,
        userId: userA,
        title: 'Annotation test article',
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
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('creates, lists, edits and deletes a plain annotation without cards or reviews', async () => {
    const start = paragraphOne.indexOf('when progress becomes invisible');
    const end = start + 'when progress becomes invisible'.length;
    const created = await createContentAnnotation(userA, {
      contentId: contentA,
      paragraphIndex: 0,
      startOffset: start,
      endOffset: end,
      comment: '  这里的 plateau 指学习瓶颈，先记下疑问。 ',
    });
    expect(created).toMatchObject({
      paragraphIndex: 0,
      startOffset: start,
      endOffset: end,
      quote: 'when progress becomes invisible',
      comment: '这里的 plateau 指学习瓶颈，先记下疑问。',
    });

    const listed = await listContentAnnotations(userA, contentA);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(created.id);

    const updated = await updateContentAnnotation(userA, created.id, { comment: '补充：结合下一段一起看。' });
    expect(updated.comment).toBe('补充：结合下一段一起看。');
    expect(updated.quote).toBe('when progress becomes invisible');

    // Annotations are notes only: no FSRS card or review is created.
    const cardRows = await ownerDb
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userA), eq(cards.materialId, created.id)));
    expect(cardRows).toHaveLength(0);
    const reviewRows = await ownerDb
      .select()
      .from(reviews)
      .where(eq(reviews.userId, userA));
    expect(reviewRows).toHaveLength(0);

    await deleteContentAnnotation(userA, created.id);
    expect(await listContentAnnotations(userA, contentA)).toHaveLength(0);
    await expect(deleteContentAnnotation(userA, created.id)).rejects.toThrow('批注不存在');
  });

  it('anchors annotations to the paragraph text instead of trusting client offsets blindly', async () => {
    const start = paragraphTwo.indexOf('get feedback');
    const end = start + 'get feedback'.length;
    const created = await createContentAnnotation(userA, {
      contentId: contentA,
      paragraphIndex: 1,
      startOffset: start,
      endOffset: end,
      comment: 'feedback 是关键',
    });
    expect(created.paragraphIndex).toBe(1);
    expect(created.quote).toBe(paragraphTwo.slice(start, end));
    await deleteContentAnnotation(userA, created.id);
  });

  it('validates comment, paragraph and selection bounds', async () => {
    const base = {
      contentId: contentA,
      paragraphIndex: 0,
      startOffset: 0,
      endOffset: 5,
    };
    await expect(createContentAnnotation(userA, { ...base, comment: '   ' })).rejects.toThrow(
      '请填写批注内容',
    );
    await expect(
      createContentAnnotation(userA, { ...base, paragraphIndex: 99, comment: '测试' }),
    ).rejects.toThrow('批注所在段落不存在');
    await expect(
      createContentAnnotation(userA, { ...base, startOffset: 5, endOffset: 5, comment: '测试' }),
    ).rejects.toThrow('批注选区无效');
    await expect(
      createContentAnnotation(userA, {
        ...base,
        startOffset: paragraphOne.length - 1,
        endOffset: paragraphOne.length + 1,
        comment: '测试',
      }),
    ).rejects.toThrow('批注选区无效');
    await expect(createContentAnnotation(userA, { ...base, comment: 'x'.repeat(2001) })).rejects.toThrow(
      '批注内容太长',
    );
  });

  it('enforces tenant isolation through the service and RLS', async () => {
    const created = await createContentAnnotation(userA, {
      contentId: contentA,
      paragraphIndex: 0,
      startOffset: 0,
      endOffset: 4,
      comment: 'A 的批注',
    });

    expect(await listContentAnnotations(userB, contentA)).toEqual([]);
    await expect(
      createContentAnnotation(userB, {
        contentId: contentA,
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 4,
        comment: '越权写入',
      }),
    ).rejects.toThrow('文章不存在');
    await expect(updateContentAnnotation(userB, created.id, { comment: '越权修改' })).rejects.toThrow(
      '批注不存在',
    );
    await expect(deleteContentAnnotation(userB, created.id)).rejects.toThrow('批注不存在');

    const [stillThere] = await ownerDb
      .select()
      .from(contentAnnotations)
      .where(and(eq(contentAnnotations.id, created.id), eq(contentAnnotations.userId, userA)));
    expect(stillThere?.comment).toBe('A 的批注');

    // Direct forged insert for another tenant must fail the RLS WITH CHECK policy.
    await expect(
      withUserTx(userB, (tx) =>
        tx.insert(contentAnnotations).values({
          userId: userA,
          contentId: contentA,
          paragraphIndex: 0,
          startOffset: 0,
          endOffset: 4,
          quote: paragraphOne.slice(0, 4),
          comment: 'forged',
        }),
      ),
    ).rejects.toThrow();

    await deleteContentAnnotation(userA, created.id);
  });
});
