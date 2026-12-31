import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import {
  deleteUnderstanding,
  getNotebookUnderstanding,
  updateUnderstanding,
} from '@/modules/annotations/service';

const updateSchema = z
  .object({
    translation: z.string().max(5000).nullable().optional(),
    explanation: z.string().max(10000).nullable().optional(),
    focus: z.string().max(500).optional(),
    focusText: z.string().max(2000).nullable().optional(),
    category: z.string().max(60).nullable().optional(),
  })
  .refine(
    (value) =>
      value.translation !== undefined ||
      value.explanation !== undefined ||
      value.focus !== undefined ||
      value.focusText !== undefined ||
      value.category !== undefined,
    { message: '没有可保存的修改' },
  );

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const result = await getNotebookUnderstanding(user.id, id);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, updateSchema);
    const result = await updateUnderstanding(user.id, id, input);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const result = await deleteUnderstanding(user.id, id);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return apiError(error);
  }
}
