-- 语块合并进句子理解：语块条目迁移到 sentence_understanding_items，分类字段转给句子理解，然后删除语块表。
-- 1. 原「语块细分类」字典调整为「句子理解分类」。
update "dictionaries"
set
  "key" = 'understanding_category',
  "name" = '句子理解分类',
  "description" = 'AI 分析句子理解时自动归类的细分类字典。',
  "updated_at" = now()
where "key" = 'chunk_category';

-- 2. 句子理解表增加细分类字段。
alter table "sentence_understanding_items"
  add column if not exists "category_id" uuid references "dictionary_items"("id") on delete set null;
create index if not exists "sentence_understanding_items_category_idx"
  on "sentence_understanding_items" ("user_id", "category_id");

-- 3. 语块条目迁移为句子理解条目（解释字段对应 explanation，分类保留到 category_id）。
insert into "sentence_understanding_items" (
  "id",
  "user_id",
  "content_id",
  "sentence_id",
  "text",
  "focus",
  "focus_text",
  "category_id",
  "explanation",
  "context",
  "source_title",
  "created_at",
  "updated_at"
)
select
  c."id",
  c."user_id",
  c."content_id",
  c."sentence_id",
  c."text",
  c."focus",
  c."focus_text",
  c."category_id",
  c."analysis",
  c."context",
  c."source_title",
  c."created_at",
  c."updated_at"
from "sentence_chunk_items" c;

-- 4. 语块上的标签合并到所属句子的句级标签。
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
  'sentence',
  c."sentence_id",
  t."tag_id",
  t."source",
  t."created_at",
  t."updated_at"
from "sentence_chunk_items" c
join "material_tags" t
  on t."material_type" = 'chunk' and t."material_id" = c."id"
on conflict ("material_type", "material_id", "tag_id") do nothing;

delete from "material_tags" where "material_type" = 'chunk';

-- 5. 删除已下线的语块提示词与语块表。
delete from "prompt_templates" where "key" = 'sentence_chunk';
drop table if exists "sentence_chunk_items";

alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'segmentation', 'tense'));
