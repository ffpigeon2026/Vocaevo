import { createHash, randomBytes } from 'node:crypto';
import { io } from 'next/cache';
import { cookies } from 'next/headers';
import { and, count, eq, gt } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { db } from '@/db/client';
import { sessions, users } from '@/db/schema';
import type { AuthUser } from './types';
import { hashPassword, verifyPassword } from './password';

export { hashPassword, verifyPassword };

export const SESSION_COOKIE = 'vocaevo_session';
const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS ?? '30');

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({
    userId,
    tokenHash: hashSessionToken(token),
    expiresAt,
  });
  return { token, expiresAt };
}

export async function findUserByEmail(email: string) {
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
  return user ?? null;
}

export async function countUsers(): Promise<number> {
  const [row] = await db.select({ value: count() }).from(users);
  return Number(row?.value ?? 0);
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // 开启 Partial Prefetching 后 cookies() 可能在运行时预渲染阶段就解析完成，
  // 而下面的查询要读取当前时间（会话是否过期）。用 io() 明确这部分必须等到
  // 真实请求时才执行，避免预渲染阶段报 unstable value（new Date()）错误。
  await io();
  const tokenHash = hashSessionToken(token);
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      timezone: users.timezone,
      birthMonth: users.birthMonth,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return rows[0] ?? null;
}

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}

export async function destroyCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)));
  }
}
