import { config } from 'dotenv';
import postgres from 'postgres';

config({ path: '.env.local' });
config();

const connectionString =
  process.env.MIGRATION_DATABASE_URL ??
  'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo';

async function main() {
  const sql = postgres(connectionString, { max: 1, prepare: false });
  try {
    await sql.unsafe(`
      drop table if exists "life_phases", "reviews", "cards", "knowledge_items",
        "dictionary_items", "dictionaries", "sentence_segmentation_items", "sentence_cohesion_items", "sentence_chunk_items", "sentence_tense_items", "sentence_understanding_items", "sentence_items", "lexicon_items", "material_tags", "tags", "contents",
        "sessions", "users", "_migrations" cascade;
    `);
    console.log('dropped local tables; run db:migrate and db:seed next');
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
