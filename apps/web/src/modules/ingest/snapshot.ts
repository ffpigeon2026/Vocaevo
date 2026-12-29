import { parseHTML } from 'linkedom';
import { pickImageSrc } from './article-blocks';

const DROP_TAGS = new Set([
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
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'link',
  'meta',
  'base',
  'svg',
  'canvas',
  'video',
  'audio',
  'source',
  'track',
  'dialog',
  'portal',
]);

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'em',
  'strong',
  'b',
  'i',
  'u',
  's',
  'a',
  'img',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'hr',
  'div',
  'span',
  'sup',
  'sub',
  'mark',
  'dl',
  'dt',
  'dd',
]);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveSafeUrl(raw: string | null | undefined, baseUrl: URL, protocols: string[]): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  try {
    const url = new URL(value, baseUrl);
    if (!protocols.includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function cleanChildren(source: Node, target: Node, baseUrl: URL, doc: Document): void {
  for (const child of Array.from(source.childNodes)) {
    const cleaned = cleanNode(child, baseUrl, doc);
    if (!cleaned) continue;
    target.appendChild(cleaned);
  }
}

function cleanNode(node: Node, baseUrl: URL, doc: Document): Node | null {
  if (node.nodeType === 3) return doc.createTextNode(node.textContent ?? '');
  if (node.nodeType !== 1) return null; // ignore comments, processing instructions, etc.
  const source = node as Element;
  const tag = source.tagName.toLowerCase();
  if (DROP_TAGS.has(tag)) return null;

  if (!ALLOWED_TAGS.has(tag)) {
    // Unknown wrapper tags (article, section, main, etc.) are unwrapped.
    const fragment = doc.createDocumentFragment();
    cleanChildren(source, fragment, baseUrl, doc);
    return fragment;
  }

  if (tag === 'img') {
    const src = pickImageSrc(source, baseUrl);
    if (!src) return null;
    const img = doc.createElement('img');
    img.setAttribute('src', src);
    const alt = source.getAttribute('alt');
    if (alt) img.setAttribute('alt', alt.slice(0, 300));
    img.setAttribute('loading', 'lazy');
    img.setAttribute('referrerpolicy', 'no-referrer');
    return img;
  }

  const element = doc.createElement(tag);
  if (tag === 'a') {
    const href = resolveSafeUrl(source.getAttribute('href'), baseUrl, ['http:', 'https:']);
    if (href) {
      element.setAttribute('href', href);
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    }
  }
  if (tag === 'td' || tag === 'th') {
    for (const attr of ['colspan', 'rowspan']) {
      const value = source.getAttribute(attr);
      if (value && /^\d{1,2}$/.test(value)) element.setAttribute(attr, value);
    }
  }
  cleanChildren(source, element, baseUrl, doc);
  return element;
}

/**
 * Sanitizes Readability article HTML for a stored snapshot:
 * allowlisted tags only, no scripts/embeds/forms/event handlers, absolute
 * http(s) links/images, no inline styles/classes. Served inside a sandboxed
 * iframe with a restrictive CSP.
 */
export function sanitizeSnapshotFragment(html: string, sourceUrl: string): string {
  let baseUrl: URL;
  try {
    baseUrl = new URL(sourceUrl);
  } catch {
    baseUrl = new URL('https://example.invalid/');
  }
  const { document } = parseHTML('<!doctype html><html><body><div id="__src"></div></body></html>');
  const doc = document as unknown as Document;
  const sourceRoot = doc.getElementById('__src');
  if (!sourceRoot) return '';
  const parsed = parseHTML(`<!doctype html><html><body><div id="__frag">${html}</div></body></html>`);
  const fragDoc = parsed.document as unknown as Document;
  const fragRoot = fragDoc.getElementById('__frag');
  if (!fragRoot) return '';
  const output = doc.createElement('div');
  cleanChildren(fragRoot, output, baseUrl, doc);
  return output.innerHTML;
}

export function buildSnapshotHtml(input: {
  title: string;
  source: string;
  sourceUrl: string;
  articleHtml: string;
}): string {
  const content = sanitizeSnapshotFragment(input.articleHtml, input.sourceUrl);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.title)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f5f3ee; color: #202b26; font-family: Georgia, "Times New Roman", serif; line-height: 1.75; }
  article { max-width: 760px; margin: 0 auto; padding: 36px 24px 56px; background: #fff; }
  h1 { font-size: 30px; line-height: 1.25; margin: 0 0 8px; letter-spacing: -0.02em; }
  .meta { color: #7b8a84; font-family: Arial, sans-serif; font-size: 12px; padding-bottom: 18px; border-bottom: 1px solid #e6e2d8; margin-bottom: 22px; }
  .content { font-size: 17px; }
  .content p { margin: 0 0 18px; }
  .content img { max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; }
  .content a { color: #1f6f54; }
  .content blockquote { margin: 18px 0; padding: 8px 16px; border-left: 3px solid #1f6f54; color: #46564f; }
  .content pre { overflow: auto; padding: 12px; background: #f6f5f1; border-radius: 6px; font-size: 13px; }
  .content table { border-collapse: collapse; width: 100%; font-size: 14px; }
  .content th, .content td { border: 1px solid #e6e2d8; padding: 6px 8px; text-align: left; }
</style>
</head>
<body>
<article>
<header>
  <h1>${escapeHtml(input.title)}</h1>
  <div class="meta">${escapeHtml(input.source)} · ${escapeHtml(input.sourceUrl)}</div>
</header>
<div class="content">${content}</div>
</article>
</body>
</html>`;
}
