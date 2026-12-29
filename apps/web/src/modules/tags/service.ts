import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  cohesionItems,
  contents,
  knowledgeItems,
  lexiconItems,
  materialTags,
  patternItems,
  segmentationItems,
  sentenceItems,
  tags,
  tenseItems,
} from '@/db/schema';
import { withUserTx, type Tx } from '@/db/tenant';
import type { MaterialType, TagSource } from '@/shared/types';
import { CONTENT_DIMENSION_KEYS } from './default-tree';
import { ensureContentClassificationTree } from './init';
import { buildPathMap } from './suggest';

export type TagDto = {
  id: string;
  parentId: string | null;
  rootKey: string | null;
  name: string;
  sortOrder: number;
  usage: number;
  path: string;
};

export type MaterialTagsDto = {
  tags: Array<TagDto & { source: TagSource }>;
  source: TagSource;
};

function buildDtos(rows: Array<typeof tags.$inferSelect>, usage: Map<string, number>) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return rows.map((row) => {
    const parts: string[] = [];
    let cur: (typeof rows)[number] | undefined = row;
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      parts.unshift(cur.name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return {
      id: row.id,
      parentId: row.parentId ?? null,
      rootKey: row.rootKey ?? null,
      name: row.name,
      sortOrder: row.sortOrder,
      usage: usage.get(row.id) ?? 0,
      path: parts.join(' / '),
    } satisfies TagDto;
  });
}

export async function listTags(userId: string): Promise<TagDto[]> {
  return withUserTx(userId, async (tx) => {
    await ensureContentClassificationTree(tx, userId);
    const rows = await tx
      .select()
      .from(tags)
      .where(eq(tags.userId, userId))
      .orderBy(asc(tags.sortOrder), asc(tags.name));
    const counts = await tx
      .select({ tagId: materialTags.tagId, cnt: sql<number>`count(*)::int` })
      .from(materialTags)
      .where(eq(materialTags.userId, userId))
      .groupBy(materialTags.tagId);
    const usage = new Map(counts.map((c) => [c.tagId, Number(c.cnt)]));
    return buildDtos(rows, usage);
  });
}

export async function createTag(
  userId: string,
  input: { name: string; parentId?: string | null; rootKey?: string | null },
): Promise<TagDto> {
  const name = input.name.trim();
  if (!name) throw new Error('标签名称不能为空');
  if (name.length > 24) throw new Error('标签名称最多 24 个字符');
  return withUserTx(userId, async (tx) => {
    let parent: typeof tags.$inferSelect | undefined;
    if (input.parentId) {
      [parent] = await tx
        .select()
        .from(tags)
        .where(and(eq(tags.id, input.parentId), eq(tags.userId, userId)))
        .limit(1);
      if (!parent) throw new Error('父标签不存在');
    }
    const siblings = await tx
      .select({ id: tags.id, name: tags.name, parentId: tags.parentId })
      .from(tags)
      .where(eq(tags.userId, userId));
    const duplicate = siblings.some(
      (s) => (s.parentId ?? null) === (input.parentId ?? null) && s.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) throw new Error('同一层级下已存在同名标签');
    const rootKey = parent?.rootKey ?? input.rootKey ?? 'custom';
    const maxOrder = siblings.filter((s) => (s.parentId ?? null) === (input.parentId ?? null)).length;
    const [row] = await tx
      .insert(tags)
      .values({ userId, parentId: input.parentId ?? null, rootKey, name, sortOrder: maxOrder })
      .returning();
    if (!row) throw new Error('创建标签失败');
    const all = await tx.select().from(tags).where(eq(tags.userId, userId));
    const dtos = buildDtos(all, new Map());
    return dtos.find((d) => d.id === row.id)!;
  });
}

export async function updateTag(
  userId: string,
  id: string,
  input: { name?: string; parentId?: string | null },
): Promise<TagDto> {
  return withUserTx(userId, async (tx) => {
    const all = await tx.select().from(tags).where(eq(tags.userId, userId));
    const current = all.find((t) => t.id === id);
    if (!current) throw new Error('标签不存在');
    const name = (input.name ?? current.name).trim();
    if (!name) throw new Error('标签名称不能为空');
    if (name.length > 24) throw new Error('标签名称最多 24 个字符');
    const parentId = input.parentId === undefined ? current.parentId : input.parentId;
    const childrenByParent = new Map<string, string[]>();
    for (const t of all) {
      if (!t.parentId) continue;
      const list = childrenByParent.get(t.parentId) ?? [];
      list.push(t.id);
      childrenByParent.set(t.parentId, list);
    }
    const descendantIds = new Set<string>([id]);
    const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const child of childrenByParent.get(cur) ?? []) {
        if (!descendantIds.has(child)) {
          descendantIds.add(child);
          queue.push(child);
        }
      }
    }
    if (parentId) {
      if (descendantIds.has(parentId)) throw new Error('不能把标签移动到自己或子标签下面');
      if (!all.some((t) => t.id === parentId)) throw new Error('父标签不存在');
    }
    const duplicate = all.some(
      (t) => t.id !== id && (t.parentId ?? null) === (parentId ?? null) && t.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) throw new Error('同一层级下已存在同名标签');
    const parent = parentId ? all.find((t) => t.id === parentId) : undefined;
    const rootKey = parent ? parent.rootKey : current.parentId ? current.rootKey : current.rootKey ?? 'custom';
    await tx
      .update(tags)
      .set({ name, parentId: parentId ?? null, rootKey, updatedAt: new Date() })
      .where(and(eq(tags.id, id), eq(tags.userId, userId)));
    if (rootKey !== current.rootKey || parentId !== current.parentId) {
      const ids = Array.from(descendantIds).filter((x) => x !== id);
      if (rootKey && ids.length) {
        await tx
          .update(tags)
          .set({ rootKey, updatedAt: new Date() })
          .where(and(eq(tags.userId, userId), inArray(tags.id, ids)));
      }
    }
    const updated = await tx.select().from(tags).where(eq(tags.userId, userId));
    return buildDtos(updated, new Map()).find((d) => d.id === id)!;
  });
}

export async function deleteTag(userId: string, id: string): Promise<void> {
  await withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.id, id), eq(tags.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('标签不存在');
    // FK cascades remove descendants and material_tags references (source data is untouched).
    await tx.delete(tags).where(and(eq(tags.id, id), eq(tags.userId, userId)));
  });
}

async function readMaterialTags(
  tx: Tx,
  userId: string,
  materialType: MaterialType,
  materialId: string,
  fallbackSource: TagSource = 'ai',
): Promise<MaterialTagsDto> {
  const rows = await tx
    .select({
      tag: tags,
      source: materialTags.source,
    })
    .from(materialTags)
    .innerJoin(tags, eq(materialTags.tagId, tags.id))
    .where(
      and(
        eq(materialTags.userId, userId),
        eq(materialTags.materialType, materialType),
        eq(materialTags.materialId, materialId),
      ),
    );
  const allTags = await tx.select().from(tags).where(eq(tags.userId, userId));
  const usage = new Map<string, number>();
  const dtos = buildDtos(allTags, usage);
  const dtoById = new Map(dtos.map((d) => [d.id, d]));
  const overallSource: TagSource = rows.some((r) => r.source === 'user') ? 'user' : rows.length ? 'ai' : fallbackSource;
  return {
    tags: rows
      .map((r) => {
        const dto = dtoById.get(r.tag.id);
        return dto ? { ...dto, source: (r.source === 'user' ? 'user' : 'ai') as TagSource } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    source: overallSource,
  };
}

export async function getMaterialTags(
  userId: string,
  materialType: MaterialType,
  materialId: string,
): Promise<MaterialTagsDto> {
  return withUserTx(userId, (tx) => readMaterialTags(tx, userId, materialType, materialId));
}

export async function setMaterialTags(
  userId: string,
  materialType: MaterialType,
  materialId: string,
  tagIds: string[],
  source: TagSource = 'user',
): Promise<MaterialTagsDto> {
  return withUserTx(userId, async (tx) => {
    const subject = await materialSubject(tx, userId, materialType, materialId);
    if (!subject) throw new Error('原始材料不存在');
    const ids = Array.from(new Set(tagIds));
    let validIds: string[] = [];
    if (ids.length) {
      const found = await tx
        .select({ id: tags.id })
        .from(tags)
        .where(and(eq(tags.userId, userId), inArray(tags.id, ids)));
      const exists = new Set(found.map((t) => t.id));
      validIds = ids.filter((id) => exists.has(id));
    }
    // 内容库的多维度分类标签由 setContentDimension 单独维护：通用标签保存不能顺带删掉它们。
    let preservedCategories: Array<{ tagId: string; source: string }> = [];
    if (materialType === 'content') {
      const currentCategories = await tx
        .select({ tagId: materialTags.tagId, source: materialTags.source })
        .from(materialTags)
        .innerJoin(tags, eq(materialTags.tagId, tags.id))
        .where(
          and(
            eq(materialTags.userId, userId),
            eq(materialTags.materialType, 'content'),
            eq(materialTags.materialId, materialId),
            inArray(tags.rootKey, CONTENT_DIMENSION_KEYS),
          ),
        );
      preservedCategories = currentCategories.filter((c) => !validIds.includes(c.tagId));
    }
    await tx
      .delete(materialTags)
      .where(
        and(
          eq(materialTags.userId, userId),
          eq(materialTags.materialType, materialType),
          eq(materialTags.materialId, materialId),
        ),
      );
    if (validIds.length) {
      await tx.insert(materialTags).values(
        validIds.map((tagId) => ({
          userId,
          materialType,
          materialId,
          tagId,
          source,
        })),
      );
    }
    if (preservedCategories.length) {
      await tx.insert(materialTags).values(
        preservedCategories.map((c) => ({
          userId,
          materialType,
          materialId,
          tagId: c.tagId,
          source: c.source === 'user' ? 'user' : 'ai',
        })),
      );
    }
    return readMaterialTags(tx, userId, materialType, materialId, source);
  });
}

export async function addMaterialTag(
  tx: Tx,
  userId: string,
  materialType: MaterialType,
  materialId: string,
  tagId: string,
  source: TagSource,
): Promise<void> {
  await tx
    .insert(materialTags)
    .values({ userId, materialType, materialId, tagId, source })
    .onConflictDoNothing();
}

export async function materialSubject(
  tx: Tx,
  userId: string,
  materialType: MaterialType,
  materialId: string,
): Promise<{ id: string } | null> {
  if (materialType === 'content') {
    const [row] = await tx
      .select({ id: contents.id })
      .from(contents)
      .where(and(eq(contents.id, materialId), eq(contents.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  if (materialType === 'word') {
    const [row] = await tx
      .select({ id: lexiconItems.id })
      .from(lexiconItems)
      .where(and(eq(lexiconItems.id, materialId), eq(lexiconItems.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  if (materialType === 'sentence') {
    const [row] = await tx
      .select({ id: sentenceItems.id })
      .from(sentenceItems)
      .where(and(eq(sentenceItems.id, materialId), eq(sentenceItems.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  if (materialType === 'knowledge') {
    const [row] = await tx
      .select({ id: knowledgeItems.id })
      .from(knowledgeItems)
      .where(and(eq(knowledgeItems.id, materialId), eq(knowledgeItems.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  if (materialType === 'cohesion') {
    const [row] = await tx
      .select({ id: cohesionItems.id })
      .from(cohesionItems)
      .where(and(eq(cohesionItems.id, materialId), eq(cohesionItems.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  if (materialType === 'segmentation') {
    const [row] = await tx
      .select({ id: segmentationItems.id })
      .from(segmentationItems)
      .where(and(eq(segmentationItems.id, materialId), eq(segmentationItems.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  if (materialType === 'tense') {
    const [row] = await tx
      .select({ id: tenseItems.id })
      .from(tenseItems)
      .where(and(eq(tenseItems.id, materialId), eq(tenseItems.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  if (materialType === 'pattern') {
    const [row] = await tx
      .select({ id: patternItems.id })
      .from(patternItems)
      .where(and(eq(patternItems.id, materialId), eq(patternItems.userId, userId)))
      .limit(1);
    return row ?? null;
  }
  return null;
}

export async function suggestedMaterialTags(
  tx: Tx,
  userId: string,
  paths: string[][],
): Promise<string[]> {
  const rows = await tx.select().from(tags).where(eq(tags.userId, userId));
  const map = buildPathMap(rows);
  return paths.map((p) => map.get(p.join('/').toLowerCase())).filter((id): id is string => Boolean(id));
}
