import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { getSiteAdapters } from './adapters';
import { buildArticle } from './article';
import { extractArticleBlocks } from './article-blocks';
import { fetchPageHtml } from './fetch';
import type { ExtractedArticle } from './types';

export type { ExtractedArticle } from './types';

// 前缀规则不带 $ 锚点：localhost、回环、私有网段与链路本地地址都要阻止。
const BLOCKED_HOST =
  /^(?:localhost|127\.|0\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.)/i;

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
  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    BLOCKED_HOST.test(hostname) ||
    /\.(local|internal|localhost)$/i.test(hostname) ||
    /^\[.*\]$/.test(hostname)
  ) {
    throw new Error('出于安全考虑，不能抓取本地或内网地址；请改用手动粘贴');
  }
  return parsed;
}

function extractWithReadability(html: string, url: URL): ExtractedArticle {
  const { document } = parseHTML(html);
  const reader = new Readability(document as unknown as Document, {
    charThreshold: 200,
  });
  const article = reader.parse();
  if (!article || !article.content) {
    throw new Error('没有提取到足够的正文，请改用手动粘贴');
  }
  const site = article.siteName || url.hostname.replace(/^www\./, '');
  const title = (article.title || url.hostname).trim();
  // 按块解析 Readability 清洗后的文章 HTML：保留段落分隔，同时取出正文插图与图注。
  const blocks = extractArticleBlocks(article.content, url.toString(), {
    byline: article.byline,
    title,
  });
  const bodyText = blocks.paragraphs.join('\n\n');
  if (bodyText.length < 100) {
    throw new Error('没有提取到足够的正文，请改用手动粘贴');
  }
  return buildArticle({
    title,
    site,
    bodyText,
    articleHtml: article.content,
    sourceUrl: url.toString(),
    images: blocks.images,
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

  // 抓取层负责直连抓取与反爬挑战兜底，这里只做通用正文提取。
  const html = await fetchPageHtml(url);
  return extractWithReadability(html, url);
}
