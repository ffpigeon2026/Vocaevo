import { and, asc, eq, sql } from 'drizzle-orm';
import { dictionaries, dictionaryItems } from '@/db/schema';
import type { Tx } from '@/db/tenant';
import {
  UNDERSTANDING_CATEGORY_DICTIONARY_KEY,
  DEFAULT_DICTIONARIES,
} from './defaults';

/**
 * Inserts the built-in dictionaries for a user when missing. Safe to call on
 * every dictionary-related request and inside the first-run setup transaction.
 */
export async function ensureDefaultDictionaries(tx: Tx, userId: string): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('vocaevo_dictionaries:' || ${userId}))`,
  );
  for (const definition of DEFAULT_DICTIONARIES) {
    const [existing] = await tx
      .select({ id: dictionaries.id })
      .from(dictionaries)
      .where(
        and(eq(dictionaries.userId, userId), eq(dictionaries.key, definition.key)),
      )
      .limit(1);
    if (existing) continue;
    const [created] = await tx
      .insert(dictionaries)
      .values({
        userId,
        key: definition.key,
        name: definition.name,
        description: definition.description,
      })
      .onConflictDoNothing()
      .returning({ id: dictionaries.id });
    if (!created) continue;
    if (definition.items.length) {
      await tx
        .insert(dictionaryItems)
        .values(
          definition.items.map((item, index) => ({
            userId,
            dictionaryId: created.id,
            name: item.name,
            description: item.description,
            sortOrder: index,
          })),
        )
        .onConflictDoNothing();
    }
  }
}

export type UnderstandingCategoryOption = { id: string; name: string };

export async function listUnderstandingCategoryItemsTx(
  tx: Tx,
  userId: string,
): Promise<UnderstandingCategoryOption[]> {
  await ensureDefaultDictionaries(tx, userId);
  const [dictionary] = await tx
    .select({ id: dictionaries.id })
    .from(dictionaries)
    .where(
      and(
        eq(dictionaries.userId, userId),
        eq(dictionaries.key, UNDERSTANDING_CATEGORY_DICTIONARY_KEY),
      ),
    )
    .limit(1);
  if (!dictionary) return [];
  return tx
    .select({ id: dictionaryItems.id, name: dictionaryItems.name })
    .from(dictionaryItems)
    .where(
      and(
        eq(dictionaryItems.userId, userId),
        eq(dictionaryItems.dictionaryId, dictionary.id),
      ),
    )
    .orderBy(asc(dictionaryItems.sortOrder), asc(dictionaryItems.name));
}

export function normalizeUnderstandingCategoryName(raw: string | null | undefined): string {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text
    .replace(/^[\s"'`“”‘’「」『』【】《》().。，,：:；;！!？?]+/, '')
    .replace(/[\s"'`“”‘’「」『』【】《》().。，,：:；;！!？?]+$/, '')
    .trim();
}

export function matchUnderstandingCategory(
  rawName: string | null | undefined,
  items: UnderstandingCategoryOption[],
): UnderstandingCategoryOption | null {
  const clean = normalizeUnderstandingCategoryName(rawName);
  if (!clean) return null;
  if (!items.length) return null;
  const lower = clean.toLowerCase();
  const exact = items.find((item) => item.name.trim().toLowerCase() === lower);
  if (exact) return exact;
  // The model may wrap the label with a short parenthetical explanation; accept
  // an unambiguous item name contained in the returned text.
  const contained = items.filter((item) => lower.includes(item.name.trim().toLowerCase()));
  if (contained.length === 1) return contained[0]!;
  if (items.length === 1) return items[0]!;
  return null;
}

export async function resolveUnderstandingCategoryTx(
  tx: Tx,
  userId: string,
  rawName: string | null | undefined,
): Promise<UnderstandingCategoryOption | null> {
  const items = await listUnderstandingCategoryItemsTx(tx, userId);
  return matchUnderstandingCategory(rawName, items);
}
