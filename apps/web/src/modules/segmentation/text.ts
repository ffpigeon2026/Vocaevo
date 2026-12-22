/**
 * Pure helpers shared by the LLM gateway, persistence service and reader UI
 * for 断句 (sentence segmentation).
 */

export function normalizeSegmentationText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function normalizeSegmentationParts(parts: readonly string[]): string[] {
  return parts.map((part) => normalizeSegmentationText(part)).filter(Boolean);
}

function compactSegmentation(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase();
}

/**
 * A valid analysis keeps every word and punctuation mark of the original
 * sentence in order; only whitespace between parts may differ.
 */
export function isValidSegmentation(
  text: string,
  parts: readonly string[],
): boolean {
  const clean = normalizeSegmentationText(text);
  const normalizedParts = normalizeSegmentationParts(parts);
  if (!clean || !normalizedParts.length) return false;
  return normalizedParts.map(compactSegmentation).join('') === compactSegmentation(clean);
}

export function formatSegmentation(parts: readonly string[]): string {
  return normalizeSegmentationParts(parts).join(' / ');
}

/**
 * Deterministic local fallback used when no LLM key is configured or the
 * model returns an unusable result. It splits after internal punctuation and
 * before common conjunctions / relative words, avoiding tiny fragments.
 */
export function splitSegmentationLocally(raw: string): string[] {
  const text = normalizeSegmentationText(raw);
  if (!text) return [];

  const candidates = new Set<number>();
  const punctuation = /[,;:—–]+(?=\s|$)/g;
  let match: RegExpExecArray | null;
  while ((match = punctuation.exec(text)) !== null) {
    const boundary = match.index + match[0].length;
    if (boundary > 0 && boundary < text.length) candidates.add(boundary);
  }

  const wordBoundary =
    /\s+(?=(?:and|but|or|so|yet|because|although|though|while|when|whenever|if|unless|since|which|who|whom|whose|where|that)\b)/gi;
  while ((match = wordBoundary.exec(text)) !== null) {
    const boundary = match.index;
    if (boundary > 0 && boundary < text.length) candidates.add(boundary);
  }

  const wordCount = (value: string) =>
    value.split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word)).length;

  const boundaries: number[] = [];
  let lastBoundary = 0;
  for (const boundary of Array.from(candidates).sort((a, b) => a - b)) {
    if (boundary - lastBoundary < 8) continue;
    const before = wordCount(text.slice(lastBoundary, boundary));
    const after = wordCount(text.slice(boundary));
    if (before < 2 || after < 2) continue;
    boundaries.push(boundary);
    lastBoundary = boundary;
  }

  const totalWords = wordCount(text);
  if (!boundaries.length && totalWords >= 4) {
    const prepositions =
      /\b(?:in|on|at|for|to|with|about|from|by|of|into|over|under|between|through|after|before|during|without|against|among|across)\b/gi;
    let best: number | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    const midpoint = text.length / 2;
    while ((match = prepositions.exec(text)) !== null) {
      const boundary = match.index;
      if (
        boundary > 0 &&
        wordCount(text.slice(0, boundary)) >= 2 &&
        wordCount(text.slice(boundary)) >= 2
      ) {
        const distance = Math.abs(boundary - midpoint);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = boundary;
        }
      }
    }
    if (best !== null) {
      boundaries.push(best);
    } else {
      // Last resort: split close to the middle at a whitespace boundary.
      let midpointBoundary: number | null = null;
      let midpointDistance = Number.POSITIVE_INFINITY;
      for (let index = 0; index < text.length; index++) {
        if (text[index] !== ' ') continue;
        if (wordCount(text.slice(0, index)) < 2 || wordCount(text.slice(index)) < 2) continue;
        const distance = Math.abs(index - midpoint);
        if (distance < midpointDistance) {
          midpointDistance = distance;
          midpointBoundary = index;
        }
      }
      if (midpointBoundary !== null) boundaries.push(midpointBoundary);
    }
  }

  if (!boundaries.length) return [text];
  boundaries.sort((a, b) => a - b);
  const pieces: string[] = [];
  let start = 0;
  for (const boundary of boundaries) {
    const piece = text.slice(start, boundary).trim();
    if (piece) pieces.push(piece);
    start = boundary;
  }
  const tail = text.slice(start).trim();
  if (tail) pieces.push(tail);
  return pieces.length ? pieces : [text];
}

/**
 * Maps normalized part boundaries back onto the original matched text so the
 * reader can place "/" markers between the right characters without altering
 * the paragraph itself.
 */
export function locateSegmentationBoundaries(
  original: string,
  parts: readonly string[],
): number[] {
  const normalizedParts = normalizeSegmentationParts(parts);
  if (normalizedParts.length < 2 || !isValidSegmentation(original, normalizedParts)) {
    return [];
  }
  const nonWhitespaceIndices: number[] = [];
  for (let index = 0; index < original.length; index++) {
    if (!/\s/.test(original[index]!)) nonWhitespaceIndices.push(index);
  }
  const boundaries: number[] = [];
  let consumed = 0;
  for (let index = 0; index < normalizedParts.length - 1; index++) {
    consumed += normalizedParts[index]!.replace(/\s+/g, '').length;
    if (consumed <= 0 || consumed >= nonWhitespaceIndices.length) return [];
    boundaries.push(nonWhitespaceIndices[consumed - 1]! + 1);
  }
  return boundaries;
}
