import { config } from 'dotenv';
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import { createEmptyCard } from 'ts-fsrs';
import * as schema from '../src/db/schema';
import {
  cards,
  contents,
  knowledgeItems,
  lexiconItems,
  lifePhases,
  materialTags,
  sentenceItems,
  tags,
  users,
} from '../src/db/schema';
import { DEFAULT_TAG_TREE } from '../src/modules/tags/default-tree';
import { hashPassword } from '../src/shared/password';

config({ path: '.env.local' });
config();

// Guard: demo fixtures are only allowed in a demo environment. Production starts
// empty after migrations; never run this script against a production database.
if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'demo' && process.env.ALLOW_DEMO_SEED !== 'true') {
  console.error(
    [
      'Refusing to seed demo data.',
      `APP_ENV=${process.env.APP_ENV ?? '(unset)'}; demo fixtures are only allowed when APP_ENV=demo.`,
      'Production starts empty after `npm run db:migrate`; use the first-run setup page to create the first account.',
      'If you really mean to seed a local demo database, set APP_ENV=demo (or ALLOW_DEMO_SEED=true explicitly).',
    ].join('\n'),
  );
  process.exit(1);
}

const connectionString =
  process.env.MIGRATION_DATABASE_URL ??
  'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo';

function uuidFor(key: string): string {
  const h = createHash('sha256').update(`vocaevo:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const DEMO_USER_ID = uuidFor('user:demo');

const ARTICLES = [
  {
    key: 'c1',
    title: 'Why adults can still become fluent in a new language',
    source: 'The Daily Lens',
    sourceUrl: 'https://daily-lens.example/why-adults-can-still-become-fluent',
    publishedDate: '2026-12-16',
    wordCount: 642,
    cefr: 'B2',
    body: `Ask most people whether an adult can learn a new language as easily as a child, and they will probably shake their heads. The idea that the brain becomes too rigid after childhood is appealing in its simplicity — and largely wrong.

Researchers who study second-language acquisition point out that adults actually start with real advantages. They already understand how language works: that sentences have structure, that tone carries meaning, and that words often have more than one sense. What they lack is time, patience, and a willingness to sound foolish.

The biggest barrier is rarely grammar. It is the plateau that arrives a few months in, when progress becomes invisible. Learners who expect steady improvement feel discouraged and quit. Those who understand that fluency is not a straight line are more likely to keep going long enough for the results to compound.

Immersion helps, but simply living in a country where the language is spoken is not a magic solution. Without deliberate practice, many learners settle into a comfortable routine and rely on the same few hundred words for years. Retention depends on using new vocabulary in real situations — ordering coffee, arguing with a landlord, asking a colleague for help.

There is also growing evidence that adults can learn to hear subtle differences in sound that children notice automatically. The key is feedback: recording yourself, comparing your pronunciation with a native speaker, and adjusting. It feels awkward at first, yet that awkwardness is a sign that the learning is doing its job.

None of this means adults learn faster than children. Children have years of free time and no fear of making mistakes. But adults have something children rarely do: a clear reason to learn. When that reason is strong, the odds improve dramatically. Fluency, in the end, is less a gift than a habit — one that rewards resilience more than talent.`,
  },
  {
    key: 'c2',
    title: 'Inside the race to build quieter cities',
    source: 'Northern Review',
    sourceUrl: 'https://northern-review.example/quieter-cities',
    publishedDate: '2026-12-15',
    wordCount: 1104,
    cefr: 'C1',
    body: `Cities are louder than ever, and the health effects of chronic noise are now well documented. From sleep disruption to elevated stress hormones, the cost of constant sound is difficult to ignore.

Engineers are experimenting with quieter road surfaces, low-noise tyres, and barriers that absorb rather than reflect sound. Yet the most effective changes are often the simplest: slower traffic and more trees between people and engines.`,
  },
  {
    key: 'c4',
    title: 'A short history of the humble paper cup',
    source: '手动粘贴',
    sourceUrl: null,
    publishedDate: '2026-12-12',
    wordCount: 518,
    cefr: 'B1',
    body: `Few objects seem as ordinary as the paper cup. It was born in the early twentieth century as a response to concerns about hygiene in public drinking fountains.

Early versions leaked, so inventors added a rolled rim and a wax coating. By the 1960s the paper cup had become a symbol of convenience, and today disposable cups are part of a global waste problem.`,
  },
  {
    key: 'c6',
    title: 'The quiet return of the neighbourhood library',
    source: 'Civic Journal',
    sourceUrl: 'https://civic-journal.example/neighbourhood-library',
    publishedDate: '2026-12-08',
    wordCount: 760,
    cefr: 'B2',
    body: `For much of the last decade, neighbourhood libraries were written off as relics of the print age. Then something unexpected happened: visits began to rise again, especially among people working from home.

Libraries are among the few remaining indoor public spaces that ask nothing of the people who enter. They offer warmth, internet access, free events, and a desk where nobody expects you to buy anything.`,
  },
];

type SeedWord = {
  key: string;
  lemma: string;
  phonetic: string;
  pos: string;
  definition: string;
  level: string;
  status: 'new' | 'learning' | 'mastered' | 'ignored';
  context: string;
  tagKey: string;
  sourceTitle: string;
  contentKey: string;
};

const WORDS: SeedWord[] = [
  { key: 'w1', lemma: 'plateau', phonetic: '/ˈplætəʊ/', pos: 'n.', definition: '平台期；高原', level: 'CET6 · 雅思 · 托福', status: 'learning', context: 'It is the plateau that arrives a few months in, when progress becomes invisible.', tagKey: 'lang_vocab_collocation', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
  { key: 'w2', lemma: 'immersion', phonetic: '/ɪˈmɜːʃn/', pos: 'n.', definition: '沉浸；浸入式学习', level: 'CET6 · 雅思', status: 'learning', context: 'Immersion helps, but simply living in a country where the language is spoken is not a magic solution.', tagKey: 'lang_vocab_roots', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
  { key: 'w3', lemma: 'retention', phonetic: '/rɪˈtenʃn/', pos: 'n.', definition: '保持；记忆留存', level: 'CET4 · CET6 · 雅思', status: 'new', context: 'Retention depends on using new vocabulary in real situations.', tagKey: 'lang_vocab_synonym', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
  { key: 'w4', lemma: 'deliberate', phonetic: '/dɪˈlɪbərət/', pos: 'adj.', definition: '刻意的；有目的的', level: 'CET4 · CET6 · 雅思', status: 'learning', context: 'Without deliberate practice, many learners settle into a comfortable routine.', tagKey: 'lang_vocab_collocation', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
  { key: 'w5', lemma: 'resilience', phonetic: '/rɪˈzɪliəns/', pos: 'n.', definition: '韧性；恢复力', level: 'CET6 · 雅思 · 托福', status: 'new', context: 'Fluency rewards resilience more than talent.', tagKey: 'lang_vocab_roots', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
  { key: 'w6', lemma: 'rigid', phonetic: '/ˈrɪdʒɪd/', pos: 'adj.', definition: '僵化的；不灵活的', level: 'CET4 · CET6 · 雅思', status: 'learning', context: 'The idea that the brain becomes too rigid after childhood is appealing in its simplicity.', tagKey: 'lang_vocab_roots', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
  { key: 'w7', lemma: 'discouraged', phonetic: '/dɪsˈkʌrɪdʒd/', pos: 'adj.', definition: '气馁的；灰心的', level: 'CET4 · CET6 · 雅思', status: 'mastered', context: 'Learners who expect steady improvement feel discouraged and quit.', tagKey: 'lang_vocab_roots', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
  { key: 'w8', lemma: 'acquisition', phonetic: '/ˌækwɪˈzɪʃn/', pos: 'n.', definition: '习得；获得', level: 'CET6 · 雅思 · 托福', status: 'learning', context: 'Researchers who study second-language acquisition point out that adults actually start with real advantages.', tagKey: 'lang_vocab_roots', sourceTitle: ARTICLES[0]!.title, contentKey: 'c1' },
];

const ARTICLE_TAGS: Record<string, string[]> = {
  c1: ['cat_news_edu', 'source_daily_lens', 'topic_edu_lang', 'lang_expr_writing'],
  c2: ['cat_news_env', 'source_northern_review', 'topic_env'],
  c4: ['cat_news_history', 'topic_history'],
  c6: ['cat_news_society', 'source_civic_journal', 'topic_society'],
};

const DEMO_SOURCES: Array<{ key: string; name: string }> = [
  { key: 'source_daily_lens', name: 'The Daily Lens' },
  { key: 'source_northern_review', name: 'Northern Review' },
  { key: 'source_civic_journal', name: 'Civic Journal' },
];

async function main() {
  const ownerSql = postgres(connectionString, { max: 1, prepare: false });
  const ownerDb = drizzle(ownerSql, { schema });
  const now = new Date();
  try {
    console.log('Seeding DEMO fixtures (demo user, articles, words, sentences, knowledge, cards, phases)…');
    await ownerDb.transaction(async (tx) => {
      await tx.delete(users).where(eq(users.id, DEMO_USER_ID));
      await tx.insert(users).values({
        id: DEMO_USER_ID,
        email: 'demo@vocaevo.local',
        name: '林知夏',
        passwordHash: hashPassword('vocaevo-demo'),
        timezone: 'Asia/Shanghai',
        birthMonth: '2005-03',
      });

      const tagIdByKey = new Map<string, string>();
      for (let i = 0; i < DEFAULT_TAG_TREE.length; i++) {
        const node = DEFAULT_TAG_TREE[i]!;
        const id = uuidFor(`tag:${node.key}`);
        tagIdByKey.set(node.key, id);
        await tx.insert(tags).values({
          id,
          userId: DEMO_USER_ID,
          parentId: node.parentKey ? tagIdByKey.get(node.parentKey) ?? null : null,
          rootKey: node.rootKey,
          name: node.name,
          sortOrder: i,
        });
      }
      for (let i = 0; i < DEMO_SOURCES.length; i++) {
        const source = DEMO_SOURCES[i]!;
        const id = uuidFor(`tag:${source.key}`);
        tagIdByKey.set(source.key, id);
        await tx.insert(tags).values({
          id,
          userId: DEMO_USER_ID,
          parentId: tagIdByKey.get('source') ?? null,
          rootKey: 'content_source',
          name: source.name,
          sortOrder: DEFAULT_TAG_TREE.length + i,
        });
      }

      const contentIdByKey = new Map<string, string>();
      for (const article of ARTICLES) {
        const id = uuidFor(`content:${article.key}`);
        contentIdByKey.set(article.key, id);
        await tx.insert(contents).values({
          id,
          userId: DEMO_USER_ID,
          title: article.title,
          source: article.source,
          sourceUrl: article.sourceUrl,
          publishedDate: article.publishedDate,
          wordCount: article.wordCount,
          cefr: article.cefr,
          body: article.body,
        });
      }

      for (const article of ARTICLES) {
        for (const tagKey of ARTICLE_TAGS[article.key] ?? []) {
          await tx.insert(materialTags).values({
            userId: DEMO_USER_ID,
            materialType: 'content',
            materialId: contentIdByKey.get(article.key)!,
            tagId: tagIdByKey.get(tagKey)!,
            source: 'ai',
          });
        }
      }

      const wordIdByKey = new Map<string, string>();
      for (const word of WORDS) {
        const id = uuidFor(`word:${word.key}`);
        wordIdByKey.set(word.key, id);
        await tx.insert(lexiconItems).values({
          id,
          userId: DEMO_USER_ID,
          contentId: contentIdByKey.get(word.contentKey) ?? null,
          lemma: word.lemma,
          phonetic: word.phonetic,
          pos: word.pos,
          definition: word.definition,
          level: word.level,
          status: word.status,
          context: word.context,
          sourceTitle: word.sourceTitle,
          encounterCount: 1,
          firstSeenAt: now,
          lastSeenAt: now,
        });
        await tx.insert(materialTags).values({
          userId: DEMO_USER_ID,
          materialType: 'word',
          materialId: id,
          tagId: tagIdByKey.get(word.tagKey)!,
          source: 'ai',
        });
        if (word.status !== 'ignored') {
          const empty = createEmptyCard(now);
          await tx.insert(cards).values({
            userId: DEMO_USER_ID,
            materialType: 'word',
            materialId: id,
            state: empty.state,
            due: empty.due,
            stability: empty.stability,
            difficulty: empty.difficulty,
            scheduledDays: empty.scheduled_days,
            learningSteps: empty.learning_steps,
            reps: empty.reps,
            lapses: empty.lapses,
            lastReview: empty.last_review ?? null,
          });
        }
      }

      const sentences = [
        {
          key: 's1',
          text: 'Fluency, in the end, is less a gift than a habit — one that rewards resilience more than talent.',
          translation: '说到底，流利与其说是天赋，不如说是一种习惯——它奖赏的是韧性，而不是才华。',
          context: 'Fluency, in the end, is less a gift than a habit — one that rewards resilience more than talent.',
          tagKey: 'lang_clause_relative',
        },
        {
          key: 's2',
          text: 'It is the plateau that arrives a few months in, when progress becomes invisible.',
          translation: '真正到来的是几个月后的平台期——那时进步变得看不见。',
          context: 'The biggest barrier is rarely grammar. It is the plateau that arrives a few months in, when progress becomes invisible.',
          tagKey: 'lang_pattern_cleft',
        },
        {
          key: 's3',
          text: 'Immersion helps, but simply living in a country where the language is spoken is not a magic solution.',
          translation: '沉浸式环境有帮助，但仅仅住在说这种语言的国家并不是什么神奇的解决方案。',
          context: 'Immersion helps, but simply living in a country where the language is spoken is not a magic solution.',
          tagKey: 'lang_grammar_nonfinite',
        },
      ];
      for (const sentence of sentences) {
        const id = uuidFor(`sentence:${sentence.key}`);
        await tx.insert(sentenceItems).values({
          id,
          userId: DEMO_USER_ID,
          contentId: contentIdByKey.get('c1') ?? null,
          text: sentence.text,
          translation: sentence.translation,
          context: sentence.context,
          sourceTitle: ARTICLES[0]!.title,
        });
        await tx.insert(materialTags).values({
          userId: DEMO_USER_ID,
          materialType: 'sentence',
          materialId: id,
          tagId: tagIdByKey.get(sentence.tagKey)!,
          source: 'ai',
        });
        const empty = createEmptyCard(now);
        await tx.insert(cards).values({
          userId: DEMO_USER_ID,
          materialType: 'sentence',
          materialId: id,
          state: empty.state,
          due: empty.due,
          stability: empty.stability,
          difficulty: empty.difficulty,
          scheduledDays: empty.scheduled_days,
          learningSteps: empty.learning_steps,
          reps: empty.reps,
          lapses: empty.lapses,
          lastReview: empty.last_review ?? null,
        });
      }

      const knowledge = [
        {
          key: 'k1',
          quote: 'Willingness to sound foolish',
          source: ARTICLES[0]!.title,
          contentKey: 'c1',
          aiOptions: ['文化背景', '科学常识'],
          aiBlocks: [
            {
              type: '文化背景',
              text: '在二语学习研究中，“愿意听起来很傻”（willingness to sound foolish）被视为口语进步的重要前提：成人学习者往往因为害怕犯错而减少开口，反而错过反馈机会。',
            },
            {
              type: '科学常识',
              text: '语言学习研究表明，低焦虑、允许犯错的环境能增加学习者开口的次数，从而获得更多反馈与修正机会。',
            },
          ],
          supplement: null,
          content:
            '在二语学习研究中，“愿意听起来很傻”（willingness to sound foolish）被视为口语进步的重要前提：成人学习者往往因为害怕犯错而减少开口，反而错过反馈机会。 语言学习研究表明，低焦虑、允许犯错的环境能增加学习者开口的次数，从而获得更多反馈与修正机会。',
          tagKeys: ['kb_science_psych', 'kb_lang_expr'],
        },
        {
          key: 'k2',
          quote: 'Early versions leaked, so inventors added a rolled rim and a wax coating.',
          source: ARTICLES[2]!.title,
          contentKey: 'c4',
          aiOptions: ['历史常识', '文化背景'],
          aiBlocks: [
            {
              type: '历史常识',
              text: '一次性纸杯的普及与 20 世纪初对公共卫生的关注有关：人们开始避免在公共饮水处共用杯子，纸杯因此从“卫生替代品”逐渐变成日常用品。',
            },
            {
              type: '文化背景',
              text: '到 20 世纪 60 年代，纸杯成为便利与快节奏生活的象征；今天它也提醒我们便利与垃圾问题之间往往只有一线之隔。',
            },
          ],
          supplement: null,
          content:
            '一次性纸杯的普及与 20 世纪初对公共卫生的关注有关：人们开始避免在公共饮水处共用杯子，纸杯因此从“卫生替代品”逐渐变成日常用品。 到 20 世纪 60 年代，纸杯成为便利与快节奏生活的象征；今天它也提醒我们便利与垃圾问题之间往往只有一线之隔。',
          tagKeys: ['kb_hist_society', 'kb_culture_food'],
        },
      ];
      for (const item of knowledge) {
        const id = uuidFor(`knowledge:${item.key}`);
        await tx.insert(knowledgeItems).values({
          id,
          userId: DEMO_USER_ID,
          contentId: contentIdByKey.get(item.contentKey) ?? null,
          quote: item.quote,
          source: item.source,
          aiOptions: item.aiOptions,
          aiBlocks: item.aiBlocks,
          supplement: item.supplement,
          content: item.content,
        });
        for (const tagKey of item.tagKeys) {
          await tx.insert(materialTags).values({
            userId: DEMO_USER_ID,
            materialType: 'knowledge',
            materialId: id,
            tagId: tagIdByKey.get(tagKey)!,
            source: 'ai',
          });
        }
      }

      await tx.insert(lifePhases).values([
        { userId: DEMO_USER_ID, name: '大学一年级', startMonth: '2026-09', endMonth: '2027-06', color: '#1f6f54', note: '适应大学学习节奏' },
        { userId: DEMO_USER_ID, name: '雅思备考', startMonth: '2026-07', endMonth: '2026-08', color: '#b96d15', note: '暑假冲刺 7.5' },
      ]);

      console.log(`seeded demo user (${DEMO_USER_ID}): ${ARTICLES.length} contents, ${DEFAULT_TAG_TREE.length} tags, ${WORDS.length} words, ${sentences.length} sentences, ${knowledge.length} knowledge items`);
    });
  } finally {
    await ownerSql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
