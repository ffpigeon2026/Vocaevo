export type AnnotationRange = {
  start: number;
  end: number;
};

export type AnnotationAnchorInput = {
  startOffset: number;
  endOffset: number;
  quote: string;
};

/**
 * Resolves where an annotation should be highlighted inside its paragraph.
 * Stored offsets are authoritative while the article body is unchanged; if the
 * paragraph was edited, fall back to the first exact occurrence of its quote.
 */
export function resolveAnnotationRange(
  paragraph: string,
  annotation: AnnotationAnchorInput,
): AnnotationRange | null {
  if (!paragraph) return null;
  const { startOffset, endOffset, quote } = annotation;
  if (
    Number.isInteger(startOffset) &&
    Number.isInteger(endOffset) &&
    startOffset >= 0 &&
    endOffset > startOffset &&
    endOffset <= paragraph.length
  ) {
    const raw = paragraph.slice(startOffset, endOffset);
    if (raw && (!quote || raw === quote || raw.replace(/\s+/g, ' ').trim() === quote.replace(/\s+/g, ' ').trim())) {
      return { start: startOffset, end: endOffset };
    }
  }
  if (!quote) return null;
  const found = paragraph.indexOf(quote);
  if (found === -1) return null;
  return { start: found, end: found + quote.length };
}
