/**
 * Validates a focus highlight snippet against the sentence it belongs to.
 * Returns the exact substring from the sentence (preserving original casing
 * and punctuation) when the snippet occurs in it (ignoring case/whitespace
 * differences), otherwise null.
 */
export function normalizeFocusText(
  raw: string | null | undefined,
  sentence: string,
): string | null {
  const value = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return null;
  const normalizedSentence = sentence.replace(/\s+/g, ' ').trim();
  if (!normalizedSentence) return null;
  const index = normalizedSentence.toLowerCase().indexOf(value.toLowerCase());
  if (index < 0) return null;
  return normalizedSentence.slice(index, index + value.length);
}
