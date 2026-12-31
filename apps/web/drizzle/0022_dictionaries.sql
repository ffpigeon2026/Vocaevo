-- 通用字典与字典项；语块细分类作为内置字典 "chunk_category"。
create table if not exists "dictionaries" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "key" text not null,
  "name" text not null,
  "description" text not null default '',
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "dictionaries_user_key_idx"
  on "dictionaries" ("user_id", "key");
create index if not exists "dictionaries_user_idx"
  on "dictionaries" ("user_id");

create table if not exists "dictionary_items" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "dictionary_id" uuid not null references "dictionaries"("id") on delete cascade,
  "name" text not null,
  "description" text not null default '',
  "sort_order" integer not null default 0,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "dictionary_items_user_dict_name_idx"
  on "dictionary_items" ("user_id", "dictionary_id", "name");
create index if not exists "dictionary_items_user_dict_idx"
  on "dictionary_items" ("user_id", "dictionary_id", "sort_order");

alter table "dictionaries" enable row level security;
drop policy if exists "dictionaries_tenant" on "dictionaries";
create policy "dictionaries_tenant" on "dictionaries"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

alter table "dictionary_items" enable row level security;
drop policy if exists "dictionary_items_tenant" on "dictionary_items";
create policy "dictionary_items_tenant" on "dictionary_items"
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'vocaevo_app') then
    execute 'grant select, insert, update, delete on table "dictionaries" to vocaevo_app';
    execute 'grant select, insert, update, delete on table "dictionary_items" to vocaevo_app';
  end if;
end
$$;

-- 语块细分类：chunk_items.category_id 引用字典项；字典项删除时自动清空已保存的细分类。
alter table "chunk_items"
  add column if not exists "category_id" uuid references "dictionary_items"("id") on delete set null;
create index if not exists "chunk_items_category_idx"
  on "chunk_items" ("user_id", "category_id");

-- 为已有账号初始化内置「语块细分类」字典。
insert into "dictionaries" ("id", "user_id", "key", "name", "description")
select gen_random_uuid(), u."id", 'chunk_category', '语块细分类', 'AI 分析语块焦点时自动归类的细分类字典。'
from "users" u
on conflict ("user_id", "key") do nothing;

insert into "dictionary_items" ("id", "user_id", "dictionary_id", "name", "description", "sort_order")
select gen_random_uuid(), d."user_id", d."id", v."name", v."description", v."sort_order"
from "dictionaries" d
cross join (
  values
    ('词汇搭配', '词与词的常见搭配，如动词 + 介词、形容词 + 名词等', 0),
    ('固定表达', '固定短语、习语或惯用表达', 1),
    ('句型框架', '可复用的句型或句式框架', 2),
    ('交际功能', '表达请求、建议、转折、强调等交际功能的语块', 3),
    ('篇章组织', '用于衔接、指代、举例、总结等篇章组织的语块', 4),
    ('其他', '暂不属于以上细分类的语块', 5)
) as v("name", "description", "sort_order")
where d."key" = 'chunk_category'
on conflict ("user_id", "dictionary_id", "name") do nothing;
