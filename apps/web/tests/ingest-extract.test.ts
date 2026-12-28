import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractArticleFromUrl } from '@/modules/ingest/extract';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('URL safety in extractArticleFromUrl', () => {
  it('blocks loopback, private-network and link-local addresses before any network call', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const url of [
      'http://127.0.0.1/blocked',
      'http://10.0.0.5/blocked',
      'http://192.168.1.10/blocked',
      'http://172.16.0.1/blocked',
      'http://169.254.169.254/latest/meta-data/',
      'http://localhost/blocked',
      'http://localhost./blocked',
      'http://[::1]/blocked',
      'http://printer.local/blocked',
      'http://0.0.0.0/blocked',
    ]) {
      await expect(extractArticleFromUrl(url), url).rejects.toThrow(/不能抓取本地或内网地址/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows public hosts through to the fetch pipeline', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('stop-at-fetch');
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(extractArticleFromUrl('https://example.com/article')).rejects.toThrow(
      'stop-at-fetch',
    );
    expect(fetchMock).toHaveBeenCalled();
  });
});
