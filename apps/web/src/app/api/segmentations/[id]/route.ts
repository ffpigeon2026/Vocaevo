import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { deleteSegmentation } from '@/modules/annotations/service';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const result = await deleteSegmentation(user.id, id);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
