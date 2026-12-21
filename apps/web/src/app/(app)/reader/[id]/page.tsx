import { notFound } from 'next/navigation';
import { requireUser } from '@/shared/auth';
import { getReaderData } from '@/modules/contents/service';
import { listTags } from '@/modules/tags/service';
import { CONTENT_CATEGORY_ROOT_KEY } from '@/modules/tags/default-tree';
import { ReaderClient } from './ReaderClient';

export const dynamic = 'force-dynamic';

export default async function ReaderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [data, tags] = await Promise.all([getReaderData(user.id, id), listTags(user.id)]);
  if (!data) notFound();
  const categoryTags = tags.filter((t) => t.rootKey === CONTENT_CATEGORY_ROOT_KEY);
  return <ReaderClient data={data} categoryTags={categoryTags} />;
}
