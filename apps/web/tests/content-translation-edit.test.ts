import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { contents, users } from '@/db/schema';
import { updateContentParagraphTranslation } from '@/modules/contents/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentId = randomUUID();
const runId = randomUUID().slice(0, 8);

describe('editing a single paragraph translation', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `translation-a-${runId}@example.test`, name: 'Translation A' },
      { id: userB, email: `translation-b-${runId}@example.test`, name: 'Translation B' },
    ]);
    await ownerDb.insert(contents).values({
      id: contentId,
      userId: userA,
      title: 'Paragraph translation test',
      publishedDate: '2026-12-31',
      body: 'First paragraph.\n\nSecond paragraph.',
      paragraphTranslations: ['旧译文', null],
    });
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('updates only the target paragraph translation and clears it when blank', async () => {
    const saved = await updateContentParagraphTranslation(
      userA,
      contentId,
      1,
      '  新译文\r\n第二行  ',
    );
    expect(saved).toBe('新译文\n第二行');
    const [afterSave] = await ownerDb
      .select({ paragraphTranslations: contents.paragraphTranslations })
      .from(contents)
      .where(inArray(contents.id, [contentId]));
    expect(afterSave?.paragraphTranslations).toEqual(['旧译文', '新译文\n第二行']);

    const cleared = await updateContentParagraphTranslation(userA, contentId, 0, '   ');
    expect(cleared).toBeNull();
    const [afterClear] = await ownerDb
      .select({ paragraphTranslations: contents.paragraphTranslations })
      .from(contents)
      .where(inArray(contents.id, [contentId]));
    expect(afterClear?.paragraphTranslations).toEqual([null, '新译文\n第二行']);
  });

  it('validates paragraph index and article ownership', async () => {
    await expect(
      updateContentParagraphTranslation(userA, contentId, 9, '越界译文'),
    ).rejects.toThrow('段落不存在');
    await expect(
      updateContentParagraphTranslation(userB, contentId, 0, '越权译文'),
    ).rejects.toThrow('文章不存在');
  });
});
