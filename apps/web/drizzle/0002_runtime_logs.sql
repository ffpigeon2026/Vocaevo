create table if not exists "runtime_logs" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "level" text not null default 'info' check ("level" in ('info', 'warn', 'error')),
  "category" text not null,
  "event" text not null,
  "message" text not null,
  "details" jsonb not null default '{}'::jsonb,
  "created_at" timestamptz not null default now()
);
create index if not exists "runtime_logs_user_created_idx" on "runtime_logs" ("user_id", "created_at");

alter table "runtime_logs" enable row level security;
drop policy if exists "runtime_logs_tenant" on "runtime_logs";
create policy "runtime_logs_tenant" on "runtime_logs"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "runtime_logs" to vocaevo_app';
  end if;
end
$$;
