import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { refreshWord } from '@/modules/annotations/service';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const word = await refreshWord(user.id, id);
    return NextResponse.json(word);
  } catch (error) {
    return apiError(error);
  }
}
