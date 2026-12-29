/**
 * A sentence belongs to the notebook's 句子理解 category only when it has
 * sentence-understanding explanation content. Sentences that exist solely as
 * the parent of a cohesion / segmentation / tense / pattern note (and may only
 * have an auto-filled translation) are not listed under 句子理解.
 */
export function hasSentenceUnderstanding(sentence: {
  explanation?: string | null;
}): boolean {
  return Boolean(sentence.explanation?.trim());
}
