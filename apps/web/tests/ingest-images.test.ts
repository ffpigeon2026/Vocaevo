import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContentImage } from '@/shared/types';

const putMock = vi.fn(async () => undefined);
const ingestFetchMock = vi.fn();

vi.mock('@/modules/storage', () => ({
  getStorage: () => ({ put: putMock }),
}));
vi.mock('@/modules/ingest/http', () => ({
  ingestFetch: (...args: unknown[]) => ingestFetchMock(...args),
}));

import { localizeContentImages } from '@/modules/ingest/images';

const images: ContentImage[] = [
  {
    src: 'https://img.example/photo.jpg',
    alt: 'Photo',
    caption: 'Caption',
    afterParagraph: 1,
  },
  {
    src: 'https://img.example/not-an-image',
    alt: null,
    caption: null,
    afterParagraph: 2,
  },
  {
    src: 'https://img.example/too-large.png',
    alt: null,
    caption: null,
    afterParagraph: 3,
  },
];

afterEach(() => {
  putMock.mockClear();
  ingestFetchMock.mockReset();
});

describe('content image localization', () => {
  it('stores downloaded images and keeps original URLs as fallback', async () => {
    ingestFetchMock.mockImplementation(async (url: URL) => {
      if (url.toString().endsWith('/photo.jpg')) {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg; charset=binary' },
        });
      }
      if (url.toString().endsWith('/not-an-image')) {
        return new Response('<html>not an image</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response(new Uint8Array(8 * 1024 * 1024 + 1), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    });

    const result = await localizeContentImages('user-1', 'content-1', images);

    expect(result[0]).toMatchObject({
      src: 'https://img.example/photo.jpg',
      storageKey: 'users/user-1/contents/content-1/images/0.jpg',
      contentType: 'image/jpeg',
      alt: 'Photo',
      caption: 'Caption',
      afterParagraph: 1,
    });
    expect(result[1]).toMatchObject({ src: 'https://img.example/not-an-image' });
    expect(result[1]?.storageKey).toBeUndefined();
    expect(result[2]?.storageKey).toBeUndefined();
    expect(putMock).toHaveBeenCalledTimes(1);
  });
});
