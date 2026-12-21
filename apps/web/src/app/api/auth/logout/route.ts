import { NextResponse } from 'next/server';
import { destroyCurrentSession, SESSION_COOKIE } from '@/shared/auth';

export const runtime = 'nodejs';

export async function POST() {
  try {
    await destroyCurrentSession();
  } catch (error) {
    console.error('[auth/logout]', error);
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  return response;
}
