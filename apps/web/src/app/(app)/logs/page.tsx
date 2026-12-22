import { requireUser } from '@/shared/auth';
import { listRuntimeLogs } from '@/modules/logs/service';
import { LogsClient } from './LogsClient';

export const dynamic = 'force-dynamic';

export default async function LogsPage() {
  const user = await requireUser();
  const logs = await listRuntimeLogs(user.id, 100);
  return <LogsClient initialLogs={logs} timezone={user.timezone} />;
}
