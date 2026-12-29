alter table "contents"
  add column if not exists "images" jsonb not null default '[]'::jsonb;
