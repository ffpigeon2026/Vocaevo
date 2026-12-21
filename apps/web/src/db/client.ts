import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';

const connectionString =
  process.env.DATABASE_URL ?? 'postgres://vocaevo_app:vocaevo_app_pass@localhost:5432/vocaevo';

type DbGlobal = typeof globalThis & {
  __vocaevoSql?: ReturnType<typeof postgres>;
  __vocaevoDb?: ReturnType<typeof drizzle<typeof schema>>;
};

const globalForDb = globalThis as DbGlobal;

export const runtimeSql =
  globalForDb.__vocaevoSql ??
  postgres(connectionString, {
    max: 5,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 10,
  });

export const db =
  globalForDb.__vocaevoDb ?? drizzle(runtimeSql, { schema });

if (process.env.NODE_ENV !== 'production') {
  globalForDb.__vocaevoSql = runtimeSql;
  globalForDb.__vocaevoDb = db;
}

export type Db = typeof db;
