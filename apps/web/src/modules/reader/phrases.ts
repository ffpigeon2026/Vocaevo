import { escapeRegex } from './highlight';

export type PhraseHighlightInput = {
  id: string;
  text: string;
};

export type PhraseMatchRange = {
  id: string;
  start: number;
  end: number;
};

const ELLIPSIS_PATTERN = /(?:\.{2,}|…|⋯)+/g;

/**
 * Phrase notes are written as patterns such as "in an incident that..." where
 * the trailing dots stand for the rest of the clause. Split on ellipses, then
 * match the literal parts in order (with flexible whitespace) inside the
 * paragraph.
 */
function buildPhraseRegex(phraseText: string): RegExp | null {
  const parts = phraseText
    .replace(/\s+/g, ' ')
    .trim()
    .split(ELLIPSIS_PATTERN)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const patterns = parts.map((part) => {
    const escaped = escapeRegex(part).replace(/\s+/g, '\\s+');
    const start = /^[A-Za-z0-9]/.test(part) ? '(?<![A-Za-z0-9])' : '';
    const end = /[A-Za-z0-9]$/.test(part) ? '(?![A-Za-z0-9])' : '';
    return `${start}${escaped}${end}`;
  });
  return new RegExp(patterns.join('[\\s\\S]*?'), 'gi');
}

/**
 * Returns where saved phrases (e.g. discourse connectors) should be
 * highlighted in one paragraph. Phrases whose pattern no longer appears in
 * the text are simply skipped.
 */
export function findPhraseMatchRanges(
  text: string,
  phrases: PhraseHighlightInput[],
): PhraseMatchRange[] {
  if (!text || !phrases.length) return [];
  const ranges: PhraseMatchRange[] = [];
  for (const phrase of phrases) {
    const regex = buildPhraseRegex(phrase.text);
    if (!regex) continue;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (!match[0]) {
        regex.lastIndex += 1;
        continue;
      }
      ranges.push({ id: phrase.id, start: match.index, end: match.index + match[0].length });
    }
  }
  return ranges.sort((a, b) => a.start - b.start || b.end - a.end);
}

/**
 * Resolves the saved paragraph/sentence context back to a range in a paragraph.
 * Context is stored whitespace-collapsed, so compare on normalized whitespace;
 * when it is the whole paragraph, highlight the full original text.
 */
export function resolvePhraseContextRange(
  paragraph: string,
  context: string | null | undefined,
): { start: number; end: number } | null {
  if (!paragraph || !context) return null;
  const normalizedContext = context.replace(/\s+/g, ' ').trim();
  if (!normalizedContext) return null;
  if (paragraph.replace(/\s+/g, ' ').trim() === normalizedContext) {
    return { start: 0, end: paragraph.length };
  }
  const pattern = normalizedContext
    .split(' ')
    .map((part) => escapeRegex(part))
    .join('\\s+');
  const exact = new RegExp(pattern).exec(paragraph);
  if (exact) return { start: exact.index, end: exact.index + exact[0].length };
  const insensitive = new RegExp(pattern, 'i').exec(paragraph);
  if (!insensitive) return null;
  return { start: insensitive.index, end: insensitive.index + insensitive[0].length };
}
