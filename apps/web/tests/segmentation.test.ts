import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { cards, contents, reviews, segmentationItems, users } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import {
  analyzeSentenceSegmentation,
  deleteSegmentation,
  listNotebook,
} from '@/modules/annotations/service';
import { getReaderData } from '@/modules/contents/service';
import {
  findSegmentationMatchRanges,
} from '@/modules/reader/segmentation';
import {
  formatSegmentation,
  isValidSegmentation,
  locateSegmentationBoundaries,
  normalizeSegmentationParts,
  normalizeSegmentationText,
  splitSegmentationLocally,
} from '@/modules/segmentation/text';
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

const sentence =
  'The company said its systems were breached in an incident that raised serious concerns about security.';
const paragraph = `  ${sentence.replace(/\s+/g, '   ')}  `;
const body = `${sentence}\n\nA second paragraph stays readable even when AI is unavailable.`;

describe('sentence segmentation text helpers', () => {
  it('normalizes text and parts without losing words or punctuation', () => {
    expect(normalizeSegmentationText('  The company   said  ')).toBe('The company said');
    expect(normalizeSegmentationParts([' The company ', '  ', 'said '])).toEqual(['The company', 'said']);
    expect(
      isValidSegmentation('The company said its systems were breached.', [
        'The company said',
        'its systems were breached.',
      ]),
    ).toBe(true);
    expect(
      isValidSegmentation('The company said its systems were breached.', [
        'The company',
        'its systems were hacked.',
      ]),
    ).toBe(false);
    expect(isValidSegmentation('', ['x'])).toBe(false);
  });

  it('formats slash-separated parts and locates their original offsets', () => {
    const parts = ['The company said', 'its systems were breached', 'in an incident.'];
    const text = 'The company said   its systems were breached in an incident.';
    expect(formatSegmentation(parts)).toBe(
      'The company said / its systems were breached / in an incident.',
    );
    const boundaries = locateSegmentationBoundaries(text, parts);
    expect(boundaries.map((index) => text.slice(index, index + 4))).toEqual([
      '   i',
      ' in ',
    ]);
    expect(formatSegmentation(parts.map((part) => part.trim()))).toBe(
      'The company said / its systems were breached / in an incident.',
    );
  });

  it('splits locally into natural pieces that rebuild the sentence', () => {
    const parts = splitSegmentationLocally(paragraph);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts).toContain('The company said its systems were breached in an incident');
    expect(isValidSegmentation(sentence, parts)).toBe(true);
    expect(formatSegmentation(parts)).toContain(' / ');

    const commaParts = splitSegmentationLocally(
      'Although the task felt awkward, deliberate practice built fluency over time.',
    );
    expect(commaParts.length).toBeGreaterThan(1);
    expect(isValidSegmentation(
      'Although the task felt awkward, deliberate practice built fluency over time.',
      commaParts,
    )).toBe(true);

    expect(splitSegmentationLocally('Short sentence.')).toEqual(['Short sentence.']);
    expect(splitSegmentationLocally('   ')).toEqual([]);
  });

  it('finds matching paragraph ranges with slash boundaries', () => {
    const ranges = findSegmentationMatchRanges(
      `Before. ${paragraph} After.`,
      [{ id: 'seg-1', text: ' the company said its systems were breached in an incident ', parts: ['The company said', 'its systems were breached', 'in an incident'] }],
    );
    expect(ranges).toHaveLength(1);
    const range = ranges[0]!;
    expect(range.id).toBe('seg-1');
    expect(range.boundaries).toHaveLength(2);
    expect(range.end).toBeGreaterThan(range.start);
    const visible = ranges[0]!;
    expect(visible.start).toBeGreaterThan('Before. '.length);
  });

  it('matches case-insensitively with flexible whitespace and respects word boundaries', () => {
    const text = 'They said the systems were breached in an incident that mattered.';
    const ranges = findSegmentationMatchRanges(text, [
      { id: 'case', text: 'the systems were   breached in an incident', parts: ['the systems were breached', 'in an incident'] },
      { id: 'missing', text: 'not in this paragraph', parts: ['not in this paragraph'] },
      { id: 'partial', text: 'inciden', parts: ['inciden'] },
    ]);
    expect(ranges.map((range) => range.id)).toEqual(['case']);
  });
});

describe('notebook sentence segmentation (service + RLS)', () => {
  const originalApiKey = process.env.DEEPSEEK_API_KEY;

  beforeAll(async () => {
    // Force the deterministic local splitter so the test never calls an LLM.
    delete process.env.DEEPSEEK_API_KEY;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `seg-a-${runId}@example.test`, name: 'Seg A' },
      { id: userB, email: `seg-b-${runId}@example.test`, name: 'Seg B' },
    ]);
    await ownerDb.insert(contents).values([
      {
        id: contentA,
        userId: userA,
        title: 'Segmentation report',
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
    if (originalApiKey !== undefined) process.env.DEEPSEEK_API_KEY = originalApiKey;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('creates segmentation analysis with parts and AI-recommended tags, and lists it in reader and notebook', async () => {
    const created = await analyzeSentenceSegmentation(userA, {
      contentId: contentA,
      text: `  ${sentence}  `,
      context: paragraph,
    });
    expect(created).toMatchObject({
      text: sentence,
      sourceTitle: 'Segmentation report',
      existed: false,
    });
    expect(created.sentenceId).toBeTruthy();
    expect(created.parts.length).toBeGreaterThan(1);
    expect(isValidSegmentation(sentence, created.parts)).toBe(true);

    const reader = await getReaderData(userA, contentA);
    expect(reader?.segmentations).toHaveLength(1);
    expect(reader?.segmentations[0]).toMatchObject({
      id: created.id,
      sentenceId: created.sentenceId,
      text: sentence,
      parts: created.parts,
    });
    expect(
      reader?.sentences.find((item) => item.id === created.sentenceId)?.segmentations.map((item) => item.id),
    ).toEqual([created.id]);
    expect(reader?.counts.segmentations).toBe(1);

    const notebook = await listNotebook(userA);
    expect(notebook.segmentations).toHaveLength(1);
    expect(
      notebook.sentences
        .find((item) => item.id === created.sentenceId)
        ?.segmentations.map((item) => item.id),
    ).toEqual([created.id]);
    const listed = notebook.segmentations[0]!;
    expect(listed).toMatchObject({
      id: created.id,
      sentenceId: created.sentenceId,
      text: sentence,
      parts: created.parts,
      context: paragraph.replace(/\s+/g, ' ').trim(),
      sourceTitle: 'Segmentation report',
      tagSource: 'ai',
    });
    expect(listed.tags.length).toBeGreaterThan(0);

    // 断句 are notes: no FSRS cards or reviews are created.
    const cardRows = await ownerDb
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userA), eq(cards.materialType, 'segmentation')));
    expect(cardRows).toHaveLength(0);
    const reviewRows = await ownerDb.select().from(reviews).where(eq(reviews.userId, userA));
    expect(reviewRows).toHaveLength(0);

    // Repeating the same selection returns the saved analysis instead of duplicating.
    const again = await analyzeSentenceSegmentation(userA, {
      contentId: contentA,
      text: sentence,
    });
    expect(again).toMatchObject({ id: created.id, existed: true });
    expect(await listNotebook(userA)).toMatchObject({ segmentations: [{ id: created.id }] });

    // Supports manual tag editing through the unified material-tags flow.
    const grammarTag = (await listTags(userA)).find((tag) => tag.name === '语法')!;
    await setMaterialTags(userA, 'segmentation', created.id, [grammarTag.id], 'user');
    expect(await getMaterialTags(userA, 'segmentation', created.id)).toMatchObject({
      source: 'user',
      tags: [{ id: grammarTag.id }],
    });

    await deleteSegmentation(userA, created.id);
    expect((await listNotebook(userA)).segmentations).toEqual([]);
    await expect(deleteSegmentation(userA, created.id)).rejects.toThrow('断句记录不存在');
  });

  it('validates input and bounds', async () => {
    await expect(
      analyzeSentenceSegmentation(userA, { contentId: contentA, text: '   ' }),
    ).rejects.toThrow('请选择要断句的句子');
    await expect(
      analyzeSentenceSegmentation(userA, { contentId: contentA, text: 'x'.repeat(501) }),
    ).rejects.toThrow('句子太长');
    await expect(
      analyzeSentenceSegmentation(userA, { contentId: randomUUID(), text: sentence }),
    ).rejects.toThrow('文章不存在');
  });

  it('enforces tenant isolation through the service and RLS', async () => {
    const created = await analyzeSentenceSegmentation(userA, {
      contentId: contentA,
      text: sentence,
    });

    expect((await listNotebook(userB)).segmentations).toEqual([]);
    await expect(
      analyzeSentenceSegmentation(userB, { contentId: contentA, text: sentence }),
    ).rejects.toThrow('文章不存在');
    await expect(deleteSegmentation(userB, created.id)).rejects.toThrow('断句记录不存在');
    expect(await getMaterialTags(userB, 'segmentation', created.id)).toMatchObject({ tags: [] });

    const visibleToB = await withUserTx(userB, (tx) =>
      tx.select().from(segmentationItems).where(eq(segmentationItems.id, created.id)),
    );
    expect(visibleToB).toEqual([]);

    // Direct forged insert for another tenant must fail the RLS WITH CHECK policy.
    await expect(
      withUserTx(userB, (tx) =>
        tx.insert(segmentationItems).values({
          userId: userA,
          contentId: contentA,
          sentenceId: created.sentenceId,
          text: 'forged',
          parts: ['forged'],
        }),
      ),
    ).rejects.toThrow();

    const [stillThere] = await ownerDb
      .select()
      .from(segmentationItems)
      .where(and(eq(segmentationItems.id, created.id), eq(segmentationItems.userId, userA)));
    expect(stillThere?.parts.length).toBeGreaterThan(1);

    await deleteSegmentation(userA, created.id);
  });
});
