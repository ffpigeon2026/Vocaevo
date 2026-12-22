export type MaterialType =
  | 'content'
  | 'word'
  | 'sentence'
  | 'knowledge'
  | 'chunk'
  | 'cohesion'
  | 'segmentation';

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
