import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { getDueQueue } from '@/modules/srs/service';

export const runtime = 'nodejs';

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    return NextResponse.json({ queue: await getDueQueue(user.id) });
  } catch (error) {
    return apiError(error);
  }
}
