-- 句子理解：支持输入/保存「理解焦点」，AI 解释围绕该焦点进行。
alter table "sentence_items"
  add column if not exists "focus" text not null default '';
