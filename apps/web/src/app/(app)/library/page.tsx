import { requireUser } from '@/shared/auth';
import { listContents } from '@/modules/contents/service';
import { listTags } from '@/modules/tags/service';
import { groupContentDimensionTags } from '@/modules/tags/dimensions';
import { LibraryClient } from './LibraryClient';

export const dynamic = 'force-dynamic';

export default async function LibraryPage() {
  const user = await requireUser();
  const [contents, tags] = await Promise.all([listContents(user.id), listTags(user.id)]);
  return <LibraryClient initialContents={contents} dimensionTags={groupContentDimensionTags(tags)} />;
}
