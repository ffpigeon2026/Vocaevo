import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { updateContentProgress } from '@/modules/contents/service';

export const runtime = 'nodejs';

const schema = z.object({ progress: z.number().int().min(0).max(100) });
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    await updateContentProgress(user.id, id, input.progress);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
