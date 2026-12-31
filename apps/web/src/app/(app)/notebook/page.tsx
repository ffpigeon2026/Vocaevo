import { requireUser } from '@/shared/auth';
import {
  listNotebookKnowledgePage,
  listNotebookSentencePage,
  listNotebookWordsPage,
} from '@/modules/annotations/service';
import type {
  NotebookSegmentationPageDto,
  NotebookTensePageDto,
  NotebookUnderstandingPageDto,
} from '@/shared/dto';
import { NotebookClient } from './NotebookClient';

export const instant = false;

export default async function NotebookPage() {
  const user = await requireUser();
  const [words, understandings, segmentations, tense, knowledge] = await Promise.all([
    listNotebookWordsPage(user.id, { page: 1, pageSize: 15 }),
    listNotebookSentencePage(user.id, { category: 'sentences', page: 1, pageSize: 15 }),
    listNotebookSentencePage(user.id, { category: 'segmentations', page: 1, pageSize: 15 }),
    listNotebookSentencePage(user.id, { category: 'tense', page: 1, pageSize: 15 }),
    listNotebookKnowledgePage(user.id, { page: 1, pageSize: 15 }),
  ]);
  return (
    <NotebookClient
      initialWords={words}
      initialUnderstandings={understandings as NotebookUnderstandingPageDto}
      initialSegmentations={segmentations as NotebookSegmentationPageDto}
      initialTense={tense as NotebookTensePageDto}
      initialKnowledge={knowledge}
    />
  );
}
