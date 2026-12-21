import { and, count, desc, eq } from 'drizzle-orm';
import { contents, knowledgeItems, lexiconItems, materialTags, sentenceItems, tags } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import { addMaterialTag, suggestedMaterialTags } from '@/modules/tags/service';
import { suggestArticleTagPaths } from '@/modules/tags/suggest';
import { countWords, extractArticleFromUrl } from '@/modules/ingest/extract';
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
};

async function tagsForContents(userId: string, contentIds: string[]) {
  if (!contentIds.length) return new Map<string, { tags: ContentTagDto[]; source: TagSource }>();
  return withUserTx(userId, async (tx) => {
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
    return { ...row, tags: info.tags, tagSource: info.source, topic };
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
  },
): Promise<string> {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title) throw new Error('请填写标题');
  if (body.length < 20) throw new Error('正文太短，至少需要 20 个字符');
  if (body.length > 200_000) throw new Error('正文太长，最多 20 万字符');
  const publishedDate = input.publishedDate || new Date().toISOString().slice(0, 10);
  const source = input.source?.trim() || '手动粘贴';
  return withUserTx(userId, async (tx) => {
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
    return row.id;
  });
}

export async function importContentFromUrl(userId: string, url: string): Promise<string> {
  const article = await extractArticleFromUrl(url);
  return createContent(userId, {
    title: article.title,
    source: article.site,
    sourceUrl: article.sourceUrl,
    body: article.body,
  });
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
  const [words, sentences, knowledge, counts] = await Promise.all([
    withUserTx(userId, async (tx) =>
      tx
        .select()
        .from(lexiconItems)
        .where(and(eq(lexiconItems.userId, userId), eq(lexiconItems.contentId, contentId)))
        .orderBy(desc(lexiconItems.createdAt)),
    ),
    withUserTx(userId, async (tx) =>
      tx
        .select()
        .from(sentenceItems)
        .where(and(eq(sentenceItems.userId, userId), eq(sentenceItems.contentId, contentId)))
        .orderBy(desc(sentenceItems.createdAt)),
    ),
    withUserTx(userId, async (tx) =>
      tx
        .select()
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.userId, userId), eq(knowledgeItems.contentId, contentId)))
        .orderBy(desc(knowledgeItems.createdAt)),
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
      const [k] = await tx
        .select({ value: count() })
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.userId, userId), eq(knowledgeItems.contentId, contentId)));
      return { words: Number(w?.value ?? 0), sentences: Number(s?.value ?? 0), knowledge: Number(k?.value ?? 0) };
    }),
  ]);
  return { content: item, words, sentences, knowledge, counts };
}
