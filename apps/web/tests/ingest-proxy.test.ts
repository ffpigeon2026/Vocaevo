import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearIngestProxyCache,
  ingestFetch,
  matchesNoProxy,
  parseWindowsProxyServer,
} from '@/modules/ingest/http';

const PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'http_proxy',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
  'NO_PROXY',
  'no_proxy',
];

function clearProxyEnv(): void {
  for (const key of PROXY_ENV_KEYS) delete process.env[key];
}

beforeEach(() => {
  clearProxyEnv();
  clearIngestProxyCache();
});

afterEach(() => {
  clearProxyEnv();
  clearIngestProxyCache();
  vi.unstubAllGlobals();
});

describe('ingest proxy resolution', () => {
  it('parses Windows ProxyServer in host:port and per-scheme forms', () => {
    expect(parseWindowsProxyServer('127.0.0.1:10801', 'https:')).toBe(
      'http://127.0.0.1:10801/',
    );
    expect(parseWindowsProxyServer('127.0.0.1:10801', 'http:')).toBe(
      'http://127.0.0.1:10801/',
    );
    expect(
      parseWindowsProxyServer('http=127.0.0.1:8080;https=127.0.0.1:8443', 'https:'),
    ).toBe('http://127.0.0.1:8443/');
    expect(
      parseWindowsProxyServer('http=127.0.0.1:8080;https=127.0.0.1:8443', 'http:'),
    ).toBe('http://127.0.0.1:8080/');
    expect(parseWindowsProxyServer('   ', 'https:')).toBeNull();
  });

  it('matches NO_PROXY host entries and suffixes', () => {
    expect(matchesNoProxy('example.com', 'example.com')).toBe(true);
    expect(matchesNoProxy('news.example.com', '.example.com')).toBe(true);
    expect(matchesNoProxy('example.com', 'other.com,example.com')).toBe(true);
    expect(matchesNoProxy('example.com', 'notexample.com')).toBe(false);
    expect(matchesNoProxy('example.com', '*')).toBe(true);
    expect(matchesNoProxy('example.com', null)).toBe(false);
  });

  it('injects a proxy dispatcher from proxy env vars and keeps other init fields', async () => {
    process.env.HTTPS_PROXY = 'http://127.0.0.1:10801';
    const fetchMock = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);

    const response = await ingestFetch(new URL('https://www.bbc.com/news/articles/x'), {
      headers: { 'User-Agent': 'test' },
      signal: AbortSignal.timeout(5_000),
    });

    expect(response.status).toBe(200);
    const calls = fetchMock.mock.calls as unknown as Array<
      [string, RequestInit & { dispatcher?: unknown }]
    >;
    const [input, init] = calls[0]!;
    expect(input).toBe('https://www.bbc.com/news/articles/x');
    expect(init.dispatcher).toBeDefined();
    expect(init.headers).toEqual({ 'User-Agent': 'test' });
  });

  it('skips the proxy when NO_PROXY matches the target host', async () => {
    process.env.HTTPS_PROXY = 'http://127.0.0.1:10801';
    process.env.NO_PROXY = 'example.com';
    const fetchMock = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);

    await ingestFetch(new URL('https://news.example.com/story'), {});
    await ingestFetch(new URL('https://www.bbc.com/news/articles/x'), {});

    const calls = fetchMock.mock.calls as unknown as Array<
      [string, RequestInit & { dispatcher?: unknown }]
    >;
    expect(calls[0]?.[1].dispatcher).toBeUndefined();
    expect(calls[1]?.[1].dispatcher).toBeDefined();
  });
});
