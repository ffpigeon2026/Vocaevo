import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { ContentImage } from '@/shared/types';

export type AiBlock = { type: string; text: string };

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  timezone: text('timezone').notNull().default('Asia/Shanghai'),
  birthMonth: text('birth_month'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const contents = pgTable(
  'contents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    source: text('source').notNull().default('手动粘贴'),
    sourceUrl: text('source_url'),
    publishedDate: date('published_date').notNull(),
    wordCount: integer('word_count').notNull().default(0),
    cefr: text('cefr'),
    body: text('body').notNull(),
    paragraphTranslations: jsonb('paragraph_translations')
      .$type<Array<string | null>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    images: jsonb('images').$type<ContentImage[]>().notNull().default(sql`'[]'::jsonb`),
    snapshotKey: text('snapshot_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('contents_user_created_idx').on(t.userId, t.createdAt)],
);

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => tags.id, { onDelete: 'cascade' }),
    rootKey: text('root_key'),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('tags_user_parent_idx').on(t.userId, t.parentId)],
);

export const materialTags = pgTable(
  'material_tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    materialType: text('material_type').notNull(),
    materialId: uuid('material_id').notNull(),
    tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
    source: text('source').notNull().default('user'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('material_tags_unique_idx').on(t.materialType, t.materialId, t.tagId),
    index('material_tags_user_tag_idx').on(t.userId, t.tagId, t.materialType),
    index('material_tags_lookup_idx').on(t.userId, t.materialType, t.materialId),
  ],
);

export const lexiconItems = pgTable(
  'lexicon_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    lemma: text('lemma').notNull(),
    phonetic: text('phonetic'),
    pos: text('pos'),
    definition: text('definition'),
    confusables: text('confusables'),
    level: text('level'),
    status: text('status').notNull().default('learning'),
    userDefinition: text('user_definition'),
    note: text('note'),
    context: text('context'),
    sourceTitle: text('source_title'),
    encounterCount: integer('encounter_count').notNull().default(1),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('lexicon_user_idx').on(t.userId, t.lemma)],
);

export const sentenceItems = pgTable(
  'sentence_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    text: text('text').notNull(),
    translation: text('translation'),
    context: text('context'),
    sourceTitle: text('source_title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sentence_items_user_idx').on(t.userId, t.createdAt)],
);

export const understandingItems = pgTable(
  'sentence_understanding_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    sentenceId: uuid('sentence_id')
      .notNull()
      .references(() => sentenceItems.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    focus: text('focus').notNull().default(''),
    focusText: text('focus_text'),
    explanation: text('explanation'),
    context: text('context'),
    sourceTitle: text('source_title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sentence_understanding_items_user_idx').on(t.userId, t.createdAt),
    index('sentence_understanding_items_content_idx').on(t.userId, t.contentId, t.createdAt),
    index('sentence_understanding_items_sentence_idx').on(t.userId, t.sentenceId),
  ],
);

export const cohesionItems = pgTable(
  'sentence_cohesion_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    sentenceId: uuid('sentence_id')
      .notNull()
      .references(() => sentenceItems.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    description: text('description').notNull().default(''),
    example: text('example'),
    context: text('context'),
    sourceTitle: text('source_title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sentence_cohesion_items_user_idx').on(t.userId, t.createdAt),
    index('sentence_cohesion_items_content_idx').on(t.userId, t.contentId, t.createdAt),
    index('sentence_cohesion_items_sentence_idx').on(t.userId, t.sentenceId),
  ],
);

export const segmentationItems = pgTable(
  'sentence_segmentation_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    sentenceId: uuid('sentence_id')
      .notNull()
      .references(() => sentenceItems.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    parts: jsonb('parts').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    context: text('context'),
    sourceTitle: text('source_title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sentence_segmentation_items_user_idx').on(t.userId, t.createdAt),
    index('sentence_segmentation_items_content_idx').on(t.userId, t.contentId, t.createdAt),
    index('sentence_segmentation_items_sentence_idx').on(t.userId, t.sentenceId),
  ],
);

export const tenseItems = pgTable(
  'sentence_tense_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    sentenceId: uuid('sentence_id')
      .notNull()
      .references(() => sentenceItems.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    focus: text('focus').notNull().default(''),
    focusText: text('focus_text'),
    analysis: text('analysis').notNull(),
    context: text('context'),
    sourceTitle: text('source_title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sentence_tense_items_user_idx').on(t.userId, t.createdAt),
    index('sentence_tense_items_content_idx').on(t.userId, t.contentId, t.createdAt),
    index('sentence_tense_items_sentence_idx').on(t.userId, t.sentenceId),
  ],
);

export const dictionaries = pgTable(
  'dictionaries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('dictionaries_user_key_idx').on(t.userId, t.key),
    index('dictionaries_user_idx').on(t.userId),
  ],
);

export const dictionaryItems = pgTable(
  'dictionary_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    dictionaryId: uuid('dictionary_id')
      .notNull()
      .references(() => dictionaries.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('dictionary_items_user_dict_name_idx').on(t.userId, t.dictionaryId, t.name),
    index('dictionary_items_user_dict_idx').on(t.userId, t.dictionaryId, t.sortOrder),
  ],
);

export const chunkItems = pgTable(
  'sentence_chunk_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    sentenceId: uuid('sentence_id')
      .notNull()
      .references(() => sentenceItems.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    focus: text('focus').notNull().default(''),
    focusText: text('focus_text'),
    categoryId: uuid('category_id').references(() => dictionaryItems.id, { onDelete: 'set null' }),
    analysis: text('analysis').notNull(),
    context: text('context'),
    sourceTitle: text('source_title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sentence_chunk_items_user_idx').on(t.userId, t.createdAt),
    index('sentence_chunk_items_content_idx').on(t.userId, t.contentId, t.createdAt),
    index('sentence_chunk_items_sentence_idx').on(t.userId, t.sentenceId),
    index('sentence_chunk_items_category_idx').on(t.userId, t.categoryId),
  ],
);

export const knowledgeItems = pgTable(
  'knowledge_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
    quote: text('quote'),
    source: text('source').notNull().default('笔记本'),
    aiOptions: jsonb('ai_options').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    aiBlocks: jsonb('ai_blocks').$type<AiBlock[]>().notNull().default(sql`'[]'::jsonb`),
    supplement: text('supplement'),
    content: text('content').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('knowledge_user_idx').on(t.userId, t.createdAt)],
);

export const contentAnnotations = pgTable(
  'content_annotations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentId: uuid('content_id').notNull().references(() => contents.id, { onDelete: 'cascade' }),
    paragraphIndex: integer('paragraph_index').notNull(),
    startOffset: integer('start_offset').notNull(),
    endOffset: integer('end_offset').notNull(),
    quote: text('quote').notNull(),
    comment: text('comment').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('content_annotations_user_content_idx').on(
      t.userId,
      t.contentId,
      t.paragraphIndex,
      t.startOffset,
    ),
  ],
);

export const cards = pgTable(
  'cards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    materialType: text('material_type').notNull(),
    materialId: uuid('material_id').notNull(),
    state: integer('state').notNull().default(0),
    due: timestamp('due', { withTimezone: true }).notNull().defaultNow(),
    stability: real('stability').notNull().default(0),
    difficulty: real('difficulty').notNull().default(0),
    elapsedDays: real('elapsed_days').notNull().default(0),
    scheduledDays: real('scheduled_days').notNull().default(0),
    learningSteps: integer('learning_steps').notNull().default(0),
    reps: integer('reps').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    lastReview: timestamp('last_review', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cards_material_unique_idx').on(t.materialType, t.materialId),
    index('cards_due_idx').on(t.userId, t.due),
  ],
);

export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    cardId: uuid('card_id').notNull().references(() => cards.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    state: integer('state').notNull(),
    due: timestamp('due', { withTimezone: true }).notNull(),
    stability: real('stability').notNull().default(0),
    difficulty: real('difficulty').notNull().default(0),
    elapsedDays: real('elapsed_days').notNull().default(0),
    scheduledDays: real('scheduled_days').notNull().default(0),
    log: jsonb('log').notNull(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('reviews_user_card_idx').on(t.userId, t.cardId)],
);

export const lifePhases = pgTable(
  'life_phases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    startMonth: text('start_month').notNull(),
    endMonth: text('end_month').notNull(),
    color: text('color').notNull().default('#1f6f54'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('life_phases_user_idx').on(t.userId, t.startMonth)],
);

export const runtimeLogs = pgTable(
  'runtime_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    level: text('level').notNull().default('info'),
    category: text('category').notNull(),
    event: text('event').notNull(),
    message: text('message').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('runtime_logs_user_created_idx').on(t.userId, t.createdAt)],
);

export const promptTemplates = pgTable(
  'prompt_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    systemPrompt: text('system_prompt').notNull(),
    userPrompt: text('user_prompt').notNull(),
    version: integer('version').notNull().default(1),
    enabled: boolean('enabled').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('prompt_templates_user_key_version_idx').on(t.userId, t.key, t.version)],
);
