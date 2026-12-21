import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { users } from '@/db/schema';
import { createContent, listContents, setContentCategory } from '@/modules/contents/service';
import { createTag, getMaterialTags, listTags, setMaterialTags } from '@/modules/tags/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const runId = randomUUID().slice(0, 8);

describe('content library multi-level categories (service + RLS)', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `cat-a-${runId}@example.test`, name: 'Category A' },
      { id: userB, email: `cat-b-${runId}@example.test`, name: 'Category B' },
    ]);
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('creates the 内容分类 branch on demand with 新闻 / 招聘广告 / 学术论文 children', async () => {
    const tags = await listTags(userA);
    const category = tags.filter((t) => t.rootKey === 'content_category');
    expect(category.length).toBeGreaterThan(10);
    const root = category.find((t) => !t.parentId);
    expect(root?.name).toBe('内容分类');
    const children = category.filter((t) => t.parentId === root?.id).map((t) => t.name);
    expect(children).toEqual(['新闻', '招聘广告', '学术论文']);
  });

  it('assigns an AI-suggested category on create and lets the owner change it', async () => {
    const newsId = await createContent(userA, {
      title: 'Why adults can still become fluent in a new language',
      body: 'Researchers study language acquisition and deliberate practice every day in the community.',
    });
    const jobId = await createContent(userA, {
      title: 'Senior Software Developer',
      body: 'We are hiring a senior developer. Responsibilities include building APIs. Qualifications: five years of experience. Apply now.',
    });
    const paperId = await createContent(userA, {
      title: 'Deep learning for climate prediction',
      body: 'Abstract. This paper presents an algorithm. Keywords: machine learning. References include work by Smith et al. doi:10.1000/xyz.',
    });

    const byId = new Map((await listContents(userA)).map((c) => [c.id, c]));
    expect(byId.get(newsId)?.categoryPath[0]).toBe('新闻');
    expect(byId.get(jobId)?.categoryPath).toEqual(['招聘广告', '科技/互联网']);
    expect(byId.get(paperId)?.categoryPath[0]).toBe('学术论文');

    const tags = await listTags(userA);
    const academic = tags.find((t) => t.rootKey === 'content_category' && t.name === '社会科学');
    expect(academic).toBeTruthy();
    await setContentCategory(userA, newsId, academic!.id);
    const updated = (await listContents(userA)).find((c) => c.id === newsId);
    expect(updated?.categoryPath).toEqual(['学术论文', '社会科学']);
    // Only one category is kept.
    expect(updated?.tags.filter((t) => t.rootKey === 'content_category')).toHaveLength(1);
  });

  it('keeps the category when generic tags are saved', async () => {
    const [job] = (await listContents(userA)).filter((c) => c.categoryPath[0] === '招聘广告');
    expect(job).toBeTruthy();
    const custom = await createTag(userA, { name: '我的标签', parentId: null });
    await setMaterialTags(userA, 'content', job!.id, [custom.id], 'user');
    const material = await getMaterialTags(userA, 'content', job!.id);
    expect(material.tags.map((t) => t.id)).toContain(custom.id);
    expect(material.tags.filter((t) => t.rootKey === 'content_category')).toHaveLength(1);
  });

  it('enforces tenant isolation for content categories', async () => {
    const [article] = await listContents(userA);
    expect(article).toBeTruthy();
    const tagsB = await listTags(userB);
    const categoryB = tagsB.find((t) => t.rootKey === 'content_category' && t.name === '新闻');
    expect(categoryB).toBeTruthy();
    await expect(setContentCategory(userB, article!.id, categoryB!.id)).rejects.toThrow('文章不存在');
    const [ownArticle] = await listContents(userB);
    expect(ownArticle).toBeUndefined();
  });
});
