import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeSentencePatternDetailed } from '@/modules/llm/gateway';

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

describe('sentence pattern analysis via LLM', () => {
  it('sends the selected sentence, context and focus and returns Markdown analysis', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({
        translation: '公司说其系统在一次事件中遭到入侵。',
        analysis: '**句式框架：定语从句**\n- 主干：The company said...\n- 模板：S + V + that-clause',
        focusText: 'its systems were breached',
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentencePatternDetailed(
      '  The company   said its systems were breached in an incident. ',
      'The company said its systems were breached in an incident.',
      '定语从句',
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.failure).toBeNull();
    expect(result.pattern).toEqual({
      translation: '公司说其系统在一次事件中遭到入侵。',
      analysis: '**句式框架：定语从句**\n- 主干：The company said...\n- 模板：S + V + that-clause',
      focusText: 'its systems were breached',
    });
    expect(sentMessages[0]?.content).toContain('句式框架');
    expect(sentMessages[0]?.content).toContain('Markdown');
    expect(sentMessages[1]?.content).toContain('The company said its systems were breached in an incident.');
    expect(sentMessages[1]?.content).toContain('句式框架：定语从句');
  });

  it('falls back to a generic framework question when no focus is given', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({ translation: '译文', analysis: '**句式框架：这句话的句式框架**' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentencePatternDetailed('The company said its systems were breached.');

    expect(result.failure).toBeNull();
    expect(sentMessages[1]?.content).toContain('句式框架：这句话的句式框架');
  });

  it('reports unavailable AI without inventing a local analysis', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', '');

    const result = await analyzeSentencePatternDetailed(
      'The company said its systems were breached.',
      '',
    );

    expect(result.pattern).toBeNull();
    expect(result.failure?.code).toBe('missing_api_key');
  });

  it('reports unusable model JSON as a failure', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () => llmResponse({ translation: '', analysis: '' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentencePatternDetailed(
      'The company said its systems were breached.',
      '',
    );

    expect(result.pattern).toBeNull();
    expect(result.failure?.code).toBe('schema_mismatch');
  });
});
