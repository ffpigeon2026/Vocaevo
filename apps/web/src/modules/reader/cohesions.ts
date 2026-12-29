import { findPhraseMatchRanges, resolvePhraseContextRange } from './phrases';

export type CohesionHighlightInput = {
  id: string;
  text: string;
  context?: string | null;
  sentenceId?: string;
};

export type CohesionMatchRange = {
  id: string;
  start: number;
  end: number;
};

/**
 * Returns where saved 语篇衔接 (discourse connectors) should be highlighted in
 * one paragraph. The connector is highlighted inside its owning sentence (when
 * sentence ranges are provided) and inside its saved context, so a common word
 * like "before" is not marked everywhere in the article.
 */
export function findCohesionMatchRanges(
  text: string,
  cohesions: readonly CohesionHighlightInput[],
  sentenceRanges?: ReadonlyMap<string, { start: number; end: number }>,
): CohesionMatchRange[] {
  if (!text || !cohesions.length) return [];
  const ranges: CohesionMatchRange[] = [];
  for (const cohesion of cohesions) {
    const contextRange = cohesion.context
      ? resolvePhraseContextRange(text, cohesion.context)
      : null;
    if (cohesion.context && !contextRange) continue;
    const ownerRange =
      cohesion.sentenceId && sentenceRanges
        ? sentenceRanges.get(cohesion.sentenceId) ?? null
        : null;
    let searchStart = 0;
    let searchEnd = text.length;
    if (ownerRange) {
      searchStart = Math.max(searchStart, ownerRange.start);
      searchEnd = Math.min(searchEnd, ownerRange.end);
    }
    if (contextRange) {
      searchStart = Math.max(searchStart, contextRange.start);
      searchEnd = Math.min(searchEnd, contextRange.end);
    }
    if (searchEnd <= searchStart) continue;
    const slice = text.slice(searchStart, searchEnd);
    const matches = findPhraseMatchRanges(slice, [{ id: cohesion.id, text: cohesion.text }]);
    for (const match of matches) {
      ranges.push({
        id: cohesion.id,
        start: searchStart + match.start,
        end: searchStart + match.end,
      });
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
  return resolvePhraseContextRange(paragraph, context);
}
