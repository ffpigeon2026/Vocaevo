import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { saveKnowledge } from '@/modules/annotations/service';

export const runtime = 'nodejs';

const schema = z.object({
  contentId: z.string().uuid().nullable().optional(),
  quote: z.string().max(500).optional(),
  source: z.string().max(200).optional(),
  aiOptions: z.array(z.string()).max(5),
  aiBlocks: z.array(z.object({ type: z.string().min(1), text: z.string().min(1) })).max(5),
  supplement: z.string().max(2000).optional(),
  tagIds: z.array(z.string().uuid()).optional(),
  tagSource: z.enum(['ai', 'user']).optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await saveKnowledge(user.id, input);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
