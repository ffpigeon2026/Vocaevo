import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { dictionaries, dictionaryItems, understandingItems } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import { isBuiltinDictionaryKey } from './defaults';
import { ensureDefaultDictionaries } from './init';

export type DictionaryItemDto = {
  id: string;
  dictionaryId: string;
  name: string;
  description: string;
  sortOrder: number;
  usage: number;
};

export type DictionaryDto = {
  id: string;
  key: string;
  name: string;
  description: string;
  builtin: boolean;
  items: DictionaryItemDto[];
};

function cleanDictionaryName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) throw new Error('字典名称不能为空');
  if (name.length > 40) throw new Error('字典名称太长，最多 40 个字符');
  return name;
}

function cleanDescription(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const description = raw.trim();
  if (description.length > 300) throw new Error('说明太长，最多 300 个字符');
  return description;
}

function cleanItemName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) throw new Error('字典项名称不能为空');
  if (name.length > 24) throw new Error('字典项名称太长，最多 24 个字符');
  return name;
}

export async function listDictionaries(userId: string): Promise<DictionaryDto[]> {
  return withUserTx(userId, async (tx) => {
    await ensureDefaultDictionaries(tx, userId);
    const dictRows = await tx
      .select()
      .from(dictionaries)
      .where(eq(dictionaries.userId, userId))
      .orderBy(asc(dictionaries.createdAt), asc(dictionaries.name));
    const itemRows = await tx
      .select()
      .from(dictionaryItems)
      .where(eq(dictionaryItems.userId, userId))
      .orderBy(
        asc(dictionaryItems.dictionaryId),
        asc(dictionaryItems.sortOrder),
        asc(dictionaryItems.name),
      );
    const usageRows = await tx
      .select({ categoryId: understandingItems.categoryId, count: sql<number>`count(*)::int` })
      .from(understandingItems)
      .where(eq(understandingItems.userId, userId))
      .groupBy(understandingItems.categoryId);
    const usage = new Map(
      usageRows
        .filter((row): row is { categoryId: string; count: number } => Boolean(row.categoryId))
        .map((row) => [row.categoryId, Number(row.count)]),
    );
    const itemsByDictionary = new Map<string, DictionaryItemDto[]>();
    for (const row of itemRows) {
      const list = itemsByDictionary.get(row.dictionaryId) ?? [];
      list.push({
        id: row.id,
        dictionaryId: row.dictionaryId,
        name: row.name,
        description: row.description,
        sortOrder: row.sortOrder,
        usage: usage.get(row.id) ?? 0,
      });
      itemsByDictionary.set(row.dictionaryId, list);
    }
    const result = dictRows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      builtin: isBuiltinDictionaryKey(row.key),
      items: itemsByDictionary.get(row.id) ?? [],
    }));
    return result.sort((a, b) => Number(b.builtin) - Number(a.builtin));
  });
}

export async function createDictionary(
  userId: string,
  input: { name: string; description?: string },
): Promise<void> {
  const name = cleanDictionaryName(input.name);
  const description = cleanDescription(input.description) ?? '';
  await withUserTx(userId, async (tx) => {
    const existing = await tx
      .select({ id: dictionaries.id, name: dictionaries.name })
      .from(dictionaries)
      .where(eq(dictionaries.userId, userId));
    if (existing.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('已存在同名字典');
    }
    await tx.insert(dictionaries).values({
      userId,
      key: `custom_${randomUUID()}`,
      name,
      description,
    });
  });
}

export async function updateDictionary(
  userId: string,
  id: string,
  input: { name?: string; description?: string },
): Promise<void> {
  const name = input.name === undefined ? undefined : cleanDictionaryName(input.name);
  const description = cleanDescription(input.description);
  if (name === undefined && description === undefined) {
    throw new Error('没有可保存的修改');
  }
  await withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: dictionaries.id, key: dictionaries.key })
      .from(dictionaries)
      .where(and(eq(dictionaries.id, id), eq(dictionaries.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('字典不存在');
    if (name !== undefined && !isBuiltinDictionaryKey(existing.key)) {
      const siblings = await tx
        .select({ id: dictionaries.id, name: dictionaries.name })
        .from(dictionaries)
        .where(eq(dictionaries.userId, userId));
      if (
        siblings.some(
          (row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase(),
        )
      ) {
        throw new Error('已存在同名字典');
      }
    }
    await tx
      .update(dictionaries)
      .set({
        ...(name !== undefined && !isBuiltinDictionaryKey(existing.key) ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(dictionaries.id, id), eq(dictionaries.userId, userId)));
  });
}

export async function deleteDictionary(userId: string, id: string): Promise<void> {
  await withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: dictionaries.id, key: dictionaries.key })
      .from(dictionaries)
      .where(and(eq(dictionaries.id, id), eq(dictionaries.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('字典不存在');
    if (isBuiltinDictionaryKey(existing.key)) throw new Error('内置字典不能删除');
    await tx
      .delete(dictionaries)
      .where(and(eq(dictionaries.id, id), eq(dictionaries.userId, userId)));
  });
}

export async function createDictionaryItem(
  userId: string,
  dictionaryId: string,
  input: { name: string; description?: string },
): Promise<void> {
  const name = cleanItemName(input.name);
  const description = cleanDescription(input.description) ?? '';
  await withUserTx(userId, async (tx) => {
    const [dictionary] = await tx
      .select({ id: dictionaries.id })
      .from(dictionaries)
      .where(and(eq(dictionaries.id, dictionaryId), eq(dictionaries.userId, userId)))
      .limit(1);
    if (!dictionary) throw new Error('字典不存在');
    const siblings = await tx
      .select({ id: dictionaryItems.id, name: dictionaryItems.name, sortOrder: dictionaryItems.sortOrder })
      .from(dictionaryItems)
      .where(
        and(
          eq(dictionaryItems.userId, userId),
          eq(dictionaryItems.dictionaryId, dictionaryId),
        ),
      );
    if (siblings.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('同一字典下已存在同名字典项');
    }
    const sortOrder = siblings.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
    await tx.insert(dictionaryItems).values({
      userId,
      dictionaryId,
      name,
      description,
      sortOrder,
    });
  });
}

export async function updateDictionaryItem(
  userId: string,
  dictionaryId: string,
  itemId: string,
  input: { name?: string; description?: string },
): Promise<void> {
  const name = input.name === undefined ? undefined : cleanItemName(input.name);
  const description = cleanDescription(input.description);
  if (name === undefined && description === undefined) {
    throw new Error('没有可保存的修改');
  }
  await withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: dictionaryItems.id })
      .from(dictionaryItems)
      .where(
        and(
          eq(dictionaryItems.id, itemId),
          eq(dictionaryItems.dictionaryId, dictionaryId),
          eq(dictionaryItems.userId, userId),
        ),
      )
      .limit(1);
    if (!existing) throw new Error('字典项不存在');
    if (name !== undefined) {
      const siblings = await tx
        .select({ id: dictionaryItems.id, name: dictionaryItems.name })
        .from(dictionaryItems)
        .where(
          and(
            eq(dictionaryItems.userId, userId),
            eq(dictionaryItems.dictionaryId, dictionaryId),
          ),
        );
      if (
        siblings.some(
          (row) => row.id !== itemId && row.name.toLowerCase() === name.toLowerCase(),
        )
      ) {
        throw new Error('同一字典下已存在同名字典项');
      }
    }
    await tx
      .update(dictionaryItems)
      .set({
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(dictionaryItems.id, itemId),
          eq(dictionaryItems.dictionaryId, dictionaryId),
          eq(dictionaryItems.userId, userId),
        ),
      );
  });
}

export async function deleteDictionaryItem(
  userId: string,
  dictionaryId: string,
  itemId: string,
): Promise<void> {
  await withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(dictionaryItems)
      .where(
        and(
          eq(dictionaryItems.id, itemId),
          eq(dictionaryItems.dictionaryId, dictionaryId),
          eq(dictionaryItems.userId, userId),
        ),
      )
      .returning({ id: dictionaryItems.id });
    if (!deleted) throw new Error('字典项不存在');
  });
}
