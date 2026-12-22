create table if not exists "segmentation_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid references "contents"("id") on delete set null,
  "text" text not null,
  "parts" jsonb not null default '[]'::jsonb,
  "context" text,
  "source_title" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "segmentations_user_idx"
  on "segmentation_items" ("user_id", "created_at");
create index if not exists "segmentations_content_idx"
  on "segmentation_items" ("user_id", "content_id", "created_at");

alter table "segmentation_items" enable row level security;
drop policy if exists "segmentation_items_tenant" on "segmentation_items";
create policy "segmentation_items_tenant" on "segmentation_items"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "segmentation_items" to vocaevo_app';
  end if;
end
$$;

-- 断句 (sentence segmentation) is taggable raw material like words, sentences,
-- chunks and knowledge.
alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'chunk', 'segmentation'));
