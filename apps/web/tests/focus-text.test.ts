import { describe, expect, it } from 'vitest';
import { normalizeFocusText } from '@/shared/focus-text';

describe('focus highlight text normalization', () => {
  it('returns the exact substring from the sentence, preserving original casing and punctuation', () => {
    const sentence = 'Police ruled out foul play and investigations are ongoing.';
    expect(normalizeFocusText('are ongoing', sentence)).toBe('are ongoing');
    expect(normalizeFocusText('  ARE   ONGOING ', sentence)).toBe('are ongoing');
    expect(normalizeFocusText('Police ruled out', sentence)).toBe('Police ruled out');
  });

  it('returns null for empty, missing or non-matching snippets', () => {
    const sentence = 'The company said its systems were breached.';
    expect(normalizeFocusText('', sentence)).toBeNull();
    expect(normalizeFocusText(null, sentence)).toBeNull();
    expect(normalizeFocusText('现在完成时', sentence)).toBeNull();
    expect(normalizeFocusText('has been doing', sentence)).toBeNull();
  });
});
