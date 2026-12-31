-- 句子理解从 sentence_items 独立为 understanding_items（与 chunk_items / tense_items 同级的句子笔记）。
-- 参考译文仍保留在 sentence_items.translation（0020 起作为句子级共享译文）。
create table if not exists "understanding_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid references "contents"("id") on delete set null,
  "sentence_id" uuid not null references "sentence_items"("id") on delete cascade,
  "text" text not null,
  "focus" text not null default '',
  "focus_text" text,
  "explanation" text,
  "context" text,
  "source_title" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "understanding_items_user_idx"
  on "understanding_items" ("user_id", "created_at");
create index if not exists "understanding_items_content_idx"
  on "understanding_items" ("user_id", "content_id", "created_at");
create index if not exists "understanding_items_sentence_idx"
  on "understanding_items" ("user_id", "sentence_id");

alter table "understanding_items" enable row level security;
drop policy if exists "understanding_items_tenant" on "understanding_items";
create policy "understanding_items_tenant" on "understanding_items"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "understanding_items" to vocaevo_app';
  end if;
end
$$;

-- 把 sentence_items 里已有的句子理解内容迁移到独立表。
insert into "understanding_items" (
  "user_id",
  "content_id",
  "sentence_id",
  "text",
  "focus",
  "focus_text",
  "explanation",
  "context",
  "source_title",
  "created_at",
  "updated_at"
)
select
  s."user_id",
  s."content_id",
  s."id",
  s."text",
  coalesce(s."focus", ''),
  s."focus_text",
  s."explanation",
  s."context",
  s."source_title",
  s."created_at",
  coalesce(s."updated_at", s."created_at")
from "sentence_items" s
where (s."explanation" is not null and btrim(s."explanation") <> '')
   or coalesce(btrim(s."focus"), '') <> ''
   or (s."focus_text" is not null and btrim(s."focus_text") <> '');

alter table "sentence_items" drop column if exists "explanation";
alter table "sentence_items" drop column if exists "focus";
alter table "sentence_items" drop column if exists "focus_text";
