import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { createDictionary, listDictionaries } from '@/modules/dictionaries/service';

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().max(300).optional(),
});

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    return NextResponse.json({ dictionaries: await listDictionaries(user.id) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, createSchema);
    await createDictionary(user.id, input);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
