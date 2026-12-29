create table if not exists "pattern_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid references "contents"("id") on delete set null,
  "sentence_id" uuid not null references "sentence_items"("id") on delete cascade,
  "text" text not null,
  "focus" text not null default '',
  "translation" text,
  "analysis" text not null,
  "context" text,
  "source_title" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "pattern_items_user_idx"
  on "pattern_items" ("user_id", "created_at");
create index if not exists "pattern_items_content_idx"
  on "pattern_items" ("user_id", "content_id", "created_at");
create index if not exists "pattern_items_sentence_idx"
  on "pattern_items" ("user_id", "sentence_id");

alter table "pattern_items" enable row level security;
drop policy if exists "pattern_items_tenant" on "pattern_items";
create policy "pattern_items_tenant" on "pattern_items"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "pattern_items" to vocaevo_app';
  end if;
end
$$;

-- 句式框架（sentence pattern framework）是独立的笔记分类，可单独打标签。
alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'chunk', 'cohesion', 'segmentation', 'tense', 'pattern'));
