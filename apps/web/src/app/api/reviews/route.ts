import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { rateCard } from '@/modules/srs/service';

export const runtime = 'nodejs';

const schema = z.object({
  cardId: z.string().uuid(),
  rating: z.number().int().min(1).max(4),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    const result = await rateCard(user.id, input.cardId, input.rating);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return apiError(error);
  }
}
