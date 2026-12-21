import { requireUser } from '@/shared/auth';
import { listTags } from '@/modules/tags/service';
import { TagsClient } from './TagsClient';

export const dynamic = 'force-dynamic';

export default async function TagsPage() {
  const user = await requireUser();
  const tags = await listTags(user.id);
  return <TagsClient initialTags={tags} />;
}
