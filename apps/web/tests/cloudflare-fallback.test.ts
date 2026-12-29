import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWordPressDetectionCache } from '@/modules/ingest/adapters/wordpress';
import { fetchHtmlWithBrowser } from '@/modules/ingest/browser-fetch';
import { findChallengeAdapter } from '@/modules/ingest/challenges';
import { solveWithFlareSolverr } from '@/modules/ingest/challenges/flaresolverr';
import { extractArticleFromUrl } from '@/modules/ingest/extract';

vi.mock('@/modules/ingest/browser-fetch', () => ({
  fetchHtmlWithBrowser: vi.fn(),
}));

const ARTICLE_URL = 'https://mothership.sg/2026/12/huawei-employee-falls-from-height-china/';

const CHALLENGE_HTML =
  '<!doctype html><html><head><title>Just a moment...</title></head>' +
  '<body>Checking your browser before accessing the site.</body></html>';

const ARTICLE_HTML =
  '<!doctype html><html><head>' +
  '<title>Huawei employee in China, 22, found dead after alleged workplace bullying</title>' +
  '<meta property="og:site_name" content="Mothership.SG"></head><body><article>' +
  '<h1>Huawei employee in China, 22, found dead after alleged workplace bullying</h1>' +
  '<p>A 22-year-old employee of Chinese tech giant Huawei was found dead after a fall from height on Dec. 21.</p>' +
  '<p>Her family and friends have alleged that she had been bullied at work.</p>' +
  '<p>Huawei has not issued an official statement on the matter as of press time.</p>' +
  '</article></body></html>';

function requestUrl(input: string | URL | Request): URL {
  if (typeof input === 'string') return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8' },
  });
}

function challengeResponse(): Response {
  return new Response(CHALLENGE_HTML, {
    status: 403,
    headers: {
      'content-type': 'text/html; charset=UTF-8',
      'cf-mitigated': 'challenge',
    },
  });
}

// WordPress 适配器对任意站点都会先探测 REST 根，这里统一返回 404。
function fetchMockReturningArticle(result: () => Response) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = requestUrl(input);
    if (url.pathname === '/wp-json/' || url.searchParams.has('rest_route')) {
      return jsonResponse({}, 404);
    }
    return result();
  });
}

beforeEach(() => {
  clearWordPressDetectionCache();
  vi.mocked(fetchHtmlWithBrowser).mockReset();
  vi.stubEnv('INGEST_FLARESOLVERR_URL', '');
  vi.stubEnv('INGEST_FLARESOLVERR_TIMEOUT_MS', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const FLARESOLVERR_URL = 'http://127.0.0.1:8191/v1';

function flaresolverrOk(body: string, solutionStatus = 200, message = 'Challenge solved!'): Response {
  return jsonResponse({
    status: 'ok',
    message,
    solution: { url: ARTICLE_URL, status: solutionStatus, response: body },
  });
}

describe('Cloudflare challenge fallback', () => {
  it('routes challenge responses to the Cloudflare challenge adapter only', () => {
    const challenge = findChallengeAdapter({
      url: new URL(ARTICLE_URL),
      status: 403,
      headers: new Headers({ 'cf-mitigated': 'challenge' }),
      html: '<html><body>blocked</body></html>',
    });
    expect(challenge?.id).toBe('cloudflare');

    const normal = findChallengeAdapter({
      url: new URL(ARTICLE_URL),
      status: 200,
      headers: new Headers({ 'content-type': 'text/html' }),
      html: ARTICLE_HTML,
    });
    expect(normal).toBeNull();
  });

  it('falls back to the local browser when the server fetch hits a Cloudflare challenge', async () => {
    vi.stubGlobal('fetch', fetchMockReturningArticle(challengeResponse));
    vi.mocked(fetchHtmlWithBrowser).mockResolvedValue({ ok: true, html: ARTICLE_HTML });

    const article = await extractArticleFromUrl(ARTICLE_URL);

    expect(fetchHtmlWithBrowser).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchHtmlWithBrowser).mock.calls[0]?.[0].toString()).toBe(ARTICLE_URL);
    expect(article.title).toContain('Huawei employee in China');
    expect(article.site).toBe('Mothership.SG');
    expect(article.body).toContain(
      'A 22-year-old employee of Chinese tech giant Huawei was found dead after a fall from height on Dec. 21.',
    );
    expect(article.snapshotHtml).toContain('Her family and friends have alleged that she had been bullied at work.');
  });

  it('also detects a 200 challenge page served without the cf-mitigated header', async () => {
    const htmlResponse = vi.fn(
      async (input: string | URL | Request) => {
        const url = requestUrl(input);
        if (url.pathname === '/wp-json/' || url.searchParams.has('rest_route')) {
          return jsonResponse({}, 404);
        }
        return new Response(CHALLENGE_HTML, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=UTF-8' },
        });
      },
    );
    vi.stubGlobal('fetch', htmlResponse);
    vi.mocked(fetchHtmlWithBrowser).mockResolvedValue({ ok: false, reason: '等待人机验证通过超时' });

    await expect(extractArticleFromUrl(ARTICLE_URL)).rejects.toThrow(/人机验证/);
    expect(fetchHtmlWithBrowser).toHaveBeenCalledTimes(1);
  });

  it('explains the failure when the browser fallback cannot pass the challenge', async () => {
    vi.stubGlobal('fetch', fetchMockReturningArticle(challengeResponse));
    vi.mocked(fetchHtmlWithBrowser).mockResolvedValue({ ok: false, reason: '等待人机验证通过超时' });

    await expect(extractArticleFromUrl(ARTICLE_URL)).rejects.toThrow(/人机验证.*手动粘贴/);
  });

  it('keeps the plain HTTP error for non-challenge failures without launching a browser', async () => {
    vi.stubGlobal(
      'fetch',
      fetchMockReturningArticle(
        () =>
          new Response('<html><body>Not found</body></html>', {
            status: 404,
            headers: { 'content-type': 'text/html; charset=UTF-8' },
          }),
      ),
    );

    await expect(extractArticleFromUrl(ARTICLE_URL)).rejects.toThrow('抓取失败（HTTP 404）');
    expect(fetchHtmlWithBrowser).not.toHaveBeenCalled();
  });
});

describe('FlareSolverr fallback', () => {
  function fetchMockRouting(flareResponse: () => Response) {
    return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      void init;
      const url = requestUrl(input);
      if (url.pathname === '/wp-json/' || url.searchParams.has('rest_route')) {
        return jsonResponse({}, 404);
      }
      if (url.toString() === FLARESOLVERR_URL) return flareResponse();
      return challengeResponse();
    });
  }

  it('is tried before the local browser when INGEST_FLARESOLVERR_URL is configured', async () => {
    vi.stubEnv('INGEST_FLARESOLVERR_URL', 'http://127.0.0.1:8191');
    const fetchMock = fetchMockRouting(() => flaresolverrOk(ARTICLE_HTML));
    vi.stubGlobal('fetch', fetchMock);

    const article = await extractArticleFromUrl(ARTICLE_URL);

    expect(article.title).toContain('Huawei employee in China');
    expect(article.body).toContain('A 22-year-old employee');
    expect(fetchHtmlWithBrowser).not.toHaveBeenCalled();

    const flareCall = fetchMock.mock.calls.find(
      ([input]) => requestUrl(input).toString() === FLARESOLVERR_URL,
    );
    expect(flareCall).toBeDefined();
    expect(JSON.parse(String(flareCall?.[1]?.body))).toMatchObject({
      cmd: 'request.get',
      url: ARTICLE_URL,
      maxTimeout: 60_000,
    });
  });

  it('falls back to the local browser when FlareSolverr still returns the challenge page', async () => {
    vi.stubEnv('INGEST_FLARESOLVERR_URL', 'http://127.0.0.1:8191');
    vi.stubGlobal(
      'fetch',
      fetchMockRouting(() => flaresolverrOk(CHALLENGE_HTML, 200, 'Challenge not detected!')),
    );
    vi.mocked(fetchHtmlWithBrowser).mockResolvedValue({ ok: true, html: ARTICLE_HTML });

    const article = await extractArticleFromUrl(ARTICLE_URL);

    expect(fetchHtmlWithBrowser).toHaveBeenCalledTimes(1);
    expect(article.title).toContain('Huawei employee in China');
  });

  it('falls back to the local browser when FlareSolverr reports an error', async () => {
    vi.stubEnv('INGEST_FLARESOLVERR_URL', 'http://127.0.0.1:8191');
    vi.stubGlobal(
      'fetch',
      fetchMockRouting(() => jsonResponse({ status: 'error', message: 'Challenge not solved' }, 500)),
    );
    vi.mocked(fetchHtmlWithBrowser).mockResolvedValue({ ok: true, html: ARTICLE_HTML });

    const article = await extractArticleFromUrl(ARTICLE_URL);

    expect(fetchHtmlWithBrowser).toHaveBeenCalledTimes(1);
    expect(article.title).toContain('Huawei employee in China');
  });

  it('includes both fallback reasons when neither FlareSolverr nor the browser passes', async () => {
    vi.stubEnv('INGEST_FLARESOLVERR_URL', 'http://127.0.0.1:8191');
    vi.stubGlobal(
      'fetch',
      fetchMockRouting(() => jsonResponse({ status: 'error', message: 'Challenge not solved' }, 500)),
    );
    vi.mocked(fetchHtmlWithBrowser).mockResolvedValue({ ok: false, reason: '等待人机验证通过超时' });

    await expect(extractArticleFromUrl(ARTICLE_URL)).rejects.toThrow(
      /FlareSolverr 失败：Challenge not solved；等待人机验证通过超时/,
    );
  });

  it('explains a connection failure and an invalid configured URL', async () => {
    vi.stubEnv('INGEST_FLARESOLVERR_URL', 'http://127.0.0.1:8191');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    await expect(solveWithFlareSolverr(new URL(ARTICLE_URL))).resolves.toEqual({
      ok: false,
      reason: '无法连接 FlareSolverr 服务',
    });

    vi.stubEnv('INGEST_FLARESOLVERR_URL', 'not a url');
    await expect(solveWithFlareSolverr(new URL(ARTICLE_URL))).resolves.toEqual({
      ok: false,
      reason: 'FlareSolverr 地址（INGEST_FLARESOLVERR_URL）配置无效',
    });
  });
});
