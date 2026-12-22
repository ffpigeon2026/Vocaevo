import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import {
  chunkItems,
  cohesionItems,
  contentAnnotations,
  contents,
  knowledgeItems,
  lexiconItems,
  materialTags,
  segmentationItems,
  sentenceItems,
  tags,
} from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import { listSentenceNotesForContent } from '@/modules/annotations/service';
import { addMaterialTag, materialSubject, suggestedMaterialTags } from '@/modules/tags/service';
import {
  CONTENT_CATEGORY_ROOT_KEY,
  CONTENT_CATEGORY_ROOT_NAME,
  CONTENT_DIMENSIONS,
  CONTENT_SOURCE_ROOT_KEY,
  getContentDimension,
  type ContentDimensionRootKey,
} from '@/modules/tags/default-tree';
import { ensureContentClassificationTree, ensureDimensionTag } from '@/modules/tags/init';
import { suggestArticleTagPaths, suggestContentCategoryPath } from '@/modules/tags/suggest';
import { countWords, extractArticleFromUrl } from '@/modules/ingest/extract';
import { translateParagraphsDetailed } from '@/modules/llm/gateway';
import { writeRuntimeLog } from '@/modules/logs/service';
import { getStorage } from '@/modules/storage';
import { splitParagraphs } from './paragraphs';
import type { TagSource } from '@/shared/types';

export type ContentTagDto = {
  id: string;
  name: string;
  parentId: string | null;
  rootKey: string | null;
  path: string;
  source: TagSource;
};

export type ContentListItem = typeof contents.$inferSelect & {
  tags: ContentTagDto[];
  tagSource: TagSource;
  topic: string | null;
  /** 内容库多级分类所在节点（内容分类分支）；未分类为 null */
  categoryId: string | null;
  /** 去掉「内容分类」根节点后的展示路径，如「新闻 / 教育/语言」 */
  category: string | null;
  /** 分类路径各层名称（不含根节点），用于树形筛选与逐级展示 */
  categoryPath: string[];
  /** 多维度分类：每个维度当前选中的分类标签（内容分类、来源网站……） */
  dimensions: ContentDimensionValue[];
};

export type ContentDimensionValue = {
  rootKey: ContentDimensionRootKey;
  name: string;
  tagId: string | null;
  /** 去掉维度根节点后的展示路径，如 ['新闻', '科技/发明'] 或 ['Silicon Republic'] */
  path: string[];
  label: string | null;
};

function pickDimension(tags: ContentTagDto[], rootKey: ContentDimensionRootKey, name: string): ContentDimensionValue {
  const candidates = tags.filter((t) => t.rootKey === rootKey);
  const deepest = candidates.reduce<ContentTagDto | null>((best, cur) => {
    const curDepth = cur.path.split(' / ').length;
    const bestDepth = best ? best.path.split(' / ').length : 0;
    return curDepth > bestDepth ? cur : best;
  }, null);
  const parts = deepest ? deepest.path.split(' / ') : [];
  const relative = parts[0] === name ? parts.slice(1) : parts;
  return {
    rootKey,
    name,
    tagId: deepest?.id ?? null,
    path: relative,
    label: relative.join(' / ') || null,
  };
}

function buildDimensions(tags: ContentTagDto[]): ContentDimensionValue[] {
  return CONTENT_DIMENSIONS.map((dimension) => pickDimension(tags, dimension.key, dimension.name));
}

function pickCategory(tags: ContentTagDto[]): Pick<ContentListItem, 'categoryId' | 'category' | 'categoryPath'> {
  const dimension = pickDimension(tags, CONTENT_CATEGORY_ROOT_KEY, CONTENT_CATEGORY_ROOT_NAME);
  return { categoryId: dimension.tagId, category: dimension.label, categoryPath: dimension.path };
}

async function tagsForContents(userId: string, contentIds: string[]) {
  if (!contentIds.length) return new Map<string, { tags: ContentTagDto[]; source: TagSource }>();
  return withUserTx(userId, async (tx) => {
    await ensureContentClassificationTree(tx, userId);
    const allTags = await tx.select().from(tags).where(eq(tags.userId, userId));
    const byId = new Map(allTags.map((t) => [t.id, t]));
    const rows = await tx
      .select({ materialId: materialTags.materialId, tagId: materialTags.tagId, source: materialTags.source })
      .from(materialTags)
      .where(and(eq(materialTags.userId, userId), eq(materialTags.materialType, 'content')));
    const grouped = new Map<string, Array<{ id: string; source: TagSource }>>();
    for (const row of rows) {
      if (!contentIds.includes(row.materialId)) continue;
      const list = grouped.get(row.materialId) ?? [];
      list.push({ id: row.tagId, source: row.source === 'user' ? 'user' : 'ai' });
      grouped.set(row.materialId, list);
    }
    function pathOf(id: string): string {
      const parts: string[] = [];
      let cur = byId.get(id);
      const guard = new Set<string>();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        parts.unshift(cur.name);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      return parts.join(' / ');
    }
    const result = new Map<string, { tags: ContentTagDto[]; source: TagSource }>();
    for (const id of contentIds) {
      const list = grouped.get(id) ?? [];
      const dto = list
        .map(({ id: tagId, source }) => {
          const node = byId.get(tagId);
          if (!node) return null;
          return {
            id: node.id,
            name: node.name,
            parentId: node.parentId ?? null,
            rootKey: node.rootKey ?? null,
            path: pathOf(node.id),
            source,
          } satisfies ContentTagDto;
        })
        .filter((x): x is ContentTagDto => x !== null);
      result.set(id, {
        tags: dto,
        source: list.some((t) => t.source === 'user') ? 'user' : 'ai',
      });
    }
    return result;
  });
}

export async function listContents(userId: string): Promise<ContentListItem[]> {
  const rows = await withUserTx(userId, async (tx) =>
    tx.select().from(contents).where(eq(contents.userId, userId)).orderBy(desc(contents.publishedDate), desc(contents.createdAt)),
  );
  const tagMap = await tagsForContents(
    userId,
    rows.map((r) => r.id),
  );
  return rows.map((row) => {
    const info = tagMap.get(row.id) ?? { tags: [], source: 'ai' as TagSource };
    const topic = info.tags.find((t) => t.rootKey === 'reading_topic')?.name ?? null;
    const category = pickCategory(info.tags.filter((t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY));
    return {
      ...row,
      tags: info.tags,
      tagSource: info.source,
      topic,
      ...category,
      dimensions: buildDimensions(info.tags),
    };
  });
}

export async function getContentListItem(userId: string, id: string): Promise<ContentListItem | null> {
  const rows = await listContents(userId);
  return rows.find((r) => r.id === id) ?? null;
}

export async function createContent(
  userId: string,
  input: {
    title: string;
    source?: string;
    sourceUrl?: string | null;
    body: string;
    publishedDate?: string;
    cefr?: string | null;
    categoryId?: string | null;
    sourceTagId?: string | null;
  },
): Promise<string> {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title) throw new Error('请填写标题');
  if (body.length < 20) throw new Error('正文太短，至少需要 20 个字符');
  if (body.length > 200_000) throw new Error('正文太长，最多 20 万字符');
  const publishedDate = input.publishedDate || new Date().toISOString().slice(0, 10);
  return withUserTx(userId, async (tx) => {
    await ensureContentClassificationTree(tx, userId);
    const rawSource = input.source?.trim() ?? '';
    let sourceTagId: string | null = null;
    let sourceFromUser = false;
    let selectedSourceName: string | null = null;
    if (input.sourceTagId) {
      const [sourceTag] = await tx
        .select()
        .from(tags)
        .where(
          and(
            eq(tags.id, input.sourceTagId),
            eq(tags.userId, userId),
            eq(tags.rootKey, CONTENT_SOURCE_ROOT_KEY),
          ),
        )
        .limit(1);
      if (!sourceTag) throw new Error('来源网站不存在');
      if (!sourceTag.parentId) throw new Error('请选择具体的来源网站');
      sourceTagId = sourceTag.id;
      selectedSourceName = sourceTag.name;
      sourceFromUser = true;
    }
    const source =
      rawSource && rawSource !== '手动粘贴' ? rawSource : selectedSourceName ?? (rawSource || '手动粘贴');
    const [row] = await tx
      .insert(contents)
      .values({
        userId,
        title,
        source,
        sourceUrl: input.sourceUrl?.trim() || null,
        publishedDate,
        wordCount: countWords(body),
        body,
        cefr: input.cefr ?? 'B2',
      })
      .returning({ id: contents.id });
    if (!row) throw new Error('保存文章失败');
    const paths = suggestArticleTagPaths(title, body);
    const tagIds = await suggestedMaterialTags(tx, userId, paths);
    for (const tagId of tagIds) {
      await addMaterialTag(tx, userId, 'content', row.id, tagId, 'ai');
    }
    let categoryTagId: string | null = null;
    let categorySource: TagSource = 'ai';
    if (input.categoryId) {
      const [category] = await tx
        .select()
        .from(tags)
        .where(
          and(
            eq(tags.id, input.categoryId),
            eq(tags.userId, userId),
            eq(tags.rootKey, CONTENT_CATEGORY_ROOT_KEY),
          ),
        )
        .limit(1);
      if (!category) throw new Error('内容分类不存在');
      if (!category.parentId) throw new Error('请选择具体的分类');
      categoryTagId = category.id;
      categorySource = 'user';
    } else {
      const [suggestedId] = await suggestedMaterialTags(tx, userId, [suggestContentCategoryPath(title, body)]);
      categoryTagId = suggestedId ?? null;
    }
    if (categoryTagId) {
      await addMaterialTag(tx, userId, 'content', row.id, categoryTagId, categorySource);
    }
    if (!sourceTagId && source !== '手动粘贴') {
      sourceTagId = await ensureDimensionTag(tx, userId, CONTENT_SOURCE_ROOT_KEY, source);
    }
    if (sourceTagId) {
      await addMaterialTag(tx, userId, 'content', row.id, sourceTagId, sourceFromUser ? 'user' : 'ai');
    }
    return row.id;
  });
}

export async function importContentFromUrl(
  userId: string,
  url: string,
  categoryId?: string | null,
  sourceTagId?: string | null,
): Promise<string> {
  const article = await extractArticleFromUrl(url);
  const id = await createContent(userId, {
    title: article.title,
    source: article.site,
    sourceUrl: article.sourceUrl,
    body: article.body,
    categoryId,
    sourceTagId,
  });
  if (article.snapshotHtml) {
    const key = `users/${userId}/contents/${id}/snapshot.html`;
    try {
      await getStorage().put(key, article.snapshotHtml, 'text/html; charset=utf-8');
      await withUserTx(userId, async (tx) => {
        await tx
          .update(contents)
          .set({ snapshotKey: key, updatedAt: new Date() })
          .where(and(eq(contents.id, id), eq(contents.userId, userId)));
      });
    } catch (error) {
      // Snapshot is an enhancement: keep the readable article even if object storage is down.
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(
        '[ingest] snapshot upload failed; article saved without snapshot:',
        reason,
      );
      await writeRuntimeLog(userId, {
        level: 'warn',
        category: 'ingest',
        event: 'snapshot_upload_failed',
        message: `原页快照保存失败，文章已保存但暂无快照：${reason}`,
        details: { contentId: id, reasonMessage: reason },
      });
    }
  }
  try {
    const paragraphs = splitParagraphs(article.body);
    const { translations, failures } = await translateParagraphsDetailed(paragraphs);
    if (translations.some((translation) => translation !== null)) {
      await updateContentParagraphTranslations(userId, id, translations);
    }
    const relevantFailures = failures.filter((failure) => failure.code !== 'missing_api_key');
    if (relevantFailures.length) {
      const first = relevantFailures[0]!;
      await writeRuntimeLog(userId, {
        level: 'warn',
        category: 'ingest',
        event: 'article_translation_failed',
        message: `文章「${article.title}」AI 段落翻译未完全成功：${first.message}`,
        details: {
          contentId: id,
          title: article.title,
          totalParagraphs: paragraphs.length,
          translatedParagraphs: translations.filter((translation) => Boolean(translation?.trim())).length,
          failureCount: relevantFailures.length,
          reasonCode: first.code,
          reasonMessage: first.message,
          httpStatus: first.status ?? null,
        },
      });
    }
  } catch (error) {
    // Translation is an enhancement: the scraped article stays readable if the LLM is unavailable.
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(
      '[ingest] paragraph translation failed; article saved without translations:',
      reason,
    );
    await writeRuntimeLog(userId, {
      level: 'error',
      category: 'ingest',
      event: 'article_translation_failed',
      message: `文章「${article.title}」AI 段落翻译失败：${reason}`,
      details: { contentId: id, title: article.title, reasonCode: 'exception', reasonMessage: reason },
    });
  }
  return id;
}

export async function updateContentParagraphTranslations(
  userId: string,
  contentId: string,
  translations: Array<string | null>,
): Promise<void> {
  await withUserTx(userId, async (tx) => {
    await tx
      .update(contents)
      .set({ paragraphTranslations: translations, updatedAt: new Date() })
      .where(and(eq(contents.id, contentId), eq(contents.userId, userId)));
  });
}

/**
 * 调整一篇文章在某个内容分类维度下的归属（如内容分类、来源网站）。
 * 同一维度下最多保留一个标签，不同维度之间互不影响，也与「阅读题材」等
 * 通用标签互不影响。
 */
export async function setContentDimension(
  userId: string,
  contentId: string,
  rootKey: string,
  tagId: string | null,
): Promise<void> {
  const dimension = getContentDimension(rootKey);
  if (!dimension) throw new Error('分类维度不存在');
  await withUserTx(userId, async (tx) => {
    await ensureContentClassificationTree(tx, userId);
    const subject = await materialSubject(tx, userId, 'content', contentId);
    if (!subject) throw new Error('文章不存在');
    const dimensionTags = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.userId, userId), eq(tags.rootKey, rootKey)));
    const dimensionIds = dimensionTags.map((t) => t.id);
    if (dimensionIds.length) {
      await tx
        .delete(materialTags)
        .where(
          and(
            eq(materialTags.userId, userId),
            eq(materialTags.materialType, 'content'),
            eq(materialTags.materialId, contentId),
            inArray(materialTags.tagId, dimensionIds),
          ),
        );
    }
    if (!tagId) return;
    const [target] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.id, tagId), eq(tags.userId, userId), eq(tags.rootKey, rootKey)))
      .limit(1);
    if (!target) throw new Error(`${dimension.name}不存在`);
    if (!target.parentId) throw new Error('请选择具体的分类');
    await tx.insert(materialTags).values({
      userId,
      materialType: 'content',
      materialId: contentId,
      tagId,
      source: 'user',
    });
  });
}

export async function setContentCategory(
  userId: string,
  contentId: string,
  categoryId: string | null,
): Promise<void> {
  return setContentDimension(userId, contentId, CONTENT_CATEGORY_ROOT_KEY, categoryId);
}

export async function updateContentProgress(userId: string, id: string, progress: number): Promise<void> {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  await withUserTx(userId, async (tx) => {
    await tx
      .update(contents)
      .set({ progress: clamped, updatedAt: new Date() })
      .where(and(eq(contents.id, id), eq(contents.userId, userId)));
  });
}

export async function getReaderData(userId: string, contentId: string) {
  const item = await getContentListItem(userId, contentId);
  if (!item) return null;
  const [words, chunks, cohesions, segmentations, knowledge, annotations, counts] = await Promise.all([
    withUserTx(userId, async (tx) =>
      tx
        .select()
        .from(lexiconItems)
        .where(and(eq(lexiconItems.userId, userId), eq(lexiconItems.contentId, contentId)))
        .orderBy(desc(lexiconItems.createdAt)),
    ),
    withUserTx(userId, async (tx) =>
      tx
        .select({
          id: chunkItems.id,
          sentenceId: chunkItems.sentenceId,
          text: chunkItems.text,
          description: chunkItems.description,
          example: chunkItems.example,
          context: chunkItems.context,
        })
        .from(chunkItems)
        .where(and(eq(chunkItems.userId, userId), eq(chunkItems.contentId, contentId)))
        .orderBy(desc(chunkItems.createdAt)),
    ),
    withUserTx(userId, async (tx) =>
      tx
        .select({
          id: cohesionItems.id,
          sentenceId: cohesionItems.sentenceId,
          text: cohesionItems.text,
          description: cohesionItems.description,
          example: cohesionItems.example,
          context: cohesionItems.context,
        })
        .from(cohesionItems)
        .where(and(eq(cohesionItems.userId, userId), eq(cohesionItems.contentId, contentId)))
        .orderBy(desc(cohesionItems.createdAt)),
    ),
    withUserTx(userId, async (tx) =>
      tx
        .select({
          id: segmentationItems.id,
          sentenceId: segmentationItems.sentenceId,
          text: segmentationItems.text,
          parts: segmentationItems.parts,
        })
        .from(segmentationItems)
        .where(and(eq(segmentationItems.userId, userId), eq(segmentationItems.contentId, contentId)))
        .orderBy(desc(segmentationItems.createdAt)),
    ),
    withUserTx(userId, async (tx) =>
      tx
        .select()
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.userId, userId), eq(knowledgeItems.contentId, contentId)))
        .orderBy(desc(knowledgeItems.createdAt)),
    ),
    withUserTx(userId, async (tx) =>
      tx
        .select({
          id: contentAnnotations.id,
          paragraphIndex: contentAnnotations.paragraphIndex,
          startOffset: contentAnnotations.startOffset,
          endOffset: contentAnnotations.endOffset,
          quote: contentAnnotations.quote,
          comment: contentAnnotations.comment,
        })
        .from(contentAnnotations)
        .where(
          and(
            eq(contentAnnotations.userId, userId),
            eq(contentAnnotations.contentId, contentId),
          ),
        )
        .orderBy(
          asc(contentAnnotations.paragraphIndex),
          asc(contentAnnotations.startOffset),
          asc(contentAnnotations.createdAt),
        ),
    ),
    withUserTx(userId, async (tx) => {
      const [w] = await tx
        .select({ value: count() })
        .from(lexiconItems)
        .where(and(eq(lexiconItems.userId, userId), eq(lexiconItems.contentId, contentId)));
      const [s] = await tx
        .select({ value: count() })
        .from(sentenceItems)
        .where(and(eq(sentenceItems.userId, userId), eq(sentenceItems.contentId, contentId)));
      const [ch] = await tx
        .select({ value: count() })
        .from(chunkItems)
        .where(and(eq(chunkItems.userId, userId), eq(chunkItems.contentId, contentId)));
      const [co] = await tx
        .select({ value: count() })
        .from(cohesionItems)
        .where(and(eq(cohesionItems.userId, userId), eq(cohesionItems.contentId, contentId)));
      const [sg] = await tx
        .select({ value: count() })
        .from(segmentationItems)
        .where(and(eq(segmentationItems.userId, userId), eq(segmentationItems.contentId, contentId)));
      const [k] = await tx
        .select({ value: count() })
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.userId, userId), eq(knowledgeItems.contentId, contentId)));
      const [a] = await tx
        .select({ value: count() })
        .from(contentAnnotations)
        .where(
          and(
            eq(contentAnnotations.userId, userId),
            eq(contentAnnotations.contentId, contentId),
          ),
        );
      return {
        words: Number(w?.value ?? 0),
        sentences: Number(s?.value ?? 0),
        chunks: Number(ch?.value ?? 0),
        cohesions: Number(co?.value ?? 0),
        segmentations: Number(sg?.value ?? 0),
        knowledge: Number(k?.value ?? 0),
        annotations: Number(a?.value ?? 0),
      };
    }),
  ]);
  const sentences = await listSentenceNotesForContent(userId, contentId);
  return { content: item, words, sentences, chunks, cohesions, segmentations, knowledge, annotations, counts };
}
