import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.MIGRATION_DATABASE_URL || 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  },
  strict: true,
  verbose: true,
});
