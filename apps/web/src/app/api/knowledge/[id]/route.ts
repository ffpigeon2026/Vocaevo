import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { updateKnowledge } from '@/modules/annotations/service';

export const runtime = 'nodejs';

const schema = z.object({
  supplement: z.string().max(2000).optional(),
  quote: z.string().max(500).optional(),
});
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    await updateKnowledge(user.id, id, input);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
