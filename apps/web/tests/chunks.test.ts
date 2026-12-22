import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { cards, chunkItems, contents, lexiconItems, reviews, users } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import { addChunk, deleteChunk, listNotebook, updateChunk } from '@/modules/annotations/service';
import { getReaderData } from '@/modules/contents/service';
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

const paragraph = 'The company said its systems were breached in an incident that raised serious concerns about security.';
const body = `${paragraph}\n\nA second paragraph stays readable even when AI is unavailable.`;

const CHUNK_TEXT = 'in an incident that...';
const CHUNK_EXAMPLE = 'The company said its systems were breached in an incident that raised serious concerns.';
const CHUNK_DESCRIPTION = [
  '【这个模块 = in an incident（定性） + that...（评价/补充）',
  'in an incident（定性）：它把前面发生的事情打包定性为「一起事件」。',
  'that raised serious concerns...（评价）：紧跟其后，说明这件事的后果或影响。】',
].join('\n');

describe('notebook chunks (service + RLS)', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `chunk-a-${runId}@example.test`, name: 'Chunk A' },
      { id: userB, email: `chunk-b-${runId}@example.test`, name: 'Chunk B' },
    ]);
    await ownerDb.insert(contents).values([
      {
        id: contentA,
        userId: userA,
        title: 'Incident report',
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

  it('creates a chunk with description and AI-recommended tags, and lists it in the reader and notebook', async () => {
    const created = await addChunk(userA, {
      contentId: contentA,
      text: `  ${CHUNK_TEXT} `,
      description: `  ${CHUNK_DESCRIPTION}  `,
      example: `  ${CHUNK_EXAMPLE}  `,
      context: paragraph,
    });
    expect(created).toMatchObject({
      text: CHUNK_TEXT,
      description: CHUNK_DESCRIPTION,
      example: CHUNK_EXAMPLE,
      context: paragraph,
    });
    expect(created.sentenceId).toBeTruthy();

    const reader = await getReaderData(userA, contentA);
    expect(reader?.chunks).toHaveLength(1);
    expect(reader?.chunks[0]).toMatchObject({
      id: created.id,
      text: CHUNK_TEXT,
      description: CHUNK_DESCRIPTION,
      example: CHUNK_EXAMPLE,
    });
    expect(reader?.sentences).toHaveLength(1);
    expect(reader?.sentences[0]).toMatchObject({
      id: created.sentenceId,
      text: paragraph,
      chunks: [{ id: created.id, sentenceId: created.sentenceId }],
    });
    expect(reader?.counts.chunks).toBe(1);

    const notebook = await listNotebook(userA);
    expect(notebook.chunks).toHaveLength(1);
    expect(notebook.sentences).toHaveLength(1);
    expect(notebook.sentences[0]?.chunks.map((chunk) => chunk.id)).toEqual([created.id]);
    const listed = notebook.chunks[0]!;
    expect(listed).toMatchObject({
      id: created.id,
      text: CHUNK_TEXT,
      description: CHUNK_DESCRIPTION,
      example: CHUNK_EXAMPLE,
      context: paragraph,
      sourceTitle: 'Incident report',
      tagSource: 'ai',
    });
    expect(listed.tags.map((t) => t.name)).toEqual(expect.arrayContaining(['表达', '从句']));

    // Chunks are notes, not FSRS materials: no cards or reviews are created.
    const cardRows = await ownerDb
      .select()
      .from(cards)
      .where(and(eq(cards.userId, userA), eq(cards.materialType, 'chunk')));
    expect(cardRows).toHaveLength(0);
    const reviewRows = await ownerDb.select().from(reviews).where(eq(reviews.userId, userA));
    expect(reviewRows).toHaveLength(0);

    await deleteChunk(userA, created.id);
  });

  it('updates text and description, validates input, and supports manual tag editing', async () => {
    const created = await addChunk(userA, {
      contentId: contentA,
      text: CHUNK_TEXT,
      description: CHUNK_DESCRIPTION,
    });

    const updatedDesc = await updateChunk(userA, created.id, { description: '新的语块描述' });
    expect(updatedDesc).toMatchObject({ text: CHUNK_TEXT, description: '新的语块描述' });
    const updatedExample = await updateChunk(userA, created.id, { example: '  New example.  ' });
    expect(updatedExample).toMatchObject({ example: 'New example.' });
    await expect(
      updateChunk(userA, created.id, { example: 'x'.repeat(5001) }),
    ).rejects.toThrow('例句太长');

    const updatedBoth = await updateChunk(userA, created.id, {
      text: '  in an incident that...  ',
      description: '  第一行\n第二行  ',
    });
    expect(updatedBoth).toMatchObject({ text: CHUNK_TEXT, description: '第一行\n第二行' });

    const tags = await listTags(userA);
    const target = tags.find((t) => t.name === '从句')!;
    await setMaterialTags(userA, 'chunk', created.id, [target.id], 'user');
    const materialTags = await getMaterialTags(userA, 'chunk', created.id);
    expect(materialTags.source).toBe('user');
    expect(materialTags.tags.map((t) => t.id)).toEqual([target.id]);

    await expect(updateChunk(userA, created.id, {})).rejects.toThrow('没有可保存的修改');
    await expect(updateChunk(userA, created.id, { text: '   ' })).rejects.toThrow('请填写语块');
    await expect(updateChunk(userA, created.id, { description: '   ' })).rejects.toThrow('请填写语块描述');
    await expect(
      addChunk(userA, { contentId: contentA, text: 'x'.repeat(501), description: '描述' }),
    ).rejects.toThrow('语块太长');
    await expect(
      addChunk(userA, { contentId: contentA, text: 'chunk', description: 'x'.repeat(5001) }),
    ).rejects.toThrow('语块描述太长');
    await expect(
      addChunk(userA, { contentId: randomUUID(), text: 'chunk', description: '描述' }),
    ).rejects.toThrow('文章不存在');
    await expect(updateChunk(userA, randomUUID(), { description: '描述' })).rejects.toThrow('语块不存在');

    await deleteChunk(userA, created.id);
    await expect(deleteChunk(userA, created.id)).rejects.toThrow('语块不存在');
  });

  it('enforces tenant isolation through the service and RLS', async () => {
    const created = await addChunk(userA, {
      contentId: contentA,
      text: CHUNK_TEXT,
      description: 'A 的语块',
    });

    expect((await listNotebook(userB)).chunks).toEqual([]);
    await expect(
      addChunk(userB, { contentId: contentA, text: '越权语块', description: '越权描述' }),
    ).rejects.toThrow('文章不存在');
    await expect(
      updateChunk(userB, created.id, { description: '越权修改' }),
    ).rejects.toThrow('语块不存在');
    await expect(deleteChunk(userB, created.id)).rejects.toThrow('语块不存在');
    expect(await getMaterialTags(userB, 'chunk', created.id)).toMatchObject({ tags: [] });

    const visibleToB = await withUserTx(userB, (tx) =>
      tx.select().from(chunkItems).where(eq(chunkItems.id, created.id)),
    );
    expect(visibleToB).toEqual([]);

    // Direct forged insert for another tenant must fail the RLS WITH CHECK policy.
    await expect(
      withUserTx(userB, (tx) =>
        tx.insert(chunkItems).values({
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
      .from(chunkItems)
      .where(and(eq(chunkItems.id, created.id), eq(chunkItems.userId, userA)));
    expect(stillThere?.description).toBe('A 的语块');

    await deleteChunk(userA, created.id);
  });

  it('keeps unrelated notebook materials loading when chunks are present', async () => {
    await ownerDb.insert(lexiconItems).values({
      userId: userA,
      contentId: contentA,
      lemma: 'incident',
      definition: '事件',
      status: 'learning',
    });
    const notebook = await listNotebook(userA);
    expect(notebook.words.some((w) => w.lemma === 'incident')).toBe(true);
    expect(Array.isArray(notebook.sentences)).toBe(true);
    expect(Array.isArray(notebook.chunks)).toBe(true);
    expect(Array.isArray(notebook.knowledge)).toBe(true);
  });
});
