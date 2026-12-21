import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { buildSnapshotHtml } from './snapshot';

const BLOCKED_HOST =
  /^(localhost|127\.|0\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|\[::1\]|::1)$/i;

function normalizeBody(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

export function countWords(text: string): number {
  const matches = text.match(/[A-Za-z][A-Za-z'’-]*/g);
  return matches ? matches.length : 0;
}

export async function extractArticleFromUrl(urlInput: string): Promise<{
  title: string;
  site: string;
  body: string;
  sourceUrl: string;
  snapshotHtml: string;
}> {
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
  const response = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': 'VocaevoBot/0.1 (+https://vocaevo.local; reading prototype)',
      Accept: 'text/html,application/xhtml+xml',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`抓取失败（HTTP ${response.status}），请改用手动粘贴`);
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('html') && !contentType.includes('text')) {
    throw new Error('该链接不是可提取的网页内容，请改用手动粘贴');
  }
  const html = (await response.text()).slice(0, 2_500_000);
  const { document } = parseHTML(html);
  const reader = new Readability(document as unknown as Document, {
    charThreshold: 200,
  });
  const article = reader.parse();
  if (!article || !article.textContent || article.textContent.trim().length < 100) {
    throw new Error('没有提取到足够的正文，请改用手动粘贴');
  }
  const body = normalizeBody(article.textContent);
  const site = article.siteName || parsed.hostname.replace(/^www\./, '');
  const title = (article.title || parsed.hostname).trim();
  const snapshotHtml = buildSnapshotHtml({
    title,
    source: site,
    sourceUrl: parsed.toString(),
    articleHtml: article.content || '',
  });
  return {
    title,
    site,
    body,
    sourceUrl: parsed.toString(),
    snapshotHtml,
  };
}
