import { describe, expect, it } from 'vitest';
import { hasSentenceUnderstanding } from '@/shared/sentence-understanding';

describe('notebook sentence understanding filter', () => {
  it('keeps sentences with explanation content', () => {
    expect(hasSentenceUnderstanding({ explanation: '主干是...' })).toBe(true);
    expect(hasSentenceUnderstanding({ explanation: '  **解析**  ' })).toBe(true);
  });

  it('excludes sentences that only exist as parents of other sentence notes', () => {
    expect(hasSentenceUnderstanding({ explanation: null })).toBe(false);
    expect(hasSentenceUnderstanding({ explanation: '' })).toBe(false);
    expect(hasSentenceUnderstanding({ explanation: '   ' })).toBe(false);
    expect(hasSentenceUnderstanding({})).toBe(false);
  });
});
