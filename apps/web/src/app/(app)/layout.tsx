import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { requireUser } from '@/shared/auth';
import { getAppEnv } from '@/shared/env';

export const instant = false;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return <AppShell user={user} demo={getAppEnv() === 'demo'}>{children}</AppShell>;
}
