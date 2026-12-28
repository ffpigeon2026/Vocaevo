import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { createContent, listContents } from '@/modules/contents/service';

export const runtime = 'nodejs';

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  source: z.string().trim().max(100).optional(),
  sourceUrl: z.string().trim().url().nullable().optional(),
  body: z.string().trim().min(20).max(200_000),
  publishedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cefr: z.string().max(10).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  categoryIds: z.array(z.string().uuid()).optional(),
  sourceTagId: z.string().uuid().nullable().optional(),
  sourceTagIds: z.array(z.string().uuid()).optional(),
});

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    return NextResponse.json({ contents: await listContents(user.id) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, createSchema);
    const id = await createContent(user.id, input);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
