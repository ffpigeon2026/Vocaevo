import { requireUser } from '@/shared/auth';
import { listDictionaries } from '@/modules/dictionaries/service';
import { DictionariesClient } from './DictionariesClient';

export const instant = false;

export default async function DictionariesPage() {
  const user = await requireUser();
  const dictionaries = await listDictionaries(user.id);
  return <DictionariesClient initialDictionaries={dictionaries} />;
}
