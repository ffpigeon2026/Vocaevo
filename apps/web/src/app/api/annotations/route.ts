import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { createContentAnnotation } from '@/modules/annotations/service';

export const runtime = 'nodejs';

const schema = z.object({
  contentId: z.string().uuid(),
  paragraphIndex: z.number().int().nonnegative(),
  startOffset: z.number().int().nonnegative(),
  endOffset: z.number().int().positive(),
  comment: z.string().max(5000),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await createContentAnnotation(user.id, input);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
