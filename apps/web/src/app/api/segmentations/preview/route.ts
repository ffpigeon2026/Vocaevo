import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { previewSentenceSegmentation } from '@/modules/annotations/service';

const schema = z.object({
  contentId: z.string().uuid(),
  text: z.string().trim().min(1).max(500),
  context: z.string().max(20000).optional(),
  promptVersionId: z.union([z.literal('default'), z.string().uuid()]).optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await previewSentenceSegmentation(user.id, input);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
