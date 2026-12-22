import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { contents, materialTags, tags } from '@/db/schema';
import type { Tx } from '@/db/tenant';
import {
  CONTENT_CATEGORY_ROOT_KEY,
  CONTENT_SOURCE_ROOT_KEY,
  DEFAULT_TAG_TREE,
  type ContentDimensionRootKey,
  type DefaultTagNode,
} from './default-tree';
import { suggestContentCategoryPath } from './suggest';

async function insertNodes(tx: Tx, userId: string, nodes: DefaultTagNode[], startOrder: number): Promise<Map<string, string>> {
  const idByKey = new Map<string, string>();
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    const id = randomUUID();
    idByKey.set(node.key, id);
    await tx.insert(tags).values({
      id,
      userId,
      parentId: node.parentKey ? idByKey.get(node.parentKey) ?? null : null,
      rootKey: node.rootKey,
      name: node.name,
      sortOrder: startOrder + i,
    });
  }
  return idByKey;
}

/**
 * Inserts the built-in tag taxonomy for a new user. This is system configuration
 * (not demo content): it contains no articles, words, sentences, knowledge or
 * life-phase samples. Returns an empty map if the user already has tags.
 */
export async function initializeDefaultTagTree(tx: Tx, userId: string): Promise<Map<string, string>> {
  const existing = await tx.select({ id: tags.id }).from(tags).where(eq(tags.userId, userId)).limit(1);
  if (existing.length) return new Map();
  return insertNodes(tx, userId, DEFAULT_TAG_TREE, 0);
}

const MAX_DIMENSION_VALUE_LENGTH = 24;

export function normalizeDimensionValue(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_DIMENSION_VALUE_LENGTH).trim();
}

/**
 * Finds or creates a flat child tag (e.g. a source site like "Silicon Republic")
 * under a content classification dimension root. System-created from article
 * metadata; returns null when the dimension root has not been initialized.
 */
export async function ensureDimensionTag(
  tx: Tx,
  userId: string,
  rootKey: ContentDimensionRootKey,
  rawName: string,
): Promise<string | null> {
  const name = normalizeDimensionValue(rawName);
  if (!name) return null;
  const rows = await tx
    .select()
    .from(tags)
    .where(and(eq(tags.userId, userId), eq(tags.rootKey, rootKey)));
  const root = rows.find((t) => !t.parentId);
  if (!root) return null;

  const existing = rows.find((t) => t.parentId === root.id && t.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;

  const maxOrder = rows
    .filter((t) => t.parentId === root.id)
    .reduce((max, t) => Math.max(max, t.sortOrder), -1);
  const [inserted] = await tx
    .insert(tags)
    .values({
      id: randomUUID(),
      userId,
      parentId: root.id,
      rootKey,
      name,
      sortOrder: maxOrder + 1,
    })
    .onConflictDoNothing()
    .returning({ id: tags.id });
  if (inserted) return inserted.id;

  // A concurrent request inserted it first; resolve the existing id.
  const [again] = await tx
    .select({ id: tags.id })
    .from(tags)
    .where(
      and(
        eq(tags.userId, userId),
        eq(tags.parentId, root.id),
        sql`lower(${tags.name}) = ${name.toLowerCase()}`,
      ),
    )
    .limit(1);
  return again?.id ?? null;
}

/**
 * The content library's classification trees (内容分类 → 新闻 / 招聘广告 / 学术论文 → …,
 * plus 来源网站) are core system configuration: they are created on demand for every account,
 * including accounts that started with an empty tag tree or predate these branches. Idempotent
 * and guarded by a transaction-scoped advisory lock so concurrent requests cannot duplicate it.
 *
 * When a branch is first created for an existing account, existing articles are backfilled:
 * 内容分类 receives the deterministic AI-suggested category (source = ai), and 来源网站 receives
 * a tag derived from the article's source metadata. Articles the user later clears are not
 * re-classified.
 */
export async function ensureContentClassificationTree(tx: Tx, userId: string): Promise<Map<string, string>> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('vocaevo_content_classification:' || ${userId}))`);
  const existingTags = await tx.select().from(tags).where(eq(tags.userId, userId));
  const idByKey = new Map<string, string>();
  let nextOrder = existingTags.length;

  const createdDimensions = new Set<ContentDimensionRootKey>();
  for (const rootKey of [CONTENT_CATEGORY_ROOT_KEY, CONTENT_SOURCE_ROOT_KEY] as const) {
    if (existingTags.some((t) => t.rootKey === rootKey)) continue;
    const nodes = DEFAULT_TAG_TREE.filter((n) => n.rootKey === rootKey);
    const inserted = await insertNodes(tx, userId, nodes, nextOrder);
    nextOrder += nodes.length;
    for (const [key, id] of inserted) idByKey.set(key, id);
    createdDimensions.add(rootKey);
  }

  const contentRows = await tx
    .select({ id: contents.id, title: contents.title, body: contents.body, source: contents.source })
    .from(contents)
    .where(eq(contents.userId, userId));

  if (createdDimensions.has(CONTENT_CATEGORY_ROOT_KEY)) {
    const nodes = DEFAULT_TAG_TREE.filter((n) => n.rootKey === CONTENT_CATEGORY_ROOT_KEY);
    const byKey = new Map(nodes.map((n) => [n.key, n]));
    const pathToId = new Map<string, string>();
    for (const node of nodes) {
      if (!node.parentKey) continue;
      const parts: string[] = [node.name];
      let parent = byKey.get(node.parentKey);
      while (parent && parent.parentKey) {
        parts.unshift(parent.name);
        parent = byKey.get(parent.parentKey);
      }
      pathToId.set(parts.join('/'), idByKey.get(node.key)!);
    }

    for (const row of contentRows) {
      const relative = suggestContentCategoryPath(row.title, row.body).slice(1);
      const targetId =
        pathToId.get(relative.join('/')) ??
        pathToId.get(relative.slice(0, 1).join('/')) ??
        pathToId.get('新闻');
      if (!targetId) continue;
      await tx
        .insert(materialTags)
        .values({
          userId,
          materialType: 'content',
          materialId: row.id,
          tagId: targetId,
          source: 'ai',
        })
        .onConflictDoNothing();
    }
  }

  if (createdDimensions.has(CONTENT_SOURCE_ROOT_KEY)) {
    for (const row of contentRows) {
      const sourceName = row.source?.trim();
      if (!sourceName || sourceName === '手动粘贴') continue;
      const tagId = await ensureDimensionTag(tx, userId, CONTENT_SOURCE_ROOT_KEY, sourceName);
      if (!tagId) continue;
      await tx
        .insert(materialTags)
        .values({
          userId,
          materialType: 'content',
          materialId: row.id,
          tagId,
          source: 'ai',
        })
        .onConflictDoNothing();
    }
  }

  return idByKey;
}
