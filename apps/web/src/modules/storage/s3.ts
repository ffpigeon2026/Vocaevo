import { createRequire } from 'node:module';
import path from 'node:path';
import type { S3Client } from '@aws-sdk/client-s3';
import {
  isNotFoundError,
  normalizeStorageKey,
  normalizeStoragePrefix,
  type StorageAdapter,
  type StorageObject,
  type StorageObjectInfo,
} from './adapter';

/**
 * Load the AWS SDK through Node's own resolver. Turbopack's dev server
 * externalizes the SDK under a hashed package name on Windows, which can fail
 * to resolve (especially when node_modules was just installed); resolving the
 * real package at runtime avoids that generated alias entirely.
 */
function loadAppModule<T>(specifier: string): T {
  const candidates = [
    path.join(process.cwd(), 'package.json'),
    path.join(process.cwd(), 'apps', 'web', 'package.json'),
  ];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return createRequire(candidate)(specifier) as T;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

const {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client: RuntimeS3Client,
} = loadAppModule<typeof import('@aws-sdk/client-s3')>('@aws-sdk/client-s3');
const { getSignedUrl } = loadAppModule<typeof import('@aws-sdk/s3-request-presigner')>(
  '@aws-sdk/s3-request-presigner',
);

export type S3StorageOptions = {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

/**
 * S3-compatible adapter for local Silo and Cloudflare R2 (or AWS S3).
 * Uses only portable object operations so the same code can move between them.
 */
export class S3StorageAdapter implements StorageAdapter {
  readonly driver = 's3' as const;
  readonly bucket: string;
  readonly endpoint: string | null;
  private readonly client: S3Client;

  constructor(options: S3StorageOptions) {
    this.bucket = options.bucket;
    this.endpoint = options.endpoint ?? null;
    this.client = new RuntimeS3Client({
      region: options.region,
      endpoint: options.endpoint || undefined,
      forcePathStyle: options.forcePathStyle,
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
      // R2 / Silo are happier when the SDK only sends checksums when required.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async ensureReady(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      if (isNotFoundError(error) || (error as { name?: string }).name === 'NoSuchBucket') {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        return;
      }
      throw error;
    }
  }

  async put(key: string, body: Buffer | Uint8Array | string, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: normalizeStorageKey(key),
        Body: typeof body === 'string' ? Buffer.from(body, 'utf8') : body,
        ContentType: contentType,
      }),
    );
  }

  async get(key: string): Promise<StorageObject | null> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: normalizeStorageKey(key) }),
      );
      if (!result.Body) return null;
      const bytes = await result.Body.transformToByteArray();
      return { body: Buffer.from(bytes), contentType: result.ContentType ?? null };
    } catch (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: normalizeStorageKey(key) }));
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: normalizeStorageKey(key) }));
      return true;
    } catch (error) {
      if (isNotFoundError(error)) return false;
      throw error;
    }
  }

  async list(prefix = ''): Promise<StorageObjectInfo[]> {
    const cleanPrefix = normalizeStoragePrefix(prefix);
    const results: StorageObjectInfo[] = [];
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: cleanPrefix || undefined,
          ContinuationToken: continuationToken,
        }),
      );
      for (const item of page.Contents ?? []) {
        if (item.Key) results.push({ key: item.Key, size: item.Size ?? 0 });
      }
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
    return results.sort((a, b) => a.key.localeCompare(b.key));
  }

  async getSignedUrl(key: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: normalizeStorageKey(key) }), {
      expiresIn: Math.max(30, Math.min(expiresInSeconds, 7 * 24 * 3600)),
    });
  }
}
