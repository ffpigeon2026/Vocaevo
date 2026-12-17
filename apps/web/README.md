# apps/web — Vocaevo 云端 Web 应用

> **状态：占位目录（Pre-alpha）。** 目前还没有应用代码；M1 工程骨架会在这里加入 Next.js 应用。  
> 这是**阶段一（M1–M6）唯一交付的客户端**：桌面浏览器优先（最新 Chrome / Edge / Safari）；不做移动端/PWA/手机专项适配。

## 职责

- 页面与路由（App Router）、Route Handlers / Server Actions
- 认证会话、应用层校验（Zod）、限流、错误映射
- 业务模块编排（账户/时间线、内容导入、查词标注、词汇库、FSRS 复习、统计、公共目录、管理后台）
- 服务端集成与数据访问：数据库 schema/迁移、RLS 角色与策略、LLM 网关（缓存/预算/降级）、SSRF 防护抓取、快照归档、邮件/定时任务回调
- 未来听/写/说的 Web 工作区（M4–M6）

## 计划中的技术

- Next.js 16（App Router）、React 19、TypeScript、Tailwind CSS、shadcn/ui
- TanStack Query、Server Actions
- Node.js 24
- 测试：Vitest + Playwright；租户隔离集成测试（Postgres RLS）

> 本应用**独立管理**自己的依赖、脚本、构建与发布配置；仓库根目录不引入统一的 npm/pnpm workspace 或构建工具。包管理器与脚本在 M1 工程骨架落地时确定。

## 预期结构（M1 起逐步落地）

```text
apps/web/
├─ src/
│  ├─ app/                     # 页面、布局、Route Handlers（薄层）
│  ├─ modules/                 # 业务模块：accounts / ingest / annotate / lexicon / srs / stats / llm / catalog(后续)
│  ├─ shared/                  # 服务端适配：tenant(withUserTx)、auth、storage、fetcher、mail、logger...
│  └─ db/                      # Drizzle schema、client、roles.sql、migrations/
├─ tests/                      # unit / integration / tenant / e2e / fixtures
├─ drizzle.config.ts
├─ .nvmrc                      # Node 24
├─ .env.example                # 环境变量占位示例；本地复制为 .env.local
└─ package.json
```

目录为计划，实际以 M1 工程骨架为准。领域规则、数据库 schema 与 API 契约都由 `apps/web` 自己持有；移动端（阶段二）不共享这些代码，只通过服务端 API 消费能力。

## 与移动端（`apps/mobile`）的边界

- 本应用同时是**云端服务端**：所有用户数据访问、RLS、LLM/语音网关、密钥与业务规则都在这里。
- `apps/mobile`（阶段二）只通过 HTTP API 消费能力；**禁止**跨应用相对路径 import、禁止把 `apps/web` 的源码或数据库代码打进移动端。
- 当前**没有共享 `packages/` 目录**；如果未来出现需要跨应用复用的内容，另行讨论并记 ADR，而不是提前建立共享层。

## 文档

- 项目总方案：[docs/PROJECT_PLAN.md](../../docs/PROJECT_PLAN.md)
- 路线图：[ROADMAP.md](../../ROADMAP.md)
- 贡献指南：[CONTRIBUTING.md](../../CONTRIBUTING.md)
