import { findChunkMatchRanges, resolveChunkContextRange } from './chunks';

export type CohesionHighlightInput = {
  id: string;
  text: string;
  context?: string | null;
};

export type CohesionMatchRange = {
  id: string;
  start: number;
  end: number;
};

/**
 * Returns where saved 语篇衔接 (discourse connectors) should be highlighted in
 * one paragraph. Matching follows the same whole-word, whitespace-flexible
 * rules as chunks, but when a saved context is present the connector is only
 * highlighted inside that original paragraph/sentence context, so a common
 * word like "before" is not marked everywhere in the article.
 */
export function findCohesionMatchRanges(
  text: string,
  cohesions: readonly CohesionHighlightInput[],
): CohesionMatchRange[] {
  if (!text || !cohesions.length) return [];
  const ranges: CohesionMatchRange[] = [];
  for (const cohesion of cohesions) {
    const contextRange = cohesion.context
      ? resolveChunkContextRange(text, cohesion.context)
      : null;
    if (cohesion.context && !contextRange) continue;
    const matches = findChunkMatchRanges(text, [{ id: cohesion.id, text: cohesion.text }]);
    for (const match of matches) {
      if (
        contextRange &&
        (match.start < contextRange.start || match.end > contextRange.end)
      ) {
        continue;
      }
      ranges.push(match);
    }
  }
  return ranges.sort(
    (a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id),
  );
}

export function resolveCohesionContextRange(
  paragraph: string,
  context: string | null | undefined,
): { start: number; end: number } | null {
  return resolveChunkContextRange(paragraph, context);
}
