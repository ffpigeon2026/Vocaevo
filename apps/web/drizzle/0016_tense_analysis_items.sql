create table if not exists "tense_items" (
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
create index if not exists "tense_items_user_idx"
  on "tense_items" ("user_id", "created_at");
create index if not exists "tense_items_content_idx"
  on "tense_items" ("user_id", "content_id", "created_at");
create index if not exists "tense_items_sentence_idx"
  on "tense_items" ("user_id", "sentence_id");

alter table "tense_items" enable row level security;
drop policy if exists "tense_items_tenant" on "tense_items";
create policy "tense_items_tenant" on "tense_items"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "tense_items" to vocaevo_app';
  end if;
end
$$;

-- 时态分析（tense analysis）是独立于句子理解的笔记分类，可单独打标签。
alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'chunk', 'cohesion', 'segmentation', 'tense'));

-- 把句子表里旧的时态分析迁移为独立的时态分析条目，再移除旧列。
insert into "tense_items" ("user_id", "content_id", "sentence_id", "text", "focus", "analysis", "context", "source_title", "created_at", "updated_at")
select
  s."user_id",
  s."content_id",
  s."id",
  s."text",
  coalesce(btrim((regexp_match(s."tense_analysis", '为什么要用：([^*\n]+)'))[1]), ''),
  s."tense_analysis",
  s."context",
  s."source_title",
  s."updated_at",
  s."updated_at"
from "sentence_items" s
where s."tense_analysis" is not null and btrim(s."tense_analysis") <> '';

alter table "sentence_items" drop column if exists "tense_analysis";
