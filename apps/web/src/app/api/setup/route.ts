import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, parseBody } from '@/shared/api';
import { countUsers, createSession, SESSION_COOKIE } from '@/shared/auth';
import { getAppEnv } from '@/shared/env';
import { setupFirstUser } from '@/modules/accounts/service';

export const runtime = 'nodejs';

const schema = z.object({
  name: z.string().trim().min(1).max(50),
  email: z.string().trim().email(),
  password: z.string().min(8).max(200),
});

export async function GET() {
  try {
    return NextResponse.json({ needsSetup: (await countUsers()) === 0, appEnv: getAppEnv() });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const input = await parseBody(request, schema);
    const user = await setupFirstUser(input);
    const session = await createSession(user.id);
    const response = NextResponse.json({ ok: true, user }, { status: 201 });
    response.cookies.set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      expires: session.expiresAt,
    });
    return response;
  } catch (error) {
    if (error instanceof Error && error.message.includes('已初始化')) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return apiError(error);
  }
}
