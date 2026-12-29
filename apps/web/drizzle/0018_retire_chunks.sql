-- 语块（chunk）功能合并进句式框架（pattern）：已有语块迁移为独立的句式框架条目后再移除语块表。
create temporary table chunk_pattern_map as
select
  c."id" as chunk_id,
  gen_random_uuid() as pattern_id
from "chunk_items" c
where not exists (
  select 1 from "pattern_items" p
  where p."user_id" = c."user_id"
    and p."sentence_id" = c."sentence_id"
    and p."focus" = btrim(c."text")
);

insert into "pattern_items" (
  "id",
  "user_id",
  "content_id",
  "sentence_id",
  "text",
  "focus",
  "translation",
  "analysis",
  "context",
  "source_title",
  "created_at",
  "updated_at"
)
select
  m."pattern_id",
  c."user_id",
  c."content_id",
  c."sentence_id",
  s."text",
  btrim(c."text"),
  s."translation",
  concat_ws(
    E'\n\n',
    '**语块**：' || btrim(c."text"),
    nullif(btrim(c."description"), ''),
    case
      when c."example" is not null and btrim(c."example") <> ''
        then '**例句 / 用法**：' || c."example"
      else null
    end
  ),
  coalesce(c."context", s."context"),
  coalesce(c."source_title", s."source_title"),
  c."created_at",
  c."updated_at"
from "chunk_pattern_map" m
join "chunk_items" c on c."id" = m."chunk_id"
join "sentence_items" s on s."id" = c."sentence_id";

insert into "material_tags" ("user_id", "material_type", "material_id", "tag_id", "source")
select t."user_id", 'pattern', m."pattern_id", t."tag_id", t."source"
from "chunk_pattern_map" m
join "material_tags" t
  on t."material_type" = 'chunk' and t."material_id" = m."chunk_id"
on conflict do nothing;

delete from "material_tags" where "material_type" = 'chunk';
drop table if exists "chunk_items";

alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'cohesion', 'segmentation', 'tense', 'pattern'));
