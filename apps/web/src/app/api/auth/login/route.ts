import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSession, findUserByEmail, SESSION_COOKIE, verifyPassword } from '@/shared/auth';
import { parseBody } from '@/shared/api';

export const runtime = 'nodejs';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const input = await parseBody(request, schema);
    const user = await findUserByEmail(input.email);
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      return NextResponse.json({ error: '邮箱或密码不正确' }, { status: 401 });
    }
    const session = await createSession(user.id);
    const response = NextResponse.json({
      ok: true,
      user: { id: user.id, name: user.name, email: user.email },
    });
    response.cookies.set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      expires: session.expiresAt,
    });
    return response;
  } catch (error) {
    console.error('[auth/login]', error);
    return NextResponse.json({ error: '登录失败，请检查邮箱和密码' }, { status: 400 });
  }
}
