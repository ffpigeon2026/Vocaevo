import { afterEach, describe, expect, it, vi } from 'vitest';
import { explainSentenceDetailed } from '@/modules/llm/gateway';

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

describe('sentence understanding via LLM', () => {
  it('sends the selected sentence and paragraph context to the model', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({
        category: '固定表达',
        translation: '公司说其系统在一次引发安全担忧的事件中遭到入侵。',
        explanation: '主干是 The company said...；that 引导的宾语从句说明系统被入侵。',
        focusText: 'its systems were breached',
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await explainSentenceDetailed(
      '  The company   said its systems were breached. ',
      'The company said its systems were breached in an incident.',
      'its systems were breached',
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.failure).toBeNull();
    expect(result.explanation).toEqual({
      category: '固定表达',
      translation: '公司说其系统在一次引发安全担忧的事件中遭到入侵。',
      explanation: '主干是 The company said...；that 引导的宾语从句说明系统被入侵。',
      focusText: 'its systems were breached',
    });
    expect(sentMessages[0]?.content).toContain('strict JSON');
    expect(sentMessages[0]?.content).toContain('focusText');
    expect(sentMessages[1]?.content).toContain('理解焦点：its systems were breached');
    expect(sentMessages[1]?.content).toContain('The company said its systems were breached.');
    expect(sentMessages[1]?.content).toContain(
      '所在段落：The company said its systems were breached in an incident.',
    );
    expect(sentMessages[1]?.content).toContain('这个句子我不理解');
  });

  it('reports unavailable AI without inventing a local explanation', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', '');

    const result = await explainSentenceDetailed('The company said its systems were breached.', '');

    expect(result.explanation).toBeNull();
    expect(result.failure?.code).toBe('missing_api_key');
  });

  it('reports unusable model JSON as a failure', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () => llmResponse({ translation: '', explanation: '' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await explainSentenceDetailed('The company said its systems were breached.', '');

    expect(result.explanation).toBeNull();
    expect(result.failure?.code).toBe('schema_mismatch');
  });
});
