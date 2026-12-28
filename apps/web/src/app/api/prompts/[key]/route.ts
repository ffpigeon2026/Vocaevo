import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { isPromptKey } from '@/modules/prompts/defaults';
import { resetPrompt, updatePrompt } from '@/modules/prompts/service';

const schema = z.object({
  systemPrompt: z.string().trim().min(1).max(8000),
  userPrompt: z.string().trim().min(1).max(8000),
});

type RouteContext = { params: Promise<{ key: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  const { key } = await context.params;
  if (!isPromptKey(key)) {
    return NextResponse.json({ error: '提示词不存在' }, { status: 404 });
  }
  try {
    const input = await parseBody(request, schema);
    const prompt = await updatePrompt(user.id, key, input);
    return NextResponse.json(prompt);
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  const { key } = await context.params;
  if (!isPromptKey(key)) {
    return NextResponse.json({ error: '提示词不存在' }, { status: 404 });
  }
  try {
    const prompt = await resetPrompt(user.id, key);
    return NextResponse.json(prompt);
  } catch (error) {
    return apiError(error);
  }
}
