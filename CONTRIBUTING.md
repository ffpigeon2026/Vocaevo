# 贡献指南（Contributing）

感谢你愿意参与 Vocaevo！我们正在从零构建一个以时间为轴的终身英语学习平台。在提交 Issue 或 PR 前，请先花几分钟阅读本指南，以及当前唯一有效的设计基线 [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)。

## 当前阶段

- **Pre-alpha / 设计阶段**：仓库按 `apps/web`、`apps/mobile` 两个应用目录组织（**结构上的 monorepo**；根目录不使用 pnpm workspace/Turborepo，不设 `packages/`）；当前只有设计文档与占位说明，尚无应用代码，因此没有可运行的安装/测试/构建命令。
- **阶段一只交付桌面 Web**（M1–M6）：应用代码只落在 `apps/web`；不做移动端适配、PWA 安装或原生 App，`apps/mobile` 为阶段二预留。与移动端相关的想法可以先记录为 Issue，但不会进入阶段一验收。
- 欢迎现在参与：产品定位、四维学习模型、时间线与阶段标签、多用户隔离、隐私/未成年人方案、文档与 ADR、翻译、路线图讨论。
- 代码贡献：M1 工程骨架合入后开始；届时会在本文件补充本地启动、迁移、测试与数据库（含 RLS）验证步骤。

## 沟通渠道

- **设计/功能讨论**：使用 GitHub Discussions 或按功能请求模板提交 Issue。
- **缺陷**：按 Bug 模板提交 Issue；请附复现步骤、期望/实际行为与相关环境（文档阶段可附文件与行号）。
- **安全漏洞**：**不要**公开发 Issue；请按 [SECURITY.md](SECURITY.md) 私下报告。
- **重大问题/架构变更**：先开 Issue 说明背景、影响与备选方案，必要时补 `docs/adr/NNNN-*.md`（模板见 [docs/adr/0000-template.md](docs/adr/0000-template.md)），再动代码。
- 请遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

## 贡献流程

1. **搜索现有 Issue / PR**，避免重复。较大的改动先沟通，避免做无用功。
2. **Fork / 建分支**：从 `main` 切出短生命周期分支，例如 `docs/update-roadmap`、`feat/llm-lookup-cache`、`fix/timeline-month-boundary`。
3. **小步提交**：一个 PR 只做一件事；提交信息清晰；推荐 Conventional Commits（`docs: ...`、`feat: ...`、`fix: ...`、`test: ...`、`chore: ...`）。
4. **DCO sign-off**：所有提交请使用 `git commit -s`（Developer Certificate of Origin，https://developercertificate.org/ ）。本项目暂不要求 CLA；贡献以 MIT 许可证发布。
5. **PR**：填写 `.github/pull_request_template.md`，说明变更、验证方式与是否影响设计基线；关联对应 Issue。
6. **评审**：维护者会尽快查看；设计阶段的 PR 也会被当作讨论材料，欢迎在评审中继续迭代。

## Monorepo 结构约定

本仓库是**代码结构上的 monorepo**：云端 Web 与未来移动端应用代码都放在同一仓库的 `apps/` 下；但根目录**不使用 pnpm workspaces / Turborepo 等统一工具**，也**不设共享 `packages/` 目录**。每个应用在自身目录内独立管理依赖、脚本、构建与发布。

- **应用**：`apps/web`（阶段一唯一交付的桌面 Web 应用，Next.js，含服务端逻辑、数据库 schema/迁移、RLS 与 API 契约）；`apps/mobile`（阶段二预留，技术未定：PWA / Flutter / React Native / Capacitor）。阶段一不要在 `apps/mobile` 建脚手架或提交移动端代码。
- **不共享源代码**：没有 `packages/` 目录；`apps/web` 与 `apps/mobile` 是两个独立应用。**禁止跨应用相对路径 import**（例如不要从 `apps/mobile` 引用 `apps/web` 的源码）；移动端不得依赖 Web 端的数据库 schema、RLS 脚本、LLM/语音服务端密钥或服务端代码。
- **移动端边界**：移动端只通过服务端 HTTP API 消费能力；若阶段二选 Flutter 等非 TS 技术，契约由 `apps/web` 以语言中立形式提供（必要时导出 OpenAPI/JSON Schema 供生成客户端）。业务规则（FSRS 调度、时间线月聚合、配额、AI 调用）优先服务端计算，避免跨语言重复实现。
- **新代码归属**：Web 页面/路由/服务端适配、数据库与迁移、API 契约都放 `apps/web`；阶段二移动端代码放 `apps/mobile`。如果确实需要跨应用共享代码，请先开 Issue/ADR 讨论（目前不建共享层）。
- **CI/脚本**：当前尚无应用代码与根级脚本。M1 起各应用在自身目录管理脚本；仓库级 CI 会在 M1 工程骨架落地时配置（覆盖 Web 的 typecheck/lint/test/build 与跨用户 RLS 测试）。

## 编码与工程约定（M1 起适用）

以下约定来自 [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)，是代码贡献的硬性要求。

### 通用

- **TypeScript**：`strict` + `noUncheckedIndexedAccess`；ESLint 禁止 `any`（error）；Drizzle schema 是类型唯一来源。
- **边界校验**：所有外部输入（API 入参、LLM 返回、网页抽取结果、语音转写/评分、环境变量）必须经过 Zod / 白名单校验。
- **领域逻辑纯函数**：`modules/*/domain` 不得 import Next.js、React、数据库、fetch；领域规则与算法应可单测。
- **模块边界**：页面/路由只调用 `modules/*/service`；不得直接 import 其他模块的 `repo`/`domain`；模块依赖保持无环。
- **不提交密钥与私有数据**：Web 环境变量从 `apps/web/.env.example` 复制为本地 `apps/web/.env.local`；移动端在阶段二确定技术后自行管理本地环境文件。绝不提交真实 `.env`、LLM key、数据库连接串、用户文章、笔记、录音或其他个人信息。
- **LLM 相关**：所有调用走统一网关（Provider 适配 + Zod + 缓存 + 预算）；缓存键必须含 `prompt_version`；校验通过才缓存；AI 结果必须可追溯模型/提示版本，并允许用户修改。默认不生成整篇代写范文；不把整篇私有正文/备注写入日志或 Sentry。
- **依赖与许可**：新增依赖需说明用途、许可证与维护状态；不要引入与项目目标冲突或已归档/无人维护的组件（例如 MinIO 社区版）。提交第三方代码/资料请确认许可兼容 MIT 并保留归属声明。
- **AI 辅助贡献**：允许使用 AI 编码辅助，但贡献者需对正确性、许可证与安全负责；不得用 AI 生成可能侵权的整篇内容或伪造测试结果。

### 数据、租户与安全（高优先级）

- 每张用户私有表都必须带 `user_id` 并启用 Postgres RLS；请求路径必须经过 `withUserTx(authUserId, ...)` 设置请求级 `app.user_id`，**禁止**无用户作用域的查询出口。
- 不得信任请求 body/query 中的 `userId`；用户身份必须来自已验签会话。管理员/服务层操作需单独角色、权限检查与审计。
- 公共目录内容只由管理员/内容编辑发布；普通用户不能自助发布或修改公共内容；用户对公共内容的标注/笔记仍是私有数据。
- **任何涉及数据库/权限的 PR 必须包含跨用户隔离测试**：用户 A 无法读写用户 B 的任意私有表/接口；无 `app.user_id` 时 fail-closed；公共内容不可被普通用户修改。
- 抓取与快照：保持 SSRF 防护（重定向逐次校验、DNS rebinding 防护、IP 段限制、体积/超时上限）；快照清洗不留原站脚本，展示使用 `iframe sandbox` + CSP。
- 不提交或记录其他人的私有内容；开发/测试数据使用合成样例，避免真实个人信息。
- 涉及未成年人、隐私、AI 安全过滤或账号删除的改动，需在 PR 中说明对合规方案的影响。

### 测试与 CI 门槛（代码合入后）

- `typecheck → lint → test → build` 必须全绿；核心 PR 需有测试。
- 领域纯函数单测：FSRS 调度、offset 映射、空白规范化、LLM schema 校验与失败降级、正文清洗、短语最长匹配、时间线月聚合/阶段标签日期范围/时区边界、内容过滤、额度计算。
- 抓取回归：用离线 HTML fixture 做 golden test；不要依赖实时外网站点做测试。
- 租户隔离集成测试：真实 Postgres 角色/RLS；用户 A/B 两套数据；公共内容只读；管理员权限边界。
- E2E：一条主流程（登录→读→划词→入生词本→复习→统计）；M3 后补邀请/目录/管理员，M4–M6 补各自流程。
- 性能/成本：不要引入无上限的 LLM/语音调用；新功能需有预算/限流方案与降级处理。

### 迁移与文档

- 数据库变更：迁移文件进 Git；禁止手改线上表；RLS 策略与角色脚本随迁移维护；说明回滚方式；删除列分两步。
- 影响架构/范围/数据模型的 PR 应同步更新 `docs/PROJECT_PLAN.md`、`ROADMAP.md` 或 ADR；用户可见行为变更更新 `CHANGELOG.md`。
- 文档以中文为主，关键入口提供英文摘要；保持链接有效。评审标准之一是“半年后的贡献者只看文档能跑起来、能改对一个功能”。

## 第一次贡献可以做什么？

- 修正 `docs/PROJECT_PLAN.md` 中的表述错误、不一致或过期链接；
- 为 ADR 模板、贡献流程、隐私/安全说明提出改进；
- 撰写产品/技术主题的讨论帖（例如：多用户 RLS 的测试策略、时间线 UI、四维学习反馈设计）；
- 等应用骨架出现后：挑选带 `good first issue` 的测试、文档、UI 细节或数据迁移任务。

再次感谢！让我们一起把它做成一个真正好用、可长期维护、尊重用户隐私的开源学习项目。
