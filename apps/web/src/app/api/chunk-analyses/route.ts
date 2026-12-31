import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { saveChunkAnalysis } from '@/modules/annotations/service';

const schema = z.object({
  contentId: z.string().uuid(),
  text: z.string().trim().min(1).max(2000),
  focus: z.string().max(500).optional(),
  focusText: z.string().max(2000).nullable().optional(),
  category: z.string().max(60).nullable().optional(),
  analysis: z.string().trim().min(1).max(10000),
  context: z.string().max(20000).optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await saveChunkAnalysis(user.id, input);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
