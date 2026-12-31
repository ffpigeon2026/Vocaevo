export const UNDERSTANDING_CATEGORY_DICTIONARY_KEY = 'understanding_category';

export type DefaultDictionary = {
  key: string;
  name: string;
  description: string;
  items: Array<{ name: string; description: string }>;
};

export const DEFAULT_DICTIONARIES: DefaultDictionary[] = [
  {
    key: UNDERSTANDING_CATEGORY_DICTIONARY_KEY,
    name: '句子理解分类',
    description: 'AI 分析句子理解时自动归类的细分类字典。',
    items: [
      { name: '词汇搭配', description: '词与词的常见搭配，如动词 + 介词、形容词 + 名词等' },
      { name: '固定表达', description: '固定短语、习语或惯用表达' },
      { name: '句型框架', description: '可复用的句型或句式框架' },
      { name: '交际功能', description: '表达请求、建议、转折、强调等交际功能的内容' },
      { name: '篇章组织', description: '用于衔接、指代、举例、总结等篇章组织的内容' },
      { name: '其他', description: '暂不属于以上细分类的内容' },
    ],
  },
];

export function isBuiltinDictionaryKey(key: string): boolean {
  return DEFAULT_DICTIONARIES.some((item) => item.key === key);
}
