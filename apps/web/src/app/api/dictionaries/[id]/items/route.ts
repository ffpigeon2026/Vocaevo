import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { createDictionaryItem } from '@/modules/dictionaries/service';

const createSchema = z.object({
  name: z.string().trim().min(1).max(24),
  description: z.string().max(300).optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, createSchema);
    await createDictionaryItem(user.id, id, input);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
