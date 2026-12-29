export type MaterialType =
  | 'content'
  | 'word'
  | 'sentence'
  | 'knowledge'
  | 'cohesion'
  | 'segmentation'
  | 'tense'
  | 'pattern';

export type TagSource = 'ai' | 'user';

export type LexiconStatus = 'learning' | 'mastered' | 'ignored' | 'new';

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  timezone: string;
  birthMonth: string | null;
};

export type ApiError = { error: string };

/**
 * 正文中抓取到的插图及其位置。
 * afterParagraph 表示图片之前已有的正文段落数量（0 = 首段之前，等于总段数 = 文末）。
 */
export type ContentImage = {
  src: string;
  alt: string | null;
  caption: string | null;
  afterParagraph: number;
  /** 图片已本地化到对象存储时的 key；为空表示直接使用 src 原始地址 */
  storageKey?: string | null;
  contentType?: string | null;
};
