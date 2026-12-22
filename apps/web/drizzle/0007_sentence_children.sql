-- 语块 (chunks) and 语篇衔接 (cohesions) belong to sentence notes.
alter table "chunk_items"
  add column if not exists "sentence_id" uuid;
alter table "cohesion_items"
  add column if not exists "sentence_id" uuid;

-- Backfill existing child notes: derive the sentence containing the child from
-- its saved context, reuse an identical sentence note, otherwise create one.
do $$
declare
  child record;
  sentence_part text;
  target_text text;
  target_id uuid;
  content_title text;
begin
  for child in
    select id, user_id, content_id, text, context, source_title, created_at
    from chunk_items
    where sentence_id is null
  loop
    target_text := null;
    for sentence_part in
      select btrim(part)
      from regexp_split_to_table(
        regexp_replace(
          coalesce(nullif(btrim(child.context), ''), child.text),
          '([.!?])([”’"''()\]{}]{0,3})\s+',
          E'\\1\\2\n',
          'g'
        ),
        E'\n'
      ) as part
    loop
      if position(lower(child.text) in lower(sentence_part)) > 0 then
        target_text := sentence_part;
        exit;
      end if;
    end loop;
    target_text := coalesce(nullif(btrim(target_text), ''), nullif(btrim(child.context), ''), btrim(child.text));
    select id into target_id
      from sentence_items
      where user_id = child.user_id
        and content_id is not distinct from child.content_id
        and text = target_text
      limit 1;
    if target_id is null then
      select title into content_title from contents where id = child.content_id;
      insert into sentence_items (user_id, content_id, text, context, source_title, created_at)
      values (child.user_id, child.content_id, target_text, child.context, coalesce(child.source_title, content_title), child.created_at)
      returning id into target_id;
    end if;
    update chunk_items set sentence_id = target_id where id = child.id;
  end loop;

  for child in
    select id, user_id, content_id, text, context, source_title, created_at
    from cohesion_items
    where sentence_id is null
  loop
    target_text := null;
    for sentence_part in
      select btrim(part)
      from regexp_split_to_table(
        regexp_replace(
          coalesce(nullif(btrim(child.context), ''), child.text),
          '([.!?])([”’"''()\]{}]{0,3})\s+',
          E'\\1\\2\n',
          'g'
        ),
        E'\n'
      ) as part
    loop
      if position(lower(child.text) in lower(sentence_part)) > 0 then
        target_text := sentence_part;
        exit;
      end if;
    end loop;
    target_text := coalesce(nullif(btrim(target_text), ''), nullif(btrim(child.context), ''), btrim(child.text));
    select id into target_id
      from sentence_items
      where user_id = child.user_id
        and content_id is not distinct from child.content_id
        and text = target_text
      limit 1;
    if target_id is null then
      select title into content_title from contents where id = child.content_id;
      insert into sentence_items (user_id, content_id, text, context, source_title, created_at)
      values (child.user_id, child.content_id, target_text, child.context, coalesce(child.source_title, content_title), child.created_at)
      returning id into target_id;
    end if;
    update cohesion_items set sentence_id = target_id where id = child.id;
  end loop;
end
$$;

alter table "chunk_items" alter column "sentence_id" set not null;
alter table "cohesion_items" alter column "sentence_id" set not null;

alter table "chunk_items" drop constraint if exists "chunk_items_sentence_fk";
alter table "chunk_items"
  add constraint "chunk_items_sentence_fk"
  foreign key ("sentence_id") references "sentence_items"("id") on delete cascade;
alter table "cohesion_items" drop constraint if exists "cohesion_items_sentence_fk";
alter table "cohesion_items"
  add constraint "cohesion_items_sentence_fk"
  foreign key ("sentence_id") references "sentence_items"("id") on delete cascade;

create index if not exists "chunks_sentence_idx"
  on "chunk_items" ("user_id", "sentence_id");
create index if not exists "cohesions_sentence_idx"
  on "cohesion_items" ("user_id", "sentence_id");
