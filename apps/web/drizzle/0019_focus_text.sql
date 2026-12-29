alter table "tense_items" add column if not exists "focus_text" text;
alter table "pattern_items" add column if not exists "focus_text" text;

-- 历史条目：焦点本身就是句中原文时直接回填高亮片段。
update "tense_items"
set "focus_text" = substring("text" from position(lower(btrim("focus")) in lower("text")) for char_length(btrim("focus")))
where "focus_text" is null
  and btrim("focus") <> ''
  and position(lower(btrim("focus")) in lower("text")) > 0;

update "pattern_items"
set "focus_text" = substring("text" from position(lower(btrim("focus")) in lower("text")) for char_length(btrim("focus")))
where "focus_text" is null
  and btrim("focus") <> ''
  and position(lower(btrim("focus")) in lower("text")) > 0;
