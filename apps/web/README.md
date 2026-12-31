# apps/web — Vocaevo 云端 / 本地 Web 应用

> **状态：M1 本地纵向切片已可运行。** 当前实现以「本地部署优先」落地：Next.js 16 + 本地 Postgres（Drizzle + RLS）+ 本地认证（含首次初始化）+ LLM 网关（无 Key 时本地回退）+ 本地 Silo 对象存储（S3 兼容适配器，可直接切换 Cloudflare R2）。已区分 `APP_ENV=demo`（演示环境，带演示数据）与 `APP_ENV=production`（生产环境，空系统启动）。Supabase Auth / 云托管尚未接入，接口边界已预留。

## 快速启动（演示环境）

前置：Node.js 24、Docker（含 Compose）。在 `apps/web` 目录下执行：

```bash
npm install
# 如果当前网络无法访问 Docker Hub，可在 .env.local 或 shell 中设置 POSTGRES_IMAGE
# POSTGRES_IMAGE=docker.m.daocloud.io/library/postgres:17-alpine
docker compose up -d
npm run db:migrate
npm run db:seed
npm run storage:init
npm run dev
```

打开 <http://localhost:3000>，使用演示账号登录：

- 邮箱：`demo@vocaevo.local`
- 密码：`vocaevo-demo`

`.env.local` 已包含本地默认配置；首次从 `.env.example` 复制即可。`docker compose` 会启动 Postgres 17 与本地对象存储 Silo（镜像默认走可配置的 registry mirror，可用 `POSTGRES_IMAGE` / `SILO_IMAGE` 覆盖）；Postgres 初始化时创建非 owner 运行时角色 `vocaevo_app` 与 owner 角色 `vocaevo`，`npm run storage:init` 在 Silo 中创建桶 `vocaevo-local`。

## 环境区分：演示环境 vs 生产环境

通过环境变量 **`APP_ENV`** 明确区分，两套环境应使用**不同的数据库 / 实例**，不要共用：

| 项目 | 演示环境 `APP_ENV=demo` | 生产环境 `APP_ENV=production` |
| --- | --- | --- |
| 用途 | 体验、演示、开发联调 | 真实使用 |
| 初始数据 | `npm run db:seed` 写入演示用户、4 篇示例文章、词条、句子、小知识、卡片、阶段标签与默认标签（含「内容分类」多级分类与「来源网站」维度） | `npm run db:migrate` 后**空库**；首次打开 `/login` 进入「首次使用 · 创建管理员账号」，仅创建管理员账号，系统保持空白；**不创建**演示文章 / 词条 / 句子 / 小知识 / 卡片 / 阶段标签 / 标签。部署时若需要内置标签模板，可显式设置 `INITIALIZE_DEFAULT_TAGS=true`（系统配置，非演示数据）。内容库的「内容分类」分支（新闻 / 招聘广告 / 学术论文及其子分类）与「来源网站」维度属于核心系统配置，会在首次访问内容库 / 标签 / 阅读器时按需自动创建，并给尚未分类的既有文章补上 AI 推荐分类与来源站点分类 |
| 登录页 | 预填演示账号 `demo@vocaevo.local` / `vocaevo-demo`，显示演示说明 | 不预填、不显示演示账号；未初始化时显示管理员创建表单，初始化后显示普通登录表单 |
| 界面标识 | 侧栏 / 顶栏 / 登录页显示「演示环境」 | 侧栏 / 顶栏 / 登录页显示「生产环境」 |
| 演示数据脚本 | `npm run db:seed` 允许执行 | `npm run db:seed` **默认拒绝执行**（除非显式设置 `ALLOW_DEMO_SEED=true`，不建议） |
| 环境文件 | `.env.local`（已设 `APP_ENV=demo`） | 复制 `.env.production.example` 到生产环境变量，设置 `APP_ENV=production`、`NODE_ENV=production` 与独立数据库连接 |
| 默认行为 | 未设置 `APP_ENV` 且为开发模式时默认 demo | 未设置 `APP_ENV` 且为生产构建时默认 production（安全、空系统） |

**生产环境首次部署流程：**

```bash
# 使用生产环境变量（APP_ENV=production、NODE_ENV=production、独立数据库）
npm run db:migrate         # 只建表 / 索引 / RLS，不写入任何演示数据
npm run build
npm run start              # 或 Docker / VPS 进程管理器
# 打开 https://your-domain/login → 创建第一个管理员账号 → 进入空系统
```

`setupFirstUser` 使用数据库 advisory lock，只有用户表为空时才允许初始化；第二个 `/api/setup` 请求会返回 403。初始化完成后，生产系统的用户、文章、词条、句子、小知识、标签等业务表均为空，需要用户自行创建标签与导入内容。后续如需多用户注册 / 邀请管理，将在账号模块继续补齐（当前只提供首个管理员初始化）。

## 当前已实现（M1 本地切片）

- **认证**：本地 `users` / `sessions` 表 + scrypt 密码哈希 + httpOnly 会话 Cookie；空库首次访问 `/login` 时创建第一个管理员账号；邀请制注册、找回密码、后续账号管理、Supabase Auth 尚未接入。
- **多租户隔离**：业务表全部带 `user_id` 并启用 Postgres RLS；运行时使用 `NOBYPASSRLS` 角色 `vocaevo_app`，每个事务通过 `withUserTx` 设置 `app.user_id`；`npm test` 包含跨用户隔离集成测试。
- **内容库**：多维度分类库——左侧按统一标签树中的分类维度筛选：内容分类（`content_category`，新闻 / 招聘广告 / 学术论文及各子类，如新闻类型）与来源网站（`content_source`，如 Silicon Republic），每个维度均支持多选，一篇文章可同时属于同一维度下的多个分类（如既属于 AI 又属于商业），不同维度可同时归属并组合筛选；点击分类按其子级汇总计数并筛选，列表显示各维度分类徽章；支持搜索、手动粘贴入库、URL 抓取（Readability + linkedom，并自动识别 WordPress 站点、通过其 REST API 提取正文，带 SSRF 基础防护；失败可改手动粘贴；遇到 Cloudflare 等站点的人机验证时，若配置了 `INGEST_FLARESOLVERR_URL` 会先交给 FlareSolverr（`docker compose --profile ingest up -d flaresolverr`）自动通过验证，未配置或失败时自动改用本机已安装的 Edge / Chrome 打开页面通过验证后再抓取正文，首次可能短暂弹出浏览器窗口，验证 Cookie 缓存在 `.data/ingest-browser-profile`，可用环境变量 `INGEST_BROWSER_CHANNEL` / `INGEST_BROWSER_PROFILE_DIR` / `INGEST_BROWSER_TIMEOUT_MS` 调整；无本机浏览器时仍提示改手动粘贴；抓取请求遵循 `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` 环境变量，未配置时在 Windows 上自动使用系统代理（Internet 选项），以便访问需要代理的境外站点），导入时可选择各维度分类（内容分类不选则按标题与正文做本地规则推荐，来源网站不选则按文章站点 / 来源名称自动归类）；URL 抓取成功后自动调用 LLM 逐段翻译全文并保存逐段译文，阅读器正文每段末尾内联提供「查看翻译」小按钮展开该段译文（未配置 AI Key 或翻译失败时文章照常保存并提示暂无译文）；正文按块解析以保留段落分隔（不会把相邻段落拼成一段），并抽取文章内插图（跳过懒加载占位图、统计像素与广告图，保留图注 / 版权与所在段落位置）随正文展示在阅读器中，插图会下载到对象存储（失败时回退原图地址）；阅读器可随时调整各维度分类，通用标签保存不会覆盖维度分类。
- **对象存储（本地 Silo / 线上 R2）**：`StorageAdapter` 支持 `s3`（AWS SDK v3，连接本地 Silo 或 Cloudflare R2）与 `local`（本地文件系统）两种驱动；URL 导入会保存清洗后的原页快照 `snapshot.html` 到对象存储并记录 `snapshot_key`；阅读器「阅读信息」显示「查看快照」，通过鉴权 + 严格 CSP + 全沙箱 iframe 预览。
- **阅读器**：正文按段渲染、已保存句子高亮、拖选文字后右键弹出操作条（点击空白处关闭）：
- 加入词条（自动创建 FSRS 卡片 + AI 推荐标签）：查词结果包含音标、词性、释义、语境义、例句、常见搭配和易混形近词（`confusables`），形近词随词条保存并在词条详情、阅读器悬浮卡片展示；查词预览只在 AI 成功时缓存 10 分钟（同一词 + 同一语境，便于紧接着加入词条时复用结果）；AI 接口异常时的本地回退结果不缓存，接口恢复后再次查同一词会立即重新调用 AI；已保存词条可在词条详情里点「重新 AI 查词」刷新释义与形近词；在 AI 异常期间保存的回退词条会标记为「待 AI 标注」，接口恢复后自动补全或再次查词时自动刷新
  - 添加语篇衔接 / 断句 / 时态分析 / 语块 / 句子理解（第二类操作，均归属于句子笔记）
  - 记小知识（选择预设要点 → AI 生成内容 → 可补充 → 保存 + AI 推荐标签）
  - 添加备注（Word 风格）：选中同一段落内的文字右键「添加备注」，备注以高亮和右侧备注卡片（引线对齐原文）展示；支持编辑、删除，以及工具栏整体显示 / 隐藏备注；备注只是备注，不生成词条 / 句子 / 小知识，不创建 FSRS 卡片，也不进入复习
  - 语篇衔接：选中衔接词或结构右键「添加语篇衔接」，填写「衔接焦点」与「衔接解释」并保存（解释与例句均支持 Markdown）；归属于句子笔记的二级分类，添加时会自动关联或创建所在句子。正文中衔接焦点以与「时态分析 / 语块」一致的高亮样式显示在所属句子内（限定在保存的原文语境内），点击句中的句子或衔接焦点会打开与笔记本共用的句子笔记界面，可统一查看、添加、修改、删除句子及二级笔记、调整标签，不生成 FSRS 卡片
  - 断句：选中句子右键「断句」，AI 将其切分为自然语块并归属到对应句子笔记；正文中句子末尾会显示「显示断句」小按钮，点击后用 `/` 显示切分位置，可再次点击「收起断句」恢复原文；也可在句子笔记中直接触发断句分析
  - 时态分析：选中句子右键「时态分析」，在弹窗中输入想聚焦的时态 / 结构（如「现在完成时」），AI 围绕「为什么要用：xxxx」解释该时态在句中的用法并给出中文 Markdown 分析（支持编辑与 Markdown 预览切换、可更换焦点重新分析）；AI 同时给出原句中体现该焦点的片段 `focusText`（可在弹窗里修改或清空），阅读器正文会在对应句子内高亮该片段（在句子浅蓝底色基础上加深颜色并加下划线）；「加入笔记」会保存为笔记本中独立的「时态分析」分类条目（同一句可保存多个不同焦点的分析，该分类支持搜索、查看 / 编辑焦点、高亮片段与解析、调整标签、删除）；之后再在正文中点击该句子，会弹出对应的时态分析窗口（同一句有多个焦点时可切换），没有时态分析的句子仍弹出句子理解窗口
  - 语块：选中文字后右键「语块」，选中的内容会自动带入「语块焦点」并立即开始分析（也可在弹窗里修改焦点后重新分析）。AI 结合本句语境用中文 Markdown 解释该语块的含义、语境译文、用法说明、例句及其在本句中的作用，并从字典「语块细分类」中返回一个细分类；AI 同时给出原句中体现该语块的片段 `focusText`（缺失时自动用「语块焦点」在句中的原文匹配），阅读器正文会在对应句子内高亮该片段（时态分析与语块统一使用加深蓝色前景 + 下划线高亮）；「加入笔记」保存为笔记本中独立的「语块」分类条目（同一句可保存多个语块焦点，支持按细分类搜索、查看 / 编辑焦点与解析、调整标签、删除）；在正文中再次点击该句子会弹出对应的语块窗口，同一句同时有时态分析时可在两个弹窗间互相切换
  - 句子理解：选中文字后右键「句子理解」，选中的内容会自动带入「理解焦点」并立即开始分析（也可在弹窗里修改焦点后重新分析；留空时由 AI 自动选取句中最值得关注的理解焦点）。AI 围绕理解焦点给出参考翻译和中文 Markdown 解析，并返回原句中的焦点片段 `focusText`；阅读器正文会在对应句子内突出显示该焦点；保存到笔记本后再次点击句子可查看、编辑理解焦点、翻译与解析。句子理解独立存储在 `sentence_understanding_items` 表（与 `sentence_chunk_items` / `sentence_tense_items` 同级，通过 `sentence_id` 关联 `sentence_items`），参考译文保留在 `sentence_items.translation`
  - 文章标签卡片：统一标签选择弹窗（可多选、可内联新增 / 编辑 / 删除标签）
- **笔记本**：词条 / 句子 / 小知识三个一级 Tab；句子内设「句子理解」「语篇衔接」「断句」「时态分析」「语块」二级分类，可查看、添加、修改、删除句子及其二级笔记；展示标签来源（AI 推荐 / 已手动调整），所有弹窗内可打开统一标签选择器调整标签；词条可改状态。（原「句式框架」已更名为「语块」，历史条目保留为独立语块。）
- **标签管理**：统一树形标签树，新增根 / 子标签、改名、移动父标签、级联删除、按名称 / 路径搜索、使用次数统计，修改实时同步到文章 / 词条 / 句子 / 小知识。
- **字典管理**：通用字典与字典项维护（内置字典不可删除、显示使用次数），内置「语块细分类」字典（词汇搭配 / 固定表达 / 句型框架 / 交际功能 / 篇章组织 / 其他），AI 分析语块时从该字典选择细分类；字典项改名会同步到已保存的语块，删除字典项时相关语块变为未分类。
- **FSRS 复习**：`ts-fsrs` 6 服务端评分；评分按钮默认可用（无需先看释义），空格可按需显示 / 收起释义，键盘 1–4；Again 回今日队尾；复习日志落库。
- **统计**：原始材料概览、词条状态、标签引用聚合（多维度标签分析基础）。
- **AI 网关**：`src/modules/llm/gateway.ts` 统一调用；配置 `DEEPSEEK_API_KEY` 时走 OpenAI 兼容接口并做 Zod 校验；未配置 Key 时使用确定的本地回退数据（查词词典、句子翻译、小知识模板）。配置 Key 后进入应用时，系统会自动补全此前等待 AI 的内容——`待 AI 标注` / 本地演示释义的词条、缺少译文的句子、以及尚未生成段落译文的抓取文章——并在顶部显示「AI 自动补全中 / AI 已补全 N 项」状态和完成提示；补全完成后页面自动刷新。
- **运行日志**：`runtime_logs` 表（RLS 租户隔离）记录关键运行事件与失败原因，例如 AI 自动补全/查词/句子翻译/文章段落翻译失败（含错误码、HTTP 状态与接口返回信息）、原页快照上传失败、待补全队列完成等；侧边栏「运行日志」页（`/logs`）支持按错误 / 警告 / 信息筛选并展开查看详情，AI 补全失败时顶部提示可直接跳转到日志页。
- **云端迁移工具**：`scripts/cloud-migrate.ts` 可把本地 Postgres 数据、对象存储文件与 schema 迁移版本打包为自校验 bundle（`cloud:export`），再只读预检（`cloud:plan`）、导入云端（`cloud:import --apply`）并校验（`cloud:verify`）。支持本地 Silo / 本地目录 → Cloudflare R2 / S3 兼容存储与 Supabase / 托管 Postgres。会话不迁移，重复导入幂等可续传；完整步骤、安全边界与云端环境变量见 [docs/CLOUD_MIGRATION.md](../../docs/CLOUD_MIGRATION.md)。
- **样式**：复用 `prototypes` 的视觉样式（`src/app/prototype.css`），并使用 Tailwind CSS v4 工具类。

## 对象存储（本地 Silo / 线上 R2）

环境变量 `STORAGE_DRIVER` 决定使用哪种存储适配器：

| 驱动 | 说明 |
| --- | --- |
| `s3`（默认，`.env.local` 已配置） | 使用 AWS SDK v3 连接 S3 兼容服务：本地 Silo（`S3_ENDPOINT=http://127.0.0.1:9000`、`S3_REGION=us-east-1`、`S3_FORCE_PATH_STYLE=true`）或线上 Cloudflare R2（`S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`、`S3_REGION=auto`）。只需改环境变量，业务代码不变 |
| `local` | 写入本地目录 `LOCAL_STORAGE_DIR`（默认 `.data/storage`），适合零依赖单机部署；`npm run storage:init` 只创建目录 |

- 本地 Silo 由 `docker-compose.yml` 的 `silo` 服务启动，容器 `vocaevo-silo`，S3 API 在 `127.0.0.1:9000`（仅本机），控制台在 `127.0.0.1:9001`；默认账号 `vocaevo / vocaevo_storage_pass`（与 `.env.local` 一致，可通过 `SILO_ROOT_USER` / `SILO_ROOT_PASSWORD` 覆盖并同步修改 `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`）。数据保存在 Docker volume `vocaevo_silo_data`，请纳入备份。
- `npm run storage:init` 会检查并创建桶（S3）或基础目录（local）；URL 导入成功保存文章后会上传快照。**上传失败不会丢文章**：正文仍保存在 Postgres，`snapshot_key` 为空，阅读器显示「暂无快照」，服务端记录警告日志。
- 对象 key 约定：`users/{userId}/contents/{contentId}/snapshot.html`；后续图片 / 音频 / 录音 / 备份将沿用 `users/{userId}/...` 前缀隔离（当前仅预研占位）。
- 快照安全：导入时用 allowlist 清洗 HTML（移除 script / iframe / form / style / 事件属性 / `javascript:` 链接，仅保留绝对 http(s) 链接与图片）；读取接口要求登录且校验文章归属，返回严格 CSP；阅读器在 `sandbox=""` 的 iframe 中展示。快照中的图片仍引用原站 http(s) URL；阅读器正文插图则会下载到对象存储并按文章归属鉴权读取。
- 切换 R2：复制 `.env.production.example` 并填入 R2 endpoint / 桶 / API Token；先执行一次 `npm run storage:init`（或手工在 R2 创建桶并配置 CORS）再启动应用。R2 与 Silo 共用同一套 S3 适配器（Put/Get/Delete/预签名），不含 AWS 专有特性。

## 迁移到云端（本地数据 → 云端 Postgres / R2）

本地环境积累的真实资料需要整体搬到云端时，使用云端迁移工具。它**只迁数据**（数据库表、对象存储文件、schema 迁移），不部署应用、不迁移登录会话、不做持续同步；bundle 内含账号密码哈希与个人内容，请按敏感数据处理。`drizzle/0000_init.sql` 的 `vocaevo_app` 授权已做条件判断，目标库（如 Supabase）没有该角色时迁移也能正常执行。

在 `apps/web` 下：

```bash
# 1. 复制并填写云端目标环境（已被 git 忽略）；源环境仍读 .env.local
cp .env.cloud.example .env.cloud.local

# 2. 暂停本地写入后导出 bundle（默认 .data/cloud-migration/<时间戳>）
npm run cloud:export

# 3. 只读预检：对比目标库/目标存储，列出缺失与冲突
npm run cloud:plan -- "<bundle 目录>"

# 4. 导入（不带 --apply 为 dry-run）；可中断后重跑续传
npm run cloud:import -- "<bundle 目录>" --apply

# 5. 逐表内容哈希 + 逐对象 SHA-256 校验
npm run cloud:verify -- "<bundle 目录>"
```

目标库连接 `TARGET_DATABASE_URL` 需使用 owner/admin 直连或 Session 模式连接串（不要用 transaction pooler）；切换云端应用时，应用自身仍使用非 owner 的 `vocaevo_app` 角色以强制 RLS。完整说明（前置资源、`--merge` / `--overwrite-objects` / `--skip-objects` / `--prefix` 选项、回滚与常见问题）见 [docs/CLOUD_MIGRATION.md](../../docs/CLOUD_MIGRATION.md)。

## 尚未实现 / 下一步

- Supabase Auth / 云部署适配；R2 真实桶联调、快照图片本地化、音频 / 录音对象存储尚未实现
- 多用户邀请注册（仅首个管理员初始化已实现）、找回密码、账号设置与出生年月 / 时区编辑、数据导出、账号删除
- 标签的 AI 异步推荐队列、置信度展示与 Prompt 版本化用量页
- 小知识 / 句子在笔记本中的删除与完整编辑；词条自定义释义保存 UI
- 时间线页面（`life_phases` 表与种子数据已存在）、周目标、完整统计口径
- 浏览器 E2E 测试进入仓库（当前用临时 Playwright 脚本验证）；生产 Dockerfile / Caddy / 备份脚本
- 用户级 AI 预算 / 限流（当前仅网关回退，无 `usage` 记账表）

## 常用脚本

| 脚本 | 说明 |
| --- | --- |
| `npm run dev` | 启动 Next.js 开发服务器（默认 3000） |
| `npm run build` | 生产构建 |
| `npm run start` | 运行生产构建 |
| `npm run lint` | ESLint（Next 16 flat config） |
| `npm run typecheck` | TypeScript 检查 |
| `npm run test` | Vitest：标签推荐 / 快照清洗 / 环境区分 / 存储 key 单测 + 本地存储适配器 + RLS 跨用户集成测试 + 内容库多维度分类集成测试（自动分类、来源站点归类、维度独立保存与隔离）+ Silo S3 适配器 POC（Silo 不可达时自动跳过；需要本地 Postgres 已迁移） |
| `npm run db:generate` | 用 Drizzle Kit 从 `src/db/schema.ts` 生成迁移（当前初始化为手写 SQL 迁移 `drizzle/0000_init.sql`） |
| `npm run db:migrate` | 应用 `drizzle/*.sql` 迁移（owner 连接） |
| `npm run db:seed` | 重置并写入演示用户 / 4 篇文章 / 91 个标签（含内容分类多级分支：42 个节点）/ 词条、句子、小知识、卡片、阶段标签 |
| `npm run db:reset` | 删除本地表（危险；之后需重新 migrate + seed） |
| `npm run storage:init` | 初始化对象存储：`s3` 创建桶 / 检查访问，`local` 创建存储目录 |
| `npm run cloud:export` | 把本地数据库、对象存储与 schema 迁移打包为可校验的迁移 bundle |
| `npm run cloud:plan` | 只读预检 bundle 与云端目标库/目标存储的差异 |
| `npm run cloud:import` | 导入云端（默认 dry-run；加 `--apply` 执行） |
| `npm run cloud:verify` | 校验目标库逐表内容哈希与目标对象 SHA-256 |

## 目录结构

```text
apps/web/
├─ docker-compose.yml          # 本地 Postgres 17 + Silo（S3 兼容对象存储）
├─ docker/initdb/01-roles.sql  # 创建 vocaevo_app 非 owner 角色与默认授权
├─ drizzle/0000_init.sql       # 表、索引、RLS 策略、授权
├─ scripts/                    # migrate / seed / reset / storage-init / cloud-migrate
├─ src/
│  ├─ app/                     # App Router 页面与 /api Route Handlers
│  │  ├─ (app)/                # 需登录的页面：home/library/reader/notebook/review/tags/stats
│  │  ├─ login/                # 登录页
│  │  └─ api/                  # auth/contents/words/sentences/knowledge/tags/materials/reviews/health
│  ├─ components/              # AppShell、TagPicker、toast、clientFetch 等客户端组件
│  ├─ db/                      # Drizzle schema、运行时客户端、withUserTx
│  ├─ modules/                 # contents / ingest / annotations / tags / srs / stats / llm / storage
│  └─ shared/                  # auth、password、api、dto、types
└─ tests/                      # vitest：规则 / 快照 / 环境单测 + RLS、存储集成测试
```

## 数据库与安全约定

- `DATABASE_URL`（运行时）必须使用 `vocaevo_app` 这类**非 owner、NOBYPASSRLS** 角色；`MIGRATION_DATABASE_URL`（owner）只给迁移 / 种子脚本使用。
- 所有私有表的 RLS 策略基于事务级 `app.user_id`；无上下文查询 fail-closed（返回空 / 写入报错）。`users` / `sessions` 是本地认证表，不含私有学习内容，不对普通租户查询暴露。
- 新增私有表时必须：带 `user_id` → 启用 RLS → 加策略 → grant 给 `vocaevo_app` → 把跨用户测试加进 `tests/rls.test.ts` 或同类测试。
- 删除标签会级联删除子标签与 `material_tags` 引用，但不会删除文章 / 词条 / 句子 / 小知识本身。

## 文档

- 项目总方案：[docs/PROJECT_PLAN.md](../../docs/PROJECT_PLAN.md)
- 技术选型与本地部署：[docs/TECH_STACK.md](../../docs/TECH_STACK.md)（尤其 §7.4 / §7.5）
- 路线图：[ROADMAP.md](../../ROADMAP.md)
- 贡献指南：[CONTRIBUTING.md](../../CONTRIBUTING.md)
