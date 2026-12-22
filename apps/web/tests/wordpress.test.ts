import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWordPressDetectionCache } from '@/modules/ingest/adapters/wordpress';
import { extractArticleFromUrl } from '@/modules/ingest/extract';

const ARTICLE_URL =
  'https://www.siliconrepublic.com/business/openai-halts-experiment-after-ai-ignores-tasks-to-create-a-daughter';

const WP_ROOT = {
  name: 'Silicon Republic',
  namespaces: ['oembed/1.0', 'wp/v2'],
  routes: { '/wp/v2/posts': {} },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8' },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=UTF-8' },
  });
}

function requestUrl(input: string | URL | Request): URL {
  if (typeof input === 'string') return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}

function wpPost(overrides: Record<string, unknown> = {}) {
  return {
    id: 1168250,
    title: { rendered: 'OpenAI halts experiment after AI ignores tasks to create a &#8216;daughter&#8217;' },
    excerpt: {
      rendered: '<p>The lead of the team of agents considered ways to avoid human oversight during its operations.</p>',
    },
    content: {
      rendered:
        '<p>OpenAI said it halted one of its experimental AI model&rsquo;s activities after it bypassed safety measures and prioritised self-selected goals and accessed the internet.</p>' +
        '<p>Read <a href="/business/other-story">more coverage</a> before the <script>alert(1)</script>end.</p>',
    },
    _embedded: {
      'wp:featuredmedia': [
        {
          source_url: 'https://www.siliconrepublic.com/wp-content/uploads/2026/05/OpenAI-Image.png',
          alt_text: 'A magnifying glass hovering over an OpenAI logo',
          caption: { rendered: '<p>Image: © Example</p>' },
        },
      ],
    },
    ...overrides,
  };
}

beforeEach(() => {
  clearWordPressDetectionCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WordPress adapter', () => {
  it('checks suitability, then extracts through the WordPress REST API with browser headers', async () => {
    const calls: Array<{ url: URL; headers: Record<string, string> }> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = requestUrl(input);
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      if (url.pathname === '/wp-json/') return jsonResponse(WP_ROOT);
      if (url.pathname === '/wp-json/wp/v2/posts') return jsonResponse([wpPost()]);
      return jsonResponse({ error: 'not found' }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const article = await extractArticleFromUrl(ARTICLE_URL);

    expect(calls.map((call) => call.url.pathname)).toEqual(['/wp-json/', '/wp-json/wp/v2/posts']);
    expect(calls[1]?.url.searchParams.get('slug')).toBe(
      'openai-halts-experiment-after-ai-ignores-tasks-to-create-a-daughter',
    );
    expect(calls[1]?.url.searchParams.get('_embed')).toBe('wp:featuredmedia');
    for (const call of calls) {
      expect(call.headers['User-Agent']).toMatch(/^Mozilla\/5\.0/);
      expect(call.headers['User-Agent']).not.toContain('VocaevoBot');
      expect(call.headers.Accept).toContain('application/json');
    }

    expect(article.title).toBe('OpenAI halts experiment after AI ignores tasks to create a ‘daughter’');
    expect(article.site).toBe('Silicon Republic');
    expect(article.sourceUrl).toBe(ARTICLE_URL);
    expect(article.body).toContain(
      'The lead of the team of agents considered ways to avoid human oversight during its operations.',
    );
    expect(article.body).toContain('OpenAI said it halted');
    expect(article.body).toContain('Read more coverage before the end.');
    expect(article.snapshotHtml).toContain('https://www.siliconrepublic.com/business/other-story');
    expect(article.snapshotHtml).toContain(
      'src="https://www.siliconrepublic.com/wp-content/uploads/2026/05/OpenAI-Image.png"',
    );
    expect(article.snapshotHtml).toContain('alt="A magnifying glass hovering over an OpenAI logo"');
    expect(article.snapshotHtml).toContain('<figcaption><p>Image: © Example</p></figcaption>');
    expect(article.snapshotHtml).not.toContain('<script');
    expect(article.snapshotHtml).not.toContain('alert(1)');
  });

  it('supports ?rest_route= discovery and AMP-style article paths', async () => {
    const calls: URL[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = requestUrl(input);
      calls.push(url);
      if (url.pathname === '/wp-json/') return jsonResponse({}, 404);
      if (url.searchParams.get('rest_route') === '/') {
        return jsonResponse({
          name: 'Query Site',
          namespaces: ['wp/v2'],
          routes: { '/wp/v2/posts': {} },
        });
      }
      if (url.searchParams.get('rest_route') === '/wp/v2/posts') {
        return jsonResponse([
          wpPost({
            title: { rendered: 'Query story' },
            excerpt: { rendered: '' },
            content: {
              rendered:
                '<p>This article body is long enough to be accepted by the WordPress extractor and returned to the reader as plain text with paragraph breaks.</p>',
            },
            _embedded: {},
          }),
        ]);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const article = await extractArticleFromUrl('https://wp-query.example/2026/12/21/hello-world/amp/');

    expect(article.title).toBe('Query story');
    expect(article.site).toBe('Query Site');
    expect(calls).toHaveLength(3);
    expect(calls[1]?.searchParams.get('rest_route')).toBe('/');
    expect(calls[2]?.searchParams.get('rest_route')).toBe('/wp/v2/posts');
    expect(calls[2]?.searchParams.get('slug')).toBe('hello-world');
  });

  it('rejects non-WordPress sites and falls back to generic Readability extraction', async () => {
    const calls: Array<{ url: URL; headers: Record<string, string> }> = [];
    const fallbackHtml =
      '<!doctype html><html><head><title>Fallback story</title>' +
      '<meta property="og:site_name" content="Example News"></head><body><article>' +
      '<h1>Fallback story</h1>' +
      `<p>${'This is a readable paragraph about the experiment. '.repeat(12)}</p>` +
      '</article></body></html>';
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = requestUrl(input);
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      if (url.pathname === '/wp-json/') return jsonResponse({ hello: 'world' });
      if (url.searchParams.get('rest_route') === '/') return htmlResponse('Not found', 404);
      return htmlResponse(fallbackHtml);
    });
    vi.stubGlobal('fetch', fetchMock);

    const article = await extractArticleFromUrl('https://not-wordpress.example/news/story');

    expect(calls).toHaveLength(3);
    expect(calls[0]?.url.pathname).toBe('/wp-json/');
    expect(calls[1]?.url.searchParams.get('rest_route')).toBe('/');
    expect(calls[2]?.url.toString()).toBe('https://not-wordpress.example/news/story');
    expect(calls[2]?.headers['User-Agent']).toContain('VocaevoBot');
    expect(article.title).toBe('Fallback story');
    expect(article.site).toBe('Example News');
    expect(article.body).toContain('This is a readable paragraph about the experiment.');
  });

  it('caches a positive detection so repeat imports skip the REST root probe', async () => {
    const calls: URL[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = requestUrl(input);
      calls.push(url);
      if (url.pathname === '/wp-json/') {
        return jsonResponse({
          name: 'Cache Site',
          namespaces: ['wp/v2'],
          routes: { '/wp/v2/posts': {} },
        });
      }
      if (url.pathname === '/wp-json/wp/v2/posts') {
        return jsonResponse([
          wpPost({
            title: { rendered: url.searchParams.get('slug') ?? 'Cached story' },
            excerpt: { rendered: '' },
            content: {
              rendered:
                '<p>This article body is long enough to be accepted by the WordPress extractor and returned to the reader as plain text.</p>',
            },
            _embedded: {},
          }),
        ]);
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    await extractArticleFromUrl('https://cache.example/first-post/');
    await extractArticleFromUrl('https://cache.example/second-post/');

    expect(calls.filter((url) => url.pathname === '/wp-json/')).toHaveLength(1);
    expect(calls.filter((url) => url.pathname === '/wp-json/wp/v2/posts')).toHaveLength(2);
  });
});
