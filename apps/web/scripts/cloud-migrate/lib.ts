import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import {
  normalizeStorageKey,
  type StorageAdapter,
  type StorageObjectInfo,
} from '../../src/modules/storage/adapter';
import { LocalStorageAdapter } from '../../src/modules/storage/local';
import { S3StorageAdapter } from '../../src/modules/storage/s3';

export type Db = postgres.Sql;
export type Queryable = postgres.Sql | postgres.TransactionSql;
export type Progress = (message: string) => void;
export type Env = Record<string, string | undefined>;

export const BUNDLE_FORMAT = 'vocaevo-cloud-migration';
export const BUNDLE_FORMAT_VERSION = 1;
/** Ephemeral login sessions are intentionally not migrated. */
export const SKIPPED_TABLES: readonly string[] = ['sessions'];
/** Migration bookkeeping table; schema migrations are applied from bundle/schema. */
export const META_TABLES: readonly string[] = ['_migrations'];

const SAMPLE_LIMIT = 5;
const INSERT_CHUNK_ROWS = 500;
const INSERT_CHUNK_CHARS = 2 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sha256Hex(input: string | Buffer | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

export async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

/** Quote a plain SQL identifier; only [A-Za-z_][A-Za-z0-9_]* is accepted. */
export function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`不支持的数据库标识符: ${name}`);
  }
  return `"${name}"`;
}

/** Resolve a bundle-relative path, refusing absolute paths and traversal segments. */
export function resolveInside(baseDir: string, relativePath: string): string {
  const clean = relativePath.replace(/\\/g, '/');
  if (!clean || clean.startsWith('/') || /^[A-Za-z]:/.test(clean) || clean.includes('\0')) {
    throw new Error(`非法的 bundle 路径: ${relativePath}`);
  }
  const segments = clean.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`非法的 bundle 路径: ${relativePath}`);
  }
  const base = path.resolve(baseDir);
  const target = path.resolve(base, ...segments);
  if (!target.startsWith(base + path.sep)) {
    throw new Error(`bundle 路径越界: ${relativePath}`);
  }
  return target;
}

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
};

export function inferContentType(key: string): string {
  return CONTENT_TYPE_BY_EXTENSION[path.posix.extname(key).toLowerCase()] ?? 'application/octet-stream';
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export type StorageConfig =
  | { driver: 'local'; baseDir: string }
  | {
      driver: 's3';
      endpoint: string | null;
      region: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      forcePathStyle: boolean;
    };

export type StorageDescriptor =
  | { driver: 'local'; baseDir: string }
  | { driver: 's3'; endpoint: string | null; bucket: string; region: string; forcePathStyle: boolean };

function envValue(env: Env, name: string): string {
  return env[name]?.trim() ?? '';
}

function s3StorageConfig(env: Env, prefix: '' | 'TARGET_'): StorageConfig {
  const get = (name: string) => envValue(env, `${prefix}${name}`);
  const bucket = get('S3_BUCKET');
  const accessKeyId = get('S3_ACCESS_KEY_ID');
  const secretAccessKey = get('S3_SECRET_ACCESS_KEY');
  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      `对象存储配置不完整：缺少 ${prefix}S3_BUCKET / ${prefix}S3_ACCESS_KEY_ID / ${prefix}S3_SECRET_ACCESS_KEY`,
    );
  }
  return {
    driver: 's3',
    endpoint: get('S3_ENDPOINT') || null,
    region: get('S3_REGION') || (prefix ? 'auto' : 'us-east-1'),
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: (get('S3_FORCE_PATH_STYLE') || 'true').toLowerCase() !== 'false',
  };
}

/** Local/source object storage, read from the existing STORAGE_* / S3_* variables. */
export function sourceStorageConfig(env: Env = process.env): StorageConfig {
  const driver = (envValue(env, 'STORAGE_DRIVER') || 'local').toLowerCase();
  if (driver === 's3') return s3StorageConfig(env, '');
  if (driver === 'local') {
    return { driver: 'local', baseDir: envValue(env, 'LOCAL_STORAGE_DIR') || '.data/storage' };
  }
  throw new Error(`不支持的 STORAGE_DRIVER: ${driver}`);
}

/** Cloud/target object storage, read from the TARGET_* variables (.env.cloud.local). */
export function targetStorageConfig(env: Env = process.env): StorageConfig {
  const driver = envValue(env, 'TARGET_STORAGE_DRIVER').toLowerCase();
  if (!driver) {
    throw new Error('缺少 TARGET_STORAGE_DRIVER：请在 .env.cloud.local 中设置 s3 或 local');
  }
  if (driver === 's3') return s3StorageConfig(env, 'TARGET_');
  if (driver === 'local') {
    return {
      driver: 'local',
      baseDir: envValue(env, 'TARGET_LOCAL_STORAGE_DIR') || '.data/target-storage',
    };
  }
  throw new Error(`不支持的 TARGET_STORAGE_DRIVER: ${driver}`);
}

export function createStorageAdapter(config: StorageConfig): StorageAdapter {
  if (config.driver === 'local') return new LocalStorageAdapter(config.baseDir);
  return new S3StorageAdapter({
    endpoint: config.endpoint ?? undefined,
    region: config.region,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    forcePathStyle: config.forcePathStyle,
  });
}

/** Safe-to-print storage info without credentials. */
export function describeStorage(config: StorageConfig): StorageDescriptor {
  if (config.driver === 'local') return { driver: 'local', baseDir: config.baseDir };
  return {
    driver: 's3',
    endpoint: config.endpoint,
    bucket: config.bucket,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
  };
}

export function sourceDatabaseUrl(env: Env = process.env): string {
  return (
    envValue(env, 'SOURCE_DATABASE_URL') ||
    envValue(env, 'MIGRATION_DATABASE_URL') ||
    'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo'
  );
}

export function targetDatabaseUrl(env: Env = process.env): string {
  const url = envValue(env, 'TARGET_DATABASE_URL');
  if (!url) {
    throw new Error(
      '缺少 TARGET_DATABASE_URL：请复制 .env.cloud.example 为 .env.cloud.local 并填写云端数据库连接串',
    );
  }
  return url;
}

/** Connection string without credentials, safe to print. */
export function describeDatabaseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return '<无法解析的数据库连接串>';
  }
}

/** Comparable database identity (host/port/database) without credentials. */
export function databaseIdentity(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.toLowerCase()}:${parsed.port || '5432'}/${parsed.pathname.replace(/^\//, '').toLowerCase()}`;
  } catch {
    return url;
  }
}

// ---------------------------------------------------------------------------
// CLI arguments
// ---------------------------------------------------------------------------

export const COMMANDS = ['export', 'plan', 'import', 'verify'] as const;
export type CommandName = (typeof COMMANDS)[number];

export type CliOptions = {
  help: boolean;
  command?: CommandName;
  bundleDir?: string;
  outDir?: string;
  prefix?: string;
  apply: boolean;
  merge: boolean;
  overwriteObjects: boolean;
  skipObjects: boolean;
  migrate: boolean;
  strict: boolean;
  sourceEnv?: string;
  targetEnv?: string;
};

export const USAGE = `用法: tsx scripts/cloud-migrate.ts <command> [options]

命令:
  export [--out <dir>] [--prefix <key-prefix>] [--skip-objects]
      把本地 Postgres 数据、对象存储文件与 schema 迁移打包成可离线携带的 bundle。
      默认输出到 .data/cloud-migration/<时间戳>。
  plan <bundleDir> [--merge] [--overwrite-objects] [--skip-objects] [--no-migrate]
      只读预检：对比 bundle 与云端目标库/目标存储，列出缺失与冲突，不写入任何数据。
  import <bundleDir> [--apply] [--merge] [--overwrite-objects] [--skip-objects] [--no-migrate]
      导入到云端。默认只做预检（dry-run）；加 --apply 才会写目标库与目标存储。
  verify <bundleDir> [--skip-objects] [--strict]
      校验目标库逐行内容哈希与目标对象 SHA-256；--strict 要求目标没有多余行。

通用选项:
  --source-env <file>   源环境变量文件（默认 .env.local）
  --target-env <file>   目标环境变量文件（默认 .env.cloud.local）
  -h, --help            显示本帮助

环境变量:
  源库: SOURCE_DATABASE_URL 或 MIGRATION_DATABASE_URL（owner/admin 连接）
  源存储: STORAGE_DRIVER / LOCAL_STORAGE_DIR / S3_*（与本地应用一致）
  目标库: TARGET_DATABASE_URL（云上 owner/admin 连接，直连或会话池）
  目标存储: TARGET_STORAGE_DRIVER=s3|local 与 TARGET_S3_* / TARGET_LOCAL_STORAGE_DIR
`;

export function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    help: false,
    apply: false,
    merge: false,
    overwriteObjects: false,
    skipObjects: false,
    migrate: true,
    strict: false,
  };
  const positionals: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--apply') {
      options.apply = true;
      continue;
    }
    if (arg === '--merge') {
      options.merge = true;
      continue;
    }
    if (arg === '--overwrite-objects') {
      options.overwriteObjects = true;
      continue;
    }
    if (arg === '--skip-objects') {
      options.skipObjects = true;
      continue;
    }
    if (arg === '--no-migrate') {
      options.migrate = false;
      continue;
    }
    if (arg === '--strict') {
      options.strict = true;
      continue;
    }
    if (arg.startsWith('--') || arg === '-o') {
      if (!['--out', '-o', '--prefix', '--source-env', '--target-env'].includes(arg)) {
        throw new Error(`未知选项: ${arg}`);
      }
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`选项 ${arg} 需要一个参数值`);
      index += 1;
      switch (arg) {
        case '--out':
        case '-o':
          options.outDir = value;
          break;
        case '--prefix':
          options.prefix = value;
          break;
        case '--source-env':
          options.sourceEnv = value;
          break;
        case '--target-env':
          options.targetEnv = value;
          break;
        default:
          throw new Error(`未知选项: ${arg}`);
      }
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) throw new Error(`未知选项: ${arg}`);
    positionals.push(arg);
  }

  if (options.help) {
    if (positionals.length > 0 && (COMMANDS as readonly string[]).includes(positionals[0] ?? '')) {
      options.command = positionals[0] as CommandName;
    }
    return options;
  }

  const command = positionals.shift();
  if (!command) throw new Error('缺少命令（export / plan / import / verify）');
  if (!(COMMANDS as readonly string[]).includes(command)) throw new Error(`未知命令: ${command}`);
  options.command = command as CommandName;

  if (options.command === 'export') {
    if (positionals.length > 1) throw new Error('export 最多接受一个位置参数（输出目录）');
    if (positionals.length === 1 && !options.outDir) options.outDir = positionals[0];
    return options;
  }

  if (positionals.length === 0) throw new Error(`${options.command} 需要 <bundleDir> 参数`);
  if (positionals.length > 1) throw new Error(`${options.command} 只接受一个 <bundleDir> 参数`);
  options.bundleDir = positionals[0];
  return options;
}

// ---------------------------------------------------------------------------
// Manifest / bundle
// ---------------------------------------------------------------------------

export type ManifestTable = {
  name: string;
  file: string;
  rows: number;
  sha256: string;
  primaryKey: string[];
};

export type ManifestObject = {
  key: string;
  file: string;
  size: number;
  sha256: string;
  contentType: string;
};

export type ManifestSchemaFile = {
  name: string;
  file: string;
  sha256: string;
};

export type Manifest = {
  format: typeof BUNDLE_FORMAT;
  formatVersion: number;
  createdAt: string;
  appEnv: string | null;
  source: {
    database: string;
    storage: unknown;
  };
  schemaFiles: ManifestSchemaFile[];
  tables: ManifestTable[];
  objects: ManifestObject[];
  skipped: { table: string; rows: number; reason: string }[];
  warnings: string[];
  totals: { rows: number; objects: number; objectBytes: number };
  hashAlgorithm: 'sha256';
};

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`manifest 字段 ${field} 应为字符串`);
  return value;
}

function requireInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`manifest 字段 ${field} 应为非负整数`);
  }
  return value;
}

export async function readManifest(bundleDir: string): Promise<Manifest> {
  const manifestPath = path.join(bundleDir, 'manifest.json');
  let raw: string;
  try {
    raw = await readFile(manifestPath, 'utf8');
  } catch {
    throw new Error(`找不到 manifest.json：${path.resolve(bundleDir)} 不是有效的迁移 bundle 目录`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('manifest.json 不是有效的 JSON');
  }
  if (!isRecord(data)) throw new Error('manifest.json 结构无效');
  if (data.format !== BUNDLE_FORMAT) {
    throw new Error(`不支持的 bundle 格式: ${String(data.format)}`);
  }
  if (data.formatVersion !== BUNDLE_FORMAT_VERSION) {
    throw new Error(`不支持的 bundle 版本: ${String(data.formatVersion)}`);
  }
  if (!Array.isArray(data.schemaFiles)) throw new Error('manifest 字段 schemaFiles 应为数组');
  if (!Array.isArray(data.tables)) throw new Error('manifest 字段 tables 应为数组');
  if (!Array.isArray(data.objects)) throw new Error('manifest 字段 objects 应为数组');

  const schemaFiles: ManifestSchemaFile[] = data.schemaFiles.map((item, index) => {
    if (!isRecord(item)) throw new Error(`manifest.schemaFiles[${index}] 无效`);
    return {
      name: requireString(item.name, `schemaFiles[${index}].name`),
      file: requireString(item.file, `schemaFiles[${index}].file`),
      sha256: requireString(item.sha256, `schemaFiles[${index}].sha256`),
    };
  });

  const tables: ManifestTable[] = data.tables.map((item, index) => {
    if (!isRecord(item)) throw new Error(`manifest.tables[${index}] 无效`);
    if (!Array.isArray(item.primaryKey) || item.primaryKey.some((col) => typeof col !== 'string')) {
      throw new Error(`manifest.tables[${index}].primaryKey 应为字符串数组`);
    }
    return {
      name: requireString(item.name, `tables[${index}].name`),
      file: requireString(item.file, `tables[${index}].file`),
      rows: requireInteger(item.rows, `tables[${index}].rows`),
      sha256: requireString(item.sha256, `tables[${index}].sha256`),
      primaryKey: item.primaryKey as string[],
    };
  });

  const objects: ManifestObject[] = data.objects.map((item, index) => {
    if (!isRecord(item)) throw new Error(`manifest.objects[${index}] 无效`);
    return {
      key: requireString(item.key, `objects[${index}].key`),
      file: requireString(item.file, `objects[${index}].file`),
      size: requireInteger(item.size, `objects[${index}].size`),
      sha256: requireString(item.sha256, `objects[${index}].sha256`),
      contentType: requireString(item.contentType, `objects[${index}].contentType`),
    };
  });

  const skipped = Array.isArray(data.skipped)
    ? data.skipped.map((item, index) => {
        if (!isRecord(item)) throw new Error(`manifest.skipped[${index}] 无效`);
        return {
          table: requireString(item.table, `skipped[${index}].table`),
          rows: requireInteger(item.rows, `skipped[${index}].rows`),
          reason: requireString(item.reason, `skipped[${index}].reason`),
        };
      })
    : [];
  const warnings = Array.isArray(data.warnings)
    ? data.warnings.filter((item): item is string => typeof item === 'string')
    : [];
  const source = isRecord(data.source) ? data.source : {};
  const appEnv = typeof data.appEnv === 'string' ? data.appEnv : null;
  const createdAt = typeof data.createdAt === 'string' ? data.createdAt : '';

  return {
    format: BUNDLE_FORMAT,
    formatVersion: BUNDLE_FORMAT_VERSION,
    createdAt,
    appEnv,
    source: {
      database: typeof source.database === 'string' ? source.database : '未知',
      storage: source.storage ?? null,
    },
    schemaFiles,
    tables,
    objects,
    skipped,
    warnings,
    totals: {
      rows: tables.reduce((sum, table) => sum + table.rows, 0),
      objects: objects.length,
      objectBytes: objects.reduce((sum, object) => sum + object.size, 0),
    },
    hashAlgorithm: 'sha256',
  };
}

async function inspectNdjsonFile(filePath: string): Promise<{ sha256: string; rows: number }> {
  const hash = createHash('sha256');
  let rows = 0;
  let any = false;
  let lastByte = 0;
  for await (const chunk of createReadStream(filePath)) {
    const buffer = chunk as Buffer;
    any = true;
    hash.update(buffer);
    for (let index = 0; index < buffer.length; index += 1) {
      if (buffer[index] === 10) rows += 1;
    }
    lastByte = buffer[buffer.length - 1] ?? lastByte;
  }
  if (any && lastByte !== 10) {
    throw new Error(`NDJSON 文件末尾缺少换行: ${filePath}`);
  }
  return { sha256: hash.digest('hex'), rows };
}

/**
 * Validates manifest structure, file checksums, row counts and object checksums.
 * Does not modify the bundle or touch any target.
 */
export async function verifyBundle(bundleDir: string): Promise<{ manifest: Manifest; bundleDir: string }> {
  const dir = path.resolve(bundleDir);
  const manifest = await readManifest(dir);
  const problems: string[] = [];

  const schemaNames = new Set<string>();
  for (const file of manifest.schemaFiles) {
    if (schemaNames.has(file.name)) problems.push(`schema 迁移重名: ${file.name}`);
    schemaNames.add(file.name);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file.name) || file.name.includes('..')) {
      problems.push(`非法的 schema 文件名: ${file.name}`);
      continue;
    }
    try {
      const actual = await sha256File(resolveInside(dir, file.file));
      if (actual !== file.sha256) problems.push(`schema 文件校验和不匹配: ${file.file}`);
    } catch (error) {
      problems.push(`schema 文件不可读: ${file.file} (${errorMessage(error)})`);
    }
  }

  const tableNames = new Set<string>();
  for (const table of manifest.tables) {
    if (tableNames.has(table.name)) problems.push(`表名重复: ${table.name}`);
    tableNames.add(table.name);
    if (SKIPPED_TABLES.includes(table.name) || META_TABLES.includes(table.name)) {
      problems.push(`bundle 不应包含表 ${table.name}`);
      continue;
    }
    try {
      quoteIdent(table.name);
    } catch {
      problems.push(`非法的表名: ${table.name}`);
      continue;
    }
    if (table.primaryKey.length === 0) problems.push(`表 ${table.name} 缺少主键信息`);
    for (const column of table.primaryKey) {
      try {
        quoteIdent(column);
      } catch {
        problems.push(`表 ${table.name} 的主键列名非法: ${column}`);
      }
    }
    try {
      const info = await inspectNdjsonFile(resolveInside(dir, table.file));
      if (info.sha256 !== table.sha256) problems.push(`数据文件校验和不匹配: ${table.file}`);
      if (info.rows !== table.rows) {
        problems.push(`数据文件行数不匹配: ${table.file}（期望 ${table.rows}，实际 ${info.rows}）`);
      }
    } catch (error) {
      problems.push(`数据文件不可用: ${table.file} (${errorMessage(error)})`);
    }
  }

  const objectKeys = new Set<string>();
  for (const object of manifest.objects) {
    try {
      const key = normalizeStorageKey(object.key);
      if (key !== object.key) problems.push(`对象 key 未规范化: ${object.key}`);
    } catch {
      problems.push(`非法的对象 key: ${object.key}`);
    }
    if (objectKeys.has(object.key)) problems.push(`对象 key 重复: ${object.key}`);
    objectKeys.add(object.key);
    try {
      const full = resolveInside(dir, object.file);
      const info = await stat(full);
      if (!info.isFile()) {
        problems.push(`对象文件不是普通文件: ${object.file}`);
        continue;
      }
      if (info.size !== object.size) problems.push(`对象文件大小不匹配: ${object.file}`);
      const actual = await sha256File(full);
      if (actual !== object.sha256) problems.push(`对象文件校验和不匹配: ${object.file}`);
    } catch (error) {
      problems.push(`对象文件不可用: ${object.file} (${errorMessage(error)})`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`Bundle 校验失败 (${dir}):\n- ${problems.join('\n- ')}`);
  }
  return { manifest, bundleDir: dir };
}

export async function* readNdjsonLines(filePath: string): AsyncGenerator<string> {
  const stream = createReadStream(filePath, { encoding: 'utf8' });
  let rest = '';
  for await (const chunk of stream) {
    const text = rest + (chunk as string);
    const lines = text.split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) yield line;
    }
  }
  if (rest.length > 0) yield rest;
}

export function parseRowLine(line: string, source: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error(`无效的 NDJSON 行（${source}）`);
  }
  if (!isRecord(parsed)) throw new Error(`NDJSON 行不是对象（${source}）`);
  return parsed;
}

export function rowKey(row: Record<string, unknown>, primaryKey: string[]): string {
  const values: unknown[] = [];
  for (const column of primaryKey) {
    if (!(column in row)) throw new Error(`行数据缺少主键列 ${column}`);
    values.push(row[column]);
  }
  return JSON.stringify(values);
}

function displayRowKey(key: string): string {
  try {
    const parsed: unknown = JSON.parse(key);
    if (Array.isArray(parsed)) return parsed.map((value) => String(value)).join(' / ');
  } catch {
    // fall through
  }
  return key;
}

// ---------------------------------------------------------------------------
// Postgres helpers
// ---------------------------------------------------------------------------

export function connectDatabase(url: string): Db {
  return postgres(url, { max: 1, prepare: false, onnotice: () => {} });
}

export async function listPublicTables(sql: Queryable): Promise<string[]> {
  const rows = await sql.unsafe<{ table_name: string }[]>(
    `select table_name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'
      order by table_name`,
  );
  return rows.map((row) => row.table_name);
}

export async function getPrimaryKey(sql: Queryable, table: string): Promise<string[]> {
  const rows = await sql.unsafe<{ attname: string }[]>(
    `select a.attname
       from pg_constraint con
       cross join lateral unnest(con.conkey) with ordinality as k(attnum, ord)
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
      where con.conrelid = $1::regclass and con.contype = 'p'
      order by k.ord`,
    [quoteIdent(table)],
  );
  return rows.map((row) => row.attname);
}

export type ForeignKey = {
  table: string;
  refTable: string;
  name: string;
  columns: string[];
  refColumns: string[];
};

export async function getForeignKeys(sql: Queryable): Promise<ForeignKey[]> {
  const rows = await sql.unsafe<
    {
      table_name: string;
      ref_table: string;
      conname: string;
      columns: string[] | string;
      ref_columns: string[] | string;
    }[]
  >(
    `select c.relname as table_name, rc.relname as ref_table, con.conname,
            array_agg(a.attname order by k.ord)::text[] as columns,
            array_agg(ra.attname order by rk.ord)::text[] as ref_columns
       from pg_constraint con
       join pg_class c on c.oid = con.conrelid
       join pg_class rc on rc.oid = con.confrelid
       join pg_namespace n on n.oid = c.relnamespace
       join pg_namespace rn on rn.oid = rc.relnamespace
       cross join lateral unnest(con.conkey) with ordinality as k(attnum, ord)
       cross join lateral unnest(con.confkey) with ordinality as rk(attnum, ord)
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
       join pg_attribute ra on ra.attrelid = con.confrelid and ra.attnum = rk.attnum
      where con.contype = 'f' and n.nspname = 'public' and rn.nspname = 'public' and k.ord = rk.ord
      group by c.relname, rc.relname, con.conname
      order by c.relname, con.conname`,
  );
  // The ::text[] cast makes postgres.js parse these as arrays on every version.
  return rows.map((row) => ({
    table: row.table_name,
    refTable: row.ref_table,
    name: row.conname,
    columns: Array.isArray(row.columns) ? row.columns : [],
    refColumns: Array.isArray(row.ref_columns) ? row.ref_columns : [],
  }));
}

/** Topological order: referenced tables before referencing tables. */
export function sortTablesByForeignKeys(tables: string[], foreignKeys: ForeignKey[]): string[] {
  const included = new Set(tables);
  const dependencies = new Map<string, Set<string>>();
  for (const table of tables) dependencies.set(table, new Set());
  for (const fk of foreignKeys) {
    if (fk.table === fk.refTable) continue;
    if (!included.has(fk.table) || !included.has(fk.refTable)) continue;
    dependencies.get(fk.table)?.add(fk.refTable);
  }
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (table: string, trail: string[]): void => {
    const current = state.get(table);
    if (current === 'done') return;
    if (current === 'visiting') {
      throw new Error(`表之间存在循环外键，无法自动排序迁移: ${[...trail, table].join(' -> ')}`);
    }
    state.set(table, 'visiting');
    for (const dependency of [...(dependencies.get(table) ?? [])].sort()) {
      visit(dependency, [...trail, table]);
    }
    state.set(table, 'done');
    order.push(table);
  };
  for (const table of [...tables].sort()) visit(table, []);
  return order;
}

/**
 * Orders rows of a self-referencing table (e.g. tags.parent_id -> tags.id)
 * so that parents are inserted before children.
 */
export function sortRowsBySelfForeignKeys<T extends Record<string, unknown>>(
  rows: T[],
  selfForeignKeys: Pick<ForeignKey, 'columns' | 'refColumns'>[],
): T[] {
  if (selfForeignKeys.length === 0 || rows.length <= 1) return rows;
  const identityMaps = selfForeignKeys.map((fk) => {
    const map = new Map<string, number>();
    rows.forEach((row, index) => {
      map.set(
        JSON.stringify(fk.refColumns.map((column) => row[column] ?? null)),
        index,
      );
    });
    return map;
  });
  const parentIndexes = (index: number): number[] => {
    const row = rows[index];
    if (!row) return [];
    const parents: number[] = [];
    selfForeignKeys.forEach((fk, fkIndex) => {
      const childValues = fk.columns.map((column) => row[column] ?? null);
      if (childValues.some((value) => value === null)) return;
      const parent = identityMaps[fkIndex]?.get(JSON.stringify(childValues));
      if (parent !== undefined && parent !== index) parents.push(parent);
    });
    return parents;
  };
  const order: T[] = [];
  const state = new Map<number, 'visiting' | 'done'>();
  const visit = (index: number): void => {
    const current = state.get(index);
    if (current === 'done') return;
    if (current === 'visiting') {
      throw new Error('自引用表中存在循环引用，无法排序行数据');
    }
    state.set(index, 'visiting');
    for (const parent of parentIndexes(index)) visit(parent);
    state.set(index, 'done');
    const row = rows[index];
    if (row) order.push(row);
  };
  for (let index = 0; index < rows.length; index += 1) visit(index);
  return order;
}

export async function getAppliedMigrations(sql: Queryable): Promise<string[] | null> {
  const [reg] = await sql.unsafe<{ present: boolean }[]>(
    `select to_regclass('public._migrations') is not null as present`,
  );
  if (!reg?.present) return null;
  const rows = await sql.unsafe<{ name: string }[]>(
    `select name from public._migrations order by name`,
  );
  return rows.map((row) => row.name);
}

/**
 * The migration connection must see every row. Table owners bypass RLS unless
 * FORCE ROW LEVEL SECURITY is set (we never set it); a role with BYPASSRLS /
 * superuser also works. Fail early with an actionable message otherwise.
 */
async function assertRoleCanReadAllRows(sql: Queryable, tables: string[]): Promise<void> {
  if (tables.length === 0) return;
  const [role] = await sql.unsafe<
    { current_user: string; rolsuper: boolean; rolbypassrls: boolean }[]
  >(
    `select current_user as current_user, r.rolsuper, r.rolbypassrls
       from pg_roles r where r.rolname = current_user`,
  );
  if (!role) return;
  if (role.rolsuper || role.rolbypassrls) return;
  const owned = await sql.unsafe<{ tablename: string }[]>(
    `select tablename from pg_tables where schemaname = 'public' and tableowner = current_user`,
  );
  const ownedSet = new Set(owned.map((row) => row.tablename));
  const notOwned = tables.filter((table) => !ownedSet.has(table));
  if (notOwned.length > 0) {
    throw new Error(
      `目标数据库角色 ${role.current_user} 不是表 ${notOwned.join(', ')} 的所有者，也没有 BYPASSRLS 权限；RLS 会隐藏数据。请使用目标库的 owner/admin 连接（例如 Supabase 的 postgres 角色）。`,
    );
  }
}

/** Applies pending schema migration files from the bundle to the target. */
async function applyBundleMigrations(
  sql: Db,
  manifest: Manifest,
  bundleDir: string,
  log: Progress,
): Promise<string[]> {
  await sql.unsafe(
    `create table if not exists "_migrations" (
       name text primary key,
       applied_at timestamptz not null default now()
     )`,
  );
  const applied = new Set((await getAppliedMigrations(sql)) ?? []);
  const appliedNow: string[] = [];
  for (const file of [...manifest.schemaFiles].sort((a, b) => a.name.localeCompare(b.name))) {
    if (applied.has(file.name)) continue;
    const content = await readFile(resolveInside(bundleDir, file.file), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(content);
      await tx.unsafe('insert into "_migrations" (name) values ($1)', [file.name]);
    });
    applied.add(file.name);
    appliedNow.push(file.name);
    log(`已应用 schema 迁移: ${file.name}`);
  }
  return appliedNow;
}

// ---------------------------------------------------------------------------
// Data comparison helpers
// ---------------------------------------------------------------------------

async function computeBundleTableMap(
  filePath: string,
  primaryKey: string[],
  sourceLabel: string,
): Promise<{ rows: number; map: Map<string, string>; sha256: string }> {
  const hash = createHash('sha256');
  const map = new Map<string, string>();
  let rows = 0;
  for await (const line of readNdjsonLines(filePath)) {
    hash.update(line);
    hash.update('\n');
    const row = parseRowLine(line, sourceLabel);
    map.set(rowKey(row, primaryKey), sha256Hex(line));
    rows += 1;
  }
  return { rows, map, sha256: hash.digest('hex') };
}

async function computeTargetTableMap(
  sql: Queryable,
  table: string,
  primaryKey: string[],
): Promise<{ rows: number; map: Map<string, string>; sha256: string }> {
  const orderBy = primaryKey.map(quoteIdent).join(', ');
  const query = `select row_to_json(t)::text as line
                    from (select * from ${quoteIdent(table)} order by ${orderBy}) t`;
  const hash = createHash('sha256');
  const map = new Map<string, string>();
  let rows = 0;
  const cursor = sql.unsafe<{ line: string }[]>(query).cursor(1000);
  for await (const chunk of cursor) {
    for (const entry of chunk) {
      const line = entry.line;
      hash.update(line);
      hash.update('\n');
      const row = parseRowLine(line, `目标表 ${table}`);
      map.set(rowKey(row, primaryKey), sha256Hex(line));
      rows += 1;
    }
  }
  return { rows, map, sha256: hash.digest('hex') };
}

export type TableDiff = {
  name: string;
  bundleRows: number;
  targetRows: number | null;
  targetExists: boolean;
  missing: number;
  extra: number;
  modified: number;
  contentHashMatch: boolean;
  /** Full list of primary keys in the bundle that are absent from target (used by import). */
  missingKeys: string[];
  sampleModified: string[];
  sampleExtra: string[];
};

async function compareTableData(
  sql: Queryable,
  bundleDir: string,
  table: ManifestTable,
): Promise<TableDiff> {
  const bundle = await computeBundleTableMap(
    resolveInside(bundleDir, table.file),
    table.primaryKey,
    table.file,
  );
  if (bundle.sha256 !== table.sha256 || bundle.rows !== table.rows) {
    throw new Error(`bundle 中的数据文件与 manifest 不一致: ${table.file}`);
  }
  const target = await computeTargetTableMap(sql, table.name, table.primaryKey);
  const missingKeys: string[] = [];
  const sampleModified: string[] = [];
  const sampleExtra: string[] = [];
  let modified = 0;
  for (const [key, lineHash] of bundle.map) {
    const targetHash = target.map.get(key);
    if (targetHash === undefined) {
      missingKeys.push(key);
    } else if (targetHash !== lineHash) {
      modified += 1;
      if (sampleModified.length < SAMPLE_LIMIT) sampleModified.push(displayRowKey(key));
    }
  }
  let extra = 0;
  for (const key of target.map.keys()) {
    if (bundle.map.has(key)) continue;
    extra += 1;
    if (sampleExtra.length < SAMPLE_LIMIT) sampleExtra.push(displayRowKey(key));
  }
  return {
    name: table.name,
    bundleRows: bundle.rows,
    targetRows: target.rows,
    targetExists: true,
    missing: missingKeys.length,
    extra,
    modified,
    contentHashMatch: target.sha256 === bundle.sha256 && target.rows === bundle.rows,
    missingKeys,
    sampleModified,
    sampleExtra,
  };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type ExportOptions = {
  outDir: string;
  sourceDbUrl: string;
  sourceStorage: StorageConfig;
  appEnv?: string | null;
  objectPrefix?: string;
  skipObjects?: boolean;
  /** Directory containing drizzle/*.sql migrations (apps/web/drizzle). */
  drizzleDir: string;
  onProgress?: Progress;
};

export async function exportBundle(options: ExportOptions): Promise<Manifest> {
  const log = options.onProgress ?? (() => {});
  const outDir = path.resolve(options.outDir);
  try {
    const entries = await readdir(outDir);
    if (entries.length > 0) throw new Error(`输出目录已存在且非空: ${outDir}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await mkdir(path.join(outDir, 'data'), { recursive: true });
  await mkdir(path.join(outDir, 'schema'), { recursive: true });
  await mkdir(path.join(outDir, 'objects'), { recursive: true });

  const warnings: string[] = [];
  const tables: ManifestTable[] = [];
  const objects: ManifestObject[] = [];
  const schemaFiles: ManifestSchemaFile[] = [];
  const skipped: Manifest['skipped'] = [];
  const appliedMigrationNames: string[] = [];
  let snapshotKeys: string[] = [];

  const sql = connectDatabase(options.sourceDbUrl);
  try {
    await sql.unsafe("set time zone 'UTC'");
    // Repeatable-read, read-only snapshot so all tables come from one consistent state.
    await sql.begin('isolation level repeatable read read only', async (tx) => {
      const allTables = await listPublicTables(tx);
      if (!allTables.includes('_migrations')) {
        throw new Error('源数据库缺少 _migrations 表：请先在本地执行 npm run db:migrate');
      }
      const migrationRows = await tx.unsafe<{ name: string }[]>(
        `select name from "_migrations" order by name`,
      );
      appliedMigrationNames.push(...migrationRows.map((row) => row.name));

      const tablesToExport = allTables.filter(
        (name) => !META_TABLES.includes(name) && !SKIPPED_TABLES.includes(name),
      );
      for (const skippedTable of SKIPPED_TABLES) {
        if (!allTables.includes(skippedTable)) continue;
        const [count] = await tx.unsafe<{ n: number }[]>(
          `select count(*)::int as n from ${quoteIdent(skippedTable)}`,
        );
        skipped.push({
          table: skippedTable,
          rows: count?.n ?? 0,
          reason: '会话令牌绑定原环境，不迁移；迁移后用户需要重新登录',
        });
      }

      for (const name of tablesToExport) {
        const primaryKey = await getPrimaryKey(tx, name);
        if (primaryKey.length === 0) {
          throw new Error(`源表 ${name} 没有主键，无法进行可校验的迁移`);
        }
        const orderBy = primaryKey.map(quoteIdent).join(', ');
        const query = `select row_to_json(t)::text as line
                         from (select * from ${quoteIdent(name)} order by ${orderBy}) t`;
        const file = `data/${name}.ndjson`;
        const filePath = path.join(outDir, ...file.split('/'));
        const hash = createHash('sha256');
        const stream = createWriteStream(filePath, { encoding: 'utf8' });
        let rows = 0;
        try {
          const cursor = tx.unsafe<{ line: string }[]>(query).cursor(1000);
          for await (const chunk of cursor) {
            let pending = '';
            for (const entry of chunk) {
              const line = `${entry.line}\n`;
              hash.update(line);
              pending += line;
              rows += 1;
            }
            if (pending.length > 0) {
              await new Promise<void>((resolve, reject) => {
                stream.write(pending, (error) => (error ? reject(error) : resolve()));
              });
            }
          }
        } finally {
          await new Promise<void>((resolve, reject) => {
            stream.once('error', reject);
            stream.end(() => resolve());
          });
        }
        tables.push({ name, file, rows, sha256: hash.digest('hex'), primaryKey });
        log(`已导出表 ${name}: ${rows} 行`);
      }

      if (tablesToExport.includes('contents')) {
        const [column] = await tx.unsafe<{ present: boolean }[]>(
          `select exists(
             select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'contents' and column_name = 'snapshot_key'
           ) as present`,
        );
        if (column?.present) {
          const rows = await tx.unsafe<{ snapshot_key: string }[]>(
            `select snapshot_key from "contents" where snapshot_key is not null`,
          );
          snapshotKeys = rows.map((row) => row.snapshot_key);
        }
      }
      if (tablesToExport.includes('users')) {
        const [demo] = await tx.unsafe<{ n: number }[]>(
          `select count(*)::int as n from "users" where email = 'demo@vocaevo.local'`,
        );
        if ((demo?.n ?? 0) > 0) {
          warnings.push('检测到演示账号 demo@vocaevo.local；如果这是演示数据，请勿导入生产环境。');
        }
      }
      const usersTable = tables.find((table) => table.name === 'users');
      if (usersTable && usersTable.rows === 0) {
        warnings.push('导出的 users 表为空；请确认连接的是正确的本地数据库。');
      }
    });

    // Copy applied schema migrations into the bundle so import can recreate the
    // exact source schema even on a machine without these migration files.
    for (const name of appliedMigrationNames) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) {
        throw new Error(`非法的迁移文件名: ${name}`);
      }
      const sourceFile = path.join(options.drizzleDir, name);
      let content: Buffer;
      try {
        content = await readFile(sourceFile);
      } catch {
        throw new Error(
          `源数据库记录的迁移 ${name} 在 ${options.drizzleDir} 中找不到对应的 SQL 文件，无法写入 bundle。`,
        );
      }
      const targetFile = path.join(outDir, 'schema', name);
      await writeFile(targetFile, content);
      schemaFiles.push({ name, file: `schema/${name}`, sha256: sha256Hex(content) });
    }

    if (!options.skipObjects) {
      const adapter = createStorageAdapter(options.sourceStorage);
      let listed: StorageObjectInfo[];
      try {
        listed = await adapter.list(options.objectPrefix);
      } catch (error) {
        throw new Error(
          `无法列出本地对象存储: ${errorMessage(error)}。请确认本地对象存储正在运行且配置正确；如只需要迁移数据库，可加 --skip-objects。`,
        );
      }
      const exportedKeys = new Set<string>();
      let processed = 0;
      for (const info of listed) {
        const key = normalizeStorageKey(info.key);
        const stored = await adapter.get(key);
        if (!stored) throw new Error(`对象存储列出但读取失败: ${key}`);
        const file = `objects/${key}`;
        const targetFile = resolveInside(outDir, file);
        await mkdir(path.dirname(targetFile), { recursive: true });
        await writeFile(targetFile, stored.body);
        const contentType =
          stored.contentType && stored.contentType.trim().length > 0
            ? stored.contentType
            : inferContentType(key);
        objects.push({
          key,
          file,
          size: stored.body.length,
          sha256: sha256Hex(stored.body),
          contentType,
        });
        exportedKeys.add(key);
        processed += 1;
        if (processed % 100 === 0) log(`已导出对象 ${processed}/${listed.length}`);
      }
      if (listed.length > 0) {
        log(`已导出对象 ${listed.length} 个，${(objects.reduce((sum, object) => sum + object.size, 0) / 1024 / 1024).toFixed(2)} MB`);
      }
      const missingSnapshotKeys = snapshotKeys.filter((key) => !exportedKeys.has(key));
      if (missingSnapshotKeys.length > 0) {
        warnings.push(
          `contents.snapshot_key 引用了 ${missingSnapshotKeys.length} 个未在对象存储中找到的对象（例如 ${missingSnapshotKeys.slice(0, SAMPLE_LIMIT).join(', ')}）；文章会照常迁移，但对应快照可能显示「暂无快照」。`,
        );
      }
    } else {
      warnings.push('--skip-objects：未导出对象存储；contents.snapshot_key 等引用需要在云端另行补齐对象。');
    }
  } finally {
    await sql.end();
  }

  const manifest: Manifest = {
    format: BUNDLE_FORMAT,
    formatVersion: BUNDLE_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    appEnv: options.appEnv ?? null,
    source: {
      database: describeDatabaseUrl(options.sourceDbUrl),
      storage: describeStorage(options.sourceStorage),
    },
    schemaFiles,
    tables,
    objects,
    skipped,
    warnings,
    totals: {
      rows: tables.reduce((sum, table) => sum + table.rows, 0),
      objects: objects.length,
      objectBytes: objects.reduce((sum, object) => sum + object.size, 0),
    },
    hashAlgorithm: 'sha256',
  };
  // Written last: a missing manifest never validates as a complete bundle.
  await writeFile(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

// ---------------------------------------------------------------------------
// Target planning
// ---------------------------------------------------------------------------

export type ObjectsPlan = {
  skipped: boolean;
  bundleObjects: number;
  bundleBytes: number;
  /** null = bucket/directory does not exist yet. */
  targetObjects: number | null;
  missing: number;
  sizeConflict: number;
  present: number;
  extra: number;
  overwrite: number;
  toUpload: string[];
  bytesToUpload: number;
  conflictKeys: string[];
  bucketMissing: boolean;
};

export type Plan = {
  bundleDir: string;
  sourceDatabase: string;
  appEnv: string | null;
  appliedMigrations: string[];
  pendingMigrations: string[];
  extraMigrations: string[];
  tables: TableDiff[];
  objects: ObjectsPlan;
  blocking: string[];
  warnings: string[];
};

export type PlanOptions = {
  bundleDir: string;
  targetDbUrl: string;
  targetStorage: StorageConfig;
  merge?: boolean;
  /** Default true. When false, pending schema migrations block the plan. */
  migrate?: boolean;
  skipObjects?: boolean;
  overwriteObjects?: boolean;
  onProgress?: Progress;
};

function isBucketMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === 'NoSuchBucket' ||
    candidate.Code === 'NoSuchBucket' ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

async function buildObjectsPlan(
  targetStorage: StorageConfig,
  manifest: Manifest,
  options: { skipObjects?: boolean; overwriteObjects?: boolean },
): Promise<ObjectsPlan> {
  const bundleObjects = manifest.objects.length;
  const bundleBytes = manifest.objects.reduce((sum, object) => sum + object.size, 0);
  if (options.skipObjects) {
    return {
      skipped: true,
      bundleObjects,
      bundleBytes,
      targetObjects: null,
      missing: 0,
      sizeConflict: 0,
      present: 0,
      extra: 0,
      overwrite: 0,
      toUpload: [],
      bytesToUpload: 0,
      conflictKeys: [],
      bucketMissing: false,
    };
  }
  const adapter = createStorageAdapter(targetStorage);
  const targetMap = new Map<string, number>();
  let targetObjects: number | null = null;
  let bucketMissing = false;
  try {
    const listed = await adapter.list();
    targetObjects = listed.length;
    for (const item of listed) targetMap.set(item.key, item.size);
  } catch (error) {
    if (isBucketMissingError(error)) {
      bucketMissing = true;
      targetObjects = null;
    } else {
      throw new Error(
        `无法列出目标对象存储: ${errorMessage(error)}。请检查 TARGET_STORAGE_DRIVER / TARGET_S3_* 配置和凭证的 ListBucket 权限。`,
      );
    }
  }

  let missing = 0;
  let sizeConflict = 0;
  let present = 0;
  let overwrite = 0;
  const toUpload: string[] = [];
  const conflictKeys: string[] = [];
  let bytesToUpload = 0;
  for (const object of manifest.objects) {
    const existingSize = targetMap.get(object.key);
    if (existingSize === undefined) {
      missing += 1;
    } else if (existingSize !== object.size) {
      sizeConflict += 1;
      if (conflictKeys.length < SAMPLE_LIMIT) conflictKeys.push(object.key);
    } else {
      present += 1;
    }
    const shouldUpload =
      options.overwriteObjects === true ||
      existingSize === undefined ||
      existingSize !== object.size;
    if (shouldUpload) {
      toUpload.push(object.key);
      bytesToUpload += object.size;
      if (options.overwriteObjects) overwrite += 1;
    }
  }
  const bundleKeys = new Set(manifest.objects.map((object) => object.key));
  let extra = 0;
  for (const key of targetMap.keys()) {
    if (!bundleKeys.has(key)) extra += 1;
  }
  return {
    skipped: false,
    bundleObjects,
    bundleBytes,
    targetObjects,
    missing,
    sizeConflict,
    present,
    extra,
    overwrite,
    toUpload,
    bytesToUpload,
    conflictKeys,
    bucketMissing,
  };
}

async function buildPlan(
  sql: Db,
  bundleDir: string,
  manifest: Manifest,
  options: Omit<PlanOptions, 'bundleDir' | 'targetDbUrl'>,
): Promise<Plan> {
  const log = options.onProgress ?? (() => {});
  const appliedMigrations = (await getAppliedMigrations(sql)) ?? [];
  const bundleMigrationNames = manifest.schemaFiles
    .map((file) => file.name)
    .sort((a, b) => a.localeCompare(b));
  const pendingMigrations = bundleMigrationNames.filter(
    (name) => !appliedMigrations.includes(name),
  );
  const extraMigrations = appliedMigrations.filter(
    (name) => !bundleMigrationNames.includes(name),
  );
  const migrateAllowed = options.migrate !== false;
  const blocking: string[] = [];
  const warnings: string[] = [...manifest.warnings];

  if (extraMigrations.length > 0) {
    blocking.push(
      `目标数据库已应用 bundle 之外的迁移（${extraMigrations.join(', ')}），schema 版本与导出时不一致；请先导出新的 bundle，或使用全新的目标数据库。`,
    );
  }
  if (pendingMigrations.length > 0 && !migrateAllowed) {
    blocking.push(
      `目标 schema 尚未应用以下迁移: ${pendingMigrations.join(', ')}；请去掉 --no-migrate，或先手动执行迁移。`,
    );
  } else if (pendingMigrations.length > 0) {
    warnings.push(
      `目标 schema 尚未初始化/落后，将应用 ${pendingMigrations.length} 个迁移: ${pendingMigrations.join(', ')}`,
    );
  }

  const targetTables = new Set(await listPublicTables(sql));
  const existingBundleTables = manifest.tables
    .filter((table) => targetTables.has(table.name))
    .map((table) => table.name);
  await assertRoleCanReadAllRows(sql, existingBundleTables);

  const tables: TableDiff[] = [];
  for (const table of manifest.tables) {
    if (!targetTables.has(table.name)) {
      tables.push({
        name: table.name,
        bundleRows: table.rows,
        targetRows: null,
        targetExists: false,
        missing: table.rows,
        extra: 0,
        modified: 0,
        contentHashMatch: false,
        missingKeys: [],
        sampleModified: [],
        sampleExtra: [],
      });
      if (pendingMigrations.length === 0) {
        blocking.push(
          `bundle 中的表 ${table.name} 在目标数据库中不存在，且没有待应用的迁移；请确认目标数据库正确，或先执行迁移。`,
        );
      }
      continue;
    }
    log(`对比表 ${table.name} ...`);
    const diff = await compareTableData(sql, bundleDir, table);
    tables.push(diff);
    if (diff.modified > 0) {
      blocking.push(
        `表 ${table.name} 有 ${diff.modified} 行与 bundle 中相同主键的内容不同（例如 ${diff.sampleModified.join(', ')}）。为避免覆盖云端数据，默认不更新已有行；请使用全新的目标数据库，或先人工核对。`,
      );
    }
    if (diff.extra > 0 && !options.merge) {
      blocking.push(
        `目标表 ${table.name} 有 ${diff.extra} 行不在 bundle 中（例如 ${diff.sampleExtra.join(', ')}）。如确认保留这些额外行，请加 --merge；否则请使用空的目标数据库。`,
      );
    }
    if (
      diff.extra === 0 &&
      diff.modified === 0 &&
      diff.missing === 0 &&
      !diff.contentHashMatch
    ) {
      blocking.push(`表 ${table.name} 内容校验和不一致，但逐行主键对比无差异；请重新导出 bundle。`);
    }
  }

  const objects = await buildObjectsPlan(options.targetStorage, manifest, {
    skipObjects: options.skipObjects,
    overwriteObjects: options.overwriteObjects,
  });
  if (objects.skipped) {
    warnings.push('--skip-objects：跳过对象存储迁移与校验；数据库中的 snapshot_key 等引用需要在云端另行补齐对象。');
  } else {
    if (objects.bucketMissing) {
      warnings.push('目标对象存储桶/目录尚不存在；执行导入时会尝试创建（若云端不允许自动建桶，请先手动创建）。');
    }
    if (objects.sizeConflict > 0 && !options.overwriteObjects) {
      blocking.push(
        `目标对象存储中已有 ${objects.sizeConflict} 个同名但大小不同的对象（例如 ${objects.conflictKeys.join(', ')}）。请确认后加 --overwrite-objects 覆盖，或使用空目标桶。`,
      );
    }
    if (objects.extra > 0) {
      warnings.push(`目标对象存储已有 ${objects.extra} 个 bundle 之外的对象；导入不会删除它们。`);
    }
    if (options.overwriteObjects) {
      warnings.push(`--overwrite-objects：将重新上传全部 ${manifest.objects.length} 个对象。`);
    }
  }

  return {
    bundleDir,
    sourceDatabase: manifest.source.database,
    appEnv: manifest.appEnv,
    appliedMigrations,
    pendingMigrations,
    extraMigrations,
    tables,
    objects,
    blocking,
    warnings,
  };
}

export async function planImport(options: PlanOptions): Promise<Plan> {
  const verified = await verifyBundle(options.bundleDir);
  const sql = connectDatabase(options.targetDbUrl);
  try {
    await sql.unsafe("set time zone 'UTC'");
    return await buildPlan(sql, verified.bundleDir, verified.manifest, options);
  } finally {
    await sql.end();
  }
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export type ImportOptions = {
  bundleDir: string;
  targetDbUrl: string;
  targetStorage: StorageConfig;
  merge?: boolean;
  migrate?: boolean;
  skipObjects?: boolean;
  overwriteObjects?: boolean;
  onProgress?: Progress;
};

export type ImportResult = {
  manifest: Manifest;
  schemaMigrationsApplied: string[];
  objectsUploaded: number;
  objectBytesUploaded: number;
  rowsInserted: Record<string, number>;
  rowsInsertedTotal: number;
  verification: VerifyResult;
};

async function insertRowChunk(
  sql: Queryable,
  table: string,
  rows: Record<string, unknown>[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const identifier = quoteIdent(table);
  const result = await sql.unsafe<{ inserted: number }[]>(
    `insert into ${identifier}
     select * from json_populate_recordset(null::${identifier}, $1::json)
     returning 1 as inserted`,
    [sql.json(rows as unknown as postgres.JSONValue)],
  );
  return result.length;
}

/**
 * Applies pending schema migrations, uploads missing objects and inserts missing
 * rows. The target must be empty or a verified subset of the bundle (resume), or
 * rows already in the target must be allowed with `merge` (kept untouched).
 */
export async function importBundle(options: ImportOptions): Promise<ImportResult> {
  const log = options.onProgress ?? (() => {});
  const verified = await verifyBundle(options.bundleDir);
  const manifest = verified.manifest;
  const bundleDir = verified.bundleDir;
  const sql = connectDatabase(options.targetDbUrl);
  let schemaMigrationsApplied: string[] = [];
  let objectsUploaded = 0;
  let objectBytesUploaded = 0;
  const rowsInserted: Record<string, number> = {};
  let rowsInsertedTotal = 0;

  try {
    await sql.unsafe("set time zone 'UTC'");
    const appliedBefore = (await getAppliedMigrations(sql)) ?? [];
    const bundleSet = new Set(manifest.schemaFiles.map((file) => file.name));
    const extraApplied = appliedBefore.filter((name) => !bundleSet.has(name));
    if (extraApplied.length > 0) {
      throw new Error(
        `目标数据库已应用 bundle 之外的迁移（${extraApplied.join(', ')}）；请先导出新的 bundle，或使用全新的目标数据库。`,
      );
    }
    const pendingBefore = [...bundleSet].filter((name) => !appliedBefore.includes(name));
    if (pendingBefore.length > 0 && options.migrate === false) {
      throw new Error(
        `目标 schema 尚未应用以下迁移: ${pendingBefore.join(', ')}；不要使用 --no-migrate，或先手动执行迁移。`,
      );
    }
    if (pendingBefore.length > 0) {
      schemaMigrationsApplied = await applyBundleMigrations(sql, manifest, bundleDir, log);
    }
    const appliedAfter = (await getAppliedMigrations(sql)) ?? [];
    const missingAfter = [...bundleSet].filter((name) => !appliedAfter.includes(name));
    if (missingAfter.length > 0) {
      throw new Error(`schema 初始化后仍缺少迁移: ${missingAfter.join(', ')}`);
    }

    // Re-plan against the now-migrated schema before writing any data.
    const plan = await planImport({
      bundleDir,
      targetDbUrl: options.targetDbUrl,
      targetStorage: options.targetStorage,
      merge: options.merge,
      migrate: true,
      skipObjects: options.skipObjects,
      overwriteObjects: options.overwriteObjects,
    });
    if (plan.blocking.length > 0) {
      throw new Error(`导入前检查未通过：\n- ${plan.blocking.join('\n- ')}`);
    }

    if (!options.skipObjects && plan.objects.toUpload.length > 0) {
      const adapter = createStorageAdapter(options.targetStorage);
      try {
        await adapter.ensureReady();
      } catch (error) {
        throw new Error(
          `无法创建或检查目标存储桶: ${errorMessage(error)}。请先在云端创建桶，并确认凭证有 ListBucket / PutObject 权限。`,
        );
      }
      const objectByKey = new Map(manifest.objects.map((object) => [object.key, object]));
      let processed = 0;
      for (const key of plan.objects.toUpload) {
        const object = objectByKey.get(key);
        if (!object) throw new Error(`bundle 中缺少对象信息: ${key}`);
        const body = await readFile(resolveInside(bundleDir, object.file));
        await adapter.put(object.key, body, object.contentType);
        objectsUploaded += 1;
        objectBytesUploaded += body.length;
        processed += 1;
        if (processed % 50 === 0) {
          log(`已上传对象 ${processed}/${plan.objects.toUpload.length}`);
        }
      }
      log(
        `对象上传完成: ${processed} 个，${(objectBytesUploaded / 1024 / 1024).toFixed(2)} MB`,
      );
    } else if (!options.skipObjects) {
      log('目标对象存储已包含全部对象，无需上传。');
    }

    const targetTables = new Set(await listPublicTables(sql));
    const foreignKeys = await getForeignKeys(sql);
    const bundleTables = new Map(manifest.tables.map((table) => [table.name, table]));
    for (const name of bundleTables.keys()) {
      if (!targetTables.has(name)) throw new Error(`目标数据库中不存在表 ${name}`);
    }
    const orderedTables = sortTablesByForeignKeys([...bundleTables.keys()], foreignKeys);
    const planTableByName = new Map(plan.tables.map((table) => [table.name, table]));

    for (const name of orderedTables) {
      const table = bundleTables.get(name);
      const diff = planTableByName.get(name);
      if (!table || !diff) continue;
      const missingSet = new Set(diff.missingKeys);
      if (missingSet.size === 0) {
        rowsInserted[name] = 0;
        continue;
      }
      const filePath = resolveInside(bundleDir, table.file);
      const selfForeignKeys = foreignKeys
        .filter((fk) => fk.table === name && fk.refTable === name)
        .map((fk) => ({ columns: fk.columns, refColumns: fk.refColumns }));
      let inserted = 0;
      let buffer: Record<string, unknown>[] = [];
      let bufferChars = 0;
      const flush = async (): Promise<void> => {
        if (buffer.length === 0) return;
        const chunk = buffer;
        buffer = [];
        bufferChars = 0;
        inserted += await insertRowChunk(sql, name, chunk);
      };
      const enqueue = async (row: Record<string, unknown>): Promise<void> => {
        buffer.push(row);
        bufferChars += JSON.stringify(row).length;
        if (buffer.length >= INSERT_CHUNK_ROWS || bufferChars >= INSERT_CHUNK_CHARS) {
          await flush();
        }
      };

      if (selfForeignKeys.length > 0) {
        // Parents must exist before children; read the table and sort rows first.
        const rows: Record<string, unknown>[] = [];
        for await (const line of readNdjsonLines(filePath)) {
          const row = parseRowLine(line, `${table.file}`);
          if (missingSet.has(rowKey(row, table.primaryKey))) rows.push(row);
        }
        const sorted = sortRowsBySelfForeignKeys(rows, selfForeignKeys);
        for (const row of sorted) await enqueue(row);
      } else {
        for await (const line of readNdjsonLines(filePath)) {
          const row = parseRowLine(line, `${table.file}`);
          if (missingSet.has(rowKey(row, table.primaryKey))) await enqueue(row);
        }
      }
      await flush();
      rowsInserted[name] = inserted;
      rowsInsertedTotal += inserted;
      log(`已写入 ${name}: ${inserted} 行`);
    }
  } finally {
    await sql.end();
  }

  const verification = await verifyTarget({
    bundleDir,
    targetDbUrl: options.targetDbUrl,
    targetStorage: options.targetStorage,
    skipObjects: options.skipObjects,
    strict: false,
  });
  return {
    manifest,
    schemaMigrationsApplied,
    objectsUploaded,
    objectBytesUploaded,
    rowsInserted,
    rowsInsertedTotal,
    verification,
  };
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

export type VerifyOptions = {
  bundleDir: string;
  targetDbUrl: string;
  targetStorage: StorageConfig;
  skipObjects?: boolean;
  strict?: boolean;
  onProgress?: Progress;
};

export type VerifyResult = {
  ok: boolean;
  schema: {
    ok: boolean;
    appliedMigrations: string[];
    missingMigrations: string[];
    extraMigrations: string[];
  };
  tables: {
    name: string;
    ok: boolean;
    bundleRows: number;
    targetRows: number | null;
    missing: number;
    extra: number;
    modified: number;
    contentHashMatch: boolean;
  }[];
  objects: {
    skipped: boolean;
    ok: boolean;
    bundleObjects: number;
    missing: number;
    mismatched: number;
    extra: number;
    errors: string[];
  };
  errors: string[];
  warnings: string[];
};

export async function verifyTarget(options: VerifyOptions): Promise<VerifyResult> {
  const log = options.onProgress ?? (() => {});
  const verified = await verifyBundle(options.bundleDir);
  const manifest = verified.manifest;
  const bundleDir = verified.bundleDir;
  const errors: string[] = [];
  const warnings: string[] = [...manifest.warnings];
  let schema: VerifyResult['schema'] = {
    ok: false,
    appliedMigrations: [],
    missingMigrations: [],
    extraMigrations: [],
  };
  const tables: VerifyResult['tables'] = [];

  const sql = connectDatabase(options.targetDbUrl);
  try {
    await sql.unsafe("set time zone 'UTC'");
    const applied = (await getAppliedMigrations(sql)) ?? [];
    const bundleNames = manifest.schemaFiles
      .map((file) => file.name)
      .sort((a, b) => a.localeCompare(b));
    const missingMigrations = bundleNames.filter((name) => !applied.includes(name));
    const extraMigrations = applied.filter((name) => !bundleNames.includes(name));
    const schemaOk = missingMigrations.length === 0 && extraMigrations.length === 0;
    if (missingMigrations.length > 0) {
      errors.push(`目标缺少 schema 迁移: ${missingMigrations.join(', ')}`);
    }
    if (extraMigrations.length > 0) {
      errors.push(
        `目标已应用 bundle 之外的迁移: ${extraMigrations.join(', ')}（schema 版本与导出时不同）`,
      );
    }
    schema = {
      ok: schemaOk,
      appliedMigrations: applied,
      missingMigrations,
      extraMigrations,
    };

    const targetTables = new Set(await listPublicTables(sql));
    const existingTables = manifest.tables
      .filter((table) => targetTables.has(table.name))
      .map((table) => table.name);
    await assertRoleCanReadAllRows(sql, existingTables);

    for (const table of manifest.tables) {
      if (!targetTables.has(table.name)) {
        tables.push({
          name: table.name,
          ok: false,
          bundleRows: table.rows,
          targetRows: null,
          missing: table.rows,
          extra: 0,
          modified: 0,
          contentHashMatch: false,
        });
        errors.push(`目标缺少表 ${table.name}`);
        continue;
      }
      log(`校验表 ${table.name} ...`);
      const diff = await compareTableData(sql, bundleDir, table);
      const rowOk =
        diff.missing === 0 &&
        diff.modified === 0 &&
        (diff.extra === 0 ? diff.contentHashMatch : !options.strict);
      if (!rowOk) {
        errors.push(
          `表 ${table.name} 校验失败：缺失 ${diff.missing}，内容不同 ${diff.modified}，目标多余 ${diff.extra}${options.strict && diff.extra > 0 ? '（--strict）' : ''}`,
        );
      } else if (diff.extra > 0) {
        warnings.push(`表 ${table.name} 有 ${diff.extra} 行目标多余记录（已保留，未参与 bundle 校验）`);
      }
      tables.push({
        name: table.name,
        ok: rowOk,
        bundleRows: diff.bundleRows,
        targetRows: diff.targetRows,
        missing: diff.missing,
        extra: diff.extra,
        modified: diff.modified,
        contentHashMatch: diff.contentHashMatch,
      });
    }
  } finally {
    await sql.end();
  }

  const objects: VerifyResult['objects'] = {
    skipped: options.skipObjects === true,
    ok: true,
    bundleObjects: manifest.objects.length,
    missing: 0,
    mismatched: 0,
    extra: 0,
    errors: [],
  };
  if (!options.skipObjects) {
    const adapter = createStorageAdapter(options.targetStorage);
    try {
      const listed = await adapter.list();
      const bundleKeys = new Set(manifest.objects.map((object) => object.key));
      for (const item of listed) {
        if (!bundleKeys.has(item.key)) objects.extra += 1;
      }
      if (objects.extra > 0) {
        warnings.push(`目标对象存储有 ${objects.extra} 个 bundle 之外的对象（已保留）`);
      }
      let processed = 0;
      for (const object of manifest.objects) {
        const stored = await adapter.get(object.key);
        if (!stored) {
          objects.missing += 1;
          objects.errors.push(`缺少对象: ${object.key}`);
        } else if (
          stored.body.length !== object.size ||
          sha256Hex(stored.body) !== object.sha256
        ) {
          objects.mismatched += 1;
          objects.errors.push(`对象内容不一致: ${object.key}`);
        }
        processed += 1;
        if (processed % 100 === 0) {
          log(`校验对象 ${processed}/${manifest.objects.length}`);
        }
      }
    } catch (error) {
      if (isBucketMissingError(error)) {
        objects.ok = false;
        objects.errors.push(`目标对象存储桶不存在或不可访问: ${errorMessage(error)}`);
      } else {
        objects.ok = false;
        objects.errors.push(`无法读取目标对象存储: ${errorMessage(error)}`);
      }
    }
    objects.ok = objects.ok && objects.missing === 0 && objects.mismatched === 0;
    if (!objects.ok) errors.push(...objects.errors);
  } else {
    warnings.push('--skip-objects：未校验对象存储。');
  }

  const ok = schema.ok && tables.every((table) => table.ok) && objects.ok && errors.length === 0;
  return { ok, schema, tables, objects, errors, warnings };
}
