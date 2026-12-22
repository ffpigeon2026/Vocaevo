create table if not exists "content_annotations" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid not null references "contents"("id") on delete cascade,
  "paragraph_index" integer not null check ("paragraph_index" >= 0),
  "start_offset" integer not null check ("start_offset" >= 0),
  "end_offset" integer not null check ("end_offset" > "start_offset"),
  "quote" text not null,
  "comment" text not null,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "content_annotations_user_content_idx"
  on "content_annotations" ("user_id", "content_id", "paragraph_index", "start_offset");

alter table "content_annotations" enable row level security;
drop policy if exists "content_annotations_tenant" on "content_annotations";
create policy "content_annotations_tenant" on "content_annotations"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "content_annotations" to vocaevo_app';
  end if;
end
$$;
