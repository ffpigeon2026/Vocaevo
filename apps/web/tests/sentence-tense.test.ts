import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeSentenceTenseDetailed } from '@/modules/llm/gateway';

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

describe('sentence tense analysis via LLM', () => {
  it('sends the selected sentence and paragraph context and returns Markdown analysis', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({
        translation: '公司说其系统在一次事件中遭到入侵。',
        analysis: '**一般过去时**：said 表示过去的陈述。\n- were breached 是被动语态。',
        focusText: 'were breached',
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentenceTenseDetailed(
      '  The company   said its systems were breached. ',
      'The company said its systems were breached in an incident.',
      '为什么用被动语态',
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.failure).toBeNull();
    expect(result.tense).toEqual({
      translation: '公司说其系统在一次事件中遭到入侵。',
      analysis: '**一般过去时**：said 表示过去的陈述。\n- were breached 是被动语态。',
      focusText: 'were breached',
    });
    expect(sentMessages[0]?.content).toContain('tense');
    expect(sentMessages[0]?.content).toContain('为什么要用');
    expect(sentMessages[0]?.content).toContain('Markdown');
    expect(sentMessages[1]?.content).toContain('The company said its systems were breached.');
    expect(sentMessages[1]?.content).toContain(
      '所在段落：The company said its systems were breached in an incident.',
    );
    expect(sentMessages[1]?.content).toContain('为什么要用：为什么用被动语态');
  });

  it('falls back to a generic focus question when no focus is given', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({ translation: '译文', analysis: '**为什么要用：这句话中的时态结构**' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentenceTenseDetailed('The company said its systems were breached.');

    expect(result.failure).toBeNull();
    expect(sentMessages[1]?.content).toContain('为什么要用：这句话中的时态结构');
  });

  it('reports unavailable AI without inventing a local analysis', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', '');

    const result = await analyzeSentenceTenseDetailed(
      'The company said its systems were breached.',
      '',
    );

    expect(result.tense).toBeNull();
    expect(result.failure?.code).toBe('missing_api_key');
  });

  it('reports unusable model JSON as a failure', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () => llmResponse({ translation: '', analysis: '' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeSentenceTenseDetailed(
      'The company said its systems were breached.',
      '',
    );

    expect(result.tense).toBeNull();
    expect(result.failure?.code).toBe('schema_mismatch');
  });
});
