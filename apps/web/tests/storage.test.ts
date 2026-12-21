import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalStorageAdapter } from '@/modules/storage/local';
import { S3StorageAdapter } from '@/modules/storage/s3';
import { normalizeStorageKey } from '@/modules/storage/adapter';

const endpoint = process.env.S3_ENDPOINT?.trim();
const bucket = process.env.S3_BUCKET?.trim();
const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();

let s3Available = false;
if (endpoint && bucket && accessKeyId && secretAccessKey) {
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(1500) });
    s3Available = response.status < 500;
  } catch {
    s3Available = false;
  }
}

describe('storage key normalization', () => {
  it('accepts relative keys and strips leading slashes', () => {
    expect(normalizeStorageKey('/users/u1/contents/c1/snapshot.html')).toBe('users/u1/contents/c1/snapshot.html');
  });

  it('rejects traversal and empty keys', () => {
    expect(() => normalizeStorageKey('users/../secret.txt')).toThrow();
    expect(() => normalizeStorageKey('')).toThrow();
    expect(() => normalizeStorageKey('a//b')).toThrow();
  });
});

describe('LocalStorageAdapter', () => {
  let dir = '';
  let adapter: LocalStorageAdapter;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'vocaevo-storage-'));
    adapter = new LocalStorageAdapter(dir);
    await adapter.ensureReady();
  });

  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('puts, reads, checks and deletes objects under the base directory', async () => {
    const key = 'users/u1/contents/c1/snapshot.html';
    await adapter.put(key, '<p>hello snapshot</p>', 'text/html');
    expect(await adapter.exists(key)).toBe(true);
    const object = await adapter.get(key);
    expect(object?.body.toString('utf8')).toBe('<p>hello snapshot</p>');
    await adapter.delete(key);
    expect(await adapter.exists(key)).toBe(false);
    expect(await adapter.get(key)).toBeNull();
  });

  it('lists objects with sizes and supports prefixes', async () => {
    await adapter.put('users/u1/contents/c1/snapshot.html', 'abc', 'text/html');
    await adapter.put('users/u2/audio/a1.mp3', 'hello', 'audio/mpeg');
    expect(await adapter.list()).toEqual([
      { key: 'users/u1/contents/c1/snapshot.html', size: 3 },
      { key: 'users/u2/audio/a1.mp3', size: 5 },
    ]);
    expect(await adapter.list('users/u1/')).toEqual([
      { key: 'users/u1/contents/c1/snapshot.html', size: 3 },
    ]);
    await expect(adapter.list('../outside')).rejects.toThrow();
    await adapter.delete('users/u1/contents/c1/snapshot.html');
    await adapter.delete('users/u2/audio/a1.mp3');
  });
});

describe.skipIf(!s3Available)('S3StorageAdapter against local Silo (S3-compatible POC)', () => {
  let adapter: S3StorageAdapter;

  beforeAll(async () => {
    adapter = new S3StorageAdapter({
      endpoint: endpoint!,
      region: process.env.S3_REGION?.trim() || 'us-east-1',
      bucket: bucket!,
      accessKeyId: accessKeyId!,
      secretAccessKey: secretAccessKey!,
      forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? 'true').trim().toLowerCase() !== 'false',
    });
    await adapter.ensureReady();
  });

  it('supports put / exists / get / presigned URL / delete', async () => {
    const key = `tests/${randomUUID()}/hello.txt`;
    await adapter.put(key, 'hello silo', 'text/plain; charset=utf-8');
    expect(await adapter.exists(key)).toBe(true);
    expect(await adapter.list(`tests/`)).toEqual(
      expect.arrayContaining([expect.objectContaining({ key, size: 10 })]),
    );
    const object = await adapter.get(key);
    expect(object?.body.toString('utf8')).toBe('hello silo');
    const signed = await adapter.getSignedUrl!(key, 60);
    expect(signed).toContain('X-Amz-Signature=');
    const response = await fetch(signed);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('hello silo');
    await adapter.delete(key);
    expect(await adapter.exists(key)).toBe(false);
    expect(await adapter.get(key)).toBeNull();
  });
});
