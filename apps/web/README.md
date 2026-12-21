# apps/web — Vocaevo 云端 / 本地 Web 应用

> **状态：M1 本地纵向切片已可运行。** 当前实现以「本地部署优先」落地：Next.js 16 + 本地 Postgres（Drizzle + RLS）+ 本地认证（含首次初始化）+ LLM 网关（无 Key 时本地回退）。已区分 `APP_ENV=demo`（演示环境，带演示数据）与 `APP_ENV=production`（生产环境，空系统启动）。Supabase Auth / 云托管 / R2 快照等云端组件尚未接入，接口边界已预留。

## 快速启动（演示环境）

前置：Node.js 24、Docker（含 Compose）。在 `apps/web` 目录下执行：

```bash
npm install
# 如果当前网络无法访问 Docker Hub，可在 .env.local 或 shell 中设置 POSTGRES_IMAGE
# POSTGRES_IMAGE=docker.m.daocloud.io/library/postgres:17-alpine
docker compose up -d
npm run db:migrate
npm run db:seed
npm run dev
```

打开 <http://localhost:3000>，使用演示账号登录：

- 邮箱：`demo@vocaevo.local`
- 密码：`vocaevo-demo`

`.env.local` 已包含本地默认配置；首次从 `.env.example` 复制即可。`docker compose` 会启动 Postgres 17（镜像默认走可配置的 registry mirror，可用 `POSTGRES_IMAGE` 覆盖），并在初始化时创建非 owner 运行时角色 `vocaevo_app` 与 owner 角色 `vocaevo`。

## 环境区分：演示环境 vs 生产环境

通过环境变量 **`APP_ENV`** 明确区分，两套环境应使用**不同的数据库 / 实例**，不要共用：

| 项目 | 演示环境 `APP_ENV=demo` | 生产环境 `APP_ENV=production` |
| --- | --- | --- |
| 用途 | 体验、演示、开发联调 | 真实使用 |
| 初始数据 | `npm run db:seed` 写入演示用户、4 篇示例文章、词条、句子、小知识、卡片、阶段标签与 49 个标签 | `npm run db:migrate` 后**空库**；首次打开 `/login` 进入「首次使用 · 创建管理员账号」，仅创建管理员账号，系统保持空白；**不创建**演示文章 / 词条 / 句子 / 小知识 / 卡片 / 阶段标签 / 标签。部署时若需要内置标签模板，可显式设置 `INITIALIZE_DEFAULT_TAGS=true`（系统配置，非演示数据） |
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
- **内容库**：文章列表、搜索、手动粘贴入库、URL 抓取（Readability + linkedom，带 SSRF 基础防护；失败可改手动粘贴）。
- **阅读器**：正文按段渲染、已保存句子高亮、拖选文字弹出操作条：
  - 加入词条（自动创建 FSRS 卡片 + AI 推荐标签）
  - 加入句子（保存译文回退 / 可接 DeepSeek + AI 推荐标签）
  - 记小知识（选择预设要点 → AI 生成内容 → 可补充 → 保存 + AI 推荐标签）
  - 文章标签卡片：统一标签选择弹窗（可多选、可内联新增 / 编辑 / 删除标签）
- **笔记本**：词条 / 句子 / 小知识三个 Tab；展示标签来源（AI 推荐 / 已手动调整）；所有弹窗内可打开统一标签选择器调整标签；词条可改状态。
- **标签管理**：统一树形标签树，新增根 / 子标签、改名、移动父标签、级联删除、按名称 / 路径搜索、使用次数统计，修改实时同步到文章 / 词条 / 句子 / 小知识。
- **FSRS 复习**：`ts-fsrs` 6 服务端评分；评分按钮默认可用（无需先看释义），空格可按需显示 / 收起释义，键盘 1–4；Again 回今日队尾；复习日志落库。
- **统计**：原始材料概览、词条状态、标签引用聚合（多维度标签分析基础）。
- **AI 网关**：`src/modules/llm/gateway.ts` 统一调用；配置 `DEEPSEEK_API_KEY` 时走 OpenAI 兼容接口并做 Zod 校验；未配置 Key 时使用确定的本地回退数据（查词词典、句子翻译、小知识模板）。
- **样式**：复用 `prototypes` 的视觉样式（`src/app/prototype.css`），并使用 Tailwind CSS v4 工具类。

## 尚未实现 / 下一步

- Supabase Auth / 云部署适配、R2 对象存储（当前本地存储适配器只为占位）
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
| `npm run test` | Vitest：标签推荐单测 + RLS 跨用户集成测试（需要本地 Postgres 已迁移） |
| `npm run db:generate` | 用 Drizzle Kit 从 `src/db/schema.ts` 生成迁移（当前初始化为手写 SQL 迁移 `drizzle/0000_init.sql`） |
| `npm run db:migrate` | 应用 `drizzle/*.sql` 迁移（owner 连接） |
| `npm run db:seed` | 重置并写入演示用户 / 4 篇文章 / 49 个标签 / 词条、句子、小知识、卡片、阶段标签 |
| `npm run db:reset` | 删除本地表（危险；之后需重新 migrate + seed） |

## 目录结构

```text
apps/web/
├─ docker-compose.yml          # 本地 Postgres 17
├─ docker/initdb/01-roles.sql  # 创建 vocaevo_app 非 owner 角色与默认授权
├─ drizzle/0000_init.sql       # 表、索引、RLS 策略、授权
├─ scripts/                    # migrate / seed / reset
├─ src/
│  ├─ app/                     # App Router 页面与 /api Route Handlers
│  │  ├─ (app)/                # 需登录的页面：home/library/reader/notebook/review/tags/stats
│  │  ├─ login/                # 登录页
│  │  └─ api/                  # auth/contents/words/sentences/knowledge/tags/materials/reviews/health
│  ├─ components/              # AppShell、TagPicker、toast、clientFetch 等客户端组件
│  ├─ db/                      # Drizzle schema、运行时客户端、withUserTx
│  ├─ modules/                 # contents / ingest / annotations / tags / srs / stats / llm
│  └─ shared/                  # auth、password、api、dto、types
└─ tests/                      # vitest：建议规则单测 + RLS 集成测试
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
