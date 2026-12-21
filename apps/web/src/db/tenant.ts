import { sql } from 'drizzle-orm';
import { db } from './client';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Every private-table query runs inside a transaction with app.user_id set
 * transaction-locally. Postgres RLS policies enforce the tenant boundary even
 * if a query forgets a where(user_id) clause.
 */
export async function withUserTx<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}
