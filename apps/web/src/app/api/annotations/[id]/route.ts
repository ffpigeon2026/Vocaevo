import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { deleteContentAnnotation, updateContentAnnotation } from '@/modules/annotations/service';

export const runtime = 'nodejs';

const updateSchema = z.object({
  comment: z.string().max(5000),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, updateSchema);
    const result = await updateContentAnnotation(user.id, id, input);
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
    const result = await deleteContentAnnotation(user.id, id);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
