export type PromptKey =
  | 'word_lookup'
  | 'sentence_translate'
  | 'sentence_explain'
  | 'sentence_tense'
  | 'sentence_chunk'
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
      '选中单词或短语后查询音标、词性、中文释义、词汇等级、语境义、例句、常见搭配和易混形近词。',
    variables: [
      { name: 'word', description: '待查询的单词或短语' },
      { name: 'context', description: '该词所在的句子或段落' },
    ],
    sampleValues: {
      word: 'oversight',
      context: 'The committee has oversight of the budget.',
    },
    defaultSystemPrompt:
      'You are an English-Chinese learner dictionary. Return strict JSON with keys word, phonetic, pos, definition, level, sense, example, collocations, confusables. Use concise Chinese definitions. level should mention common exams such as CET4/CET6/雅思/托福 when appropriate. confusables is for easily confused similar-looking English words (形近词): for a single word, list 2-4 real English words with similar spelling that learners often mix up, one per line in the format "word（中文释义）：简短的拼写/词性/用法区别"; for multi-word phrases or when none are suitable, return an empty string. Do not repeat the queried word itself.',
    defaultUserPrompt: 'Word/phrase: {{word}}\nContext: {{context}}',
    defaultVersion: 2,
  },
  {
    key: 'sentence_explain',
    name: '句子理解',
    group: '阅读',
    description:
      '阅读器中选中句子后右键「句子理解」，可直接带入选中文字作为理解焦点，让大模型围绕该焦点解释句意、结构、语法、关键词和语境，并标出句中一个理解焦点片段。',
    variables: [
      { name: 'sentence', description: '需要解释的英文句子' },
      { name: 'context', description: '句子所在段落' },
      {
        name: 'focus',
        description: '用户想围绕理解的理解焦点（例如选中的短语或从句结构）；未指定时由 AI 自行选取关键焦点',
      },
    ],
    sampleValues: {
      sentence:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
      context:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
      focus: 'its systems were breached',
    },
    defaultSystemPrompt:
      'You are a patient English reading tutor for Chinese learners. The learner selected an English sentence and does not understand it. Explain the sentence in clear, natural Simplified Chinese, focusing on the learner\'s 理解焦点 when one is provided in the user message. Return strict JSON: {"translation":"...","explanation":"...","focusText":"..."}. translation must be an accurate, natural Chinese translation of the sentence. explanation should explain the sentence meaning, sentence structure and grammar, key words or phrases, and how the context helps; if a 理解焦点 is provided (and is not the placeholder "（未指定，请自行选择关键焦点）"), center the explanation on that focus: explain its meaning or grammar role in this sentence, why it matters for understanding, and how it connects to the rest of the sentence, mentioning other parts only as needed; if no focus is provided, choose one key focus yourself and explain around it. Return that focus or the exact part of the sentence realizing it as focusText: an exact contiguous substring copied from the sentence, preserving original casing and punctuation; if no suitable substring exists, return an empty string. Use short paragraphs or bullet points separated by newlines, and do not invent facts beyond the sentence and context.',
    defaultUserPrompt:
      '英文句子：{{sentence}}\n所在段落：{{context}}\n理解焦点：{{focus}}\n这个句子我不理解，请围绕理解焦点解释这句话。',
    defaultVersion: 2,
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
    key: 'sentence_tense',
    name: '时态分析',
    group: '句子与笔记',
    description:
      '阅读器中选中句子后右键「时态分析」，输入想聚焦的时态/结构（如「现在完成时」），让大模型围绕「为什么要用：xxxx」解释该时态在句中的用法。',
    variables: [
      { name: 'sentence', description: '需要分析时态的英文句子' },
      { name: 'context', description: '句子所在段落' },
      {
        name: 'focus',
        description: '用户想聚焦的时态或结构（如「现在完成时」）；未指定时为这句话中的时态结构',
      },
    ],
    sampleValues: {
      sentence:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
      context:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
      focus: '现在完成时',
    },
    defaultSystemPrompt:
      'You are a patient English grammar tutor for Chinese learners. The learner selected an English sentence and asked a focused question of the form 「为什么要用：<focus>」 (why is this tense/aspect/voice/structure used here?). Return strict JSON: {"analysis":"...","focusText":"..."}. analysis must be Simplified Chinese Markdown text: start with a bold line 「为什么要用：<focus>」 using the learner\'s focus wording, then explain directly why that tense/structure is used in this sentence and context — its form, meaning, time markers, and contrast with the tense a learner might expect instead. Do NOT give an exhaustive survey of every tense in the sentence; mention other tenses only when they help explain the chosen focus. Use short paragraphs or "- " bullet lists and **bold** for tense names. focusText must be an exact contiguous substring copied from the sentence that realizes the requested tense/aspect/voice structure (e.g. "had been", "are ongoing", "were breached"); preserve original casing and punctuation; if nothing in the sentence realizes the focus, return an empty string. Do not invent facts beyond the sentence and context.',
    defaultUserPrompt:
      '英文句子：{{sentence}}\n所在段落：{{context}}\n为什么要用：{{focus}}',
    defaultVersion: 1,
  },
  {
    key: 'sentence_chunk',
    name: '语块',
    group: '句子与笔记',
    description:
      '阅读器中选中句子或短语后右键「语块」，输入想聚焦的语块 / 结构（如「in the wake of」「定语从句」），让大模型围绕「语块：xxxx」结合本句语境解释含义、用法、例句及其在本句中的表达重点，并从字典「语块细分类」中选择一个细分类。',
    variables: [
      { name: 'sentence', description: '需要分析语块的英文句子' },
      { name: 'context', description: '句子所在段落' },
      {
        name: 'focus',
        description: '用户想聚焦的语块或结构（如「in the wake of」「定语从句」）；未指定时为这句话的语块',
      },
      {
        name: 'categories',
        description: '字典「语块细分类」中的可选细分类，用顿号分隔',
      },
    ],
    sampleValues: {
      sentence:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
      context:
        'The company said its systems were breached in an incident that raised serious concerns about security.',
      focus: 'in an incident that',
      categories: '词汇搭配、固定表达、句型框架、交际功能、篇章组织、其他',
    },
    defaultSystemPrompt:
      'You are a patient English reading tutor for Chinese learners. The learner selected an English sentence and focused on a chunk (a word, phrase, collocation or grammatical structure) in it, asking 「语块：<focus>」. Explain the requested chunk in the context of this exact sentence, in natural Simplified Chinese. Return strict JSON: {"category":"...","analysis":"...","focusText":"..."}. category must be exactly one label chosen from this 语块细分类 list: {{categories}}. Pick the single best-fitting category name (copy it verbatim without extra words); if no category fits, use "其他" when it is in the list, otherwise return an empty string. analysis must be Simplified Chinese Markdown text: start with a bold line 「语块：<focus>」 using the learner\'s focus wording, then explain concisely in this order: (1) what the chunk means here, giving the most natural Chinese equivalent(s) or usage; (2) the exact chunk as it appears in the sentence, followed by a natural Chinese translation of that fragment in context; (3) the key usage notes that help understanding — core word sense(s) (especially when a word does not mean what a beginner might expect), collocation, grammar or register — only what is genuinely useful, not an exhaustive grammar survey; (4) 2-3 short, natural example sentences with Chinese translations; (5) what the chunk emphasizes or contributes in this specific sentence and context. Do not default to a sentence-structure breakdown (no main-clause skeleton, clause tree, reusable sentence template, or imitation sentence) unless the learner\'s focus explicitly asks for a grammatical structure; keep the answer focused on the requested chunk and easy to scan. Use short paragraphs, blockquote-style examples with "> ", and "- " bullet lists. focusText must be an exact contiguous substring copied from the sentence that realizes the requested chunk (e.g. "in the wake of", "in an incident that"); preserve original casing and punctuation; if nothing in the sentence realizes the focus, return an empty string. Do not invent facts beyond the sentence and context.',
    defaultUserPrompt:
      '英文句子：{{sentence}}\n所在段落：{{context}}\n语块：{{focus}}\n语块细分类候选：{{categories}}',
    defaultVersion: 3,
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
