import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { tags } from '@/db/schema';
import type { Tx } from '@/db/tenant';
import { DEFAULT_TAG_TREE } from './default-tree';

/**
 * Inserts the built-in tag taxonomy for a new user. This is system configuration
 * (not demo content): it contains no articles, words, sentences, knowledge or
 * life-phase samples. Returns an empty map if the user already has tags.
 */
export async function initializeDefaultTagTree(tx: Tx, userId: string): Promise<Map<string, string>> {
  const existing = await tx.select({ id: tags.id }).from(tags).where(eq(tags.userId, userId)).limit(1);
  if (existing.length) return new Map();
  const idByKey = new Map<string, string>();
  for (let i = 0; i < DEFAULT_TAG_TREE.length; i++) {
    const node = DEFAULT_TAG_TREE[i]!;
    const id = randomUUID();
    idByKey.set(node.key, id);
    await tx.insert(tags).values({
      id,
      userId,
      parentId: node.parentKey ? idByKey.get(node.parentKey) ?? null : null,
      rootKey: node.rootKey,
      name: node.name,
      sortOrder: i,
    });
  }
  return idByKey;
}
