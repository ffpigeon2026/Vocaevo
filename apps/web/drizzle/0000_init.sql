create table if not exists "users" (
  "id" uuid primary key default gen_random_uuid(),
  "email" text not null unique,
  "name" text not null,
  "password_hash" text,
  "timezone" text not null default 'Asia/Shanghai',
  "birth_month" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);

create table if not exists "sessions" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "token_hash" text not null unique,
  "expires_at" timestamptz not null,
  "created_at" timestamptz not null default now()
);
create index if not exists "sessions_user_idx" on "sessions" ("user_id");

create table if not exists "contents" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "title" text not null,
  "source" text not null default '手动粘贴',
  "source_url" text,
  "published_date" date not null,
  "word_count" integer not null default 0,
  "progress" integer not null default 0,
  "cefr" text,
  "body" text not null,
  "snapshot_key" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "contents_user_created_idx" on "contents" ("user_id", "created_at");

create table if not exists "tags" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "parent_id" uuid references "tags"("id") on delete cascade,
  "root_key" text,
  "name" text not null,
  "sort_order" integer not null default 0,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "tags_user_parent_idx" on "tags" ("user_id", "parent_id");
create unique index if not exists "tags_user_root_name_uidx" on "tags" ("user_id", lower("name")) where "parent_id" is null;
create unique index if not exists "tags_user_parent_name_uidx" on "tags" ("user_id", "parent_id", lower("name")) where "parent_id" is not null;

create table if not exists "material_tags" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "material_type" text not null check ("material_type" in ('content', 'word', 'sentence', 'knowledge')),
  "material_id" uuid not null,
  "tag_id" uuid not null references "tags"("id") on delete cascade,
  "source" text not null default 'user' check ("source" in ('ai', 'user')),
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "material_tags_unique_idx" on "material_tags" ("material_type", "material_id", "tag_id");
create index if not exists "material_tags_user_tag_idx" on "material_tags" ("user_id", "tag_id", "material_type");
create index if not exists "material_tags_lookup_idx" on "material_tags" ("user_id", "material_type", "material_id");

create table if not exists "lexicon_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid references "contents"("id") on delete set null,
  "lemma" text not null,
  "phonetic" text,
  "pos" text,
  "definition" text,
  "level" text,
  "status" text not null default 'learning' check ("status" in ('new', 'learning', 'mastered', 'ignored')),
  "user_definition" text,
  "note" text,
  "context" text,
  "source_title" text,
  "encounter_count" integer not null default 1,
  "first_seen_at" timestamptz not null default now(),
  "last_seen_at" timestamptz not null default now(),
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "lexicon_user_idx" on "lexicon_items" ("user_id", "lemma");

create table if not exists "sentence_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid references "contents"("id") on delete set null,
  "text" text not null,
  "translation" text,
  "context" text,
  "source_title" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "sentences_user_idx" on "sentence_items" ("user_id", "created_at");

create table if not exists "knowledge_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "content_id" uuid references "contents"("id") on delete set null,
  "quote" text,
  "source" text not null default '笔记本',
  "ai_options" jsonb not null default '[]'::jsonb,
  "ai_blocks" jsonb not null default '[]'::jsonb,
  "supplement" text,
  "content" text not null default '',
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "knowledge_user_idx" on "knowledge_items" ("user_id", "created_at");

create table if not exists "cards" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "material_type" text not null check ("material_type" in ('word', 'sentence')),
  "material_id" uuid not null,
  "state" integer not null default 0,
  "due" timestamptz not null default now(),
  "stability" real not null default 0,
  "difficulty" real not null default 0,
  "elapsed_days" real not null default 0,
  "scheduled_days" real not null default 0,
  "learning_steps" integer not null default 0,
  "reps" integer not null default 0,
  "lapses" integer not null default 0,
  "last_review" timestamptz,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "cards_material_unique_idx" on "cards" ("material_type", "material_id");
create index if not exists "cards_due_idx" on "cards" ("user_id", "due");

create table if not exists "reviews" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "card_id" uuid not null references "cards"("id") on delete cascade,
  "rating" integer not null check ("rating" between 1 and 4),
  "state" integer not null,
  "due" timestamptz not null,
  "stability" real not null default 0,
  "difficulty" real not null default 0,
  "elapsed_days" real not null default 0,
  "scheduled_days" real not null default 0,
  "log" jsonb not null,
  "reviewed_at" timestamptz not null default now()
);
create index if not exists "reviews_user_card_idx" on "reviews" ("user_id", "card_id");

create table if not exists "life_phases" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "name" text not null,
  "start_month" text not null,
  "end_month" text not null,
  "color" text not null default '#1f6f54',
  "note" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create index if not exists "life_phases_user_idx" on "life_phases" ("user_id", "start_month");

-- ---------------------------------------------------------------------------
-- Multi-tenant isolation: runtime uses vocaevo_app (NOBYPASSRLS); every private
-- table is protected by a RLS policy keyed on transaction-local app.user_id.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'contents', 'tags', 'material_tags', 'lexicon_items', 'sentence_items',
    'knowledge_items', 'cards', 'reviews', 'life_phases'
  ]
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_tenant', t);
    execute format(
      'create policy %I on %I using (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid) with check (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)',
      t || '_tenant', t
    );
    -- Local / VPS deployments create the runtime role vocaevo_app; managed
    -- Postgres (e.g. Supabase) may not have it, so only grant when it exists.
    if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
      execute format('grant select, insert, update, delete on table %I to vocaevo_app', t);
    end if;
  end loop;
end
$$;

-- Local auth tables are accessed before a user context exists (login / signup).
-- They are not tenant-private content; private materials remain protected by RLS.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "users", "sessions" to vocaevo_app';
    execute 'grant select, insert, update, delete on all tables in schema public to vocaevo_app';
    execute 'grant usage, select on all sequences in schema public to vocaevo_app';
  end if;
end
$$;
