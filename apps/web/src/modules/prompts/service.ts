import { createHash } from 'node:crypto';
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

export type PromptVersionDto = {
  id: string;
  version: number;
  systemPrompt: string;
  userPrompt: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PromptEffectiveDto = {
  source: 'default' | 'custom';
  versionId: string | null;
  version: number;
  systemPrompt: string;
  userPrompt: string;
};

export type PromptTemplateDto = {
  key: PromptKey;
  name: string;
  group: string;
  description: string;
  variables: PromptVariable[];
  sampleValues: Record<string, string>;
  defaultSystemPrompt: string;
  defaultUserPrompt: string;
  versions: PromptVersionDto[];
  activeVersionId: string | null;
  activeVersion: number;
  effective: PromptEffectiveDto;
};

export type ResolvedPrompt = {
  key: PromptKey;
  systemPrompt: string;
  userPrompt: string;
  /** Cache identity; changes whenever the selected prompt revision changes. */
  version: string;
  promptVersionId: string | null;
  promptVersion: number;
  source: 'default' | 'custom';
};

type PromptRow = typeof promptTemplates.$inferSelect;

function promptContentVersion(row: PromptRow): string {
  const hash = createHash('sha256')
    .update(row.systemPrompt)
    .update('\0')
    .update(row.userPrompt)
    .digest('hex')
    .slice(0, 12);
  return `custom-${row.id}-${hash}`;
}

function toVersionDto(row: PromptRow): PromptVersionDto {
  return {
    id: row.id,
    version: row.version,
    systemPrompt: row.systemPrompt,
    userPrompt: row.userPrompt,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildPromptDto(
  definition: PromptDefinition,
  rows: PromptRow[],
): PromptTemplateDto {
  const versions = rows.map(toVersionDto).sort((a, b) => a.version - b.version);
  const active = versions.find((version) => version.enabled) ?? null;
  return {
    key: definition.key,
    name: definition.name,
    group: definition.group,
    description: definition.description,
    variables: definition.variables.map((variable) => ({ ...variable })),
    sampleValues: { ...definition.sampleValues },
    defaultSystemPrompt: definition.defaultSystemPrompt,
    defaultUserPrompt: definition.defaultUserPrompt,
    versions,
    activeVersionId: active?.id ?? null,
    activeVersion: active?.version ?? 0,
    effective: active
      ? {
          source: 'custom',
          versionId: active.id,
          version: active.version,
          systemPrompt: active.systemPrompt,
          userPrompt: active.userPrompt,
        }
      : {
          source: 'default',
          versionId: null,
          version: 0,
          systemPrompt: definition.defaultSystemPrompt,
          userPrompt: definition.defaultUserPrompt,
        },
  };
}

function cleanPromptText(raw: string, label: string): string {
  const clean = raw.trim();
  if (!clean) throw new Error(`${label}不能为空`);
  if (clean.length > 8000) throw new Error(`${label}太长，最多 8000 个字符`);
  return clean;
}

export async function listPrompts(userId: string): Promise<PromptTemplateDto[]> {
  const rows = await withUserTx(userId, (tx) =>
    tx.select().from(promptTemplates).where(eq(promptTemplates.userId, userId)),
  );
  const byKey = new Map<string, PromptRow[]>();
  for (const row of rows) {
    const list = byKey.get(row.key) ?? [];
    list.push(row);
    byKey.set(row.key, list);
  }
  return PROMPT_DEFINITIONS.map((definition) =>
    buildPromptDto(definition, byKey.get(definition.key) ?? []),
  );
}

export async function getPromptItem(userId: string, key: PromptKey): Promise<PromptTemplateDto> {
  const definition = getPromptDefinition(key);
  const rows = await withUserTx(userId, (tx) =>
    tx
      .select()
      .from(promptTemplates)
      .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key))),
  );
  return buildPromptDto(definition, rows);
}

export async function createPromptVersion(
  userId: string,
  key: PromptKey,
  input: { systemPrompt: string; userPrompt: string; enabled?: boolean },
): Promise<PromptTemplateDto> {
  getPromptDefinition(key);
  const systemPrompt = cleanPromptText(input.systemPrompt, '系统提示词');
  const userPrompt = cleanPromptText(input.userPrompt, '用户提示词');
  await withUserTx(userId, async (tx) => {
    const rows = await tx
      .select({ version: promptTemplates.version })
      .from(promptTemplates)
      .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key)));
    const nextVersion =
      rows.reduce((max, row) => Math.max(max, row.version), 0) + 1;
    if (input.enabled) {
      await tx
        .update(promptTemplates)
        .set({ enabled: false, updatedAt: new Date() })
        .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key)));
    }
    await tx.insert(promptTemplates).values({
      userId,
      key,
      version: nextVersion,
      systemPrompt,
      userPrompt,
      enabled: Boolean(input.enabled),
    });
  });
  return getPromptItem(userId, key);
}

export async function updatePromptVersion(
  userId: string,
  key: PromptKey,
  versionId: string,
  input: { systemPrompt?: string; userPrompt?: string; enabled?: boolean },
): Promise<PromptTemplateDto> {
  getPromptDefinition(key);
  const systemPrompt =
    input.systemPrompt === undefined
      ? undefined
      : cleanPromptText(input.systemPrompt, '系统提示词');
  const userPrompt =
    input.userPrompt === undefined
      ? undefined
      : cleanPromptText(input.userPrompt, '用户提示词');
  if (
    systemPrompt === undefined &&
    userPrompt === undefined &&
    input.enabled === undefined
  ) {
    throw new Error('没有可保存的修改');
  }
  await withUserTx(userId, async (tx) => {
    const [existing] = await tx
      .select({ id: promptTemplates.id })
      .from(promptTemplates)
      .where(
        and(
          eq(promptTemplates.userId, userId),
          eq(promptTemplates.key, key),
          eq(promptTemplates.id, versionId),
        ),
      )
      .limit(1);
    if (!existing) throw new Error('提示词版本不存在');
    if (input.enabled === true) {
      await tx
        .update(promptTemplates)
        .set({ enabled: false, updatedAt: new Date() })
        .where(and(eq(promptTemplates.userId, userId), eq(promptTemplates.key, key)));
    }
    await tx
      .update(promptTemplates)
      .set({
        ...(systemPrompt !== undefined ? { systemPrompt } : {}),
        ...(userPrompt !== undefined ? { userPrompt } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(promptTemplates.userId, userId),
          eq(promptTemplates.key, key),
          eq(promptTemplates.id, versionId),
        ),
      );
  });
  return getPromptItem(userId, key);
}

export async function deletePromptVersion(
  userId: string,
  key: PromptKey,
  versionId: string,
): Promise<PromptTemplateDto> {
  getPromptDefinition(key);
  await withUserTx(userId, async (tx) => {
    const [deleted] = await tx
      .delete(promptTemplates)
      .where(
        and(
          eq(promptTemplates.userId, userId),
          eq(promptTemplates.key, key),
          eq(promptTemplates.id, versionId),
        ),
      )
      .returning({ id: promptTemplates.id });
    if (!deleted) throw new Error('提示词版本不存在');
  });
  return getPromptItem(userId, key);
}

/** Disable every custom version for this task so the built-in default is used. */
export async function activateDefaultPrompt(
  userId: string,
  key: PromptKey,
): Promise<PromptTemplateDto> {
  getPromptDefinition(key);
  await withUserTx(userId, async (tx) => {
    await tx
      .update(promptTemplates)
      .set({ enabled: false, updatedAt: new Date() })
      .where(
        and(
          eq(promptTemplates.userId, userId),
          eq(promptTemplates.key, key),
          eq(promptTemplates.enabled, true),
        ),
      );
  });
  return getPromptItem(userId, key);
}

/**
 * Resolves the prompt template used for a call. Without promptVersionId the
 * single enabled version is used (falling back to the built-in default when no
 * custom version is enabled). With promptVersionId any saved version owned by
 * the user can be used for testing without enabling it.
 */
export async function resolvePrompt(
  userId: string,
  key: PromptKey,
  promptVersionId?: string,
): Promise<ResolvedPrompt> {
  const definition = getPromptDefinition(key);
  const defaultPrompt = (): ResolvedPrompt => ({
    key,
    systemPrompt: definition.defaultSystemPrompt,
    userPrompt: definition.defaultUserPrompt,
    version: `default-${definition.defaultVersion}`,
    promptVersionId: null,
    promptVersion: 0,
    source: 'default',
  });
  if (promptVersionId === 'default') return defaultPrompt();
  if (promptVersionId) {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select()
        .from(promptTemplates)
        .where(
          and(
            eq(promptTemplates.userId, userId),
            eq(promptTemplates.key, key),
            eq(promptTemplates.id, promptVersionId),
          ),
        )
        .limit(1),
    );
    if (!row) throw new Error('提示词版本不存在');
    return {
      key,
      systemPrompt: row.systemPrompt,
      userPrompt: row.userPrompt,
      version: promptContentVersion(row),
      promptVersionId: row.id,
      promptVersion: row.version,
      source: 'custom',
    };
  }
  const [row] = await withUserTx(userId, (tx) =>
    tx
      .select()
      .from(promptTemplates)
      .where(
        and(
          eq(promptTemplates.userId, userId),
          eq(promptTemplates.key, key),
          eq(promptTemplates.enabled, true),
        ),
      )
      .limit(1),
  );
  if (row) {
    return {
      key,
      systemPrompt: row.systemPrompt,
      userPrompt: row.userPrompt,
      version: promptContentVersion(row),
      promptVersionId: row.id,
      promptVersion: row.version,
      source: 'custom',
    };
  }
  return defaultPrompt();
}
