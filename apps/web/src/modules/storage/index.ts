import type { StorageAdapter } from './adapter';
import { LocalStorageAdapter } from './local';
import { S3StorageAdapter } from './s3';

type CachedStorage = { signature: string; adapter: StorageAdapter };
let cached: CachedStorage | null = null;

function resolveStorage(): { signature: string; adapter: StorageAdapter } {
  const driver = (process.env.STORAGE_DRIVER ?? 'local').trim().toLowerCase();
  if (driver === 's3') {
    const endpoint = process.env.S3_ENDPOINT?.trim() || '';
    const region = process.env.S3_REGION?.trim() || 'us-east-1';
    const bucket = process.env.S3_BUCKET?.trim() || 'vocaevo-local';
    const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || '';
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() || '';
    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new Error('对象存储配置不完整：需要 S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY');
    }
    const forcePathStyle = (process.env.S3_FORCE_PATH_STYLE ?? 'true').trim().toLowerCase() !== 'false';
    const signature = ['s3', endpoint, region, bucket, accessKeyId, forcePathStyle ? '1' : '0'].join('|');
    return {
      signature,
      adapter: new S3StorageAdapter({ endpoint: endpoint || undefined, region, bucket, accessKeyId, secretAccessKey, forcePathStyle }),
    };
  }
  const baseDir = process.env.LOCAL_STORAGE_DIR?.trim() || '.data/storage';
  return { signature: `local|${baseDir}`, adapter: new LocalStorageAdapter(baseDir) };
}

export function getStorage(): StorageAdapter {
  const resolved = resolveStorage();
  if (!cached || cached.signature !== resolved.signature) cached = resolved;
  return cached.adapter;
}

export function getStorageInfo(): Record<string, string | boolean | null> {
  const driver = (process.env.STORAGE_DRIVER ?? 'local').trim().toLowerCase() === 's3' ? 's3' : 'local';
  if (driver === 's3') {
    return {
      driver,
      endpoint: process.env.S3_ENDPOINT?.trim() || null,
      bucket: process.env.S3_BUCKET?.trim() || 'vocaevo-local',
      forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? 'true').trim().toLowerCase() !== 'false',
    };
  }
  return { driver, baseDir: process.env.LOCAL_STORAGE_DIR?.trim() || '.data/storage' };
}

export type { StorageAdapter, StorageObject } from './adapter';
