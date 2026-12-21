import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { createTag, listTags } from '@/modules/tags/service';

export const runtime = 'nodejs';

const createSchema = z.object({
  name: z.string().trim().min(1).max(24),
  parentId: z.string().uuid().nullable().optional(),
  rootKey: z.string().max(40).nullable().optional(),
});

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    return NextResponse.json({ tags: await listTags(user.id) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, createSchema);
    const tag = await createTag(user.id, input);
    return NextResponse.json({ tag }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
