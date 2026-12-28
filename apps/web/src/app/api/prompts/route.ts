import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { listPrompts } from '@/modules/prompts/service';

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const prompts = await listPrompts(user.id);
    return NextResponse.json({ prompts });
  } catch (error) {
    return apiError(error);
  }
}
