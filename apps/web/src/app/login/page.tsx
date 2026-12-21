import { redirect } from 'next/navigation';
import { countUsers, getCurrentUser } from '@/shared/auth';
import { getAppEnv } from '@/shared/env';
import { LoginForm } from './LoginForm';
import { SetupForm } from './SetupForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect('/home');
  const appEnv = getAppEnv();
  const users = await countUsers();
  if (users === 0) return <SetupForm appEnv={appEnv} />;
  return <LoginForm appEnv={appEnv} />;
}
