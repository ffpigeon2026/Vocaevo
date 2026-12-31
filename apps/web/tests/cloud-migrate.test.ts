import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalStorageAdapter } from '@/modules/storage/local';
import {
  BUNDLE_FORMAT,
  BUNDLE_FORMAT_VERSION,
  connectDatabase,
  exportBundle,
  getAppliedMigrations,
  importBundle,
  parseCliArgs,
  planImport,
  resolveInside,
  rowKey,
  sha256Hex,
  sortRowsBySelfForeignKeys,
  sortTablesByForeignKeys,
  targetStorageConfig,
  verifyBundle,
  verifyTarget,
  type Manifest,
  type StorageConfig,
} from '../scripts/cloud-migrate/lib';

const DRIZZLE_DIR = path.resolve(process.cwd(), 'drizzle');
const EXPECTED_MIGRATIONS = [
  '0000_init.sql',
  '0001_content_paragraph_translations.sql',
  '0002_runtime_logs.sql',
  '0003_content_annotations.sql',
  '0004_chunk_items.sql',
  '0005_segmentation_items.sql',
  '0006_cohesion_items.sql',
  '0007_sentence_children.sql',
  '0008_segmentation_sentence.sql',
  '0009_note_examples.sql',
  '0010_prompt_templates.sql',
  '0011_sentence_explanation.sql',
  '0012_prompt_versions.sql',
  '0013_drop_content_progress.sql',
  '0014_content_images.sql',
  '0015_sentence_tense_analysis.sql',
  '0016_tense_analysis_items.sql',
  '0017_pattern_framework_items.sql',
  '0018_retire_chunks.sql',
  '0019_focus_text.sql',
  '0020_remove_analysis_translation.sql',
  '0021_rename_pattern_to_chunk.sql',
  '0022_dictionaries.sql',
  '0023_sentence_focus_text.sql',
  '0024_sentence_focus.sql',
  '0025_lexicon_confusables.sql',
  '0026_sentence_understanding_items.sql',
  '0027_rename_sentence_tables.sql',
  '0028_merge_cohesion_into_chunks.sql',
  '0029_sentence_review_cards.sql',
  '0030_merge_chunks_into_understanding.sql',
];

describe('cloud-migrate helpers', () => {
  it('parses CLI arguments and defaults', () => {
    expect(parseCliArgs(['export'])).toMatchObject({
      command: 'export',
      apply: false,
      merge: false,
      migrate: true,
      skipObjects: false,
    });
    expect(parseCliArgs(['export', 'out-dir', '--prefix', 'users/'])).toMatchObject({
      outDir: 'out-dir',
      prefix: 'users/',
    });
    expect(
      parseCliArgs([
        'import',
        'bundle-dir',
        '--apply',
        '--merge',
        '--overwrite-objects',
        '--skip-objects',
        '--no-migrate',
      ]),
    ).toMatchObject({
      command: 'import',
      bundleDir: 'bundle-dir',
      apply: true,
      merge: true,
      overwriteObjects: true,
      skipObjects: true,
      migrate: false,
    });
    expect(parseCliArgs(['verify', 'bundle-dir', '--strict'])).toMatchObject({
      command: 'verify',
      bundleDir: 'bundle-dir',
      strict: true,
    });
    expect(parseCliArgs(['--help'])).toMatchObject({ help: true });
  });

  it('rejects unknown commands and options', () => {
    expect(() => parseCliArgs([])).toThrow(/缺少命令/);
    expect(() => parseCliArgs(['nope'])).toThrow(/未知命令/);
    expect(() => parseCliArgs(['plan'])).toThrow(/需要 <bundleDir>/);
    expect(() => parseCliArgs(['plan', 'a', 'b'])).toThrow(/只接受一个/);
    expect(() => parseCliArgs(['plan', 'bundle', '--wat'])).toThrow(/未知选项/);
    expect(() => parseCliArgs(['export', '--out'])).toThrow(/需要一个参数值/);
  });

  it('sorts tables by foreign keys, parents before children', () => {
    const fks = [
      { table: 'reviews', refTable: 'cards', name: 'reviews_card_fk', columns: ['card_id'], refColumns: ['id'] },
      { table: 'cards', refTable: 'users', name: 'cards_user_fk', columns: ['user_id'], refColumns: ['id'] },
      { table: 'tags', refTable: 'tags', name: 'tags_parent_fk', columns: ['parent_id'], refColumns: ['id'] },
    ];
    expect(sortTablesByForeignKeys(['cards', 'reviews', 'tags', 'users'], fks)).toEqual([
      'users',
      'cards',
      'reviews',
      'tags',
    ]);
    expect(() =>
      sortTablesByForeignKeys(
        ['a', 'b'],
        [
          { table: 'a', refTable: 'b', name: 'a_b', columns: ['b_id'], refColumns: ['id'] },
          { table: 'b', refTable: 'a', name: 'b_a', columns: ['a_id'], refColumns: ['id'] },
        ],
      ),
    ).toThrow(/循环外键/);
  });

  it('sorts self-referencing rows so parents come first', () => {
    const rows = [
      { id: 'child', parent_id: 'parent' },
      { id: 'grand', parent_id: 'child' },
      { id: 'parent', parent_id: null },
    ];
    const sorted = sortRowsBySelfForeignKeys(rows, [{ columns: ['parent_id'], refColumns: ['id'] }]);
    expect(sorted.map((row) => row.id)).toEqual(['parent', 'child', 'grand']);
    expect(rowKey(rows[0]!, ['id'])).toBe('["child"]');
  });

  it('confines bundle paths to the bundle directory', () => {
    const base = path.resolve('bundle-root');
    expect(resolveInside(base, 'data/users.ndjson')).toBe(path.join(base, 'data', 'users.ndjson'));
    expect(() => resolveInside(base, '../escape')).toThrow(/非法的 bundle 路径/);
    expect(() => resolveInside(base, '/absolute')).toThrow(/非法的 bundle 路径/);
    expect(() => resolveInside(base, 'data\\..\\x')).toThrow(/非法的 bundle 路径/);
    expect(() => resolveInside(base, 'C:/windows')).toThrow(/非法的 bundle 路径/);
  });

  it('reads target storage config from environment', () => {
    expect(() => targetStorageConfig({})).toThrow(/TARGET_STORAGE_DRIVER/);
    expect(targetStorageConfig({ TARGET_STORAGE_DRIVER: 'local' })).toEqual({
      driver: 'local',
      baseDir: '.data/target-storage',
    });
    expect(
      targetStorageConfig({
        TARGET_STORAGE_DRIVER: 's3',
        TARGET_S3_BUCKET: 'vocaevo',
        TARGET_S3_ACCESS_KEY_ID: 'key',
        TARGET_S3_SECRET_ACCESS_KEY: 'secret',
        TARGET_S3_ENDPOINT: 'https://example.r2.cloudflarestorage.com',
      }),
    ).toEqual({
      driver: 's3',
      endpoint: 'https://example.r2.cloudflarestorage.com',
      region: 'auto',
      bucket: 'vocaevo',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      forcePathStyle: true,
    });
    expect(() => targetStorageConfig({ TARGET_STORAGE_DRIVER: 's3' })).toThrow(/配置不完整/);
  });

  it('rejects a bundle whose data file was tampered with', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vocaevo-bundle-corrupt-'));
    try {
      await mkdir(path.join(dir, 'data'), { recursive: true });
      const content = '{"id":"1","name":"ok"}\n';
      await writeFile(path.join(dir, 'data', 'users.ndjson'), content);
      const manifest = {
        format: BUNDLE_FORMAT,
        formatVersion: BUNDLE_FORMAT_VERSION,
        createdAt: new Date().toISOString(),
        appEnv: 'test',
        source: { database: 'postgres://example/db', storage: null },
        schemaFiles: [],
        tables: [
          {
            name: 'users',
            file: 'data/users.ndjson',
            rows: 1,
            sha256: sha256Hex(content),
            primaryKey: ['id'],
          },
        ],
        objects: [],
        skipped: [],
        warnings: [],
        totals: { rows: 1, objects: 0, objectBytes: 0 },
        hashAlgorithm: 'sha256',
      };
      await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
      await expect(verifyBundle(dir)).resolves.toMatchObject({ bundleDir: path.resolve(dir) });
      await writeFile(path.join(dir, 'data', 'users.ndjson'), '{"id":"2","name":"tampered"}\n');
      await expect(verifyBundle(dir)).rejects.toThrow(/校验失败/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('cloud migration integration', () => {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10);
  const sourceDbName = `vocaevo_migtest_src_${suffix}`;
  const targetDbName = `vocaevo_migtest_dst_${suffix}`;
  const ownerUrl =
    process.env.MIGRATION_DATABASE_URL ??
    'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo';
  const databaseUrl = (name: string): string => {
    const url = new URL(ownerUrl);
    url.pathname = `/${name}`;
    return url.toString();
  };
  const sourceDbUrl = databaseUrl(sourceDbName);
  const targetDbUrl = databaseUrl(targetDbName);
  const maintenanceUrl = databaseUrl('postgres');

  const ids = {
    user: randomUUID(),
    content: randomUUID(),
    tagParent: '00000000-0000-4000-8000-000000000010',
    tagChild: '00000000-0000-4000-8000-000000000001',
    lexicon: randomUUID(),
    sentence: randomUUID(),
    knowledge: randomUUID(),
    card: randomUUID(),
    review: randomUUID(),
    phase: randomUUID(),
    materialTag: randomUUID(),
    session: randomUUID(),
  };
  const email = `migrate-${suffix}@example.test`;
  const snapshotKey = `users/${ids.user}/contents/${ids.content}/snapshot.html`;

  let workDir = '';
  let bundleDir = '';
  let sourceStorageDir = '';
  let targetStorageDir = '';
  let sourceStorage: StorageConfig = { driver: 'local', baseDir: '' };
  let targetStorage: StorageConfig = { driver: 'local', baseDir: '' };
  let manifest: Manifest;

  async function admin(statement: string): Promise<void> {
    const client = postgres(maintenanceUrl, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await client.unsafe(statement);
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    workDir = await mkdtemp(path.join(os.tmpdir(), 'vocaevo-cloud-migrate-'));
    bundleDir = path.join(workDir, 'bundle');
    sourceStorageDir = path.join(workDir, 'source-storage');
    targetStorageDir = path.join(workDir, 'target-storage');
    sourceStorage = { driver: 'local', baseDir: sourceStorageDir };
    targetStorage = { driver: 'local', baseDir: targetStorageDir };

    await admin(`create database ${sourceDbName}`);
    await admin(`create database ${targetDbName}`);

    const sql = connectDatabase(sourceDbUrl);
    try {
      await sql.unsafe("set time zone 'UTC'");
      await sql.unsafe(
        `create table if not exists "_migrations" (
           name text primary key,
           applied_at timestamptz not null default now()
         )`,
      );
      const migrationFiles = (await readdir(DRIZZLE_DIR))
        .filter((name) => name.endsWith('.sql'))
        .sort();
      for (const name of migrationFiles) {
        const content = await readFile(path.join(DRIZZLE_DIR, name), 'utf8');
        await sql.unsafe(content);
        await sql.unsafe('insert into "_migrations" (name) values ($1)', [name]);
      }

      await sql`insert into users (id, email, name, password_hash, timezone, birth_month)
                values (${ids.user}, ${email}, ${'迁移用户'}, ${'scrypt$salt$hash'}, ${'Asia/Shanghai'}, ${'1995-06'})`;
      await sql`insert into contents (id, user_id, title, source, source_url, published_date, word_count, cefr, body, snapshot_key)
                values (${ids.content}, ${ids.user}, ${'Line one\nLine "two"'}, ${'The Daily Lens'},
                        ${'https://example.test/article'}, ${'2026-12-16'}, ${123}, ${'B2'},
                        ${'Body paragraph one.\n\nBody "quoted" paragraph two.'}, ${snapshotKey})`;
      await sql`insert into tags (id, user_id, parent_id, root_key, name, sort_order)
                values (${ids.tagParent}, ${ids.user}, null, ${'reading_topic'}, ${'Reading'}, ${1})`;
      await sql`insert into tags (id, user_id, parent_id, name, sort_order)
                values (${ids.tagChild}, ${ids.user}, ${ids.tagParent}, ${'Science'}, ${2})`;
      await sql`insert into material_tags (id, user_id, material_type, material_id, tag_id, source)
                values (${ids.materialTag}, ${ids.user}, ${'content'}, ${ids.content}, ${ids.tagChild}, ${'ai'})`;
      await sql`insert into lexicon_items (id, user_id, content_id, lemma, phonetic, definition, status, note, user_definition)
                values (${ids.lexicon}, ${ids.user}, ${ids.content}, ${'plateau'}, ${'/ˈplætəʊ/'},
                        ${'a period without progress'}, ${'learning'}, ${'note "quoted"'}, ${'停滞期'})`;
      await sql`insert into sentence_items (id, user_id, content_id, text, translation, context)
                values (${ids.sentence}, ${ids.user}, ${ids.content}, ${'Fluency is less a gift than a habit.'},
                        ${'流利与其说是天赋，不如说是习惯。'}, ${'context'})`;
      await sql.unsafe(
        `insert into knowledge_items (id, user_id, content_id, quote, source, ai_options, ai_blocks, supplement, content)
         values ($1, $2, $3, $4, $5, '["option a","option b"]'::jsonb,
                 '[{"type":"tip","text":"block text"}]'::jsonb, $6, $7)`,
        [ids.knowledge, ids.user, ids.content, 'quote', '笔记本', 'supplement', 'content'],
      );
      await sql`insert into cards (id, user_id, material_type, material_id, state, due, stability, difficulty)
                values (${ids.card}, ${ids.user}, ${'word'}, ${ids.lexicon}, ${2}, ${'2026-12-25T00:00:00Z'}, ${1.5}, ${4.25})`;
      await sql.unsafe(
        `insert into reviews (id, user_id, card_id, rating, state, due, stability, difficulty, log)
         values ($1, $2, $3, $4, $5, $6, $7, $8, '{"rating":3,"elapsed_days":1}'::jsonb)`,
        [ids.review, ids.user, ids.card, 3, 2, '2026-12-24T00:00:00Z', 1.5, 4.25],
      );
      await sql`insert into life_phases (id, user_id, name, start_month, end_month, color, note)
                values (${ids.phase}, ${ids.user}, ${'大学'}, ${'2015-09'}, ${'2019-06'}, ${'#1f6f54'}, ${'note'})`;
      await sql`insert into sessions (id, user_id, token_hash, expires_at)
                values (${ids.session}, ${ids.user}, ${'local-session-token-hash'}, now() + interval '1 day')`;
    } finally {
      await sql.end();
    }

    const sourceAdapter = new LocalStorageAdapter(sourceStorageDir);
    await sourceAdapter.ensureReady();
    await sourceAdapter.put(snapshotKey, '<!doctype html><p>Hello snapshot 迁移</p>', 'text/html');
    await sourceAdapter.put('users/orphan/audio/note.txt', 'orphan object', 'text/plain');

    const targetAdapter = new LocalStorageAdapter(targetStorageDir);
    await targetAdapter.ensureReady();
    await targetAdapter.put('extras/keep.txt', 'keep me', 'text/plain');
  }, 60_000);

  afterAll(async () => {
    await Promise.allSettled([
      admin(`drop database if exists ${sourceDbName} with (force)`),
      admin(`drop database if exists ${targetDbName} with (force)`),
    ]);
    if (workDir) await rm(workDir, { recursive: true, force: true });
  }, 60_000);

  it('exports local tables, schema and objects into a self-contained bundle', async () => {
    manifest = await exportBundle({
      outDir: bundleDir,
      sourceDbUrl,
      sourceStorage,
      appEnv: 'test',
      drizzleDir: DRIZZLE_DIR,
    });
    expect(manifest.format).toBe(BUNDLE_FORMAT);
    expect(manifest.schemaFiles.map((file) => file.name)).toEqual(EXPECTED_MIGRATIONS);
    const tableNames = manifest.tables.map((table) => table.name);
    expect(tableNames).toContain('users');
    expect(tableNames).toContain('tags');
    expect(tableNames).not.toContain('sessions');
    expect(tableNames).not.toContain('_migrations');
    expect(manifest.skipped).toEqual([
      expect.objectContaining({ table: 'sessions', rows: 1 }),
    ]);
    expect(manifest.tables.find((table) => table.name === 'tags')?.rows).toBe(2);
    expect(manifest.tables.find((table) => table.name === 'knowledge_items')?.rows).toBe(1);
    expect(manifest.tables.find((table) => table.name === 'contents')?.primaryKey).toEqual(['id']);
    expect(manifest.totals.rows).toBe(11);
    expect(manifest.objects.map((object) => object.key).sort()).toEqual(
      [snapshotKey, 'users/orphan/audio/note.txt'].sort(),
    );
    expect(manifest.objects.find((object) => object.key === snapshotKey)?.contentType).toBe(
      'text/html; charset=utf-8',
    );
    // The child tag UUID sorts before its parent, so import must topologically sort rows.
    expect(ids.tagChild < ids.tagParent).toBe(true);

    const usersLine = (await readFile(path.join(bundleDir, 'data', 'users.ndjson'), 'utf8')).trim();
    expect(JSON.parse(usersLine)).toMatchObject({
      id: ids.user,
      email,
      password_hash: 'scrypt$salt$hash',
    });
    await expect(verifyBundle(bundleDir)).resolves.toMatchObject({
      bundleDir: path.resolve(bundleDir),
    });
    await expect(
      exportBundle({
        outDir: bundleDir,
        sourceDbUrl,
        sourceStorage,
        drizzleDir: DRIZZLE_DIR,
      }),
    ).rejects.toThrow(/非空/);
  }, 60_000);

  it('plans an empty target read-only and reports pending schema migrations', async () => {
    const plan = await planImport({ bundleDir, targetDbUrl, targetStorage, migrate: true });
    expect(plan.pendingMigrations).toEqual(EXPECTED_MIGRATIONS);
    expect(plan.blocking).toEqual([]);
    expect(plan.tables.every((table) => !table.targetExists)).toBe(true);
    expect(plan.objects.missing).toBe(2);
    expect(plan.objects.extra).toBe(1);
    expect(plan.objects.toUpload).toHaveLength(2);
    const skipObjects = await planImport({
      bundleDir,
      targetDbUrl,
      targetStorage,
      skipObjects: true,
    });
    expect(skipObjects.objects.skipped).toBe(true);
    const blocked = await planImport({
      bundleDir,
      targetDbUrl,
      targetStorage,
      migrate: false,
    });
    expect(blocked.blocking.join('\n')).toMatch(/--no-migrate/);
    // Planning must not mutate the target.
    const sql = connectDatabase(targetDbUrl);
    try {
      const [row] = await sql.unsafe<{ present: boolean }[]>(
        `select to_regclass('public.users') is not null as present`,
      );
      expect(row?.present).toBe(false);
    } finally {
      await sql.end();
    }
  }, 60_000);

  it('applies schema, uploads objects and inserts all rows, then verifies', async () => {
    const result = await importBundle({ bundleDir, targetDbUrl, targetStorage });
    expect(result.schemaMigrationsApplied).toEqual(EXPECTED_MIGRATIONS);
    expect(result.rowsInsertedTotal).toBe(manifest.totals.rows);
    expect(result.rowsInserted.users).toBe(1);
    expect(result.rowsInserted.tags).toBe(2);
    expect(result.rowsInserted.sessions).toBeUndefined();
    expect(result.objectsUploaded).toBe(2);
    expect(result.verification.ok).toBe(true);

    const sql = connectDatabase(targetDbUrl);
    try {
      const [user] = await sql.unsafe<{ email: string; password_hash: string }[]>(
        `select email, password_hash from users where id = $1`,
        [ids.user],
      );
      expect(user).toEqual({ email, password_hash: 'scrypt$salt$hash' });

      const [sessions] = await sql.unsafe<{ n: number }[]>(
        `select count(*)::int as n from sessions`,
      );
      expect(sessions?.n).toBe(0);

      const [tag] = await sql.unsafe<{ parent_id: string }[]>(
        `select parent_id from tags where id = $1`,
        [ids.tagChild],
      );
      expect(tag?.parent_id).toBe(ids.tagParent);

      const [knowledge] = await sql.unsafe<
        { ai_options: string[]; ai_blocks: { type: string; text: string }[] }[]
      >(`select ai_options, ai_blocks from knowledge_items where id = $1`, [ids.knowledge]);
      expect(knowledge?.ai_options).toEqual(['option a', 'option b']);
      expect(knowledge?.ai_blocks).toEqual([{ type: 'tip', text: 'block text' }]);

      const [content] = await sql.unsafe<{ title: string; body: string; snapshot_key: string }[]>(
        `select title, body, snapshot_key from contents where id = $1`,
        [ids.content],
      );
      expect(content).toEqual({
        title: 'Line one\nLine "two"',
        body: 'Body paragraph one.\n\nBody "quoted" paragraph two.',
        snapshot_key: snapshotKey,
      });

      const rls = await sql.unsafe<{ relname: string; relrowsecurity: boolean }[]>(
        `select relname, relrowsecurity from pg_class
          where relnamespace = 'public'::regnamespace and relname in ('contents', 'tags', 'reviews')`,
      );
      expect(rls).toHaveLength(3);
      expect(rls.every((row) => row.relrowsecurity)).toBe(true);
      expect(await getAppliedMigrations(sql)).toEqual(EXPECTED_MIGRATIONS);
    } finally {
      await sql.end();
    }

    const targetAdapter = new LocalStorageAdapter(targetStorageDir);
    expect((await targetAdapter.get(snapshotKey))?.body.toString('utf8')).toContain(
      'Hello snapshot 迁移',
    );
    expect((await targetAdapter.get('extras/keep.txt'))?.body.toString('utf8')).toBe('keep me');
  }, 60_000);

  it('is idempotent when re-run against the same bundle', async () => {
    const plan = await planImport({ bundleDir, targetDbUrl, targetStorage });
    expect(plan.blocking).toEqual([]);
    expect(plan.pendingMigrations).toEqual([]);
    expect(
      plan.tables.every(
        (table) => table.missing === 0 && table.modified === 0 && table.extra === 0,
      ),
    ).toBe(true);
    const again = await importBundle({ bundleDir, targetDbUrl, targetStorage });
    expect(again.rowsInsertedTotal).toBe(0);
    expect(again.objectsUploaded).toBe(0);
    expect(again.verification.ok).toBe(true);
    const verified = await verifyTarget({
      bundleDir,
      targetDbUrl,
      targetStorage,
      strict: true,
    });
    expect(verified.ok).toBe(true);
  }, 60_000);

  it('detects modified target rows and refuses to overwrite them', async () => {
    const sql = connectDatabase(targetDbUrl);
    try {
      await sql.unsafe(`update users set name = 'Tampered' where id = $1`, [ids.user]);
    } finally {
      await sql.end();
    }
    const plan = await planImport({ bundleDir, targetDbUrl, targetStorage });
    expect(plan.blocking.join('\n')).toMatch(/内容不同/);
    expect(plan.tables.find((table) => table.name === 'users')?.modified).toBe(1);
    await expect(importBundle({ bundleDir, targetDbUrl, targetStorage })).rejects.toThrow(
      /导入前检查未通过/,
    );
    const verified = await verifyTarget({ bundleDir, targetDbUrl, targetStorage });
    expect(verified.ok).toBe(false);
    expect(verified.tables.find((table) => table.name === 'users')?.modified).toBe(1);

    const restore = connectDatabase(targetDbUrl);
    try {
      await restore.unsafe(`update users set name = '迁移用户' where id = $1`, [ids.user]);
    } finally {
      await restore.end();
    }
  }, 60_000);

  it('blocks unexpected target rows unless --merge is used, and supports --strict verification', async () => {
    const extraEmail = `extra-${suffix}@example.test`;
    const sql = connectDatabase(targetDbUrl);
    try {
      await sql.unsafe(`insert into users (email, name) values ($1, 'Extra User')`, [extraEmail]);
    } finally {
      await sql.end();
    }
    const plan = await planImport({
      bundleDir,
      targetDbUrl,
      targetStorage,
      merge: false,
    });
    expect(plan.blocking.join('\n')).toMatch(/--merge/);
    await expect(importBundle({ bundleDir, targetDbUrl, targetStorage })).rejects.toThrow(
      /导入前检查未通过/,
    );

    const merged = await importBundle({
      bundleDir,
      targetDbUrl,
      targetStorage,
      merge: true,
    });
    expect(merged.rowsInsertedTotal).toBe(0);
    expect(merged.verification.ok).toBe(true);

    const lenient = await verifyTarget({ bundleDir, targetDbUrl, targetStorage });
    expect(lenient.ok).toBe(true);
    expect(lenient.tables.find((table) => table.name === 'users')?.extra).toBe(1);
    const strict = await verifyTarget({
      bundleDir,
      targetDbUrl,
      targetStorage,
      strict: true,
    });
    expect(strict.ok).toBe(false);

    const cleanup = connectDatabase(targetDbUrl);
    try {
      await cleanup.unsafe(`delete from users where email = $1`, [extraEmail]);
    } finally {
      await cleanup.end();
    }
  }, 60_000);

  it('detects and re-uploads a missing target object', async () => {
    const targetAdapter = new LocalStorageAdapter(targetStorageDir);
    await targetAdapter.delete(snapshotKey);
    const failed = await verifyTarget({ bundleDir, targetDbUrl, targetStorage });
    expect(failed.ok).toBe(false);
    expect(failed.objects.missing).toBe(1);

    const repaired = await importBundle({ bundleDir, targetDbUrl, targetStorage });
    expect(repaired.rowsInsertedTotal).toBe(0);
    expect(repaired.objectsUploaded).toBe(1);
    expect(repaired.verification.ok).toBe(true);
    expect(await targetAdapter.exists(snapshotKey)).toBe(true);
  }, 60_000);

  it('rejects a tampered bundle before touching the target', async () => {
    const corruptDir = path.join(workDir, 'corrupt-bundle');
    await cp(bundleDir, corruptDir, { recursive: true });
    const usersFile = path.join(corruptDir, 'data', 'users.ndjson');
    const content = await readFile(usersFile, 'utf8');
    await writeFile(usersFile, `${content}{"id":"tampered"}\n`);
    await expect(verifyBundle(corruptDir)).rejects.toThrow(/Bundle 校验失败/);
    await expect(
      importBundle({ bundleDir: corruptDir, targetDbUrl, targetStorage }),
    ).rejects.toThrow(/Bundle 校验失败/);
  }, 60_000);
});
