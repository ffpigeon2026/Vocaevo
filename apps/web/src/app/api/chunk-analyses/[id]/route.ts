import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { deleteChunkAnalysis, updateChunkAnalysis } from '@/modules/annotations/service';

const updateSchema = z
  .object({
    focus: z.string().max(500).optional(),
    focusText: z.string().max(2000).nullable().optional(),
    category: z.string().max(60).nullable().optional(),
    analysis: z.string().trim().min(1).max(10000).optional(),
  })
  .refine(
    (value) =>
      value.focus !== undefined ||
      value.focusText !== undefined ||
      value.category !== undefined ||
      value.analysis !== undefined,
    { message: '没有可保存的修改' },
  );

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, updateSchema);
    const result = await updateChunkAnalysis(user.id, id, input);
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
    const result = await deleteChunkAnalysis(user.id, id);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
