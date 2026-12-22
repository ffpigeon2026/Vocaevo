export type SavedWord = { lemma: string };

export type WordMatcher = {
  regex: RegExp;
  lemmas: Map<string, string>;
};

export type WordMatchPart = {
  text: string;
  /** Saved lemma that matched this part; null for ordinary text. */
  lemma: string | null;
};

export type WordMatchRange = {
  start: number;
  end: number;
  lemma: string;
};

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeHighlightText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Builds a case-insensitive whole-word / whole-phrase matcher for saved words.
 * Longer phrases come first so "artificial intelligence" wins over "artificial".
 */
export function buildWordMatcher(words: SavedWord[]): WordMatcher | null {
  const lemmas = new Map<string, string>();
  for (const word of words) {
    const lemma = normalizeHighlightText(word.lemma);
    if (!lemma) continue;
    const key = lemma.toLowerCase();
    if (!lemmas.has(key)) lemmas.set(key, lemma);
  }
  if (!lemmas.size) return null;

  const patterns = Array.from(lemmas.values())
    .sort((a, b) => b.length - a.length)
    .map((lemma) => {
      const escaped = escapeRegex(lemma).replace(/\s+/g, '\\s+');
      const start = /^[A-Za-z0-9]/.test(lemma) ? '(?<![A-Za-z0-9])' : '';
      const end = /[A-Za-z0-9]$/.test(lemma) ? '(?![A-Za-z0-9])' : '';
      return `${start}${escaped}${end}`;
    });
  return { regex: new RegExp(`(${patterns.join('|')})`, 'gi'), lemmas };
}

export function splitByWordMatches(text: string, matcher: WordMatcher | null): WordMatchPart[] {
  if (!text) return [];
  if (!matcher) return [{ text, lemma: null }];
  return text
    .split(matcher.regex)
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      lemma: matcher.lemmas.get(normalizeHighlightText(part).toLowerCase()) ?? null,
    }));
}

/**
 * Returns all saved-word match ranges in `text`. Used by the reader to compose
 * word, sentence and annotation highlights on the same paragraph text.
 */
export function findWordMatchRanges(text: string, matcher: WordMatcher | null): WordMatchRange[] {
  if (!text || !matcher) return [];
  const regex = new RegExp(matcher.regex.source, matcher.regex.flags);
  const ranges: WordMatchRange[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (!match[0]) {
      regex.lastIndex += 1;
      continue;
    }
    const lemma = matcher.lemmas.get(normalizeHighlightText(match[0]).toLowerCase());
    if (lemma) {
      ranges.push({ start: match.index, end: match.index + match[0].length, lemma });
    }
  }
  return ranges;
}
