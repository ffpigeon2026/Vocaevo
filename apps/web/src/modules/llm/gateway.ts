import { z } from 'zod';
import {
  getPromptDefinition,
  renderPromptTemplate,
  type PromptKey,
  type PromptTemplateConfig,
} from '@/modules/prompts/defaults';
import {
  isValidSegmentation,
  normalizeSegmentationParts,
  normalizeSegmentationText,
  splitSegmentationLocally,
} from '@/modules/segmentation/text';
import { normalizeFocusText } from '@/shared/focus-text';

export type WordLookup = {
  word: string;
  phonetic: string;
  pos: string;
  definition: string;
  level: string;
  sense: string;
  example: string;
  collocations: string;
  confusables: string;
  source: 'ai' | 'demo';
};

export type GeneratedKnowledge = {
  type: string;
  text: string;
}[];

function textValue(value: unknown, separator: string): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => textValue(item, separator))
      .filter(Boolean)
      .join(separator);
  }
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

const flexibleText = (separator: string, required = false): z.ZodType<string> =>
  z.preprocess(
    (value) => textValue(value, separator),
    required ? z.string().min(1) : z.string(),
  ) as unknown as z.ZodType<string>;

const lookupSchema = z.object({
  word: flexibleText(' ', true),
  phonetic: flexibleText(', '),
  pos: flexibleText(' / '),
  definition: flexibleText(' ', true),
  level: flexibleText(' · '),
  sense: flexibleText(' '),
  example: flexibleText('\n'),
  collocations: flexibleText(' · '),
  confusables: flexibleText('\n'),
});

const translateSchema = z.object({ translation: z.string().min(1) });

const sentenceExplanationSchema = z.object({
  translation: flexibleText('\n', true),
  explanation: flexibleText('\n', true),
  focusText: flexibleText(' ', false),
});

const tenseAnalysisSchema = z.object({
  analysis: flexibleText('\n', true),
  focusText: flexibleText(' ', false),
});

const chunkAnalysisSchema = z.object({
  category: flexibleText(' ', false),
  analysis: flexibleText('\n', true),
  focusText: flexibleText(' ', false),
});

const segmentationSchema = z.object({
  parts: z.array(flexibleText(' ', true)).min(1),
});

const translateParagraphsSchema = z.object({
  translations: z.array(z.string().min(1)).min(1),
});

const knowledgeSchema = z.object({
  blocks: z
    .array(z.object({ type: z.string().min(1), text: z.string().min(1) }))
    .min(1),
});

const LOCAL_DICT: Record<
  string,
  Omit<WordLookup, 'word' | 'source' | 'confusables'> & { confusables?: string }
> = {
  rigid: {
    phonetic: '/ˈrɪdʒɪd/',
    pos: 'adj.',
    definition: '僵化的；不灵活的；死板的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“the brain becomes too rigid” 指大脑在童年之后变得过于僵化、不再灵活。',
    example: 'The rules were too rigid to allow any creativity.',
    collocations: 'rigid rules · rigid structure · become rigid',
    confusables: 'rigid（僵硬的）vs ridged（有脊纹的）：拼写只差一个 e\nrigid vs rigor（严格）：词性不同',
  },
  acquisition: {
    phonetic: '/ˌækwɪˈzɪʃn/',
    pos: 'n.',
    definition: '习得；获得；收购',
    level: 'CET6 · 雅思 · 托福',
    sense: '“second-language acquisition” 指二语习得研究领域，即研究人如何学会第二语言。',
    example: 'Language acquisition is fastest in early childhood.',
    collocations: 'language acquisition · information acquisition',
    confusables: 'acquisition（习得；收购）vs accusation（指控）：拼写相近、词义不同\nacquisition vs requisition（征用）：词根相近',
  },
  plateau: {
    phonetic: '/ˈplætəʊ/',
    pos: 'n.',
    definition: '平台期；高原；停滞期',
    level: 'CET6 · 雅思 · 托福',
    sense: '“the plateau that arrives a few months in” 指学习几个月后出现的进步停滞期。',
    example: 'My progress hit a plateau after three months.',
    collocations: 'hit a plateau · reach a plateau',
    confusables: 'plateau（高原；平台期）vs plate（盘子）：词尾不同\nplateau vs platter（大盘子）：词形相近',
  },
  immersion: {
    phonetic: '/ɪˈmɜːʃn/',
    pos: 'n.',
    definition: '沉浸；浸入式学习',
    level: 'CET6 · 雅思',
    sense: '“Immersion helps” 指身处目标语言环境（沉浸式学习）有帮助。',
    example: 'Total immersion is not the only way to learn a language.',
    collocations: 'language immersion · total immersion',
    confusables: 'immersion（沉浸）vs dimension（维度）：拼写相近\nimmersion vs submersion（浸没）：前缀不同',
  },
  deliberate: {
    phonetic: '/dɪˈlɪbərət/',
    pos: 'adj.',
    definition: '刻意的；有目的的；深思熟虑的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“deliberate practice” 指有目的、有反馈、针对弱点的刻意练习。',
    example: 'Deliberate practice matters more than raw hours.',
    collocations: 'deliberate practice · deliberate choice',
    confusables: 'deliberate（刻意的）vs elaborate（详尽的）：前缀不同\ndeliberate vs liberate（解放）：拼写相近',
  },
  retention: {
    phonetic: '/rɪˈtenʃn/',
    pos: 'n.',
    definition: '保持；记忆留存；保留',
    level: 'CET4 · CET6 · 雅思',
    sense: '“Retention depends on using new vocabulary” 指词汇能否被记住、保持下来。',
    example: 'Spacing improves long-term retention.',
    collocations: 'vocabulary retention · memory retention',
    confusables: 'retention（保持）vs detention（拘留）：前缀不同\nretention vs attention（注意）：拼写相近',
  },
  subtle: {
    phonetic: '/ˈsʌtl/',
    pos: 'adj.',
    definition: '微妙的；细微的；不易察觉的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“subtle differences in sound” 指语音中很细微的差别。',
    example: 'Learners often miss subtle differences in stress.',
    collocations: 'subtle difference · subtle change',
    confusables: 'subtle（微妙的）vs shuttle（穿梭；航天飞机）：拼写相近\nsubtle vs supple（柔软的）：辅音不同',
  },
  awkward: {
    phonetic: '/ˈɔːkwəd/',
    pos: 'adj.',
    definition: '别扭的；尴尬的；难对付的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“It feels awkward at first” 表示一开始做某事会觉得别扭、不自然。',
    example: 'It felt awkward to record my own voice at first.',
    collocations: 'feel awkward · an awkward moment',
    confusables: 'awkward（尴尬的）vs award（奖励）：拼写相近\naward vs reward（回报）：都有奖励之义',
  },
  resilience: {
    phonetic: '/rɪˈzɪliəns/',
    pos: 'n.',
    definition: '韧性；恢复力；弹力',
    level: 'CET6 · 雅思 · 托福',
    sense: '“rewards resilience more than talent” 指长期坚持更奖励韧性而非天赋。',
    example: 'Learning a language takes resilience.',
    collocations: 'build resilience · show resilience',
    confusables: 'resilience（韧性）vs resistance（抵抗）：拼写相近\nresilience vs resilient（有韧性的）：词性不同',
  },
  fluency: {
    phonetic: '/ˈfluːənsi/',
    pos: 'n.',
    definition: '流利；流畅',
    level: 'CET4 · CET6 · 雅思',
    sense: '“fluency is not a straight line” 指流利度不是一条直线上升的路。',
    example: 'Fluency grows faster with daily practice.',
    collocations: 'language fluency · achieve fluency',
    confusables: 'fluency（流利）vs frequency（频率）：拼写相近\nfluency vs affluent（富裕的）：词形相近',
  },
  odds: {
    phonetic: '/ɒdz/',
    pos: 'n.',
    definition: '可能性；几率；不利条件',
    level: 'CET4 · CET6 · 雅思',
    sense: '“the odds improve dramatically” 中 the odds 指成功的可能性、几率。',
    example: 'The odds of success improve with consistent practice.',
    collocations: 'the odds of · against all odds',
    confusables: 'odds（几率）vs odd（奇怪的；奇数的）：单复数含义不同\nodds vs adds（增加，动词）：拼写相近',
  },
  discouraged: {
    phonetic: '/dɪsˈkʌrɪdʒd/',
    pos: 'adj.',
    definition: '气馁的；灰心的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“feel discouraged and quit” 指看不到进步时感到气馁、想放弃。',
    example: 'Don’t get discouraged by a slow week.',
    collocations: 'feel discouraged · be discouraged by',
    confusables: 'discouraged（气馁的）vs encouraged（受鼓舞的）：前缀相反\ndiscouraged vs discourteous（无礼的）：拼写相近',
  },
  foolish: {
    phonetic: '/ˈfuːlɪʃ/',
    pos: 'adj.',
    definition: '傻的；愚蠢的',
    level: 'CET4 · CET6 · 雅思',
    sense: '“sound foolish” 指听起来很傻、可能出洋相。',
    example: 'You have to be willing to sound foolish when learning a language.',
    collocations: 'sound foolish · feel foolish',
    confusables: 'foolish（愚蠢的）vs polish（抛光；润色）：拼写相近\nfoolish vs foolhardy（鲁莽的）：词义相近但程度更重',
  },
  compound: {
    phonetic: '/kəmˈpaʊnd/',
    pos: 'v.',
    definition: '使加重；使复合；合成',
    level: 'CET4 · CET6 · 雅思',
    sense: '“the results to compound” 指成果不断累积、互相放大。',
    example: 'Small daily improvements quickly compound.',
    collocations: 'compound the problem · compound interest',
    confusables: 'compound（复合；加剧）vs component（组成部分）：词尾不同\ncompound vs compose（组成）：拼写相近',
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

export type LlmFailure = {
  code:
    | 'missing_api_key'
    | 'timeout'
    | 'network_error'
    | 'http_error'
    | 'invalid_response'
    | 'empty_response'
    | 'invalid_json'
    | 'schema_mismatch';
  message: string;
  status?: number;
};

type LlmCallResult<T> = { ok: true; data: T } | { ok: false; failure: LlmFailure };

function errorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : '';
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : '';
}

async function callChatJson<T>(
  system: string,
  user: string,
  schema: z.ZodType<T>,
  timeoutMs = 20_000,
): Promise<LlmCallResult<T>> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return { ok: false, failure: { code: 'missing_api_key', message: '未配置 DEEPSEEK_API_KEY' } };
  }
  const baseUrl = process.env.LLM_BASE_URL || 'https://api.deepseek.com';
  const model = process.env.LLM_DEFAULT_MODEL || 'deepseek-chat';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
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
      let detail = '';
      try {
        const text = (await response.text()).trim();
        if (text) {
          try {
            const parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
            if (typeof parsed.error === 'string') detail = parsed.error;
            else if (
              parsed.error &&
              typeof parsed.error === 'object' &&
              'message' in parsed.error &&
              typeof (parsed.error as { message?: unknown }).message === 'string'
            ) {
              detail = (parsed.error as { message: string }).message;
            } else if (typeof parsed.message === 'string') {
              detail = parsed.message;
            } else {
              detail = text;
            }
          } catch {
            detail = text;
          }
        }
      } catch {
        // Ignore body read failures; the HTTP status is still useful.
      }
      const failure: LlmFailure = {
        code: 'http_error',
        status: response.status,
        message: `AI 接口返回 HTTP ${response.status}${detail ? `：${detail.slice(0, 300)}` : ''}`,
      };
      console.warn('[llm]', failure.message);
      return { ok: false, failure };
    }
    let payload: {
      choices?: Array<{ message?: { content?: string } }>;
    };
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      const failure: LlmFailure = { code: 'invalid_response', message: 'AI 响应不是有效的 JSON' };
      console.warn('[llm]', failure.message);
      return { ok: false, failure };
    }
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      const failure: LlmFailure = { code: 'empty_response', message: 'AI 返回内容为空' };
      console.warn('[llm]', failure.message);
      return { ok: false, failure };
    }
    let json: unknown;
    try {
      json = JSON.parse(content);
    } catch {
      const failure: LlmFailure = { code: 'invalid_json', message: 'AI 返回内容不是有效 JSON' };
      console.warn('[llm]', failure.message);
      return { ok: false, failure };
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.length ? issue.path.join('.') : '(root)';
      const failure: LlmFailure = {
        code: 'schema_mismatch',
        message: `AI 返回结果格式不符合预期（${path}：${issue?.message ?? '校验失败'}）`,
      };
      console.warn('[llm]', failure.message);
      return { ok: false, failure };
    }
    return { ok: true, data: parsed.data };
  } catch (error) {
    const name = errorName(error);
    const message = errorMessage(error);
    const failure: LlmFailure =
      name === 'AbortError' || name === 'TimeoutError' || /timeout|aborted/i.test(message)
        ? { code: 'timeout', message: `AI 请求超时（${Math.round(timeoutMs / 1000)} 秒）` }
        : { code: 'network_error', message: `AI 请求失败：${message || '网络异常'}` };
    console.warn('[llm]', failure.message);
    return { ok: false, failure };
  } finally {
    clearTimeout(timeout);
  }
}

async function chatJson<T>(
  system: string,
  user: string,
  schema: z.ZodType<T>,
  timeoutMs = 20_000,
): Promise<T | null> {
  const result = await callChatJson(system, user, schema, timeoutMs);
  return result.ok ? result.data : null;
}

function buildPromptMessages(
  key: PromptKey,
  override: PromptTemplateConfig | undefined,
  values: Record<string, string>,
): { system: string; user: string } {
  const definition = getPromptDefinition(key);
  const systemTemplate =
    override?.systemPrompt.trim() ? override.systemPrompt : definition.defaultSystemPrompt;
  const userTemplate =
    override?.userPrompt.trim() ? override.userPrompt : definition.defaultUserPrompt;
  return {
    system: renderPromptTemplate(systemTemplate, values),
    user: renderPromptTemplate(userTemplate, values),
  };
}

const PROMPT_TEST_SCHEMAS: Record<PromptKey, z.ZodTypeAny> = {
  word_lookup: lookupSchema,
  sentence_explain: sentenceExplanationSchema,
  sentence_tense: tenseAnalysisSchema,
  sentence_chunk: chunkAnalysisSchema,
  paragraph_translate: translateParagraphsSchema,
  sentence_translate: translateSchema,
  sentence_segmentation: segmentationSchema,
  knowledge_generate: knowledgeSchema,
};

export type PromptTemplateTestResult =
  | { ok: true; data: unknown }
  | { ok: false; failure: LlmFailure };

/**
 * Tests an arbitrary (including unsaved) prompt template for a task by
 * rendering its variables and asking the model for the task's expected JSON
 * shape. It does not persist or enable anything.
 */
export async function testPromptTemplate(
  key: PromptKey,
  config: { systemPrompt: string; userPrompt: string },
  variables: Record<string, string>,
): Promise<PromptTemplateTestResult> {
  const definition = getPromptDefinition(key);
  const systemTemplate = config.systemPrompt.trim()
    ? config.systemPrompt
    : definition.defaultSystemPrompt;
  const userTemplate = config.userPrompt.trim()
    ? config.userPrompt
    : definition.defaultUserPrompt;
  const result = await callChatJson(
    renderPromptTemplate(systemTemplate, variables),
    renderPromptTemplate(userTemplate, variables),
    PROMPT_TEST_SCHEMAS[key],
    30_000,
  );
  if (!result.ok) return { ok: false, failure: result.failure };
  return { ok: true, data: result.data };
}

export type LookupWordDetailedResult = {
  lookup: WordLookup;
  failure: LlmFailure | null;
};

export async function lookupWordDetailed(
  word: string,
  context: string,
  prompt?: PromptTemplateConfig,
): Promise<LookupWordDetailedResult> {
  const clean = word.replace(/\s+/g, ' ').trim();
  const messages = buildPromptMessages('word_lookup', prompt, { word: clean, context });
  const result = await callChatJson(messages.system, messages.user, lookupSchema);
  if (result.ok) return { lookup: { ...result.data, word: clean, source: 'ai' }, failure: null };
  const local = LOCAL_DICT[clean.toLowerCase()];
  if (local) {
    return {
      lookup: { word: clean, ...local, confusables: local.confusables ?? '', source: 'demo' },
      failure: result.failure,
    };
  }
  return {
    lookup: {
      word: clean,
      phonetic: '',
      pos: '',
      definition: `${clean}（本地演示释义；配置 DEEPSEEK_API_KEY 后由 AI 按语境生成）`,
      level: '待 AI 标注',
      sense: context ? `语境：${context.slice(0, 120)}` : '',
      example: '',
      collocations: '',
      confusables: '',
      source: 'demo',
    },
    failure: result.failure,
  };
}

export async function lookupWord(
  word: string,
  context: string,
  prompt?: PromptTemplateConfig,
): Promise<WordLookup> {
  return (await lookupWordDetailed(word, context, prompt)).lookup;
}

export type TranslateSentenceDetailedResult = {
  translation: string | null;
  failure: LlmFailure | null;
};

export async function translateSentenceDetailed(
  text: string,
  prompt?: PromptTemplateConfig,
): Promise<TranslateSentenceDetailedResult> {
  const messages = buildPromptMessages('sentence_translate', prompt, { sentence: text });
  const result = await callChatJson(messages.system, messages.user, translateSchema);
  if (result.ok) return { translation: result.data.translation, failure: null };
  return { translation: LOCAL_TRANSLATIONS[text] ?? null, failure: result.failure };
}

export async function translateSentence(
  text: string,
  prompt?: PromptTemplateConfig,
): Promise<string | null> {
  return (await translateSentenceDetailed(text, prompt)).translation;
}

export type SentenceExplanation = {
  translation: string;
  explanation: string;
  focusText: string | null;
};

export type SentenceExplanationDetailedResult = {
  explanation: SentenceExplanation | null;
  failure: LlmFailure | null;
};

/**
 * Asks the model to explain a selected English sentence in Chinese, using the
 * surrounding paragraph as context. This is a direct LLM call with no local
 * fake explanation: callers get a failure object when the model is unavailable
 * or returns an unusable response.
 */
export async function explainSentenceDetailed(
  rawSentence: string,
  context = '',
  focus = '',
  prompt?: PromptTemplateConfig,
): Promise<SentenceExplanationDetailedResult> {
  const sentence = rawSentence.replace(/\s+/g, ' ').trim();
  if (!sentence) throw new Error('请选择要理解的句子');
  const cleanContext = context.replace(/\s+/g, ' ').trim();
  const cleanFocus = focus.replace(/\s+/g, ' ').trim();
  const messages = buildPromptMessages('sentence_explain', prompt, {
    sentence,
    context: cleanContext,
    focus: cleanFocus || '（未指定，请自行选择关键焦点）',
  });
  const result = await callChatJson(
    messages.system,
    messages.user,
    sentenceExplanationSchema,
    25_000,
  );
  if (!result.ok) return { explanation: null, failure: result.failure };
  const focusSnippet = cleanFocus ? normalizeFocusText(cleanFocus, sentence) : null;
  return {
    explanation: {
      translation: result.data.translation,
      explanation: result.data.explanation,
      focusText: focusSnippet ?? normalizeFocusText(result.data.focusText, sentence),
    },
    failure: null,
  };
}

export type SentenceTenseAnalysis = {
  analysis: string;
  focusText: string | null;
};

export type SentenceTenseAnalysisDetailedResult = {
  tense: SentenceTenseAnalysis | null;
  failure: LlmFailure | null;
};

/**
 * Asks the model to analyze the tense/aspect/voice structures of a selected
 * sentence, using the surrounding paragraph as context. Like sentence
 * explanation this is a direct LLM call with no local fake analysis.
 */
export async function analyzeSentenceTenseDetailed(
  rawSentence: string,
  context = '',
  focus = '',
  prompt?: PromptTemplateConfig,
): Promise<SentenceTenseAnalysisDetailedResult> {
  const sentence = rawSentence.replace(/\s+/g, ' ').trim();
  if (!sentence) throw new Error('请选择要分析时态的句子');
  const cleanContext = context.replace(/\s+/g, ' ').trim();
  const cleanFocus = focus.replace(/\s+/g, ' ').trim() || '这句话中的时态结构';
  const messages = buildPromptMessages('sentence_tense', prompt, {
    sentence,
    context: cleanContext,
    focus: cleanFocus,
  });
  const result = await callChatJson(
    messages.system,
    messages.user,
    tenseAnalysisSchema,
    25_000,
  );
  if (!result.ok) return { tense: null, failure: result.failure };
  return {
    tense: {
      analysis: result.data.analysis,
      focusText: normalizeFocusText(result.data.focusText, sentence),
    },
    failure: null,
  };
}

export type SentenceChunkAnalysis = {
  category: string;
  analysis: string;
  focusText: string | null;
};

export type SentenceChunkAnalysisDetailedResult = {
  chunk: SentenceChunkAnalysis | null;
  failure: LlmFailure | null;
};

/**
 * Asks the model to break down the sentence chunk/structure of a selected
 * sentence, focused on the learner's requested focus. Like tense analysis
 * this is a direct LLM call with no local fake analysis.
 */
export async function analyzeSentenceChunkDetailed(
  rawSentence: string,
  context = '',
  focus = '',
  prompt?: PromptTemplateConfig,
  categories: string[] = [],
): Promise<SentenceChunkAnalysisDetailedResult> {
  const sentence = rawSentence.replace(/\s+/g, ' ').trim();
  if (!sentence) throw new Error('请选择要分析语块的句子');
  const cleanContext = context.replace(/\s+/g, ' ').trim();
  const cleanFocus = focus.replace(/\s+/g, ' ').trim() || '这句话的语块';
  const categoryList = categories.map((item) => item.trim()).filter(Boolean);
  const messages = buildPromptMessages('sentence_chunk', prompt, {
    sentence,
    context: cleanContext,
    focus: cleanFocus,
    categories: categoryList.length ? categoryList.join('、') : '（字典暂无细分类）',
  });
  const result = await callChatJson(
    messages.system,
    messages.user,
    chunkAnalysisSchema,
    25_000,
  );
  if (!result.ok) return { chunk: null, failure: result.failure };
  return {
    chunk: {
      category: result.data.category.trim(),
      analysis: result.data.analysis,
      focusText: normalizeFocusText(result.data.focusText, sentence),
    },
    failure: null,
  };
}

export type SentenceSegmentationDetailedResult = {
  parts: string[];
  failure: LlmFailure | null;
};

/**
 * Breaks an English sentence into natural sense groups for reading aloud or
 * parsing. When AI is unavailable or returns parts that do not reconstruct the
 * original sentence, a deterministic local splitter is used instead.
 */
export async function segmentSentenceDetailed(
  raw: string,
  prompt?: PromptTemplateConfig,
): Promise<SentenceSegmentationDetailedResult> {
  const sentence = normalizeSegmentationText(raw);
  if (!sentence) throw new Error('请选择要断句的句子');
  const messages = buildPromptMessages('sentence_segmentation', prompt, { sentence });
  const result = await callChatJson(
    messages.system,
    messages.user,
    segmentationSchema,
  );
  if (result.ok) {
    const parts = normalizeSegmentationParts(result.data.parts);
    if (isValidSegmentation(sentence, parts)) {
      const local = splitSegmentationLocally(sentence);
      if (parts.length === 1 && local.length > 1) {
        return {
          parts: local,
          failure: {
            code: 'schema_mismatch',
            message: 'AI 未给出有效断句切分，已使用本地断句',
          },
        };
      }
      return { parts, failure: null };
    }
    const failure: LlmFailure = {
      code: 'schema_mismatch',
      message: 'AI 断句结果与原句不一致，已使用本地断句',
    };
    console.warn('[llm]', failure.message);
    return { parts: splitSegmentationLocally(sentence), failure };
  }
  return { parts: splitSegmentationLocally(sentence), failure: result.failure };
}

const TRANSLATION_BATCH_MAX_PARAGRAPHS = 6;
const TRANSLATION_BATCH_MAX_CHARS = 4_000;
const TRANSLATION_TIMEOUT_MS = 45_000;

export type ParagraphTranslationsDetailedResult = {
  translations: Array<string | null>;
  failures: LlmFailure[];
};

/**
 * Translates all paragraphs of an article in order. Each returned item lines up
 * with the input paragraph at the same index; null means no translation was
 * available for that paragraph (e.g. the model returned an unusable response).
 */
export async function translateParagraphsDetailed(
  paragraphs: string[],
  prompt?: PromptTemplateConfig,
): Promise<ParagraphTranslationsDetailedResult> {
  const results: Array<string | null> = new Array(paragraphs.length).fill(null);
  const failures: LlmFailure[] = [];
  let aiAvailable = Boolean(process.env.DEEPSEEK_API_KEY);
  if (!aiAvailable) failures.push({ code: 'missing_api_key', message: '未配置 DEEPSEEK_API_KEY' });
  let start = 0;
  while (start < paragraphs.length) {
    let end = start;
    let chars = 0;
    while (end < paragraphs.length && end - start < TRANSLATION_BATCH_MAX_PARAGRAPHS) {
      const length = paragraphs[end]?.length ?? 0;
      if (end > start && chars + length > TRANSLATION_BATCH_MAX_CHARS) break;
      chars += length;
      end++;
    }
    const batch = paragraphs.slice(start, end);
    let translations: string[] | null = null;
    if (aiAvailable) {
      const messages = buildPromptMessages('paragraph_translate', prompt, {
        paragraphs: JSON.stringify(batch),
        count: String(batch.length),
      });
      const result = await callChatJson(
        messages.system,
        messages.user,
        translateParagraphsSchema,
        TRANSLATION_TIMEOUT_MS,
      );
      if (!result.ok) {
        failures.push(result.failure);
      } else if (result.data.translations.length !== batch.length) {
        const failure: LlmFailure = {
          code: 'schema_mismatch',
          message: `AI 返回的段落译文数量不匹配（期望 ${batch.length}，实际 ${result.data.translations.length}）`,
        };
        console.warn('[llm]', failure.message);
        failures.push(failure);
      } else {
        translations = result.data.translations.map((translation) => translation.trim());
      }
      if (!translations) aiAvailable = false;
    }
    for (let offset = 0; offset < batch.length; offset++) {
      const paragraph = batch[offset]!;
      results[start + offset] = translations?.[offset] || LOCAL_TRANSLATIONS[paragraph] || null;
    }
    start = end;
  }
  return { translations: results, failures };
}

export async function translateParagraphs(
  paragraphs: string[],
  prompt?: PromptTemplateConfig,
): Promise<Array<string | null>> {
  return (await translateParagraphsDetailed(paragraphs, prompt)).translations;
}

export async function generateKnowledge(
  options: string[],
  context: string,
  prompt?: PromptTemplateConfig,
): Promise<GeneratedKnowledge> {
  const messages = buildPromptMessages('knowledge_generate', prompt, {
    options: options.join(', '),
    context,
  });
  const result = await chatJson(
    messages.system,
    messages.user,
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
