import { requireUser } from '@/shared/auth';
import { listPrompts } from '@/modules/prompts/service';
import { PromptsClient } from './PromptsClient';

export const instant = false;

export default async function PromptsPage() {
  const user = await requireUser();
  const prompts = await listPrompts(user.id);
  return <PromptsClient initialPrompts={prompts} />;
}
