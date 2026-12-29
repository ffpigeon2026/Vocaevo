import { parseHTML } from 'linkedom';
import type { ContentImage } from '@/shared/types';

// 文章正文块提取：把 Readability（或 WordPress）产出的文章 HTML 还原成
// 「段落 + 插图」序列。不能直接用 textContent：压缩过的页面里相邻
// <p> 之间没有空白，textContent 会把整篇文章拼成一段。

const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'button',
  'input',
  'select',
  'textarea',
  'option',
  'svg',
  'canvas',
  'video',
  'audio',
  'source',
  'track',
  'dialog',
  'portal',
  'link',
  'meta',
]);

const BLOCK_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'blockquote',
  'pre',
  'dt',
  'dd',
  'tr',
  'td',
  'th',
  'caption',
  'div',
  'section',
  'article',
  'main',
  'header',
  'footer',
  'aside',
  'nav',
  'ul',
  'ol',
  'dl',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'figure',
  'figcaption',
  'center',
]);

// 懒加载占位图 / 统计像素 / 广告图片。
const PLACEHOLDER_IMAGE =
  /(?:^|[/._-])(?:placeholder|spacer|transparent|blank|pixel|1x1|grey-placeholder|empty)(?:[/._-]|$)/i;
const AD_IMAGE_HOST =
  /(?:doubleclick|googlesyndication|googleadservices|adservice|adnxs|taboola|outbrain|criteo|amazon-adsystem|adform|adsafeprotected)\./i;
const AD_IMAGE_PATH = /(?:^|\/)(?:ads?|advert|advertisement|adserver|sponsor|sponsored|promo)(?:\/|$)/i;
const RELATIVE_TIME = /^\d+\s*(?:second|sec|minute|min|hour|day|week|month|year)s?\s+ago$/i;

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function isPlaceholderImage(src: string): boolean {
  if (PLACEHOLDER_IMAGE.test(src)) return true;
  try {
    const url = new URL(src);
    return AD_IMAGE_HOST.test(url.hostname) || AD_IMAGE_PATH.test(url.pathname);
  } catch {
    return true;
  }
}

function parseSrcset(srcset: string): Array<{ url: string; score: number }> {
  const candidates: Array<{ url: string; score: number }> = [];
  for (const part of srcset.split(',')) {
    const pieces = part.trim().split(/\s+/).filter(Boolean);
    const raw = pieces[0];
    if (!raw) continue;
    const descriptor = pieces.slice(1).join(' ');
    const width = /(\d+(?:\.\d+)?)w/i.exec(descriptor);
    const density = /(\d+(?:\.\d+)?)x/i.exec(descriptor);
    const score = width ? Number(width[1]) : density ? Number(density[1]) * 1000 : 1;
    candidates.push({ url: raw, score });
  }
  return candidates;
}

/**
 * 从 <img> 上挑出真实图片地址：跳过懒加载占位图、统计像素与广告图，
 * 优先 srcset 中分辨率最高的候选（正常页面的 src 有时只是占位图）。
 */
export function pickImageSrc(img: Element, baseUrl: URL): string | null {
  if ((img.getAttribute('aria-label') ?? '').trim().toLowerCase() === 'image unavailable') {
    return null;
  }
  const width = Number.parseInt(img.getAttribute('width') ?? '', 10);
  const height = Number.parseInt(img.getAttribute('height') ?? '', 10);
  if (
    (Number.isFinite(width) && width > 0 && width <= 2) ||
    (Number.isFinite(height) && height > 0 && height <= 2)
  ) {
    return null;
  }

  const candidates: Array<{ raw: string; score: number }> = [];
  for (const attr of ['data-src', 'data-original', 'data-lazy-src', 'data-full-src', 'src']) {
    const value = img.getAttribute(attr)?.trim();
    if (value) candidates.push({ raw: value, score: 1 });
  }
  for (const attr of ['srcset', 'srcSet', 'data-srcset', 'data-srcSet', 'data-lazy-srcset']) {
    const value = img.getAttribute(attr);
    if (value) {
      for (const candidate of parseSrcset(value)) {
        candidates.push({ raw: candidate.url, score: candidate.score });
      }
    }
  }

  let best: { src: string; score: number } | null = null;
  for (const candidate of candidates) {
    const raw = candidate.raw.trim();
    if (!raw || /^data:/i.test(raw)) continue;
    let url: URL;
    try {
      url = new URL(raw, baseUrl);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    const src = url.toString();
    if (isPlaceholderImage(src)) continue;
    if (!best || candidate.score > best.score) best = { src, score: candidate.score };
  }
  return best?.src ?? null;
}

function safeBaseUrl(sourceUrl: string): URL {
  try {
    return new URL(sourceUrl);
  } catch {
    return new URL('https://example.invalid/');
  }
}

function isBylineContainer(el: Element): boolean {
  const testId = (el.getAttribute('data-testid') ?? '').toLowerCase();
  if (testId === 'byline' || testId.startsWith('byline-')) return true;
  const component = (el.getAttribute('data-component') ?? '').toLowerCase();
  if (component.includes('byline')) return true;
  const cls = (el.getAttribute('class') ?? '').toLowerCase();
  return /(?:^|\s)byline(?:\s|-|$)/.test(cls);
}

function collectText(node: Node, skip: (el: Element) => boolean): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  if (SKIP_TAGS.has(el.tagName.toLowerCase()) || skip(el)) return '';
  let out = '';
  for (const child of Array.from(el.childNodes)) out += collectText(child, skip);
  return out;
}

function figureCaption(figure: Element): string | null {
  const captions: string[] = [];
  for (const node of Array.from(figure.querySelectorAll('figcaption'))) {
    const text = normalizeText(node.textContent ?? '');
    if (text) captions.push(text);
  }
  const caption = normalizeText(captions.join(' '));
  // 图注之外的文字（通常是图片版权 / 来源，如 "Reuters/EPA"）。
  const credit = normalizeText(
    collectText(figure, (el) => el.tagName.toLowerCase() === 'figcaption'),
  );
  const parts = [credit, caption].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export type ArticleBlocksOptions = {
  /** Readability 识别出的作者行，匹配到的独立段落会被丢弃。 */
  byline?: string | null;
  /** 文章标题；正文开头与标题完全相同的段落会被丢弃（避免重复大标题）。 */
  title?: string | null;
};

export type ArticleBlocks = {
  paragraphs: string[];
  images: ContentImage[];
};

export function extractArticleBlocks(
  html: string,
  sourceUrl: string,
  options: ArticleBlocksOptions = {},
): ArticleBlocks {
  const baseUrl = safeBaseUrl(sourceUrl);
  const paragraphs: string[] = [];
  const images: ContentImage[] = [];
  const byline = normalizeText(options.byline ?? '').toLowerCase();
  const title = normalizeText(options.title ?? '').toLowerCase();
  const seenImages = new Set<string>();
  let inline = '';

  const fragmentDoc = parseHTML(
    `<!doctype html><html><body><div id="__frag">${html}</div></body></html>`,
  ).document as unknown as Document;
  const root = fragmentDoc.getElementById('__frag');
  if (!root) return { paragraphs, images };

  const flush = () => {
    const text = normalizeText(inline);
    inline = '';
    if (!text) return;
    const lower = text.toLowerCase();
    if (byline && (lower === byline || lower === `by ${byline}`)) return;
    if (RELATIVE_TIME.test(text)) return;
    if (title && paragraphs.length === 0 && lower === title) return;
    paragraphs.push(text);
  };

  const emitImage = (img: Element, caption: string | null) => {
    const src = pickImageSrc(img, baseUrl);
    if (!src || seenImages.has(src)) return;
    seenImages.add(src);
    const alt = normalizeText(img.getAttribute('alt') ?? '');
    images.push({
      src,
      alt: alt ? alt.slice(0, 1000) : null,
      caption: caption ? caption.slice(0, 800) : null,
      afterParagraph: paragraphs.length,
    });
  };

  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      inline += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag) || isBylineContainer(el)) return;

    if (tag === 'figure') {
      flush();
      const caption = figureCaption(el);
      for (const img of Array.from(el.querySelectorAll('img'))) {
        emitImage(img as Element, caption);
      }
      return;
    }
    if (tag === 'img') {
      flush();
      emitImage(el, null);
      return;
    }
    if (tag === 'br') {
      inline += ' ';
      return;
    }
    if (BLOCK_TAGS.has(tag)) {
      flush();
      for (const child of Array.from(el.childNodes)) walk(child);
      flush();
      return;
    }
    for (const child of Array.from(el.childNodes)) walk(child);
  };

  for (const child of Array.from(root.childNodes)) walk(child);
  flush();
  return { paragraphs, images };
}
