export type StorageObject = {
  body: Buffer;
  contentType: string | null;
};

export type StorageObjectInfo = {
  key: string;
  size: number;
};

export interface StorageAdapter {
  readonly driver: 'local' | 's3';
  /** Prepare storage (create base directory or bucket). Safe to call repeatedly. */
  ensureReady(): Promise<void>;
  put(key: string, body: Buffer | Uint8Array | string, contentType: string): Promise<void>;
  get(key: string): Promise<StorageObject | null>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** List objects (optionally under a key prefix), sorted by key. Used by migration/backup tools. */
  list(prefix?: string): Promise<StorageObjectInfo[]>;
  getSignedUrl?(key: string, expiresInSeconds: number): Promise<string>;
}

/**
 * Object keys are relative, slash-separated paths without traversal segments.
 * They are not user input directly: services build keys from server-side ids.
 */
export function normalizeStorageKey(key: string): string {
  const clean = key.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.length > 1024) throw new Error('无效的对象存储 key');
  const segments = clean.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..' || s.includes('\0'))) {
    throw new Error('无效的对象存储 key');
  }
  return clean;
}

/**
 * Listing prefixes are slash-separated and may end with '/', but never contain
 * traversal segments. An empty prefix means "the whole bucket".
 */
export function normalizeStoragePrefix(prefix: string | undefined): string {
  const clean = (prefix ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean) return '';
  if (clean.length > 1024 || clean.includes('\0')) throw new Error('无效的对象存储前缀');
  const segments = clean.replace(/\/+$/, '').split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) throw new Error('无效的对象存储前缀');
  return clean;
}

export function isNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    err.$metadata?.httpStatusCode === 404 ||
    err.name === 'NotFound' ||
    err.name === 'NoSuchKey' ||
    err.Code === 'NoSuchKey' ||
    err.Code === 'NotFound'
  );
}
