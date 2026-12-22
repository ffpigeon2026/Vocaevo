-- 语块 / 语篇衔接 notes can keep example sentences (例句) alongside the
-- explanation, shown in the right-hand column of the shared note editor.
alter table "chunk_items"
  add column if not exists "example" text;
alter table "cohesion_items"
  add column if not exists "example" text;
