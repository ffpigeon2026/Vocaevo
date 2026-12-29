import { getStorage } from '@/modules/storage';
import type { ContentImage } from '@/shared/types';
import { ingestFetch } from './http';

const MAX_LOCALIZED_IMAGES = 20;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

type DownloadedImage = { body: Buffer; contentType: string; ext: string };

async function downloadImage(src: string): Promise<DownloadedImage | null> {
  try {
    const response = await ingestFetch(new URL(src), {
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8',
        'User-Agent': 'VocaevoBot/0.1 (+https://vocaevo.local; reading prototype)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const ext = IMAGE_EXTENSIONS[contentType];
    if (!ext) return null;
    const body = Buffer.from(await response.arrayBuffer());
    if (!body.length || body.length > MAX_IMAGE_BYTES) return null;
    return { body, contentType, ext };
  } catch (error) {
    console.warn(
      '[ingest] image download failed:',
      src,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * 把文章正文中的插图下载到对象存储；下载失败或超出限制的图片保留原始地址。
 */
export async function localizeContentImages(
  userId: string,
  contentId: string,
  images: ContentImage[],
): Promise<ContentImage[]> {
  const storage = getStorage();
  return Promise.all(
    images.map(async (image, index): Promise<ContentImage> => {
      if (index >= MAX_LOCALIZED_IMAGES || !/^https?:\/\//i.test(image.src)) return image;
      const downloaded = await downloadImage(image.src);
      if (!downloaded) return image;
      try {
        const key = `users/${userId}/contents/${contentId}/images/${index}.${downloaded.ext}`;
        await storage.put(key, downloaded.body, downloaded.contentType);
        return { ...image, storageKey: key, contentType: downloaded.contentType };
      } catch (error) {
        console.warn(
          '[ingest] image store failed:',
          image.src,
          error instanceof Error ? error.message : error,
        );
        return image;
      }
    }),
  );
}
