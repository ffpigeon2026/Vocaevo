import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { getAiBackfillStatus, runAiBackfillBatch } from '@/modules/llm/backfill';

export const runtime = 'nodejs';

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    return NextResponse.json(await getAiBackfillStatus(user.id));
  } catch (error) {
    return apiError(error);
  }
}

export async function POST() {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const result = await runAiBackfillBatch(user.id);
    if (!result) {
      return NextResponse.json({ busy: true, ...(await getAiBackfillStatus(user.id)) });
    }
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
