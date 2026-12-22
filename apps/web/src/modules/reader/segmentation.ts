import { escapeRegex } from './highlight';
import {
  locateSegmentationBoundaries,
  normalizeSegmentationParts,
  normalizeSegmentationText,
} from '@/modules/segmentation/text';

export type SegmentationHighlightInput = {
  id: string;
  text: string;
  parts: string[];
};

export type SegmentationMatchRange = {
  id: string;
  start: number;
  end: number;
  parts: string[];
  /** Offsets inside the paragraph where "/" markers should be inserted. */
  boundaries: number[];
};

function buildSegmentationRegex(text: string): RegExp | null {
  const normalized = normalizeSegmentationText(text);
  if (!normalized) return null;
  const escaped = escapeRegex(normalized).replace(/\s+/g, '\\s+');
  const start = /^[A-Za-z0-9]/.test(normalized) ? '(?<![A-Za-z0-9])' : '';
  const end = /[A-Za-z0-9]$/.test(normalized) ? '(?![A-Za-z0-9])' : '';
  return new RegExp(`${start}${escaped}${end}`, 'gi');
}

/**
 * Returns every occurrence of a saved segmentation selection in one paragraph.
 * Matching is whitespace-flexible and case-insensitive, like saved chunks.
 */
export function findSegmentationMatchRanges(
  text: string,
  segmentations: readonly SegmentationHighlightInput[],
): SegmentationMatchRange[] {
  if (!text || !segmentations.length) return [];
  const ranges: SegmentationMatchRange[] = [];
  for (const segmentation of segmentations) {
    const regex = buildSegmentationRegex(segmentation.text);
    if (!regex) continue;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (!match[0]) {
        regex.lastIndex += 1;
        continue;
      }
      const parts = normalizeSegmentationParts(segmentation.parts);
      ranges.push({
        id: segmentation.id,
        start: match.index,
        end: match.index + match[0].length,
        parts,
        boundaries: locateSegmentationBoundaries(match[0], parts),
      });
    }
  }
  return ranges.sort(
    (a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id),
  );
}
