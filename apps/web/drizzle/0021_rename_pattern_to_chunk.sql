-- 句式框架（pattern）更名为语块（chunk）：同步重命名数据表、约束、索引、RLS 策略、标签类型与提示词标识。
alter table "pattern_items" rename to "chunk_items";

alter table "chunk_items" rename constraint "pattern_items_pkey" to "chunk_items_pkey";
alter table "chunk_items" rename constraint "pattern_items_user_id_fkey" to "chunk_items_user_id_fkey";
alter table "chunk_items" rename constraint "pattern_items_content_id_fkey" to "chunk_items_content_id_fkey";
alter table "chunk_items" rename constraint "pattern_items_sentence_id_fkey" to "chunk_items_sentence_id_fkey";

alter index if exists "pattern_items_user_idx" rename to "chunk_items_user_idx";
alter index if exists "pattern_items_content_idx" rename to "chunk_items_content_idx";
alter index if exists "pattern_items_sentence_idx" rename to "chunk_items_sentence_idx";

alter policy "pattern_items_tenant" on "chunk_items" rename to "chunk_items_tenant";

update "material_tags"
set "material_type" = 'chunk'
where "material_type" = 'pattern';

alter table "material_tags" drop constraint if exists "material_tags_material_type_check";
alter table "material_tags"
  add constraint "material_tags_material_type_check"
  check ("material_type" in ('content', 'word', 'sentence', 'knowledge', 'chunk', 'cohesion', 'segmentation', 'tense'));

update "prompt_templates"
set "key" = 'sentence_chunk', "updated_at" = now()
where "key" = 'sentence_pattern';
