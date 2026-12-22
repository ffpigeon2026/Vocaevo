import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { deleteCohesion, updateCohesion } from '@/modules/annotations/service';

export const runtime = 'nodejs';

const updateSchema = z
  .object({
    text: z.string().trim().min(1).max(500).optional(),
    description: z.string().trim().min(1).max(5000).optional(),
    example: z.string().max(5000).optional(),
  })
  .refine(
    (value) =>
      value.text !== undefined || value.description !== undefined || value.example !== undefined,
    {
    message: '没有可保存的修改',
    },
  );

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, updateSchema);
    const result = await updateCohesion(user.id, id, input);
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
    const result = await deleteCohesion(user.id, id);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
