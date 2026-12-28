-- Per-user prompt templates. A missing row means the built-in default from code is used.
create table if not exists "prompt_templates" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "key" text not null,
  "system_prompt" text not null,
  "user_prompt" text not null,
  "version" integer not null default 1,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "prompt_templates_user_key_idx"
  on "prompt_templates" ("user_id", "key");

alter table "prompt_templates" enable row level security;
drop policy if exists "prompt_templates_tenant" on "prompt_templates";
create policy "prompt_templates_tenant" on "prompt_templates"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "prompt_templates" to vocaevo_app';
  end if;
end
$$;
