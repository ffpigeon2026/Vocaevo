-- 句子理解：AI 可返回一个句子理解焦点片段，阅读器在对应句子内突出显示。
alter table "sentence_items" add column if not exists "focus_text" text;
