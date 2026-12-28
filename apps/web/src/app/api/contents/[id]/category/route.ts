import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { setContentCategory } from '@/modules/contents/service';

export const runtime = 'nodejs';

const schema = z
  .object({
    categoryId: z.string().uuid().nullable().optional(),
    categoryIds: z.array(z.string().uuid()).optional(),
  })
  .refine((value) => value.categoryId !== undefined || value.categoryIds !== undefined, {
    message: '没有可保存的分类',
  });
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    await setContentCategory(user.id, id, input.categoryIds ?? input.categoryId ?? null);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
