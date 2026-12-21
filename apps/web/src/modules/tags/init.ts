import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { contents, materialTags, tags } from '@/db/schema';
import type { Tx } from '@/db/tenant';
import { CONTENT_CATEGORY_ROOT_KEY, DEFAULT_TAG_TREE, type DefaultTagNode } from './default-tree';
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

/**
 * The content library's multi-level category tree (内容分类 → 新闻 / 招聘广告 / 学术论文 → …)
 * is core system configuration: it is created on demand for every account, including
 * accounts that started with an empty tag tree or predate this branch. Idempotent and
 * guarded by a transaction-scoped advisory lock so concurrent requests cannot duplicate it.
 *
 * When the branch is first created for an existing account, existing articles that have no
 * category yet receive the deterministic AI-suggested category (source = ai); articles the
 * user later moves out of any category are not re-classified.
 */
export async function ensureContentCategoryTree(tx: Tx, userId: string): Promise<Map<string, string>> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('vocaevo_content_category:' || ${userId}))`);
  const existing = await tx
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.userId, userId), eq(tags.rootKey, CONTENT_CATEGORY_ROOT_KEY)))
    .limit(1);
  if (existing.length) return new Map();
  const all = await tx.select({ id: tags.id }).from(tags).where(eq(tags.userId, userId));
  const nodes = DEFAULT_TAG_TREE.filter((n) => n.rootKey === CONTENT_CATEGORY_ROOT_KEY);
  const idByKey = await insertNodes(tx, userId, nodes, all.length);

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

  const rows = await tx
    .select({ id: contents.id, title: contents.title, body: contents.body })
    .from(contents)
    .where(eq(contents.userId, userId));
  for (const row of rows) {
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
  return idByKey;
}
