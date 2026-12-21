# 本地 → 云端数据迁移指南（Vocaevo）

当你在本地环境（Docker Postgres + 本地 Silo / 本地目录对象存储）已经积累了真实的学习资料，准备部署到云端（Supabase / 其他托管 Postgres + Cloudflare R2 / 其他 S3 兼容存储）时，使用 `apps/web` 内置的 `cloud-migrate` 工具把你的数据整体搬过去。

> 一句话流程：**本地导出成可校验的 bundle → 只读预检 → 导入云端 → 校验 → 切换应用环境变量**。
>
> 本工具迁移的是**数据**（数据库行、对象存储文件、schema 迁移版本），不负责部署应用代码，也不是持续同步/增量复制工具。

## 1. 迁移什么、不迁移什么

| 内容 | 是否迁移 | 说明 |
| --- | --- | --- |
| Postgres 业务数据 | ✅ | `users`、`contents`、`tags`、`material_tags`、`lexicon_items`、`sentence_items`、`knowledge_items`、`cards`、`reviews`、`life_phases`，以及后续通过 Drizzle 迁移新增的表；按外键顺序自动搬运，保留原有 UUID、时间戳与 JSONB 内容 |
| 对象存储文件 | ✅（默认） | `StorageAdapter` 枚举到的全部对象（如 `users/{userId}/contents/{contentId}/snapshot.html`），逐文件 SHA-256 校验；可用 `--prefix users/` 只迁移用户资料，或 `--skip-objects` 跳过 |
| Schema 迁移 | ✅ | 导出时把源库 `_migrations` 对应的 `drizzle/*.sql` 一并打进 bundle；导入时在目标库执行，再写入 `_migrations` 记录 |
| `sessions` 登录会话 | ❌ | 会话令牌绑定原环境，迁移后用户重新登录即可；bundle 会记录跳过行数 |
| 环境变量与密钥 | ❌ | `.env.local` / `.env.cloud.local` 中的数据库密码、R2 Key、LLM Key 等需要你在云端平台重新配置 |
| 应用代码 / 部署配置 | ❌ | 按项目部署方案（Vercel / VPS 等）单独发布 |
| 演示数据 | ❌ | 工具不会执行 `db:seed`；如果源库中存在演示账号 `demo@vocaevo.local`，导出时会给出警告 |

**关于账号与认证**：当前应用的本地认证把 `email` 与 `scrypt` 密码哈希存在 `users` 表里，工具会原样迁移这些行，因此云端继续使用本地认证时，用户可以用原密码登录。Supabase Auth 尚未接入应用；如果将来切换认证，需要另行把 `users` 映射到 `auth.users`（或让用户重置密码/走邀请），本工具不会创建 Supabase Auth 用户。

## 2. 原理与安全保障

```
本地 Postgres ──(只读可重复读事务, 按主键排序)──┐
本地对象存储 ──(list + get, SHA-256)────────────┼──► bundle 目录
本地 drizzle/*.sql（已应用的迁移）───────────────┘      │
                                                        ▼
云端 Postgres（owner/admin 连接）◄── 先上传对象，再按外键顺序 INSERT 缺失行
云端对象存储（R2 等）            ◄── 只上传缺失/大小冲突的对象（除非 --overwrite-objects）
                                                        │
                                                        ▼
                                              verify：逐表内容哈希 + 逐对象 SHA-256
```

- **bundle 自包含**：`manifest.json` 记录每张表/每个对象/每个迁移文件的 SHA-256、行数、主键、schema 迁移列表；数据文件是每表一个 NDJSON（每行一条 `row_to_json` 记录，按主键排序）；对象文件保留原始 key 路径；迁移 SQL 放在 `schema/`。拿到 bundle 的任意机器都能导入，不需要连着本地数据库。
- **只读导出**：`export` 在 `REPEATABLE READ READ ONLY` 事务里读取所有表，不会改源库；`plan` / `verify` 只读目标；只有 `import --apply` 会写目标。
- **失败安全的默认行为**：
  - 目标表有“同主键但内容不同”的行 → **拒绝导入**，不会覆盖云端已有数据；
  - 目标表有 bundle 之外的多余行 → 默认**拒绝**，确认要保留这些行时加 `--merge`；
  - 目标已有同名但大小不同的对象 → 默认拒绝，确认覆盖时加 `--overwrite-objects`；
  - 目标 schema 已应用 bundle 之外的迁移（版本不一致）→ 拒绝，请使用全新目标库或重新导出。
- **可重试 / 幂等**：重复执行 `import --apply` 只会补写缺失的行与对象（已存在且一致的行会跳过），适合中断后重跑；每次写入完成后都会自动运行一次 `verify`。
- **不删数据**：工具不会删除目标中多出来的行或对象，也不会删除源数据。

## 3. 前置准备

### 3.1 云端资源

1. **云端 Postgres**（例如 Supabase 项目）。准备一个**直连或会话模式**的 admin/owner 连接串：
   - 工具需要用它执行 schema 迁移与批量导入，**不要用 transaction pooler（如 Supabase 6543 端口）**，会话级设置、多语句迁移与长事务在事务池上不可靠。
   - 如果本机网络只有 IPv4，可用 Supabase 的 Session pooler 连接串（端口 5432，用户名形如 `postgres.<project-ref>`）；直连串通常形如：
     `postgres://postgres:<DB_PASSWORD>@db.<project-ref>.supabase.co:5432/postgres?sslmode=require`
   - Supabase 的 `postgres` 角色可作为目标库 owner 连接；工具会在计划/校验阶段检查该角色能否看到全部行（表 owner 或 `BYPASSRLS`）。
   - **应用运行时角色**：应用仍应使用非 owner、`NOBYPASSRLS` 角色连接数据库以强制 RLS（本地是 `vocaevo_app`）。如果新云库还没有这个角色，建议**在导入前**用目标库 SQL 执行类似下面的语句创建（按需替换密码，使用强密码）：

     ```sql
     CREATE ROLE vocaevo_app LOGIN PASSWORD '<强密码>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
     GRANT CONNECT ON DATABASE postgres TO vocaevo_app;
     GRANT USAGE ON SCHEMA public TO vocaevo_app;
     ```

     bundle 中的 Drizzle 迁移会检测 `vocaevo_app` 是否存在，存在时自动授予表/序列权限；不存在则跳过（迁移本身不会报错）。如果导入后才创建角色，需要按 `drizzle/0000_init.sql` 末尾的 GRANT 手工补授。`vocaevo_app` 只能用目标库允许的方式连接（自建 Postgres 直接连；托管平台的池化用户名规则以其文档为准）。

2. **云端对象存储**（推荐 Cloudflare R2 私有桶）：
   - 创建桶（例如 `vocaevo`）；也可以先不建，工具在导入时会尝试 `CreateBucket`，若平台不允许自动建桶则按平台控制台手动创建。
   - 准备 API Token / 访问密钥，至少需要列出桶内对象（ListBucket）、读取（GetObject）、写入（PutObject）权限。导入需要先枚举目标对象来判断缺失项。
   - 记下 endpoint、region（R2 为 `auto`）、bucket、Access Key ID、Secret Access Key。

3. 确认目标库是**空库**（或只包含你明确要保留、且与 bundle 不冲突的数据）。全新项目最省心；如果目标库已经初始化过管理员账号，默认会因“目标多余行”被拒绝，请改用新库，或确认用 `--merge` 保留已有行。

### 3.2 配置目标环境变量

在 `apps/web` 下：

```bash
cp .env.cloud.example .env.cloud.local
```

编辑 `.env.cloud.local`（已被 `.gitignore` 忽略，不要提交）：

```dotenv
# 目标库：owner/admin 连接，直连或 Session 模式
TARGET_DATABASE_URL=postgres://postgres:<DB_PASSWORD>@db.<project-ref>.supabase.co:5432/postgres?sslmode=require

# 目标对象存储：s3 = R2 / S3 兼容；local = 文件系统（VPS / 本地演练）
TARGET_STORAGE_DRIVER=s3
TARGET_S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
TARGET_S3_REGION=auto
TARGET_S3_BUCKET=vocaevo
TARGET_S3_ACCESS_KEY_ID=<R2_ACCESS_KEY_ID>
TARGET_S3_SECRET_ACCESS_KEY=<R2_SECRET_ACCESS_KEY>
TARGET_S3_FORCE_PATH_STYLE=true
```

源环境仍读取 `apps/web/.env.local`（或 shell 环境变量，shell 优先）：

- `SOURCE_DATABASE_URL`（可选，优先）或 `MIGRATION_DATABASE_URL`：本地 **owner/admin** 连接（RLS 会挡住非 owner 角色的全量读取，不能用普通运行时角色）；
- `STORAGE_DRIVER`、`LOCAL_STORAGE_DIR`、`S3_*`：本地对象存储配置，与本地应用一致。

### 3.3 迁移窗口

工具是**全量快照迁移**，不是持续同步：

- 导出前请暂停本地写入（停掉 `npm run dev` 或确保没有其他进程在写库/写对象存储）；否则可能导出到跨表的中间状态。数据库部分在只读事务里是一致的，但对象存储与数据库之间不是同一个事务，最稳妥的做法就是暂停写入后再导出。
- 迁移期间云端应用先不要对用户开放写入；导入完成并校验通过后再切流。
- 确认本地磁盘有足够空间放 bundle（bundle 大致等于数据库导出文本 + 对象文件大小）。默认输出在 `apps/web/.data/cloud-migration/<时间戳>`，该目录已被 Git 忽略。

## 4. 操作步骤（在 `apps/web` 下执行）

### 第 1 步：本地导出 bundle

```bash
npm run cloud:export
# 或指定目录
npm run cloud:export -- --out ../../backups/cloud-migration-20261221
```

常用选项：

- `--prefix users/`：只导出该 key 前缀下的对象（例如只迁移用户资料，不带上 `catalog/` 或 `backups/`）；
- `--skip-objects`：只迁移数据库，不导对象存储（之后可在云端另行同步对象，`verify` 时也加 `--skip-objects`）；
- `--source-env <file>`：指定源环境变量文件（默认 `.env.local`；之后会尝试 `.env`）。

输出会列出每张表导出行数、跳过 `sessions` 的行数、对象数量/大小、schema 迁移文件，并打印 bundle 绝对路径。最后一行给出下一步命令。

> bundle 里有账号密码哈希、文章、笔记等敏感内容：不要提交 Git、不要发到公共网盘，确认云端迁移成功后删除本地 bundle。

### 第 2 步：只读预检（plan）

```bash
npm run cloud:plan -- "<第 1 步输出的 bundle 目录>"
```

预检会：

- 校验 bundle 内所有文件 SHA-256 与行数；
- 连接目标库，列出待应用的 schema 迁移；
- 逐表比较：bundle 行数、目标行数、缺失行、同主键但内容不同的行、目标多余行；
- 列出目标对象存储：缺失对象、大小冲突、待上传数量、目标多余对象；
- 汇总**阻塞项**与提示。存在阻塞项时退出码非 0（但仍不会写入数据）。

常用选项：`--merge`（允许目标已有额外行）、`--overwrite-objects`（重新上传全部对象）、`--skip-objects`、`--no-migrate`（不允许自动应用 schema 迁移）。

### 第 3 步：导入云端

先跑一遍 dry-run（默认行为）：

```bash
npm run cloud:import -- "<bundle 目录>"
```

确认无误后加 `--apply` 真正执行：

```bash
npm run cloud:import -- "<bundle 目录>" --apply
```

导入顺序：应用 bundle 中缺失的 schema 迁移 → 重新预检并确认无阻塞 → 创建/检查目标桶并上传缺失对象 → 按外键顺序写入数据行 → 自动执行 `verify`。

选项含义：

| 选项 | 作用 |
| --- | --- |
| `--apply` | 真正写入目标库与目标存储；不加只做 dry-run |
| `--merge` | 允许目标表存在 bundle 之外的行（保留不动）；**不会**覆盖同主键不同内容的行 |
| `--overwrite-objects` | 忽略目标已有对象，重新上传 bundle 中全部对象（适用于修复对象内容不一致） |
| `--skip-objects` | 跳过对象迁移；`verify` 时也需加 |
| `--no-migrate` | 不自动应用 bundle 中的 schema 迁移（要求目标 schema 已就绪） |

中断后直接重新执行同一条 `--apply` 命令即可续传：已一致的行/对象会跳过，缺失部分补齐。

### 第 4 步：校验

```bash
npm run cloud:verify -- "<bundle 目录>"
```

`verify` 会逐表重整目标行并比对内容哈希（不是只比行数），逐对象下载并比对 SHA-256，并检查 schema 迁移版本。默认允许目标存在 bundle 之外的多余行/对象（会给出警告）；加 `--strict` 则要求目标表没有任何多余行。存在 `sessions` 表且为空是正常的（会话不迁移）。

### 第 5 步：切换云端应用

把云端应用的环境变量指向新资源（示例）：

```dotenv
APP_ENV=production
NODE_ENV=production
APP_URL=https://your-domain.example

# 应用运行时：非 owner、NOBYPASSRLS 角色（如 vocaevo_app）
DATABASE_URL=postgres://vocaevo_app:<密码>@<云端数据库地址>:5432/postgres?sslmode=require
# 仅迁移/运维脚本使用（owner/admin）
MIGRATION_DATABASE_URL=postgres://postgres:<密码>@db.<project-ref>.supabase.co:5432/postgres?sslmode=require

STORAGE_DRIVER=s3
S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=vocaevo
S3_ACCESS_KEY_ID=<R2_ACCESS_KEY_ID>
S3_SECRET_ACCESS_KEY=<R2_SECRET_ACCESS_KEY>
S3_FORCE_PATH_STYLE=true

# LLM / 邮件 / 监控等按需配置
```

注意：

- 应用用的是 `S3_*` 与 `DATABASE_URL` / `MIGRATION_DATABASE_URL`；工具额外用的 `TARGET_*` 无需配置到应用里。
- 云端不要执行 `npm run db:seed`；`APP_ENV=production` 下脚本也会默认拒绝。
- 用户 `sessions` 未迁移，切流后需要重新登录（密码不变）。

### 验收清单

- `cloud:verify` 通过（`ok: true`，无缺失/内容不同的表与对象）；
- 用本地已有用户能登录云上站点（用原密码）；
- 随机打开一篇文章：正文、标签、词条/句子/小知识存在；有快照的文章能在阅读器「查看快照」中正常显示；
- 复习页能看到原有 FSRS 卡片与到期时间，评分一次后复习日志落库；
- 笔记本、标签树、统计与阶段标签数据完整；
- 云端应用日志无数据库/对象存储错误，RLS 仍生效（普通用户看不到别人的内容）；
- 确认无误后再删除本地 bundle，并保留本地源库一段时间的冷备份作为回滚兜底。

## 5. 回滚

- `export` / `plan` / `verify` 都不改源库；`import` 只写云端目标，不改本地。本地数据始终保留，可作为兜底。
- 若切流后发现云端异常，最简单的回滚是把应用环境变量切回本地配置（指向本地 Postgres / Silo），本地服务恢复即可继续使用；云端目标库若已导入脏数据，建议直接重建为全新项目/数据库后再重来，工具不支持自动清理目标。
- 如果目标库是已有数据的库，导入前请自行做一次平台快照/备份（本工具的 `--merge` 不会清理任何原有行，但也不会替你备份）。

## 6. 常见问题与边界

**Q：重复迁移或源数据后来更新了怎么办？**
工具不做增量/双写。正确做法是在停机窗口重新导出完整 bundle，并导入**全新的空目标库**（或已清空的目标库）。如果目标中已有相同主键但内容不同的行，`plan`/`import` 会拒绝覆盖，这是有意设计的防误覆盖保护。

**Q：目标库里已经有管理员账号（首次初始化创建的）？**
默认会被判定为“目标多余行”并阻塞。请改用空目标库；如确实要保留，确认后用 `--merge`（同邮箱不同 UUID 可能触发唯一约束错误，工具会直接报错而不会悄悄跳过）。

**Q：只想迁移文件、或只想迁移数据库？**
只想迁移数据库：导出与导入/校验都加 `--skip-objects`。只想迁移用户资料对象（不带上其它前缀）：导出加 `--prefix users/`（仍会迁移数据库；目标对象存储里不会删除已经存在的额外对象）。

**Q：对象存储里有 `backups/`、`catalog/` 等其它前缀？**
默认导出桶内全部对象（在指定 `--prefix` 时只导出该前缀）。如果桶里混有备份文件而不想搬走，请加 `--prefix users/` 或 `--prefix catalog/`，或用对象存储的控制台/生命周期规则另行处理。bundle 中多余的对象不会被目标删除。

**Q：某篇文章 `snapshot_key` 有值但本地对象存储找不到对应文件？**
导出时会给出警告并继续（文章正文仍会迁移，阅读器会显示「暂无快照」）。需要的话先修复本地对象存储再重新导出。

**Q：S3 / R2 凭证需要哪些权限？**
至少 ListBucket（列对象，用来判断缺失/冲突）、GetObject（导出时读取源、校验时读取目标）、PutObject（导入目标）；如果允许工具自动建桶，还需要 CreateBucket。R2 Token 建议只授予目标桶读写权限。

**Q：报错提示目标连接角色看不到全部数据 / RLS？**
目标连接必须用 owner/admin 角色（例如 Supabase 的 `postgres`），不能用普通应用运行时角色。工具会检查当前角色是否拥有表或具有 `BYPASSRLS`。

**Q：Supabase 用不了 `--migrate` 自动建表？**
确认 `TARGET_DATABASE_URL` 是直连或 Session 模式（非 transaction pooler），且用的不是受限的匿名/只读角色。Supabase 项目的 public schema 与本项目迁移均使用标准 Postgres 语句；`0000_init.sql` 末尾的 `GRANT ... TO vocaevo_app` 已做条件判断，没有该角色时会自动跳过，不会因托管平台没有该角色而失败。

**Q：这个工具能当每日备份用吗？**
它面向“本地 → 云端的一次性/停机窗口迁移”，输出 bundle 带对象文件，也可以被用作离线备份思路；但每日备份仍建议按 `docs/TECH_STACK.md` §5.6 使用 `pg_dump` / Supabase CLI 导出到对象存储并定期恢复演练。

## 7. 命令速查

```bash
# 在 apps/web 目录
npm run cloud:export                                  # 导出到 .data/cloud-migration/<时间戳>
npm run cloud:export -- --out <目录> [--prefix users/] [--skip-objects]
npm run cloud:plan -- <bundle> [--merge] [--overwrite-objects] [--skip-objects] [--no-migrate]
npm run cloud:import -- <bundle>                      # dry-run
npm run cloud:import -- <bundle> --apply [--merge] [--overwrite-objects] [--skip-objects] [--no-migrate]
npm run cloud:verify -- <bundle> [--skip-objects] [--strict]
```

所有命令都支持 `--source-env <file>` / `--target-env <file>`（默认 `.env.local` 与 `.env.cloud.local`）与 `--help`。
