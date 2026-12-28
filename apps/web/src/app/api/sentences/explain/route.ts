import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { explainSentence } from '@/modules/annotations/service';

const schema = z.object({
  contentId: z.string().uuid(),
  sentence: z.string().trim().min(1).max(2000),
  context: z.string().max(20000).optional(),
  promptVersionId: z.union([z.literal('default'), z.string().uuid()]).optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await explainSentence(user.id, input);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
