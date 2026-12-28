import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '@/db/schema';
import { contents, users } from '@/db/schema';
import { explainSentence } from '@/modules/annotations/service';
import {
  PROMPT_DEFINITIONS,
  isPromptKey,
  renderPromptTemplate,
} from '@/modules/prompts/defaults';
import {
  listPrompts,
  resetPrompt,
  resolvePrompt,
  updatePrompt,
} from '@/modules/prompts/service';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentA = randomUUID();
const runId = randomUUID().slice(0, 8);
const originalApiKey = process.env.DEEPSEEK_API_KEY;

function llmResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('prompt template rendering', () => {
  it('registers every AI feature prompt and replaces known variables only', () => {
    const keys = PROMPT_DEFINITIONS.map((item) => item.key);
    expect(keys).toEqual([
      'word_lookup',
      'sentence_explain',
      'paragraph_translate',
      'sentence_translate',
      'sentence_segmentation',
      'knowledge_generate',
    ]);
    expect(isPromptKey('word_lookup')).toBe(true);
    expect(isPromptKey('unknown')).toBe(false);
    expect(
      renderPromptTemplate('Sentence: {{sentence}}\nContext: {{ context }}\nKeep {{unknown}}', {
        sentence: 'Hello.',
        context: 'Greeting paragraph.',
      }),
    ).toBe('Sentence: Hello.\nContext: Greeting paragraph.\nKeep {{unknown}}');
  });

  it('keeps every default prompt usable with its declared variables', () => {
    for (const definition of PROMPT_DEFINITIONS) {
      expect(definition.defaultSystemPrompt).toContain('JSON');
      const values = Object.fromEntries(
        definition.variables.map((variable) => [variable.name, 'test-value']),
      );
      const rendered = renderPromptTemplate(definition.defaultUserPrompt, values);
      expect(rendered).not.toContain('{{');
      expect(rendered.length).toBeGreaterThan(0);
    }
  });
});

describe('prompt management service (DB + RLS)', () => {
  beforeAll(async () => {
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `prompt-a-${runId}@example.test`, name: 'Prompt A' },
      { id: userB, email: `prompt-b-${runId}@example.test`, name: 'Prompt B' },
    ]);
    await ownerDb.insert(contents).values({
      id: contentA,
      userId: userA,
      title: 'Prompt test article',
      publishedDate: '2026-12-28',
      body: 'The company said its systems were breached in an incident that raised concerns.',
    });
  });

  afterAll(async () => {
    if (originalApiKey !== undefined) process.env.DEEPSEEK_API_KEY = originalApiKey;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('returns built-in defaults when a user has no custom row', async () => {
    const prompts = await listPrompts(userA);
    expect(prompts).toHaveLength(PROMPT_DEFINITIONS.length);
    const explain = prompts.find((item) => item.key === 'sentence_explain');
    expect(explain?.isCustom).toBe(false);
    expect(explain?.version).toBe(0);
    expect(explain?.systemPrompt).toBe(explain?.defaultSystemPrompt);
    expect(explain?.userPrompt).toBe(explain?.defaultUserPrompt);
  });

  it('saves, versions, isolates and resets a custom prompt per user', async () => {
    const first = await updatePrompt(userA, 'sentence_explain', {
      systemPrompt: 'Custom system prompt v1',
      userPrompt: 'Explain {{sentence}} in {{context}}',
    });
    expect(first.isCustom).toBe(true);
    expect(first.version).toBe(1);

    const resolvedA = await resolvePrompt(userA, 'sentence_explain');
    expect(resolvedA.version).toBe('custom-1');
    expect(resolvedA.systemPrompt).toBe('Custom system prompt v1');

    const resolvedB = await resolvePrompt(userB, 'sentence_explain');
    expect(resolvedB.version).toBe('default-1');
    expect(resolvedB.systemPrompt).toContain('patient English reading tutor');

    const second = await updatePrompt(userA, 'sentence_explain', {
      systemPrompt: 'Custom system prompt v2',
      userPrompt: 'Explain {{sentence}} v2',
    });
    expect(second.version).toBe(2);
    expect((await resolvePrompt(userA, 'sentence_explain')).version).toBe('custom-2');

    const promptsA = await listPrompts(userA);
    expect(promptsA.find((item) => item.key === 'sentence_explain')?.isCustom).toBe(true);
    expect(promptsA.filter((item) => item.isCustom)).toHaveLength(1);

    const reset = await resetPrompt(userA, 'sentence_explain');
    expect(reset.isCustom).toBe(false);
    expect(reset.version).toBe(0);
    expect(reset.systemPrompt).toBe(reset.defaultSystemPrompt);
    expect((await resolvePrompt(userA, 'sentence_explain')).version).toBe('default-1');
  });

  it('uses the saved custom prompt when the feature calls the LLM', async () => {
    await updatePrompt(userA, 'sentence_explain', {
      systemPrompt: 'CUSTOM SYSTEM for {{sentence}}',
      userPrompt: 'CUSTOM USER: {{sentence}} || {{context}}',
    });
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    let sentMessages: Array<{ role: string; content: string }> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentMessages = body.messages;
      return llmResponse({ translation: '译文', explanation: '解析' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await explainSentence(userA, {
      contentId: contentA,
      sentence: 'The company said its systems were breached.',
      context: 'The company said its systems were breached in an incident.',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.translation).toBe('译文');
    expect(sentMessages[0]?.content).toBe(
      'CUSTOM SYSTEM for The company said its systems were breached.',
    );
    expect(sentMessages[1]?.content).toBe(
      'CUSTOM USER: The company said its systems were breached. || The company said its systems were breached in an incident.',
    );
    await resetPrompt(userA, 'sentence_explain');
  });
});
