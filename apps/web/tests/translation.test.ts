import { afterEach, describe, expect, it, vi } from 'vitest';
import { splitParagraphs } from '@/modules/contents/paragraphs';
import { lookupWordDetailed, translateParagraphs } from '@/modules/llm/gateway';

function llmResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(payload) } }],
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('article paragraph translation', () => {
  it('splits normalized bodies into reader paragraphs', () => {
    expect(splitParagraphs(' First paragraph. \n\n Second paragraph. \n\n\n Third. ')).toEqual([
      'First paragraph.',
      'Second paragraph.',
      'Third.',
    ]);
  });

  it('translates paragraphs in order and batches long articles', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const paragraphs = Array.from({ length: 7 }, (_, index) => `Paragraph ${index + 1} ` + 'word '.repeat(20).trim());
    const batches: string[][] = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      const payload = JSON.parse(body.messages[1]!.content) as { paragraphs: string[] };
      batches.push(payload.paragraphs);
      return llmResponse({
        translations: payload.paragraphs.map((paragraph) => `译文：${paragraph.slice(0, 12)}`),
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await translateParagraphs(paragraphs);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(batches.map((batch) => batch.length)).toEqual([6, 1]);
    expect(result).toHaveLength(7);
    result.forEach((translation, index) => {
      expect(translation).toBe(`译文：${paragraphs[index]!.slice(0, 12).trim()}`);
    });
  });

  it('falls back to local known translations without an API key', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', '');
    const result = await translateParagraphs([
      'The biggest barrier is rarely grammar.',
      'An unknown paragraph with no local translation.',
    ]);
    expect(result).toEqual(['最大的障碍很少是语法。', null]);
  });

  it('stops calling the LLM when a batch response is unusable', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () => llmResponse({ translations: ['only one translation'] }));
    vi.stubGlobal('fetch', fetchMock);

    const paragraphs = Array.from({ length: 8 }, (_, index) => `Uncached paragraph number ${index + 1}.`);
    const result = await translateParagraphs(paragraphs);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual(new Array(8).fill(null));
  });
});

describe('word lookup response normalization', () => {
  it('accepts arrays for collocations, examples and level instead of failing schema validation', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () =>
      llmResponse({
        word: 'oversight',
        phonetic: '/ˈəʊvəsaɪt/',
        pos: 'n.',
        definition: '监督；监管；疏忽',
        level: ['CET6', '雅思'],
        sense: ['监管职责', '无意中的疏忽'],
        example: ['The committee has oversight of the budget.', 'The error was an oversight.'],
        collocations: ['oversight of', 'regulatory oversight', 'human oversight'],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const { lookup, failure } = await lookupWordDetailed('oversight', 'human oversight');

    expect(failure).toBeNull();
    expect(lookup.source).toBe('ai');
    expect(lookup.definition).toBe('监督；监管；疏忽');
    expect(lookup.level).toBe('CET6 · 雅思');
    expect(lookup.sense).toBe('监管职责 无意中的疏忽');
    expect(lookup.example).toBe('The committee has oversight of the budget.\nThe error was an oversight.');
    expect(lookup.collocations).toBe('oversight of · regulatory oversight · human oversight');
  });
});
