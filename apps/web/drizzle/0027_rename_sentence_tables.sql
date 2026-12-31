-- 与句子相关的子表统一使用 sentence_ 前缀，便于从表名识别归属。
alter table "understanding_items" rename to "sentence_understanding_items";
alter table "cohesion_items" rename to "sentence_cohesion_items";
alter table "segmentation_items" rename to "sentence_segmentation_items";
alter table "tense_items" rename to "sentence_tense_items";
alter table "chunk_items" rename to "sentence_chunk_items";

-- 重命名主键、外键约束。
alter table "sentence_understanding_items" rename constraint "understanding_items_pkey" to "sentence_understanding_items_pkey";
alter table "sentence_understanding_items" rename constraint "understanding_items_content_id_fkey" to "sentence_understanding_items_content_id_fkey";
alter table "sentence_understanding_items" rename constraint "understanding_items_sentence_id_fkey" to "sentence_understanding_items_sentence_id_fkey";
alter table "sentence_understanding_items" rename constraint "understanding_items_user_id_fkey" to "sentence_understanding_items_user_id_fkey";

alter table "sentence_cohesion_items" rename constraint "cohesion_items_pkey" to "sentence_cohesion_items_pkey";
alter table "sentence_cohesion_items" rename constraint "cohesion_items_content_id_fkey" to "sentence_cohesion_items_content_id_fkey";
alter table "sentence_cohesion_items" rename constraint "cohesion_items_sentence_fk" to "sentence_cohesion_items_sentence_fk";
alter table "sentence_cohesion_items" rename constraint "cohesion_items_user_id_fkey" to "sentence_cohesion_items_user_id_fkey";

alter table "sentence_segmentation_items" rename constraint "segmentation_items_pkey" to "sentence_segmentation_items_pkey";
alter table "sentence_segmentation_items" rename constraint "segmentation_items_content_id_fkey" to "sentence_segmentation_items_content_id_fkey";
alter table "sentence_segmentation_items" rename constraint "segmentation_items_sentence_fk" to "sentence_segmentation_items_sentence_fk";
alter table "sentence_segmentation_items" rename constraint "segmentation_items_user_id_fkey" to "sentence_segmentation_items_user_id_fkey";

alter table "sentence_tense_items" rename constraint "tense_items_pkey" to "sentence_tense_items_pkey";
alter table "sentence_tense_items" rename constraint "tense_items_content_id_fkey" to "sentence_tense_items_content_id_fkey";
alter table "sentence_tense_items" rename constraint "tense_items_sentence_id_fkey" to "sentence_tense_items_sentence_id_fkey";
alter table "sentence_tense_items" rename constraint "tense_items_user_id_fkey" to "sentence_tense_items_user_id_fkey";

alter table "sentence_chunk_items" rename constraint "chunk_items_pkey" to "sentence_chunk_items_pkey";
alter table "sentence_chunk_items" rename constraint "chunk_items_content_id_fkey" to "sentence_chunk_items_content_id_fkey";
alter table "sentence_chunk_items" rename constraint "chunk_items_sentence_id_fkey" to "sentence_chunk_items_sentence_id_fkey";
alter table "sentence_chunk_items" rename constraint "chunk_items_user_id_fkey" to "sentence_chunk_items_user_id_fkey";
alter table "sentence_chunk_items" rename constraint "chunk_items_category_id_fkey" to "sentence_chunk_items_category_id_fkey";

-- 重命名索引。
alter index if exists "sentences_user_idx" rename to "sentence_items_user_idx";

alter index if exists "understanding_items_user_idx" rename to "sentence_understanding_items_user_idx";
alter index if exists "understanding_items_content_idx" rename to "sentence_understanding_items_content_idx";
alter index if exists "understanding_items_sentence_idx" rename to "sentence_understanding_items_sentence_idx";

alter index if exists "cohesions_user_idx" rename to "sentence_cohesion_items_user_idx";
alter index if exists "cohesions_content_idx" rename to "sentence_cohesion_items_content_idx";
alter index if exists "cohesions_sentence_idx" rename to "sentence_cohesion_items_sentence_idx";

alter index if exists "segmentations_user_idx" rename to "sentence_segmentation_items_user_idx";
alter index if exists "segmentations_content_idx" rename to "sentence_segmentation_items_content_idx";
alter index if exists "segmentations_sentence_idx" rename to "sentence_segmentation_items_sentence_idx";

alter index if exists "tense_items_user_idx" rename to "sentence_tense_items_user_idx";
alter index if exists "tense_items_content_idx" rename to "sentence_tense_items_content_idx";
alter index if exists "tense_items_sentence_idx" rename to "sentence_tense_items_sentence_idx";

alter index if exists "chunk_items_user_idx" rename to "sentence_chunk_items_user_idx";
alter index if exists "chunk_items_content_idx" rename to "sentence_chunk_items_content_idx";
alter index if exists "chunk_items_sentence_idx" rename to "sentence_chunk_items_sentence_idx";
alter index if exists "chunk_items_category_idx" rename to "sentence_chunk_items_category_idx";

-- 重命名 RLS 策略。
alter policy "understanding_items_tenant" on "sentence_understanding_items" rename to "sentence_understanding_items_tenant";
alter policy "cohesion_items_tenant" on "sentence_cohesion_items" rename to "sentence_cohesion_items_tenant";
alter policy "segmentation_items_tenant" on "sentence_segmentation_items" rename to "sentence_segmentation_items_tenant";
alter policy "tense_items_tenant" on "sentence_tense_items" rename to "sentence_tense_items_tenant";
alter policy "chunk_items_tenant" on "sentence_chunk_items" rename to "sentence_chunk_items_tenant";
