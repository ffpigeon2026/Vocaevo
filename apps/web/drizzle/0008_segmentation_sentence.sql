-- 断句 (sentence segmentation) also belongs to sentence notes and becomes a
-- secondary category inside them, like 语块 and 语篇衔接.
alter table "segmentation_items"
  add column if not exists "sentence_id" uuid;

do $$
declare
  child record;
  target_text text;
  target_id uuid;
  content_title text;
begin
  for child in
    select id, user_id, content_id, text, context, source_title, created_at
    from segmentation_items
    where sentence_id is null
  loop
    target_text := btrim(regexp_replace(coalesce(child.text, ''), E'\\s+', ' ', 'g'));
    if target_text = '' then
      target_text := coalesce(nullif(btrim(child.context), ''), '未命名句子');
    end if;
    select id into target_id
      from sentence_items
      where user_id = child.user_id
        and content_id is not distinct from child.content_id
        and text = target_text
      limit 1;
    if target_id is null then
      select title into content_title from contents where id = child.content_id;
      insert into sentence_items (user_id, content_id, text, translation, context, source_title, created_at)
      values (
        child.user_id,
        child.content_id,
        target_text,
        null,
        coalesce(nullif(btrim(child.context), ''), target_text),
        coalesce(child.source_title, content_title),
        child.created_at
      )
      returning id into target_id;
    end if;
    update segmentation_items set sentence_id = target_id where id = child.id;
  end loop;
end
$$;

alter table "segmentation_items" alter column "sentence_id" set not null;
alter table "segmentation_items" drop constraint if exists "segmentation_items_sentence_fk";
alter table "segmentation_items"
  add constraint "segmentation_items_sentence_fk"
  foreign key ("sentence_id") references "sentence_items"("id") on delete cascade;
create index if not exists "segmentations_sentence_idx"
  on "segmentation_items" ("user_id", "sentence_id");
