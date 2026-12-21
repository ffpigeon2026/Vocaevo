import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { addSentence } from '@/modules/annotations/service';

export const runtime = 'nodejs';

const schema = z.object({
  contentId: z.string().uuid(),
  text: z.string().trim().min(1).max(500),
  context: z.string().max(800).optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await addSentence(user.id, input);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
