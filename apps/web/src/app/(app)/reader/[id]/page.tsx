import { notFound } from 'next/navigation';
import { requireUser } from '@/shared/auth';
import { getReaderData } from '@/modules/contents/service';
import { ReaderClient } from './ReaderClient';

export const dynamic = 'force-dynamic';

export default async function ReaderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const data = await getReaderData(user.id, id);
  if (!data) notFound();
  return <ReaderClient data={data} />;
}
