import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { isPromptKey } from '@/modules/prompts/defaults';
import { deletePromptVersion, updatePromptVersion } from '@/modules/prompts/service';

const updateSchema = z
  .object({
    systemPrompt: z.string().trim().min(1).max(8000).optional(),
    userPrompt: z.string().trim().min(1).max(8000).optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.systemPrompt !== undefined ||
      value.userPrompt !== undefined ||
      value.enabled !== undefined,
    { message: '没有可保存的修改' },
  );

type RouteContext = { params: Promise<{ key: string; versionId: string }> };

function isUuid(value: string): boolean {
  return z.string().uuid().safeParse(value).success;
}

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  const { key, versionId } = await context.params;
  if (!isPromptKey(key) || !isUuid(versionId)) {
    return NextResponse.json({ error: '提示词版本不存在' }, { status: 404 });
  }
  try {
    const input = await parseBody(request, updateSchema);
    const prompt = await updatePromptVersion(user.id, key, versionId, input);
    return NextResponse.json(prompt);
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  const { key, versionId } = await context.params;
  if (!isPromptKey(key) || !isUuid(versionId)) {
    return NextResponse.json({ error: '提示词版本不存在' }, { status: 404 });
  }
  try {
    const prompt = await deletePromptVersion(user.id, key, versionId);
    return NextResponse.json(prompt);
  } catch (error) {
    return apiError(error);
  }
}
