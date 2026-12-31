import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeSentenceChunkDetailed } from '@/modules/llm/gateway';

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

describe('sentence chunk analysis via LLM', () => {
  it('sends the selected sentence, context and focus and returns Markdown analysis', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({
        category: '固定表达',
        analysis: '**语块：定语从句**\n- 主干：The company said...\n- 模板：S + V + that-clause',
        focusText: 'its systems were breached',
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentenceChunkDetailed(
      '  The company   said its systems were breached in an incident. ',
      'The company said its systems were breached in an incident.',
      '定语从句',
      undefined,
      ['词汇搭配', '固定表达', '其他'],
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.failure).toBeNull();
    expect(result.chunk).toEqual({
      category: '固定表达',
      analysis: '**语块：定语从句**\n- 主干：The company said...\n- 模板：S + V + that-clause',
      focusText: 'its systems were breached',
    });
    expect(sentMessages[0]?.content).toContain('语块');
    expect(sentMessages[0]?.content).toContain('Markdown');
    expect(sentMessages[0]?.content).toContain('词汇搭配、固定表达、其他');
    expect(sentMessages[1]?.content).toContain('The company said its systems were breached in an incident.');
    expect(sentMessages[1]?.content).toContain('语块：定语从句');
    expect(sentMessages[1]?.content).toContain('语块细分类候选：词汇搭配、固定表达、其他');
  });

  it('falls back to a generic chunk question when no focus is given', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({ analysis: '**语块：这句话的语块**' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentenceChunkDetailed('The company said its systems were breached.');

    expect(result.failure).toBeNull();
    expect(sentMessages[1]?.content).toContain('语块：这句话的语块');
  });

  it('reports unavailable AI without inventing a local analysis', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', '');

    const result = await analyzeSentenceChunkDetailed(
      'The company said its systems were breached.',
      '',
    );

    expect(result.chunk).toBeNull();
    expect(result.failure?.code).toBe('missing_api_key');
  });

  it('reports unusable model JSON as a failure', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () => llmResponse({ analysis: '' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentenceChunkDetailed(
      'The company said its systems were breached.',
      '',
    );

    expect(result.chunk).toBeNull();
    expect(result.failure?.code).toBe('schema_mismatch');
  });
});
