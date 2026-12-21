import { requireUser } from '@/shared/auth';
import { listContents } from '@/modules/contents/service';
import { LibraryClient } from './LibraryClient';

export const dynamic = 'force-dynamic';

export default async function LibraryPage() {
  const user = await requireUser();
  const contents = await listContents(user.id);
  return <LibraryClient initialContents={contents} />;
}
