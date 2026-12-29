import { parseHTML } from 'linkedom';
import { buildSnapshotHtml } from './snapshot';
import type { ContentImage } from '@/shared/types';
import type { ExtractedArticle } from './types';

const BLOCK_SELECTOR =
  'p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, figure, figcaption, br, hr';

export function normalizeBody(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

/** Converts an HTML fragment (or a single encoded string) to plain text. */
export function htmlToText(html: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const doc = document as unknown as Document;
  const body = doc.body;
  if (!body) return '';

  for (const element of Array.from(
    body.querySelectorAll('script, style, noscript, template, iframe, svg, form'),
  )) {
    element.remove();
  }
  // textContent concatenates adjacent blocks, so add a line break at block
  // boundaries to keep paragraphs separate.
  for (const element of Array.from(body.querySelectorAll(BLOCK_SELECTOR))) {
    element.appendChild(doc.createTextNode('\n'));
  }
  return body.textContent ?? '';
}

export function buildArticle(input: {
  title: string;
  site: string;
  bodyText: string;
  articleHtml: string;
  sourceUrl: string;
  images?: ContentImage[];
}): ExtractedArticle {
  return {
    title: input.title.trim(),
    site: input.site,
    body: normalizeBody(input.bodyText),
    sourceUrl: input.sourceUrl,
    images: input.images ?? [],
    snapshotHtml: buildSnapshotHtml({
      title: input.title.trim(),
      source: input.site,
      sourceUrl: input.sourceUrl,
      articleHtml: input.articleHtml,
    }),
  };
}
