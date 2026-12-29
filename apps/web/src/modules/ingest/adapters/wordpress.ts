import { buildArticle, htmlToText } from '../article';
import { extractArticleBlocks } from '../article-blocks';
import { ingestFetch } from '../http';
import type { ContentImage } from '@/shared/types';
import type { ExtractedArticle } from '../types';
import type { SiteAdapter } from './types';

// Some WordPress sites (e.g. Silicon Republic behind Varnish) reject bot-like
// user agents with 403, while browser-like headers are accepted. These headers
// are only used by the WordPress probe/extraction path.
const REQUEST_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json,text/html;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
} as const;

const DETECTION_TIMEOUT_MS = 8_000;
const POST_TIMEOUT_MS = 15_000;
const POSITIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const NON_ARTICLE_EXTENSION =
  /\.(?:jpe?g|png|gif|webp|svg|ico|css|js|json|xml|pdf|zip|mp[34]|webm|woff2?)$/i;

type RestMode = 'path' | 'query';
type Detection = { mode: RestMode; siteName: string | null };
type WpPost = {
  title?: { rendered?: string };
  content?: { rendered?: string };
  excerpt?: { rendered?: string };
  _embedded?: {
    'wp:featuredmedia'?: Array<{
      source_url?: string;
      alt_text?: string;
      caption?: { rendered?: string };
    }>;
  };
};

const detectionCache = new Map<string, { expiresAt: number; result: Detection | null }>();

export function clearWordPressDetectionCache(): void {
  detectionCache.clear();
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function slugFromUrl(url: URL): string | null {
  const segments = url.pathname.split('/').filter(Boolean);
  const first = segments[0]?.toLowerCase();
  if (first === 'wp-json' || first === 'wp-content' || first === 'wp-includes') return null;

  let last = segments.at(-1);
  if (last?.toLowerCase() === 'amp') last = segments.at(-2);
  if (!last) return null;

  let slug: string;
  try {
    slug = decodeURIComponent(last);
  } catch {
    return null;
  }
  if (!slug || NON_ARTICLE_EXTENSION.test(slug)) return null;
  return slug;
}

function parseWordPressRoot(value: unknown): { siteName: string | null } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const root = value as { name?: unknown; namespaces?: unknown; routes?: unknown };
  const hasWpV2 = Array.isArray(root.namespaces) && root.namespaces.includes('wp/v2');
  const hasPostsRoute =
    !!root.routes &&
    typeof root.routes === 'object' &&
    !Array.isArray(root.routes) &&
    '/wp/v2/posts' in root.routes;
  if (!hasWpV2 || !hasPostsRoute) return null;

  const siteName =
    typeof root.name === 'string' && root.name.trim()
      ? htmlToText(root.name).trim() || root.name.trim()
      : null;
  return { siteName };
}

async function fetchJson(url: URL, timeoutMs: number): Promise<unknown | null> {
  const response = await ingestFetch(url, {
    headers: REQUEST_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) return null;
  if (!(response.headers.get('content-type') ?? '').includes('json')) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function detectWordPress(origin: string): Promise<Detection | null> {
  const now = Date.now();
  const cached = detectionCache.get(origin);
  if (cached && cached.expiresAt > now) return cached.result;

  let result: Detection | null = null;
  const candidates: Array<{ mode: RestMode; url: URL }> = [
    { mode: 'path', url: new URL('/wp-json/', origin) },
    { mode: 'query', url: new URL('/?rest_route=/', origin) },
  ];
  for (const candidate of candidates) {
    try {
      const root = parseWordPressRoot(await fetchJson(candidate.url, DETECTION_TIMEOUT_MS));
      if (root) {
        result = { mode: candidate.mode, siteName: root.siteName };
        break;
      }
    } catch {
      // Network failures are not proof of WordPress; try the next REST form.
    }
  }

  if (detectionCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = detectionCache.keys().next().value;
    if (oldest) detectionCache.delete(oldest);
  }
  detectionCache.set(origin, {
    expiresAt: now + (result ? POSITIVE_CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
    result,
  });
  return result;
}

function buildPostsUrl(origin: string, mode: RestMode, slug: string): URL {
  let url: URL;
  if (mode === 'path') {
    url = new URL('/wp-json/wp/v2/posts', origin);
  } else {
    url = new URL('/', origin);
    url.searchParams.set('rest_route', '/wp/v2/posts');
  }
  url.searchParams.set('slug', slug);
  url.searchParams.set('_embed', 'wp:featuredmedia');
  url.searchParams.set('_fields', 'id,title,content,excerpt,featured_media,_links,_embedded');
  return url;
}

type FeaturedImage = {
  html: string;
  src: string;
  alt: string | null;
  caption: string | null;
};

function featuredImage(post: WpPost): FeaturedImage | null {
  const media = post._embedded?.['wp:featuredmedia']?.[0];
  const src = media?.source_url?.trim();
  if (!src) return null;
  try {
    const url = new URL(src);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
  } catch {
    return null;
  }
  const alt = media?.alt_text?.trim() ?? '';
  const captionHtml = media?.caption?.rendered?.trim() ?? '';
  const html = `<figure><img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}">${captionHtml ? `<figcaption>${captionHtml}</figcaption>` : ''}</figure>`;
  return {
    html,
    src,
    alt: alt || null,
    caption: captionHtml ? htmlToText(captionHtml).trim() || null : null,
  };
}

async function fetchPostBySlug(
  origin: string,
  mode: RestMode,
  slug: string,
): Promise<{
  title: string;
  excerptHtml: string;
  html: string;
  image: FeaturedImage | null;
} | null> {
  const payload = await fetchJson(buildPostsUrl(origin, mode, slug), POST_TIMEOUT_MS);
  if (!Array.isArray(payload) || payload.length === 0) return null;

  const post = payload[0] as WpPost | undefined;
  const titleHtml = post?.title?.rendered?.trim() ?? '';
  const html = post?.content?.rendered?.trim() ?? '';
  if (!titleHtml || !html) return null;

  return {
    title: htmlToText(titleHtml).trim() || titleHtml,
    excerptHtml: post?.excerpt?.rendered?.trim() ?? '',
    html,
    image: post ? featuredImage(post) : null,
  };
}

export const wordpressAdapter: SiteAdapter = {
  id: 'wordpress',
  async extract(url): Promise<ExtractedArticle | null> {
    const slug = slugFromUrl(url);
    if (!slug) return null;

    // Suitability check: only use the WordPress path after the REST API root
    // advertises the wp/v2 posts route. Otherwise fall back to Readability.
    const detection = await detectWordPress(url.origin);
    if (!detection) return null;

    const post = await fetchPostBySlug(url.origin, detection.mode, slug);
    if (!post) return null;

    const excerptParagraphs = post.excerptHtml
      ? extractArticleBlocks(post.excerptHtml, url.toString()).paragraphs
      : [];
    const contentBlocks = extractArticleBlocks(post.html, url.toString());
    const paragraphs = [...excerptParagraphs, ...contentBlocks.paragraphs];
    const bodyText = paragraphs.join('\n\n');
    if (bodyText.trim().length < 100) return null;

    const images: ContentImage[] = [];
    if (post.image) {
      images.push({
        src: post.image.src,
        alt: post.image.alt,
        caption: post.image.caption,
        afterParagraph: excerptParagraphs.length,
      });
    }
    for (const image of contentBlocks.images) {
      images.push({ ...image, afterParagraph: excerptParagraphs.length + image.afterParagraph });
    }

    const articleHtml = [post.excerptHtml, post.image?.html ?? '', post.html].filter(Boolean).join('\n');

    return buildArticle({
      title: post.title,
      site: detection.siteName || url.hostname.replace(/^www\./, ''),
      bodyText,
      articleHtml,
      sourceUrl: url.toString(),
      images,
    });
  },
};
