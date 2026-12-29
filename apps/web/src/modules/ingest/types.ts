import type { ContentImage } from '@/shared/types';

export type ExtractedArticle = {
  title: string;
  site: string;
  body: string;
  sourceUrl: string;
  snapshotHtml: string;
  images: ContentImage[];
};
