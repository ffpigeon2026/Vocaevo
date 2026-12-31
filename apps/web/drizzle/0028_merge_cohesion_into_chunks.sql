-- 语篇衔接合并进语块：迁移为「篇章组织」细分类的语块条目，再删除语篇衔接表和相关标签。

-- 确保存在语篇衔接数据的用户拥有内置字典及「篇章组织」字典项。
insert into "dictionaries" ("id", "user_id", "key", "name", "description")
select gen_random_uuid(), u."user_id", 'chunk_category', '语块细分类', 'AI 分析语块焦点时自动归类的细分类字典。'
from (select distinct "user_id" from "sentence_cohesion_items") u
on conflict ("user_id", "key") do nothing;

insert into "dictionary_items" ("id", "user_id", "dictionary_id", "name", "description", "sort_order")
select
  gen_random_uuid(),
  d."user_id",
  d."id",
  '篇章组织',
  '用于衔接、指代、举例、总结等篇章组织的语块',
  coalesce(
    (select max(i."sort_order") + 1 from "dictionary_items" i where i."dictionary_id" = d."id"),
    0
  )
from "dictionaries" d
where d."key" = 'chunk_category'
  and exists (
    select 1 from "sentence_cohesion_items" c where c."user_id" = d."user_id"
  )
  and not exists (
    select 1
    from "dictionary_items" i
    where i."user_id" = d."user_id"
      and i."dictionary_id" = d."id"
      and i."name" = '篇章组织'
  )
on conflict ("user_id", "dictionary_id", "name") do nothing;

create temporary table cohesion_chunk_map as
select
  c."id" as cohesion_id,
  gen_random_uuid() as chunk_id,
  c."user_id",
  c."content_id",
  c."sentence_id",
  s."text" as sentence_text,
  c."text" as cohesion_text,
  c."description",
  c."example",
  c."context",
  c."source_title",
  c."created_at",
  c."updated_at",
  cat."id" as category_id
from "sentence_cohesion_items" c
join "sentence_items" s on s."id" = c."sentence_id"
left join lateral (
  select di."id"
  from "dictionaries" d
  join "dictionary_items" di
    on di."dictionary_id" = d."id" and di."user_id" = d."user_id"
  where d."user_id" = c."user_id"
    and d."key" = 'chunk_category'
    and di."name" = '篇章组织'
  order by di."sort_order", di."created_at"
  limit 1
) cat on true;

insert into "sentence_chunk_items" (
  "id",
  "user_id",
  "content_id",
  "sentence_id",
  "text",
  "focus",
  "focus_text",
  "category_id",
  "analysis",
  "context",
  "source_title",
  "created_at",
  "updated_at"
)
select
  m."chunk_id",
  m."user_id",
  m."content_id",
  m."sentence_id",
  m."sentence_text",
  btrim(m."cohesion_text"),
  case
    when btrim(m."cohesion_text") <> ''
      and position(lower(btrim(m."cohesion_text")) in lower(m."sentence_text")) > 0
      then substring(
        m."sentence_text"
        from position(lower(btrim(m."cohesion_text")) in lower(m."sentence_text"))
        for char_length(btrim(m."cohesion_text"))
      )
    else null
  end,
  m."category_id",
  concat_ws(
    E'\n\n',
    nullif(btrim(m."description"), ''),
    case
      when m."example" is not null and btrim(m."example") <> ''
        then '**例句 / 用法**：' || btrim(m."example")
      else null
    end
  ),
  coalesce(nullif(btrim(m."context"), ''), m."sentence_text"),
  coalesce(nullif(btrim(m."source_title"), ''), s."source_title"),
  m."created_at",
  m."updated_at"
from "cohesion_chunk_map" m
join "sentence_items" s on s."id" = m."sentence_id";

-- 语篇衔接上的标签迁移到对应的语块条目。
insert into "material_tags" (
  "user_id",
  "material_type",
  "material_id",
  "tag_id",
  "source",
  "created_at",
  "updated_at"
)
select
  t."user_id",
  'chunk',
  m."chunk_id",
  t."tag_id",
  t."source",
  t."created_at",
  t."updated_at"
from "cohesion_chunk_map" m
join "material_tags" t
  on t."material_type" = 'cohesion' and t."material_id" = m."cohesion_id"
on conflict ("material_type", "material_id", "tag_id") do nothing;

delete from "material_tags" where "material_type" = 'cohesion';

drop table if exists "sentence_cohesion_items";

alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'chunk', 'segmentation', 'tense'));

drop table if exists cohesion_chunk_map;
