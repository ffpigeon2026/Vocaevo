import { requireUser } from '@/shared/auth';
import { getDueQueue } from '@/modules/srs/service';
import { readerKnowledgeForReview } from '@/modules/annotations/service';
import { ReviewClient } from './ReviewClient';

export const dynamic = 'force-dynamic';

export default async function ReviewPage() {
  const user = await requireUser();
  const [queue, knowledge] = await Promise.all([getDueQueue(user.id), readerKnowledgeForReview(user.id)]);
  return <ReviewClient initialQueue={queue} knowledge={knowledge} userName={user.name} />;
}
