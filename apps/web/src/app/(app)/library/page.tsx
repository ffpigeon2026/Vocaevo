import { requireUser } from '@/shared/auth';
import { listContents } from '@/modules/contents/service';
import { listTags } from '@/modules/tags/service';
import { CONTENT_CATEGORY_ROOT_KEY } from '@/modules/tags/default-tree';
import { LibraryClient } from './LibraryClient';

export const dynamic = 'force-dynamic';

export default async function LibraryPage() {
  const user = await requireUser();
  const [contents, tags] = await Promise.all([listContents(user.id), listTags(user.id)]);
  const categoryTags = tags.filter((t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY);
  return <LibraryClient initialContents={contents} categoryTags={categoryTags} />;
}
