import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { contents, users } from '@/db/schema';
import {
  createContent,
  listContents,
  setContentCategory,
  setContentDimension,
  updateContentParagraphTranslations,
} from '@/modules/contents/service';
import { createTag, getMaterialTags, listTags, setMaterialTags } from '@/modules/tags/service';
import { CONTENT_CATEGORY_ROOT_KEY, CONTENT_SOURCE_ROOT_KEY } from '@/modules/tags/default-tree';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const userC = randomUUID();
const runId = randomUUID().slice(0, 8);

describe('content library multi-level categories (service + RLS)', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB, userC]));
    await ownerDb.insert(users).values([
      { id: userA, email: `cat-a-${runId}@example.test`, name: 'Category A' },
      { id: userB, email: `cat-b-${runId}@example.test`, name: 'Category B' },
    ]);
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB, userC]));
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
    expect(tags.some((t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY && !t.parentId && t.name === '来源网站')).toBe(true);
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

  it('classifies content on independent 内容分类 and 来源网站 dimensions', async () => {
    const siliconId = await createContent(userA, {
      title: 'OpenAI halts experiment after AI ignores tasks',
      source: 'Silicon Republic',
      body: 'OpenAI said it halted one of its experimental AI model activities after it bypassed safety measures.',
    });

    let item = (await listContents(userA)).find((c) => c.id === siliconId);
    expect(item?.dimensions.find((d) => d.rootKey === CONTENT_CATEGORY_ROOT_KEY)?.label).toBeTruthy();
    expect(item?.dimensions.find((d) => d.rootKey === CONTENT_SOURCE_ROOT_KEY)?.label).toBe('Silicon Republic');
    const tags = await listTags(userA);
    const sourceRoot = tags.find((t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY && !t.parentId);
    expect(sourceRoot).toBeTruthy();
    const siliconTag = tags.find(
      (t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY && t.parentId === sourceRoot?.id && t.name === 'Silicon Republic',
    );
    expect(siliconTag).toBeTruthy();

    const bbc = await createTag(userA, { name: 'BBC', parentId: sourceRoot!.id });
    const bbcArticleId = await createContent(userA, {
      title: 'BBC article about the economy',
      sourceTagId: bbc.id,
      body: 'The economy grew this quarter as markets responded to new trade policy and investment.',
    });
    item = (await listContents(userA)).find((c) => c.id === bbcArticleId);
    expect(item?.source).toBe('BBC');
    expect(item?.dimensions.find((d) => d.rootKey === CONTENT_SOURCE_ROOT_KEY)?.label).toBe('BBC');

    const academic = tags.find((t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY && t.name === '社会科学');
    expect(academic).toBeTruthy();
    await setContentDimension(userA, siliconId, CONTENT_SOURCE_ROOT_KEY, bbc.id);
    item = (await listContents(userA)).find((c) => c.id === siliconId);
    expect(item?.dimensions.find((d) => d.rootKey === CONTENT_SOURCE_ROOT_KEY)?.label).toBe('BBC');
    expect(item?.categoryPath.length).toBeGreaterThan(0);

    await setContentDimension(userA, siliconId, CONTENT_CATEGORY_ROOT_KEY, academic!.id);
    item = (await listContents(userA)).find((c) => c.id === siliconId);
    expect(item?.categoryPath).toEqual(['学术论文', '社会科学']);
    expect(item?.dimensions.find((d) => d.rootKey === CONTENT_SOURCE_ROOT_KEY)?.label).toBe('BBC');
    expect(item?.tags.filter((t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY)).toHaveLength(1);

    const custom = await createTag(userA, { name: '多维度保留', parentId: null });
    await setMaterialTags(userA, 'content', siliconId, [custom.id], 'user');
    const material = await getMaterialTags(userA, 'content', siliconId);
    expect(material.tags.filter((t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY)).toHaveLength(1);
    expect(material.tags.filter((t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY)).toHaveLength(1);

    await expect(setContentDimension(userA, siliconId, 'unknown_dimension', null)).rejects.toThrow('分类维度不存在');
    await expect(setContentDimension(userA, siliconId, CONTENT_SOURCE_ROOT_KEY, sourceRoot!.id)).rejects.toThrow(
      '请选择具体的分类',
    );
    await expect(setContentDimension(userB, siliconId, CONTENT_SOURCE_ROOT_KEY, null)).rejects.toThrow('文章不存在');
  });

  it('backfills 来源网站 for existing content when the dimension branch is first created', async () => {
    await ownerDb.insert(users).values({ id: userC, email: `cat-c-${runId}@example.test`, name: 'Category C' });
    await ownerDb.insert(contents).values({
      userId: userC,
      title: 'Legacy article from an older account',
      source: 'Legacy News',
      publishedDate: '2026-12-01',
      body: 'Legacy content imported before multi-dimensional classification existed in the library.',
    });

    const tags = await listTags(userC);
    const sourceRoot = tags.find((t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY && !t.parentId);
    expect(sourceRoot?.name).toBe('来源网站');
    expect(
      tags.some(
        (t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY && t.parentId === sourceRoot?.id && t.name === 'Legacy News',
      ),
    ).toBe(true);

    const [item] = await listContents(userC);
    expect(item?.dimensions.find((d) => d.rootKey === CONTENT_SOURCE_ROOT_KEY)?.label).toBe('Legacy News');
    expect(item?.categoryPath.length).toBeGreaterThan(0);
  });

  it('supports multiple tags per dimension for one article', async () => {
    const tags = await listTags(userA);
    const categoryRoot = tags.find(
      (t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY && !t.parentId,
    );
    const news = tags.find(
      (t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY && t.parentId === categoryRoot?.id && t.name === '新闻',
    );
    const business = tags.find(
      (t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY && t.name === '经济/商业',
    );
    const social = tags.find(
      (t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY && t.name === '社会科学',
    );
    expect(news).toBeTruthy();
    expect(business).toBeTruthy();
    expect(social).toBeTruthy();
    const ai = await createTag(userA, { name: 'AI 多选测试', parentId: news!.id });

    const id = await createContent(userA, {
      title: 'AI is changing business analytics',
      body: 'Companies are adopting artificial intelligence to improve business decisions and automate reporting.',
      categoryIds: [ai.id, business!.id],
    });
    let item = (await listContents(userA)).find((c) => c.id === id)!;
    const categoryDimension = item.dimensions.find(
      (d) => d.rootKey === CONTENT_CATEGORY_ROOT_KEY,
    )!;
    expect(categoryDimension.tagIds.slice().sort()).toEqual([ai.id, business!.id].sort());
    expect(categoryDimension.items.map((entry) => entry.label)).toEqual(
      expect.arrayContaining(['新闻 / AI 多选测试', '新闻 / 经济/商业']),
    );
    expect(item.categoryIds.slice().sort()).toEqual([ai.id, business!.id].sort());
    expect(item.categories).toHaveLength(2);

    // Replacing the selection with another multi-tag combination works too.
    await setContentCategory(userA, id, [social!.id, ai.id]);
    item = (await listContents(userA)).find((c) => c.id === id)!;
    expect(
      item.dimensions
        .find((d) => d.rootKey === CONTENT_CATEGORY_ROOT_KEY)!
        .tagIds.slice()
        .sort(),
    ).toEqual([social!.id, ai.id].sort());

    // Other dimensions also keep multiple selected tags independently.
    const sourceRoot = tags.find(
      (t) => t.rootKey === CONTENT_SOURCE_ROOT_KEY && !t.parentId,
    );
    expect(sourceRoot).toBeTruthy();
    const sourceA = await createTag(userA, { name: 'Multi Source A', parentId: sourceRoot!.id });
    const sourceB = await createTag(userA, { name: 'Multi Source B', parentId: sourceRoot!.id });
    await setContentDimension(userA, id, CONTENT_SOURCE_ROOT_KEY, [sourceA.id, sourceB.id]);
    item = (await listContents(userA)).find((c) => c.id === id)!;
    expect(
      item.dimensions
        .find((d) => d.rootKey === CONTENT_SOURCE_ROOT_KEY)!
        .tagIds.slice()
        .sort(),
    ).toEqual([sourceA.id, sourceB.id].sort());
    expect(
      item.dimensions.find((d) => d.rootKey === CONTENT_CATEGORY_ROOT_KEY)!.tagIds,
    ).toHaveLength(2);

    // Clearing removes all tags in the dimension.
    await setContentDimension(userA, id, CONTENT_CATEGORY_ROOT_KEY, []);
    item = (await listContents(userA)).find((c) => c.id === id)!;
    expect(
      item.dimensions.find((d) => d.rootKey === CONTENT_CATEGORY_ROOT_KEY)!.tagIds,
    ).toEqual([]);
  });

  it('stores per-paragraph translations with the content item', async () => {
    const id = await createContent(userA, {
      title: 'A story with translations',
      body: 'First paragraph of the story.\n\nSecond paragraph of the story.',
    });
    await updateContentParagraphTranslations(userA, id, ['第一段译文', null, '第三段译文']);
    const item = (await listContents(userA)).find((c) => c.id === id);
    expect(item?.paragraphTranslations).toEqual(['第一段译文', null, '第三段译文']);
  });
});
