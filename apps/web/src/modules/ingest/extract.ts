import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { getSiteAdapters } from './adapters';
import { buildArticle } from './article';
import type { ExtractedArticle } from './types';

export type { ExtractedArticle } from './types';

const BLOCKED_HOST =
  /^(localhost|127\.|0\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|\[::1\]|::1)$/i;

const DEFAULT_HEADERS = {
  'User-Agent': 'VocaevoBot/0.1 (+https://vocaevo.local; reading prototype)',
  Accept: 'text/html,application/xhtml+xml',
};

export function countWords(text: string): number {
  const matches = text.match(/[A-Za-z][A-Za-z'’-]*/g);
  return matches ? matches.length : 0;
}

function parseSafeUrl(urlInput: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(urlInput.trim());
  } catch {
    throw new Error('URL 格式不正确');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('只支持 http / https 链接');
  const hostname = parsed.hostname.toLowerCase();
  if (
    BLOCKED_HOST.test(hostname) ||
    /\.(local|internal|localhost)$/i.test(hostname) ||
    /^\[.*\]$/.test(hostname)
  ) {
    throw new Error('出于安全考虑，不能抓取本地或内网地址；请改用手动粘贴');
  }
  return parsed;
}

async function fetchHtml(url: URL, headers: Record<string, string>): Promise<string> {
  const response = await fetch(url.toString(), {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`抓取失败（HTTP ${response.status}），请改用手动粘贴`);
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('html') && !contentType.includes('text')) {
    throw new Error('该链接不是可提取的网页内容，请改用手动粘贴');
  }
  return (await response.text()).slice(0, 2_500_000);
}

function extractWithReadability(html: string, url: URL): ExtractedArticle {
  const { document } = parseHTML(html);
  const reader = new Readability(document as unknown as Document, {
    charThreshold: 200,
  });
  const article = reader.parse();
  if (!article || !article.textContent || article.textContent.trim().length < 100) {
    throw new Error('没有提取到足够的正文，请改用手动粘贴');
  }
  const site = article.siteName || url.hostname.replace(/^www\./, '');
  const title = (article.title || url.hostname).trim();
  return buildArticle({
    title,
    site,
    bodyText: article.textContent,
    articleHtml: article.content || '',
    sourceUrl: url.toString(),
  });
}

export async function extractArticleFromUrl(urlInput: string): Promise<ExtractedArticle> {
  const url = parseSafeUrl(urlInput);
  for (const adapter of getSiteAdapters(url.hostname)) {
    try {
      const article = await adapter.extract(url);
      if (article && article.body.trim().length >= 100) return article;
    } catch (error) {
      console.warn(
        `[ingest] site adapter "${adapter.id}" failed; trying the next extractor:`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  const html = await fetchHtml(url, DEFAULT_HEADERS);
  return extractWithReadability(html, url);
}
