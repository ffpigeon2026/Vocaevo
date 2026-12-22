export type SentenceRange = {
  start: number;
  end: number;
  text: string;
};

/**
 * Finds the sentence in a paragraph that contains [startOffset, endOffset).
 * Sentence ends are punctuation followed by optional closing quotes/brackets
 * and whitespace (or the paragraph end). The returned range is trimmed.
 */
export function findContainingSentence(
  paragraph: string,
  startOffset: number,
  endOffset: number,
): SentenceRange {
  const text = paragraph ?? '';
  if (!text.trim()) return { start: 0, end: 0, text: '' };
  const start = Math.max(0, Math.min(startOffset, text.length));
  const end = Math.max(start, Math.min(endOffset, text.length));
  const boundaries: number[] = [0];
  const terminator = /[.!?]+[”’"')\]}】]*(?=\s|$)/g;
  let match: RegExpExecArray | null;
  while ((match = terminator.exec(text)) !== null) {
    let boundary = match.index + match[0].length;
    while (boundary < text.length && /\s/.test(text[boundary]!)) boundary += 1;
    if (boundary > 0 && boundary <= text.length) boundaries.push(boundary);
  }
  boundaries.push(text.length);
  const unique = Array.from(new Set(boundaries)).sort((a, b) => a - b);

  let sentenceStart = 0;
  for (const boundary of unique) {
    if (boundary <= start) sentenceStart = boundary;
    else break;
  }
  let sentenceEnd = text.length;
  for (const boundary of unique) {
    if (boundary >= end) {
      sentenceEnd = boundary;
      break;
    }
  }
  while (sentenceStart < sentenceEnd && /\s/.test(text[sentenceStart]!)) sentenceStart += 1;
  while (sentenceEnd > sentenceStart && /\s/.test(text[sentenceEnd - 1]!)) sentenceEnd -= 1;
  return {
    start: sentenceStart,
    end: sentenceEnd,
    text: text.slice(sentenceStart, sentenceEnd),
  };
}

/**
 * Derives the containing sentence on the server when the client did not send
 * one explicitly (older API callers or direct service use).
 */
export function deriveSentenceFromContext(context: string | null | undefined, childText: string): string {
  const rawContext = context ?? '';
  const query = childText.replace(/\s+/g, ' ').trim();
  if (rawContext.trim()) {
    const normalizedContext = rawContext.replace(/\s+/g, ' ');
    const index = normalizedContext.toLowerCase().indexOf(query.toLowerCase());
    if (index !== -1) {
      return findContainingSentence(
        normalizedContext,
        index,
        index + query.length,
      ).text;
    }
    return normalizedContext.trim();
  }
  return query;
}
