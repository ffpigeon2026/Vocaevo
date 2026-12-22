create table if not exists "cohesion_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid references "contents"("id") on delete set null,
  "text" text not null,
  "description" text not null default '',
  "context" text,
  "source_title" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "cohesions_user_idx"
  on "cohesion_items" ("user_id", "created_at");
create index if not exists "cohesions_content_idx"
  on "cohesion_items" ("user_id", "content_id", "created_at");

alter table "cohesion_items" enable row level security;
drop policy if exists "cohesion_items_tenant" on "cohesion_items";
create policy "cohesion_items_tenant" on "cohesion_items"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "cohesion_items" to vocaevo_app';
  end if;
end
$$;

-- 语篇衔接 (discourse cohesion / connectors) is taggable raw material like
-- words, sentences, chunks and knowledge.
alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'chunk', 'cohesion', 'segmentation'));
