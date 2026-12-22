import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { importContentFromUrl } from '@/modules/contents/service';

export const runtime = 'nodejs';

const schema = z.object({
  url: z.string().trim().url(),
  categoryId: z.string().uuid().nullable().optional(),
  sourceTagId: z.string().uuid().nullable().optional(),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const id = await importContentFromUrl(user.id, input.url, input.categoryId, input.sourceTagId);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
