import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { users } from '@/db/schema';
import { ensureDefaultDictionaries } from '@/modules/dictionaries/init';
import { initializeDefaultTagTree } from '@/modules/tags/init';
import { hashPassword } from '@/shared/password';

export type SetupInput = { name: string; email: string; password: string };

/**
 * First-run bootstrap for an empty database (production starts blank). Creates
 * exactly one account. No demo materials are created: no articles, words,
 * sentences, knowledge, cards, reviews, phases or tags. Deployers may opt into
 * the built-in tag template explicitly with INITIALIZE_DEFAULT_TAGS=true
 * (system configuration, never demo content). The database advisory lock
 * prevents two concurrent setup requests.
 */
export async function setupFirstUser(input: SetupInput): Promise<{ id: string; name: string; email: string }> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name) throw new Error('请填写显示名');
  if (!email) throw new Error('请填写邮箱');
  if (input.password.length < 8) throw new Error('密码至少需要 8 位');
  const passwordHash = hashPassword(input.password);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('vocaevo_setup_first_user'))`);
    const existing = await tx.select({ id: users.id }).from(users).limit(1);
    if (existing.length) throw new Error('系统已初始化，请直接登录');
    const [user] = await tx
      .insert(users)
      .values({ name, email, passwordHash })
      .returning({ id: users.id, name: users.name, email: users.email });
    if (!user) throw new Error('创建账号失败');
    await tx.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
    await ensureDefaultDictionaries(tx, user.id);
    if (process.env.INITIALIZE_DEFAULT_TAGS === 'true') {
      await initializeDefaultTagTree(tx, user.id);
    }
    return user;
  });
}
