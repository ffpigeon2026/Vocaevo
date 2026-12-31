-- 查词 / 词条：保存易混形近词，供词条详情和阅读器悬浮卡片展示。
alter table "lexicon_items"
  add column if not exists "confusables" text;
