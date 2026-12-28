import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { setContentDimension } from '@/modules/contents/service';

export const runtime = 'nodejs';

const schema = z
  .object({
    rootKey: z.string().min(1).max(40),
    tagId: z.string().uuid().nullable().optional(),
    tagIds: z.array(z.string().uuid()).optional(),
  })
  .refine((value) => value.tagId !== undefined || value.tagIds !== undefined, {
    message: '没有可保存的分类',
  });
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    await setContentDimension(user.id, id, input.rootKey, input.tagIds ?? input.tagId ?? null);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
