import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import { getCurrentUser } from './auth';
import type { AuthUser } from './types';

export async function apiUser(): Promise<AuthUser | null> {
  return getCurrentUser();
}

export function unauthorized(): NextResponse {
  return NextResponse.json({ error: '请先登录' }, { status: 401 });
}

export function apiError(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: '输入内容格式不正确', details: error.flatten().fieldErrors },
      { status: 400 },
    );
  }
  const message = error instanceof Error ? error.message : '服务器内部错误';
  if (message.includes('不存在')) {
    return NextResponse.json({ error: message }, { status: 404 });
  }
  console.error('[api]', error);
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new Error('请求内容不是有效的 JSON');
  }
  return schema.parse(json);
}
