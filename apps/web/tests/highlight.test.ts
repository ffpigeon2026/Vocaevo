import { describe, expect, it } from 'vitest';
import { buildWordMatcher, splitByWordMatches } from '@/modules/reader/highlight';

function highlighted(text: string, lemmas: string[]): string[] {
  const matcher = buildWordMatcher(lemmas.map((lemma) => ({ lemma })));
  return splitByWordMatches(text, matcher)
    .filter((part) => part.lemma !== null)
    .map((part) => part.text);
}

describe('reader saved-word highlighting', () => {
  it('matches saved words case-insensitively and only as whole words', () => {
    const parts = highlighted('Fluency grows when fluent learners use art, not artificial tricks.', [
      'fluency',
      'art',
    ]);
    expect(parts).toEqual(['Fluency', 'art']);
  });

  it('matches saved phrases across whitespace and prefers longer phrases', () => {
    const text = 'Learners often hit   a plateau before artificial intelligence helps.';
    expect(highlighted(text, ['plateau', 'hit a plateau', 'artificial', 'artificial intelligence'])).toEqual([
      'hit   a plateau',
      'artificial intelligence',
    ]);
  });

  it('handles punctuation, apostrophes and regex characters literally', () => {
    const text = "The model’s output isn't C++ code; it's fine.";
    expect(highlighted(text, ['model’s', "isn't", 'C++'])).toEqual(['model’s', "isn't", 'C++']);
  });

  it('returns plain text when there are no saved words', () => {
    expect(splitByWordMatches('Plain text.', null)).toEqual([{ text: 'Plain text.', lemma: null }]);
  });
});
