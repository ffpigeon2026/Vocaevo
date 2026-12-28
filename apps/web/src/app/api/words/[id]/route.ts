import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { updateWord } from '@/modules/annotations/service';

const schema = z.object({
  status: z.enum(['new', 'learning', 'mastered', 'ignored']).optional(),
  phonetic: z.string().max(200).nullable().optional(),
  pos: z.string().max(100).nullable().optional(),
  definition: z.string().max(2000).nullable().optional(),
  level: z.string().max(200).nullable().optional(),
  userDefinition: z.string().max(1000).optional(),
  note: z.string().max(1000).optional(),
});
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    await updateWord(user.id, id, input);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
