import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '@/db/schema';
import { contents, users } from '@/db/schema';
import { explainSentence } from '@/modules/annotations/service';
import { testPromptTemplate } from '@/modules/llm/gateway';
import {
  PROMPT_DEFINITIONS,
  isPromptKey,
  renderPromptTemplate,
} from '@/modules/prompts/defaults';
import {
  activateDefaultPrompt,
  createPromptVersion,
  deletePromptVersion,
  listPrompts,
  resolvePrompt,
  updatePromptVersion,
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
      'sentence_tense',
      'sentence_pattern',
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

describe('prompt version management service (DB + RLS)', () => {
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
    // Restore the original environment value explicitly.
    if (originalApiKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalApiKey;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('returns built-in defaults when a user has no saved versions', async () => {
    const prompts = await listPrompts(userA);
    expect(prompts).toHaveLength(PROMPT_DEFINITIONS.length);
    const explain = prompts.find((item) => item.key === 'sentence_explain');
    expect(explain?.versions).toEqual([]);
    expect(explain?.activeVersionId).toBeNull();
    expect(explain?.activeVersion).toBe(0);
    expect(explain?.effective.source).toBe('default');
    expect(explain?.effective.systemPrompt).toBe(explain?.defaultSystemPrompt);
    expect(explain?.effective.userPrompt).toBe(explain?.defaultUserPrompt);
  });

  it('keeps multiple versions with only one enabled and isolates them per user', async () => {
    const p1 = await createPromptVersion(userA, 'sentence_explain', {
      systemPrompt: 'Custom system prompt v1',
      userPrompt: 'Explain {{sentence}} in {{context}} v1',
    });
    expect(p1.versions).toHaveLength(1);
    const v1 = p1.versions[0]!;
    expect(v1.version).toBe(1);
    expect(v1.enabled).toBe(false);
    expect(p1.activeVersionId).toBeNull();
    expect(p1.effective.source).toBe('default');
    expect((await resolvePrompt(userA, 'sentence_explain')).version).toBe('default-1');

    let updated = await updatePromptVersion(userA, 'sentence_explain', v1.id, {
      enabled: true,
    });
    expect(updated.activeVersionId).toBe(v1.id);
    expect(updated.versions.filter((item) => item.enabled)).toHaveLength(1);
    expect(updated.effective.systemPrompt).toBe('Custom system prompt v1');
    expect((await resolvePrompt(userA, 'sentence_explain')).source).toBe('custom');
    expect((await resolvePrompt(userB, 'sentence_explain')).source).toBe('default');

    const p2 = await createPromptVersion(userA, 'sentence_explain', {
      systemPrompt: 'Custom system prompt v2',
      userPrompt: 'Explain {{sentence}} in {{context}} v2',
    });
    const v2 = p2.versions.find((item) => item.version === 2)!;
    expect(v2.enabled).toBe(false);
    expect(p2.activeVersionId).toBe(v1.id);

    updated = await updatePromptVersion(userA, 'sentence_explain', v2.id, {
      systemPrompt: 'Custom system prompt v2.1',
      enabled: true,
    });
    expect(updated.versions.filter((item) => item.enabled)).toHaveLength(1);
    expect(updated.activeVersionId).toBe(v2.id);
    expect(updated.versions.find((item) => item.id === v1.id)?.enabled).toBe(false);

    const active = await resolvePrompt(userA, 'sentence_explain');
    expect(active.systemPrompt).toBe('Custom system prompt v2.1');
    expect(active.promptVersionId).toBe(v2.id);

    // Testing an inactive version explicitly uses that version without enabling it.
    const testV1 = await resolvePrompt(userA, 'sentence_explain', v1.id);
    expect(testV1.systemPrompt).toBe('Custom system prompt v1');
    expect(testV1.promptVersionId).toBe(v1.id);
    const testDefault = await resolvePrompt(userA, 'sentence_explain', 'default');
    expect(testDefault.source).toBe('default');

    const promptsB = await listPrompts(userB);
    expect(promptsB.find((item) => item.key === 'sentence_explain')?.versions).toEqual([]);

    const promptsA = await listPrompts(userA);
    expect(promptsA.find((item) => item.key === 'sentence_explain')?.versions).toHaveLength(2);

    const afterDelete = await deletePromptVersion(userA, 'sentence_explain', v1.id);
    expect(afterDelete.versions).toHaveLength(1);
    expect(afterDelete.activeVersionId).toBe(v2.id);

    const afterDefault = await activateDefaultPrompt(userA, 'sentence_explain');
    expect(afterDefault.activeVersionId).toBeNull();
    expect(afterDefault.effective.source).toBe('default');
    expect(afterDefault.versions).toHaveLength(1);

    const afterDeleteLast = await deletePromptVersion(userA, 'sentence_explain', v2.id);
    expect(afterDeleteLast.versions).toEqual([]);
  });

  it('uses the enabled version and can test an unsaved prompt draft', async () => {
    const created = await createPromptVersion(userA, 'sentence_explain', {
      systemPrompt: 'ACTIVE SYSTEM for {{sentence}}',
      userPrompt: 'ACTIVE USER: {{sentence}} || {{context}}',
      enabled: true,
    });
    const activeVersion = created.versions.find((item) => item.version === 1)!;

    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const calls: Array<Array<{ role: string; content: string }>> = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      calls.push(body.messages);
      return llmResponse({ translation: '译文', explanation: '解析' });
    });
    vi.stubGlobal('fetch', fetchMock);

    await explainSentence(userA, {
      contentId: contentA,
      sentence: 'The company said its systems were breached.',
      context: 'The company said its systems were breached in an incident.',
    });
    expect(calls[0]?.[0]?.content).toBe(
      'ACTIVE SYSTEM for The company said its systems were breached.',
    );

    const testResult = await testPromptTemplate(
      'sentence_explain',
      {
        systemPrompt: 'CANDIDATE SYSTEM for {{sentence}}',
        userPrompt: 'CANDIDATE USER: {{sentence}} || {{context}}',
      },
      {
        sentence: 'The company said its systems were breached.',
        context: 'The company said its systems were breached in an incident.',
      },
    );
    expect(testResult.ok).toBe(true);
    expect(calls[1]?.[0]?.content).toBe(
      'CANDIDATE SYSTEM for The company said its systems were breached.',
    );
    expect(calls[1]?.[1]?.content).toBe(
      'CANDIDATE USER: The company said its systems were breached. || The company said its systems were breached in an incident.',
    );
    const afterTest = await listPrompts(userA);
    expect(
      afterTest.find((item) => item.key === 'sentence_explain')?.versions,
    ).toHaveLength(1);

    await deletePromptVersion(userA, 'sentence_explain', activeVersion.id);
  });
});
