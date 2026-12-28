-- Reading progress is not a meaningful concept for this product; remove it.
alter table "contents"
  drop column if exists "progress";
