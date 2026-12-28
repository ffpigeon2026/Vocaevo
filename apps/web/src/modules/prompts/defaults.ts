export type PromptKey =
  | 'word_lookup'
  | 'sentence_translate'
  | 'sentence_explain'
  | 'sentence_segmentation'
  | 'paragraph_translate'
  | 'knowledge_generate';

export type PromptVariable = {
  name: string;
  description: string;
};

export type PromptDefinition = {
  key: PromptKey;
  name: string;
  group: string;
  description: string;
  variables: PromptVariable[];
  sampleValues: Record<string, string>;
  defaultSystemPrompt: string;
  defaultUserPrompt: string;
  defaultVersion: number;
};

export type PromptTemplateConfig = {
  systemPrompt: string;
  userPrompt: string;
  version?: string;
};

export const PROMPT_DEFINITIONS: PromptDefinition[] = [
  {
    key: 'word_lookup',
    name: '查词 / 词条释义',
    group: '阅读',
    description:
      '选中单词或短语后查询音标、词性、中文释义、词汇等级、语境义、例句和常见搭配。',
    variables: [
      { name: 'word', description: '待查询的单词或短语' },
      { name: 'context', description: '该词所在的句子或段落' },
    ],
    sampleValues: {
      word: 'oversight',
      context: 'The committee has oversight of the budget.',
    },
    defaultSystemPrompt:
      'You are an English-Chinese learner dictionary. Return strict JSON with keys word, phonetic, pos, definition, level, sense, example, collocations. Use concise Chinese definitions. level should mention common exams such as CET4/CET6/雅思/托福 when appropriate.',
    defaultUserPrompt: 'Word/phrase: {{word}}\nContext: {{context}}',
    defaultVersion: 1,
  },
  {
    key: 'sentence_explain',
    name: '句子理解',
    group: '阅读',
    description:
      '阅读器中选中句子后右键「句子理解」，直接调用大模型解释句意、结构、语法、关键词和语境。',
    variables: [
      { name: 'sentence', description: '需要解释的英文句子' },
      { name: 'context', description: '句子所在段落' },
    ],
    sampleValues: {
      sentence:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
      context:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
    },
    defaultSystemPrompt:
      'You are a patient English reading tutor for Chinese learners. The learner selected an English sentence and does not understand it. Explain the sentence in clear, natural Simplified Chinese. Return strict JSON: {"translation":"...","explanation":"..."}. translation must be an accurate, natural Chinese translation of the sentence. explanation should explain the sentence meaning, sentence structure and grammar, key words or phrases, and how the context helps; use short paragraphs or bullet points separated by newlines, and do not invent facts beyond the sentence and context.',
    defaultUserPrompt:
      '英文句子：{{sentence}}\n所在段落：{{context}}\n这个句子我不理解，请解释这句话。',
    defaultVersion: 1,
  },
  {
    key: 'paragraph_translate',
    name: '文章段落翻译',
    group: '阅读',
    description:
      '抓取文章时逐段翻译全文，结果保存在文章的段落译文中，阅读器可展开查看。',
    variables: [
      { name: 'paragraphs', description: '当前批次待翻译段落数组（JSON 数组字符串）' },
      { name: 'count', description: '当前批次段落数量' },
    ],
    sampleValues: {
      paragraphs:
        '["The biggest barrier is rarely grammar.","Fluency is less a gift than a habit."]',
      count: '2',
    },
    defaultSystemPrompt:
      'You are a professional English-to-Chinese translator for an English learning article. Translate every paragraph into natural, accurate Simplified Chinese. Preserve paragraph order and one-to-one correspondence: do not merge, split, summarize, or omit paragraphs. Return strict JSON: {"translations":["...","..."]} with exactly the same number of items as the input paragraphs array.',
    defaultUserPrompt: '{"paragraphs": {{paragraphs}}}',
    defaultVersion: 1,
  },
  {
    key: 'sentence_translate',
    name: '句子翻译',
    group: '句子与笔记',
    description:
      '将英文句子翻译为自然简洁的中文；加入句子笔记和自动补全句子译文时使用。',
    variables: [{ name: 'sentence', description: '待翻译的英文句子' }],
    sampleValues: {
      sentence: 'Fluency is less a gift than a habit.',
    },
    defaultSystemPrompt:
      'Translate the English sentence into natural, concise Chinese. Return strict JSON: {"translation":"..."}',
    defaultUserPrompt: '{{sentence}}',
    defaultVersion: 1,
  },
  {
    key: 'sentence_segmentation',
    name: '断句分析',
    group: '句子与笔记',
    description: '将英文句子切分为自然意群，便于朗读、停顿和理解句子结构。',
    variables: [{ name: 'sentence', description: '待断句的英文句子' }],
    sampleValues: {
      sentence:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
    },
    defaultSystemPrompt:
      'You are an English reading coach. Split the given English sentence into natural sense groups (meaningful phrases/clauses) where a learner can pause while reading aloud. Do not change, add, remove or reorder any words or punctuation. Return strict JSON: {"parts":["...","..."]}. Each part must be a contiguous substring; concatenating the parts in order (ignoring spaces between parts) must reproduce the sentence exactly. Prefer 2-5 parts for a long sentence, and keep very short sentences as one part.',
    defaultUserPrompt: '{{sentence}}',
    defaultVersion: 1,
  },
  {
    key: 'knowledge_generate',
    name: '小知识生成',
    group: '句子与笔记',
    description: '根据选中的原文摘录或主题以及预设要点，生成文化背景、词汇延伸等小知识。',
    variables: [
      { name: 'options', description: '用户选择的小知识要点类型，以逗号分隔' },
      { name: 'context', description: '原文摘录或主题' },
    ],
    sampleValues: {
      options: '文化背景, 语言表达',
      context: 'Fluency is less a gift than a habit.',
    },
    defaultSystemPrompt:
      'You help a Chinese English learner record small knowledge notes. Return strict JSON: {"blocks":[{"type":"...","text":"..."}]}. Each block type must be one of the requested types, and text should be in Chinese, concise and tied to the quote/context.',
    defaultUserPrompt: 'Requested types: {{options}}\nQuote/context: {{context}}',
    defaultVersion: 1,
  },
];

const PROMPTS_BY_KEY = new Map<string, PromptDefinition>(
  PROMPT_DEFINITIONS.map((definition) => [definition.key, definition]),
);

export function isPromptKey(value: string): value is PromptKey {
  return PROMPTS_BY_KEY.has(value);
}

export function getPromptDefinition(key: PromptKey): PromptDefinition {
  const definition = PROMPTS_BY_KEY.get(key);
  if (!definition) throw new Error('提示词不存在');
  return definition;
}

/**
 * Replaces {{variable}} placeholders with string values. Unknown placeholders
 * are left untouched so a typo in a custom prompt is visible instead of silently
 * disappearing.
 */
export function renderPromptTemplate(
  template: string,
  values: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? values[name]! : match,
  );
}
