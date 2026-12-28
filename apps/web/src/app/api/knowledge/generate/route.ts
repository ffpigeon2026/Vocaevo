import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { generateKnowledgeDraft } from '@/modules/annotations/service';

const schema = z.object({
  options: z.array(z.string()).min(1).max(5),
  context: z.string().trim().min(1).max(800),
  promptVersionId: z.union([z.literal('default'), z.string().uuid()]).optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await generateKnowledgeDraft(
      user.id,
      input.options,
      input.context,
      input.promptVersionId,
    );
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
