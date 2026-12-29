import { describe, expect, it } from 'vitest';
import { buildWordMatcher, findWordMatchRanges, splitByWordMatches } from '@/modules/reader/highlight';
import { findPhraseMatchRanges, resolvePhraseContextRange } from '@/modules/reader/phrases';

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

  it('finds overlapping saved word entries independently', () => {
    const text = 'Learners hit a plateau before mastering artificial intelligence.';
    const matcher = buildWordMatcher([
      { lemma: 'hit a plateau' },
      { lemma: 'plateau' },
      { lemma: 'artificial intelligence' },
      { lemma: 'artificial' },
    ]);
    const ranges = findWordMatchRanges(text, matcher);
    expect(
      ranges.map((range) => ({
        text: text.slice(range.start, range.end),
        lemma: range.lemma,
      })),
    ).toEqual([
      { text: 'hit a plateau', lemma: 'hit a plateau' },
      { text: 'plateau', lemma: 'plateau' },
      { text: 'artificial intelligence', lemma: 'artificial intelligence' },
      { text: 'artificial', lemma: 'artificial' },
    ]);
  });
});

describe('reader phrase highlighting', () => {
  const paragraph =
    'The company said its systems were breached in an incident that raised serious concerns about security.';

  it('matches a phrase whose pattern ends with an ellipsis', () => {
    const result = findPhraseMatchRanges(paragraph, [
      { id: 'c1', text: 'in an incident that...' },
    ]);
    expect(result).toHaveLength(1);
    expect(paragraph.slice(result[0]!.start, result[0]!.end)).toBe('in an incident that');
    expect(result[0]!.id).toBe('c1');
  });

  it('matches exact phrases, middle ellipses and flexible whitespace case-insensitively', () => {
    const exact = findPhraseMatchRanges('A serious point was raised.', [
      { id: 'exact', text: 'serious point' },
    ]);
    expect(exact).toHaveLength(1);
    expect(exact[0]).toMatchObject({ id: 'exact' });

    const text = 'Concerns were raised SUCH   a serious point THAT everyone listened.';
    const result = findPhraseMatchRanges(text, [
      { id: 'pattern', text: 'such ... that' },
    ]);
    expect(result.map((r) => text.slice(r.start, r.end))).toEqual(['SUCH   a serious point THAT']);
    expect(result.map((r) => r.id)).toEqual(['pattern']);
  });

  it('respects word boundaries and skips phrases that no longer occur', () => {
    const result = findPhraseMatchRanges('The artificial artist grows.', [
      { id: 'not-whole', text: 'art' },
      { id: 'missing', text: 'in an incident that...' },
      { id: 'dots-only', text: '...' },
    ]);
    expect(result).toEqual([]);
  });

  it('finds every occurrence and supports regex-like punctuation literally', () => {
    const text = 'It costs $5 (approx.) and it costs $5 (approx.) again.';
    const result = findPhraseMatchRanges(text, [{ id: 'price', text: '$5 (approx.)' }]);
    expect(result).toHaveLength(2);
    expect(result.map((r) => text.slice(r.start, r.end))).toEqual(['$5 (approx.)', '$5 (approx.)']);
  });

  it('resolves a saved context back to its paragraph range', () => {
    const paragraph = 'The company said its systems were breached\nin an incident that raised serious concerns.';
    expect(resolvePhraseContextRange(paragraph, ' The company said its systems were breached in an incident that raised serious concerns. ')).toEqual({
      start: 0,
      end: paragraph.length,
    });
    const partial = resolvePhraseContextRange(paragraph, 'its systems were breached in an incident');
    expect(partial).not.toBeNull();
    expect(paragraph.slice(partial!.start, partial!.end)).toBe(
      'its systems were breached\nin an incident',
    );
    expect(resolvePhraseContextRange(paragraph, 'missing context')).toBeNull();
    expect(resolvePhraseContextRange(paragraph, null)).toBeNull();
  });
});
