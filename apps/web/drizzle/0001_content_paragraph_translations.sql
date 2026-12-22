alter table "contents"
  add column if not exists "paragraph_translations" jsonb not null default '[]'::jsonb;
