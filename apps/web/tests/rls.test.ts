import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { contents, users } from '@/db/schema';
import { runtimeSql } from '@/db/client';
import { withUserTx } from '@/db/tenant';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentA = randomUUID();
const contentB = randomUUID();
const runId = randomUUID().slice(0, 8);

async function cleanup() {
  await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
}

describe('multi-tenant Postgres RLS', () => {
  beforeAll(async () => {
    await cleanup();
    await ownerDb.insert(users).values([
      { id: userA, email: `rls-a-${runId}@example.test`, name: 'Tenant A' },
      { id: userB, email: `rls-b-${runId}@example.test`, name: 'Tenant B' },
    ]);
    await ownerDb.insert(contents).values([
      {
        id: contentA,
        userId: userA,
        title: 'A private article',
        publishedDate: '2026-12-18',
        body: 'This is tenant A private content for the RLS test. It must never be visible to tenant B.',
      },
      {
        id: contentB,
        userId: userB,
        title: 'B private article',
        publishedDate: '2026-12-18',
        body: 'This is tenant B private content for the RLS test. It must never be visible to tenant A.',
      },
    ]);
  });

  afterAll(async () => {
    await cleanup();
    await ownerSql.end();
  });

  it('scopes reads to the transaction-local app.user_id', async () => {
    const aRows = await withUserTx(userA, (tx) => tx.select().from(contents));
    const bRows = await withUserTx(userB, (tx) => tx.select().from(contents));
    expect(aRows.map((r) => r.id)).toEqual([contentA]);
    expect(bRows.map((r) => r.id)).toEqual([contentB]);
  });

  it('returns no private rows when app.user_id is not set', async () => {
    const rows = await runtimeSql`select id from contents where id in (${contentA}, ${contentB})`;
    expect(rows).toHaveLength(0);
  });

  it('blocks cross-tenant updates at the database layer', async () => {
    const updated = await withUserTx(userA, (tx) =>
      tx.update(contents).set({ title: 'hacked by A' }).where(eq(contents.id, contentB)).returning(),
    );
    expect(updated).toHaveLength(0);
    const [bRow] = await ownerDb.select().from(contents).where(eq(contents.id, contentB));
    expect(bRow?.title).toBe('B private article');
  });

  it('blocks inserting a row for another tenant', async () => {
    await expect(
      withUserTx(userA, (tx) =>
        tx.insert(contents).values({
          userId: userB,
          title: 'forged',
          publishedDate: '2026-12-18',
          body: 'This insert tries to write into tenant B and must fail the RLS WITH CHECK policy.',
        }),
      ),
    ).rejects.toThrow();
  });
});
