import { config } from 'dotenv';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';

config({ path: '.env.local' });
config();

const connectionString =
  process.env.MIGRATION_DATABASE_URL ??
  'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo';

async function main() {
  const sql = postgres(connectionString, { max: 1, prepare: false });
  try {
    await sql`
      create table if not exists _migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `;
    const applied = new Set(
      (await sql<{ name: string }[]>`select name from _migrations`).map((row) => row.name),
    );
    const dir = path.resolve(process.cwd(), 'drizzle');
    const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files) {
      if (applied.has(file)) {
        console.log(`skip ${file}`);
        continue;
      }
      const content = await readFile(path.join(dir, file), 'utf8');
      await sql.begin(async (tx) => {
        await tx.unsafe(content);
        await tx`insert into _migrations (name) values (${file})`;
      });
      console.log(`applied ${file}`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
