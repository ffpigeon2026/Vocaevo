-- 参考译文统一存放在句子主表 sentence_items.translation；
-- 时态分析 / 句式框架子表不再重复存储译文，删除字段前先把缺失的主表译文回填。
update "sentence_items" s
set "translation" = t."translation", "updated_at" = now()
from "tense_items" t
where t."sentence_id" = s."id"
  and (s."translation" is null or btrim(s."translation") = '')
  and t."translation" is not null
  and btrim(t."translation") <> '';

update "sentence_items" s
set "translation" = p."translation", "updated_at" = now()
from "pattern_items" p
where p."sentence_id" = s."id"
  and (s."translation" is null or btrim(s."translation") = '')
  and p."translation" is not null
  and btrim(p."translation") <> '';

alter table "tense_items" drop column if exists "translation";
alter table "pattern_items" drop column if exists "translation";
