create table if not exists "chunk_items" (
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
create index if not exists "chunks_user_idx" on "chunk_items" ("user_id", "created_at");

alter table "chunk_items" enable row level security;
drop policy if exists "chunk_items_tenant" on "chunk_items";
create policy "chunk_items_tenant" on "chunk_items"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "chunk_items" to vocaevo_app';
  end if;
end
$$;

-- 语块 (chunks) are taggable raw materials like words, sentences and knowledge.
alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'chunk'));
