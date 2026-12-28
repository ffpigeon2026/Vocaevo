import { and, eq } from 'drizzle-orm';
import { promptTemplates } from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import {
  PROMPT_DEFINITIONS,
  getPromptDefinition,
  type PromptDefinition,
  type PromptKey,
  type PromptVariable,
} from './defaults';

export type PromptTemplateDto = {
  key: PromptKey;
  name: string;
  group: string;
  description: string;
  variables: PromptVariable[];
  systemPrompt: string;
  userPrompt: string;
  defaultSystemPrompt: string;
  defaultUserPrompt: string;
  isCustom: boolean;
  /** 0 = built-in default; 1+ = saved custom revision. */
  version: number;
  updatedAt: string | null;
};

export type ResolvedPrompt = {
  key: PromptKey;
  systemPrompt: string;
  userPrompt: string;
  /** Cache identity; changes whenever the saved prompt revision changes. */
  version: string;
};

type PromptRow = typeof promptTemplates.$inferSelect;

function toDto(definition: PromptDefinition, row: PromptRow | null | undefined): PromptTemplateDto {
  return {
    key: definition.key,
    name: definition.name,
    group: definition.group,
    description: definition.description,
    variables: definition.variables.map((variable) => ({ ...variable })),
    systemPrompt: row?.systemPrompt ?? definition.defaultSystemPrompt,
    userPrompt: row?.userPrompt ?? definition.defaultUserPrompt,
    defaultSystemPrompt: definition.defaultSystemPrompt,
    defaultUserPrompt: definition.defaultUserPrompt,
    isCustom: Boolean(row),
    version: row?.version ?? 0,
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

export async function listPrompts(userId: string): Promise<PromptTemplateDto[]> {
  const rows = await withUserTx(userId, (tx) =>
    tx.select().from(promptTemplates).where(eq(promptTemplates.userId, userId)),
  );
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return PROMPT_DEFINITIONS.map((definition) => toDto(definition, byKey.get(definition.key)));
}

export async function getPromptItem(userId: string, key: PromptKey): Promise<PromptTemplateDto> {
  const definition = getPromptDefinition(key);
  const [row] = await withUserTx(userId, (tx) =>
    tx
      .select()
      .from(promptTemplates)
      .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key)))
      .limit(1),
  );
  return toDto(definition, row);
}

export async function updatePrompt(
  userId: string,
  key: PromptKey,
  input: { systemPrompt: string; userPrompt: string },
): Promise<PromptTemplateDto> {
  const definition = getPromptDefinition(key);
  const systemPrompt = input.systemPrompt.trim();
  const userPrompt = input.userPrompt.trim();
  if (!systemPrompt) throw new Error('系统提示词不能为空');
  if (!userPrompt) throw new Error('用户提示词不能为空');
  if (systemPrompt.length > 8000) throw new Error('系统提示词太长，最多 8000 个字符');
  if (userPrompt.length > 8000) throw new Error('用户提示词太长，最多 8000 个字符');

  return withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(promptTemplates)
      .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key)))
      .limit(1);
    if (
      existing &&
      existing.systemPrompt === systemPrompt &&
      existing.userPrompt === userPrompt
    ) {
      return toDto(definition, existing);
    }
    const nextVersion = (existing?.version ?? 0) + 1;
    const [row] = await tx
      .insert(promptTemplates)
      .values({
        userId,
        key,
        systemPrompt,
        userPrompt,
        version: nextVersion,
      })
      .onConflictDoUpdate({
        target: [promptTemplates.userId, promptTemplates.key],
        set: {
          systemPrompt,
          userPrompt,
          version: nextVersion,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!row) throw new Error('保存提示词失败');
    return toDto(definition, row);
  });
}

export async function resetPrompt(userId: string, key: PromptKey): Promise<PromptTemplateDto> {
  const definition = getPromptDefinition(key);
  await withUserTx(userId, async (tx) => {
    await tx
      .delete(promptTemplates)
      .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key)));
  });
  return toDto(definition, null);
}

/**
 * Resolves the prompt template used by the current user for a given AI function.
 * A missing row means the built-in default from code is active.
 */
export async function resolvePrompt(userId: string, key: PromptKey): Promise<ResolvedPrompt> {
  const definition = getPromptDefinition(key);
  const [row] = await withUserTx(userId, (tx) =>
    tx
      .select({
        systemPrompt: promptTemplates.systemPrompt,
        userPrompt: promptTemplates.userPrompt,
        version: promptTemplates.version,
      })
      .from(promptTemplates)
      .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key)))
      .limit(1),
  );
  if (row) {
    return {
      key,
      systemPrompt: row.systemPrompt,
      userPrompt: row.userPrompt,
      version: `custom-${row.version}`,
    };
  }
  return {
    key,
    systemPrompt: definition.defaultSystemPrompt,
    userPrompt: definition.defaultUserPrompt,
    version: `default-${definition.defaultVersion}`,
  };
}
