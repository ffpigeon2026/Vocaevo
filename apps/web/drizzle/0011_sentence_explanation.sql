-- Sentence notes can keep the AI 句子理解 explanation alongside the translation.
alter table "sentence_items"
  add column if not exists "explanation" text;
