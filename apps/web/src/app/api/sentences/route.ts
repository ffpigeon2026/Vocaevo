import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { addSentence } from '@/modules/annotations/service';

const schema = z.object({
  contentId: z.string().uuid(),
  text: z.string().trim().min(1).max(500),
  context: z.string().max(800).optional(),
  translation: z.string().max(5000).nullable().optional(),
  explanation: z.string().max(10000).nullable().optional(),
  focus: z.string().max(500).optional(),
  focusText: z.string().max(500).nullable().optional(),
  category: z.string().max(60).nullable().optional(),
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
