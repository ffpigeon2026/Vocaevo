import { requireUser } from '@/shared/auth';
import { listNotebook } from '@/modules/annotations/service';
import { NotebookClient } from './NotebookClient';

export const instant = false;

export default async function NotebookPage() {
  const user = await requireUser();
  const data = await listNotebook(user.id);
  return <NotebookClient data={data} />;
}
