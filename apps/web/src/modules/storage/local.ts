import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  normalizeStorageKey,
  normalizeStoragePrefix,
  type StorageAdapter,
  type StorageObject,
  type StorageObjectInfo,
} from './adapter';

export class LocalStorageAdapter implements StorageAdapter {
  readonly driver = 'local' as const;
  readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(/*turbopackIgnore: true*/ baseDir || '.data/storage');
  }

  private resolve(key: string): string {
    const clean = normalizeStorageKey(key);
    const target = path.resolve(this.baseDir, clean);
    if (target !== this.baseDir && !target.startsWith(this.baseDir + path.sep)) {
      throw new Error('对象存储路径越界');
    }
    return target;
  }

  async ensureReady(): Promise<void> {
    await mkdir(this.baseDir, { recursive: true });
  }

  async put(key: string, body: Buffer | Uint8Array | string, contentType?: string): Promise<void> {
    // Local filesystem has no metadata store yet; contentType is accepted for interface parity.
    void contentType;
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true });
    const data = typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body);
    await writeFile(target, data);
  }

  async get(key: string): Promise<StorageObject | null> {
    const target = this.resolve(key);
    try {
      const body = await readFile(target);
      return { body, contentType: null };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const target = this.resolve(key);
    try {
      await unlink(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      const info = await stat(this.resolve(key));
      return info.isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  async list(prefix = ''): Promise<StorageObjectInfo[]> {
    const cleanPrefix = normalizeStoragePrefix(prefix);
    const results: StorageObjectInfo[] = [];
    const walk = async (dir: string, relativeDir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
      for (const entry of entries) {
        // Never follow symlinks out of the storage directory.
        if (entry.isSymbolicLink()) continue;
        const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
        const absolute = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(absolute, relative);
        } else if (entry.isFile()) {
          if (cleanPrefix && !relative.startsWith(cleanPrefix)) continue;
          const info = await stat(absolute);
          results.push({ key: relative, size: info.size });
        }
      }
    };
    await walk(this.baseDir, '');
    return results.sort((a, b) => a.key.localeCompare(b.key));
  }
}
