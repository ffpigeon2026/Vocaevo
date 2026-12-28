import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { addWord } from '@/modules/annotations/service';

export const runtime = 'nodejs';

const schema = z.object({
  contentId: z.string().uuid(),
  word: z.string().trim().min(1).max(100),
  context: z.string().max(20000).optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await addWord(user.id, input);
    return NextResponse.json(result, { status: result.existed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
