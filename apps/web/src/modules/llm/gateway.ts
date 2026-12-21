import { z } from 'zod';

export type WordLookup = {
  word: string;
  phonetic: string;
  pos: string;
  definition: string;
  level: string;
  sense: string;
  example: string;
  collocations: string;
  source: 'ai' | 'demo';
};

export type GeneratedKnowledge = {
  type: string;
  text: string;
}[];

const lookupSchema = z.object({
  word: z.string().min(1),
  phonetic: z.string(),
  pos: z.string(),
  definition: z.string().min(1),
  level: z.string(),
  sense: z.string(),
  example: z.string(),
  collocations: z.string(),
});

const translateSchema = z.object({ translation: z.string().min(1) });

const knowledgeSchema = z.object({
  blocks: z
    .array(z.object({ type: z.string().min(1), text: z.string().min(1) }))
    .min(1),
});

const LOCAL_DICT: Record<string, Omit<WordLookup, 'word' | 'source'>> = {
  rigid: {
    phonetic: '/ˈrɪdʒɪd/',
    pos: 'adj.',
    definition: '僵化的；不灵活的；死板的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“the brain becomes too rigid” 指大脑在童年之后变得过于僵化、不再灵活。',
    example: 'The rules were too rigid to allow any creativity.',
    collocations: 'rigid rules · rigid structure · become rigid',
  },
  acquisition: {
    phonetic: '/ˌækwɪˈzɪʃn/',
    pos: 'n.',
    definition: '习得；获得；收购',
    level: 'CET6 · 雅思 · 托福',
    sense: '“second-language acquisition” 指二语习得研究领域，即研究人如何学会第二语言。',
    example: 'Language acquisition is fastest in early childhood.',
    collocations: 'language acquisition · information acquisition',
  },
  plateau: {
    phonetic: '/ˈplætəʊ/',
    pos: 'n.',
    definition: '平台期；高原；停滞期',
    level: 'CET6 · 雅思 · 托福',
    sense: '“the plateau that arrives a few months in” 指学习几个月后出现的进步停滞期。',
    example: 'My progress hit a plateau after three months.',
    collocations: 'hit a plateau · reach a plateau',
  },
  immersion: {
    phonetic: '/ɪˈmɜːʃn/',
    pos: 'n.',
    definition: '沉浸；浸入式学习',
    level: 'CET6 · 雅思',
    sense: '“Immersion helps” 指身处目标语言环境（沉浸式学习）有帮助。',
    example: 'Total immersion is not the only way to learn a language.',
    collocations: 'language immersion · total immersion',
  },
  deliberate: {
    phonetic: '/dɪˈlɪbərət/',
    pos: 'adj.',
    definition: '刻意的；有目的的；深思熟虑的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“deliberate practice” 指有目的、有反馈、针对弱点的刻意练习。',
    example: 'Deliberate practice matters more than raw hours.',
    collocations: 'deliberate practice · deliberate choice',
  },
  retention: {
    phonetic: '/rɪˈtenʃn/',
    pos: 'n.',
    definition: '保持；记忆留存；保留',
    level: 'CET4 · CET6 · 雅思',
    sense: '“Retention depends on using new vocabulary” 指词汇能否被记住、保持下来。',
    example: 'Spacing improves long-term retention.',
    collocations: 'vocabulary retention · memory retention',
  },
  subtle: {
    phonetic: '/ˈsʌtl/',
    pos: 'adj.',
    definition: '微妙的；细微的；不易察觉的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“subtle differences in sound” 指语音中很细微的差别。',
    example: 'Learners often miss subtle differences in stress.',
    collocations: 'subtle difference · subtle change',
  },
  awkward: {
    phonetic: '/ˈɔːkwəd/',
    pos: 'adj.',
    definition: '别扭的；尴尬的；难对付的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“It feels awkward at first” 表示一开始做某事会觉得别扭、不自然。',
    example: 'It felt awkward to record my own voice at first.',
    collocations: 'feel awkward · an awkward moment',
  },
  resilience: {
    phonetic: '/rɪˈzɪliəns/',
    pos: 'n.',
    definition: '韧性；恢复力；弹力',
    level: 'CET6 · 雅思 · 托福',
    sense: '“rewards resilience more than talent” 指长期坚持更奖励韧性而非天赋。',
    example: 'Learning a language takes resilience.',
    collocations: 'build resilience · show resilience',
  },
  fluency: {
    phonetic: '/ˈfluːənsi/',
    pos: 'n.',
    definition: '流利；流畅',
    level: 'CET4 · CET6 · 雅思',
    sense: '“fluency is not a straight line” 指流利度不是一条直线上升的路。',
    example: 'Fluency grows faster with daily practice.',
    collocations: 'language fluency · achieve fluency',
  },
  odds: {
    phonetic: '/ɒdz/',
    pos: 'n.',
    definition: '可能性；几率；不利条件',
    level: 'CET4 · CET6 · 雅思',
    sense: '“the odds improve dramatically” 中 the odds 指成功的可能性、几率。',
    example: 'The odds of success improve with consistent practice.',
    collocations: 'the odds of · against all odds',
  },
  discouraged: {
    phonetic: '/dɪsˈkʌrɪdʒd/',
    pos: 'adj.',
    definition: '气馁的；灰心的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“feel discouraged and quit” 指看不到进步时感到气馁、想放弃。',
    example: 'Don’t get discouraged by a slow week.',
    collocations: 'feel discouraged · be discouraged by',
  },
  foolish: {
    phonetic: '/ˈfuːlɪʃ/',
    pos: 'adj.',
    definition: '傻的；愚蠢的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“sound foolish” 指听起来很傻、可能出洋相。',
    example: 'You have to be willing to sound foolish when learning a language.',
    collocations: 'sound foolish · feel foolish',
  },
  compound: {
    phonetic: '/kəmˈpaʊnd/',
    pos: 'v.',
    definition: '使加重；使复合；合成',
    level: 'CET4 · CET6 · 雅思',
    sense: '“the results to compound” 指成果不断累积、互相放大。',
    example: 'Small daily improvements quickly compound.',
    collocations: 'compound the problem · compound interest',
  },
};

const LOCAL_TRANSLATIONS: Record<string, string> = {
  'Ask most people whether an adult can learn a new language as easily as a child, and they will probably shake their heads.':
    '问大多数人成年人能否像孩子一样轻松学会一门新语言，他们多半会摇头。',
  'The biggest barrier is rarely grammar.': '最大的障碍很少是语法。',
  'It is the plateau that arrives a few months in, when progress becomes invisible.':
    '而是几个月后到来的平台期——那时进步变得看不见。',
  'Learners who expect steady improvement feel discouraged and quit.':
    '期待稳步进步的学习者会感到气馁并放弃。',
  'Immersion helps, but simply living in a country where the language is spoken is not a magic solution.':
    '沉浸式学习有帮助，但仅仅住在说这种语言的国家并不是魔法般的解决方案。',
  'Without deliberate practice, many learners settle into a comfortable routine and rely on the same few hundred words for years.':
    '没有刻意练习，许多学习者会安于舒适的习惯，多年来只依赖同样的几百个词。',
  'Fluency, in the end, is less a gift than a habit — one that rewards resilience more than talent.':
    '说到底，流利与其说是天赋，不如说是一种习惯——它更奖励韧性而非才华。',
  'When that reason is strong, the odds improve dramatically.':
    '当这个理由足够强烈时，成功的几率会大幅提高。',
  'The idea that the brain becomes too rigid after childhood is appealing in its simplicity — and largely wrong.':
    '“大脑在童年之后变得过于僵化”这个想法因其简单而吸引人——但大体上是错误的。',
};

async function chatJson<T>(system: string, user: string, schema: z.ZodType<T>): Promise<T | null> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return null;
  const baseUrl = process.env.LLM_BASE_URL || 'https://api.deepseek.com';
  const model = process.env.LLM_DEFAULT_MODEL || 'deepseek-chat';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      console.warn(`LLM request failed (${response.status}); falling back to local demo data`);
      return null;
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = schema.safeParse(JSON.parse(content) as unknown);
    if (!parsed.success) {
      console.warn('LLM response failed schema validation; falling back to local demo data');
      return null;
    }
    return parsed.data;
  } catch (error) {
    console.warn('LLM request error; falling back to local demo data', error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function lookupWord(word: string, context: string): Promise<WordLookup> {
  const clean = word.replace(/\s+/g, ' ').trim();
  const result = await chatJson(
    'You are an English-Chinese learner dictionary. Return strict JSON with keys word, phonetic, pos, definition, level, sense, example, collocations. Use concise Chinese definitions. level should mention common exams such as CET4/CET6/雅思/托福 when appropriate.',
    `Word/phrase: ${clean}\nContext: ${context}`,
    lookupSchema,
  );
  if (result) return { ...result, word: clean, source: 'ai' };
  const local = LOCAL_DICT[clean.toLowerCase()];
  if (local) return { word: clean, ...local, source: 'demo' };
  return {
    word: clean,
    phonetic: '',
    pos: '',
    definition: `${clean}（本地演示释义；配置 DEEPSEEK_API_KEY 后由 AI 按语境生成）`,
    level: '待 AI 标注',
    sense: context ? `语境：${context.slice(0, 120)}` : '',
    example: '',
    collocations: '',
    source: 'demo',
  };
}

export async function translateSentence(text: string): Promise<string | null> {
  const result = await chatJson(
    'Translate the English sentence into natural, concise Chinese. Return strict JSON: {"translation":"..."}',
    text,
    translateSchema,
  );
  if (result) return result.translation;
  return LOCAL_TRANSLATIONS[text] ?? null;
}

export async function generateKnowledge(options: string[], context: string): Promise<GeneratedKnowledge> {
  const result = await chatJson(
    'You help a Chinese English learner record small knowledge notes. Return strict JSON: {"blocks":[{"type":"...","text":"..."}]}. Each block type must be one of the requested types, and text should be in Chinese, concise and tied to the quote/context.',
    `Requested types: ${options.join(', ')}\nQuote/context: ${context}`,
    knowledgeSchema,
  );
  if (result) {
    const allowed = new Set(options);
    const blocks = result.blocks.filter((b) => allowed.has(b.type));
    if (blocks.length) return blocks;
  }
  return options.map((type) => ({ type, text: localBlock(type, context) }));
}

function localBlock(type: string, context: string): string {
  const excerpt = context.length > 60 ? `${context.slice(0, 60)}…` : context;
  const ctx = context.toLowerCase();
  switch (type) {
    case '文化背景':
      if (/discourag|foolish|anxiety/.test(ctx)) {
        return '在成长型思维（growth mindset）的讨论中，把“暂时受挫”看作学习过程的一部分，比把它当成能力不足更有利于坚持。';
      }
      return `这句话反映了语言学习中的文化背景：在“${excerpt}”这样的表达里，说话人往往把个人经验放在更广的社会语境中来看。`;
    case '历史常识':
      if (/paper cup|cup/.test(ctx)) {
        return '一次性纸杯的普及与 20 世纪初对公共卫生的关注有关：人们开始避免在公共饮水处共用杯子，纸杯因此从“卫生替代品”逐渐变成日常用品。';
      }
      return `从历史角度看，“${excerpt}”涉及的观念或物品往往是逐步演变而来的，而不是一开始就固定成现在的样子。`;
    case '科学常识':
      if (/discourag|foolish|anxiety/.test(ctx)) {
        return '语言学习研究表明，低焦虑、允许犯错的环境能增加学习者开口的次数，从而获得更多反馈与修正机会。';
      }
      return `认知科学告诉我们，对“${excerpt}”这类内容的理解越依赖主动回忆和应用，记忆留存就越牢固。`;
    case '词汇延伸':
      return `可以围绕关键词做词根词缀与常见搭配延伸：把“${excerpt}”中的核心词放进 2–3 个自己的例句里，比单独背释义更容易在阅读中复用。`;
    case '语言表达':
      return `“${excerpt}”适合放进写作或口语表达练习中：先替换关键词，再试着用同一结构表达自己的观点。`;
    default:
      return `围绕“${excerpt}”记录一条小知识：理解它的含义、背景，并试着用自己的话复述。`;
  }
}
