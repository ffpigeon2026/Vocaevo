-- 句子纳入 FSRS 复习：为已有句子补齐复习卡片（material_type = 'sentence'）。
insert into "cards" ("user_id", "material_type", "material_id")
select s."user_id", 'sentence', s."id"
from "sentence_items" s
where not exists (
  select 1
  from "cards" c
  where c."material_type" = 'sentence'
    and c."material_id" = s."id"
);
