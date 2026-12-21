import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  USAGE,
  databaseIdentity,
  describeDatabaseUrl,
  errorMessage,
  exportBundle,
  importBundle,
  parseCliArgs,
  planImport,
  sourceDatabaseUrl,
  sourceStorageConfig,
  targetDatabaseUrl,
  targetStorageConfig,
  verifyTarget,
  type CliOptions,
  type ImportResult,
  type Manifest,
  type Plan,
  type VerifyResult,
} from './cloud-migrate/lib';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const drizzleDir = path.resolve(scriptDir, '..', 'drizzle');

function loadEnvFiles(options: CliOptions): void {
  const sourceEnv = options.sourceEnv ?? '.env.local';
  if (existsSync(sourceEnv)) config({ path: sourceEnv });
  if (existsSync('.env')) config();
  if (options.command !== 'export') {
    const targetEnv = options.targetEnv ?? '.env.cloud.local';
    if (existsSync(targetEnv)) config({ path: targetEnv });
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function relativeForDisplay(target: string): string {
  const relative = path.relative(process.cwd(), path.resolve(target));
  if (!relative) return '.';
  return relative.startsWith('..') ? path.resolve(target) : relative;
}

function printExportSummary(manifest: Manifest, bundleDir: string): void {
  console.log(`\nBundle 已生成: ${path.resolve(bundleDir)}`);
  console.log(`- 数据表: ${manifest.tables.length} 张，共 ${manifest.totals.rows} 行`);
  for (const table of manifest.tables) {
    console.log(`  ${table.name}: ${table.rows} 行`);
  }
  for (const skipped of manifest.skipped) {
    console.log(`- 已跳过表 ${skipped.table}: ${skipped.rows} 行（${skipped.reason}）`);
  }
  console.log(
    `- 对象存储: ${manifest.totals.objects} 个文件，${formatBytes(manifest.totals.objectBytes)}`,
  );
  console.log(
    `- schema 迁移: ${manifest.schemaFiles.map((file) => file.name).join(', ') || '(无)'}`,
  );
  for (const warning of manifest.warnings) console.log(`! 注意: ${warning}`);
  console.log(
    '\n注意: bundle 包含账号密码哈希与个人内容，请妥善保管，不要提交到 Git；确认云端迁移成功后删除。',
  );
  const bundleArg = relativeForDisplay(bundleDir);
  console.log(
    `\n下一步: npm run cloud:plan -- "${bundleArg}"（只读预检；确认后加 --apply 导入）`,
  );
}

function printPlan(plan: Plan, title: string): void {
  console.log(`\n[${title}] bundle: ${plan.bundleDir}`);
  console.log(`源数据库: ${plan.sourceDatabase}${plan.appEnv ? `（APP_ENV=${plan.appEnv}）` : ''}`);
  console.log(
    `Schema: 目标已应用 ${plan.appliedMigrations.length} 个迁移，待应用 ${plan.pendingMigrations.length} 个` +
      (plan.pendingMigrations.length > 0 ? `（${plan.pendingMigrations.join(', ')}）` : ''),
  );
  for (const table of plan.tables) {
    if (!table.targetExists) {
      console.log(
        `  表 ${table.name}: bundle ${table.bundleRows} 行 / 目标表尚不存在（待 schema 初始化）`,
      );
      continue;
    }
    const state =
      table.missing === 0 && table.extra === 0 && table.modified === 0
        ? table.contentHashMatch
          ? '一致'
          : '哈希不一致'
        : table.missing === 0 && table.extra === 0
          ? '内容不同'
          : '部分缺失/有差异';
    console.log(
      `  表 ${table.name}: bundle ${table.bundleRows} 行 / 目标 ${table.targetRows ?? 0} 行 / 缺失 ${table.missing} / 内容不同 ${table.modified} / 目标多余 ${table.extra} / ${state}`,
    );
    if (table.sampleModified.length > 0) {
      console.log(`    内容不同的主键示例: ${table.sampleModified.join(', ')}`);
    }
    if (table.sampleExtra.length > 0) {
      console.log(`    目标多余的主键示例: ${table.sampleExtra.join(', ')}`);
    }
  }
  if (plan.objects.skipped) {
    console.log('对象存储: 已跳过（--skip-objects）');
  } else {
    console.log(
      `对象存储: bundle ${plan.objects.bundleObjects} 个（${formatBytes(plan.objects.bundleBytes)}） / 目标 ${
        plan.objects.targetObjects === null ? '桶或目录不存在' : `${plan.objects.targetObjects} 个`
      } / 缺失 ${plan.objects.missing} / 大小冲突 ${plan.objects.sizeConflict} / 目标多余 ${plan.objects.extra} / 待上传 ${plan.objects.toUpload.length}（${formatBytes(plan.objects.bytesToUpload)}）`,
    );
  }
  if (plan.blocking.length > 0) {
    console.log(`\n阻塞项（${plan.blocking.length}）:`);
    for (const item of plan.blocking) console.log(`  - ${item}`);
  } else {
    console.log('\n检查结果: 未发现阻塞项。');
  }
  for (const warning of plan.warnings) console.log(`! 注意: ${warning}`);
}

function printVerify(result: VerifyResult): void {
  console.log(`\n校验结果: ${result.ok ? '通过' : '未通过'}`);
  console.log(
    `Schema: ${result.schema.ok ? '一致' : '不一致'}${
      result.schema.missingMigrations.length > 0
        ? `（缺少 ${result.schema.missingMigrations.join(', ')}）`
        : ''
    }${
      result.schema.extraMigrations.length > 0
        ? `（目标多出 ${result.schema.extraMigrations.join(', ')}）`
        : ''
    }`,
  );
  for (const table of result.tables) {
    console.log(
      `  表 ${table.name}: ${table.ok ? 'OK' : 'FAIL'}（bundle ${table.bundleRows} 行 / 目标 ${
        table.targetRows ?? 0
      } 行 / 缺失 ${table.missing} / 内容不同 ${table.modified} / 目标多余 ${table.extra}）`,
    );
  }
  if (result.objects.skipped) {
    console.log('对象存储: 跳过校验（--skip-objects）');
  } else {
    console.log(
      `对象存储: ${result.objects.ok ? 'OK' : 'FAIL'}（bundle ${result.objects.bundleObjects} 个 / 缺失 ${result.objects.missing} / 不一致 ${result.objects.mismatched} / 目标多余 ${result.objects.extra}）`,
    );
  }
  for (const error of result.errors) console.log(`  ✗ ${error}`);
  for (const warning of result.warnings) console.log(`! 注意: ${warning}`);
}

function printImportResult(result: ImportResult): void {
  console.log('\n导入完成');
  console.log(
    `- 新应用 schema 迁移: ${result.schemaMigrationsApplied.length > 0 ? result.schemaMigrationsApplied.join(', ') : '无'}`,
  );
  console.log(
    `- 上传对象: ${result.objectsUploaded} 个（${formatBytes(result.objectBytesUploaded)}）`,
  );
  console.log(`- 写入数据行: 共 ${result.rowsInsertedTotal} 行`);
  for (const [table, rows] of Object.entries(result.rowsInserted)) {
    if (rows > 0) console.log(`  ${table}: ${rows} 行`);
  }
  printVerify(result.verification);
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help || !options.command) {
    console.log(USAGE);
    process.exitCode = options.help ? 0 : 1;
    return;
  }
  loadEnvFiles(options);
  const log = (message: string): void => console.log(message);

  if (options.command === 'export') {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outDir = options.outDir ?? path.join('.data', 'cloud-migration', timestamp);
    const manifest = await exportBundle({
      outDir,
      sourceDbUrl: sourceDatabaseUrl(),
      sourceStorage: sourceStorageConfig(),
      appEnv: process.env.APP_ENV ?? null,
      objectPrefix: options.prefix,
      skipObjects: options.skipObjects,
      drizzleDir,
      onProgress: log,
    });
    printExportSummary(manifest, outDir);
    return;
  }

  const bundleDir = options.bundleDir;
  if (!bundleDir) throw new Error(`${options.command} 需要 <bundleDir> 参数`);
  const targetDbUrl = targetDatabaseUrl();
  const targetStorage = targetStorageConfig();

  if (options.command === 'plan') {
    const plan = await planImport({
      bundleDir,
      targetDbUrl,
      targetStorage,
      merge: options.merge,
      migrate: options.migrate,
      skipObjects: options.skipObjects,
      overwriteObjects: options.overwriteObjects,
      onProgress: log,
    });
    console.log(`目标数据库: ${describeDatabaseUrl(targetDbUrl)}`);
    printPlan(plan, '预检');
    if (plan.blocking.length > 0) process.exitCode = 1;
    return;
  }

  if (options.command === 'verify') {
    const result = await verifyTarget({
      bundleDir,
      targetDbUrl,
      targetStorage,
      skipObjects: options.skipObjects,
      strict: options.strict,
      onProgress: log,
    });
    console.log(`目标数据库: ${describeDatabaseUrl(targetDbUrl)}`);
    printVerify(result);
    if (!result.ok) process.exitCode = 1;
    return;
  }

  // import
  if (!options.apply) {
    const plan = await planImport({
      bundleDir,
      targetDbUrl,
      targetStorage,
      merge: options.merge,
      migrate: options.migrate,
      skipObjects: options.skipObjects,
      overwriteObjects: options.overwriteObjects,
      onProgress: log,
    });
    console.log(`目标数据库: ${describeDatabaseUrl(targetDbUrl)}`);
    printPlan(plan, '导入预检（dry-run）');
    if (plan.blocking.length > 0) {
      process.exitCode = 1;
      return;
    }
    const pendingRows = plan.tables.reduce((sum, table) => sum + table.missing, 0);
    console.log(
      `\n这是 dry-run，没有写入任何数据。将写入 ${pendingRows} 行数据、上传 ${plan.objects.toUpload.length} 个对象、应用 ${plan.pendingMigrations.length} 个迁移。`,
    );
    console.log(`确认后执行: npm run cloud:import -- "${relativeForDisplay(bundleDir)}" --apply`);
    return;
  }

  const sourceIdentity = databaseIdentity(sourceDatabaseUrl());
  if (sourceIdentity && sourceIdentity === databaseIdentity(targetDbUrl)) {
    console.warn('! 警告: TARGET_DATABASE_URL 与本地源数据库指向同一数据库，请确认这是有意为之。');
  }
  console.log(`目标数据库: ${describeDatabaseUrl(targetDbUrl)}`);
  const result = await importBundle({
    bundleDir,
    targetDbUrl,
    targetStorage,
    merge: options.merge,
    migrate: options.migrate,
    skipObjects: options.skipObjects,
    overwriteObjects: options.overwriteObjects,
    onProgress: log,
  });
  printImportResult(result);
  if (!result.verification.ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`迁移失败: ${errorMessage(error)}`);
  if (process.env.DEBUG) console.error(error);
  process.exit(1);
});
