import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { deleteDictionary, updateDictionary } from '@/modules/dictionaries/service';

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    description: z.string().max(300).optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: '没有可保存的修改',
  });

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, updateSchema);
    await updateDictionary(user.id, id, input);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    await deleteDictionary(user.id, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
