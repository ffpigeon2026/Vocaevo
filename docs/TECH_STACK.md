# Vocaevo 技术选型文档

> 状态：**规划选型（Pre-alpha，尚未落地应用代码）**
> 日期：2026-12-18
> 适用范围：阶段一（桌面 Web，M1–M6）及后续听 / 写 / 说扩展
> 与总方案的关系：本文是 [docs/PROJECT_PLAN.md](./PROJECT_PLAN.md) 第 5 节「技术选型清单」的展开说明，用于让前端、后端、AI、存储与部署选择集中可查。两者如有冲突，以 `PROJECT_PLAN.md` 为准，并同步修订本文。

---

## 1. 结论速览

| 层 | 选型 | 一句话说明 |
| --- | --- | --- |
| 产品形态 | 云端 Web（桌面浏览器优先） | 阶段一只做桌面 Web；移动端阶段二再评估 |
| 前端 / 全栈框架 | **Next.js 16（App Router）+ React 19 + TypeScript** | 页面、交互、服务端能力同仓同语言 |
| UI | **Tailwind CSS + shadcn/ui（Radix）+ lucide-react** | 统一设计变量与可访问组件，不引入重型 UI 框架 |
| 数据请求 / 表单 | **Server Components + Server Actions + TanStack Query** | RSC 负责首屏数据，Query 负责客户端交互缓存；Zod 校验 |
| 后端架构 | **TypeScript 模块化单体**（Route Handlers + Server Actions） | 一个 Next.js 应用，领域模块分目录；暂不拆微服务 |
| 运行时 | **Node.js 24** | 与 `ts-fsrs` 6.x 要求一致；数据库、抓取、LLM 适配统一 Node 运行时 |
| 数据库 | **Supabase Postgres + Drizzle ORM + Postgres RLS** | 一套数据库承载业务、缓存、用量与统计；RLS 强制多租户隔离 |
| 认证 | **Supabase Auth** | 邮箱 + 密码 / 魔法链接（Resend SMTP）；邀请制；角色用 `user_roles` 表 |
| 对象存储 | **Cloudflare R2**（私有桶） | 文章快照、图片、未来音频 / 录音、备份；公共 / 私有前缀分离 |
| 查词与 AI | **LLM 网关（DeepSeek 为主，Provider 可切换）** | OpenAI 兼容接口 + 结构化输出校验 + 缓存 + 按用户预算；LLM-first 查词 |
| 间隔重复 | **ts-fsrs（FSRS）** | 复习调度与评分日志；状态落 Postgres，由服务端计算 |
| 内容抽取 | **`@mozilla/readability` + `linkedom`** | URL 入库正文提取；失败降级为手动粘贴；无头浏览器后置 |
| 异步与调度 | 外部调度（GitHub Actions / QStash / Cloudflare Cron）+ Postgres `jobs` | 备份、提醒、重试；不依赖 Hobby 的 15 分钟 Cron |
| 邮件 | **Resend** | 登录魔法链接 / 验证码、邀请、提醒邮件 |
| 监控与日志 | **Sentry + pino** | 先做精简可观测性；预算、备份、租户异常告警 |
| 测试 | **Vitest + Playwright + 租户隔离集成测试** | 领域单测、RLS 跨用户集成测试、关键 E2E |
| CI/CD | **GitHub Actions**；Vercel Pro 或 VPS 部署 | `typecheck → lint → test → build`；每日备份 workflow |
| 搜索 / 向量 | 先 **Postgres 全文检索 + `pg_trgm`**；`pgvector` 后置 | 不先引入独立搜索或向量数据库 |
| 缓存 / 队列中间件 | M1 不引入独立 Redis | 先用 Postgres `llm_cache` / `jobs`；有明确瓶颈后再加 |
| 计费 | 先做额度与用量记账；支付 M7 后评估 | Stripe / 微信 / 支付宝按市场再选 |

**当前仓库中的 `prototypes/` 不是生产技术栈**：它是零依赖的静态 HTML + CSS + 原生 JavaScript + `localStorage` 原型，用于验证阅读、笔记本、统一标签、AI 小知识、复习与时间线的交互。上述 Next.js / Supabase / R2 / LLM 网关是正式产品的目标技术栈。

---

## 2. 现状与目标架构

### 2.1 静态原型与正式产品的边界

| 维度 | `prototypes/`（当前） | 正式产品（规划） |
| --- | --- | --- |
| 作用 | 页面结构与交互验证 | 多用户、云端、可持续运行的 Web 应用 |
| 前端 | 原生 HTML / CSS / JS | Next.js 16 App Router + React 19 |
| 数据 | `localStorage` 演示数据 | Supabase Postgres + RLS；对象存 R2 |
| 逻辑 | 全部在浏览器脚本中 | 服务端 Route Handlers / Server Actions + 领域模块 |
| AI | 内置规则模拟 | LLM 网关 + 结构化输出 + 缓存 + 预算 |
| 复习 | 浏览器内演示队列 | `ts-fsrs` + `cards` / `reviews` 持久化 |
| 标签 | 单一演示用户的标签树 | 统一标签树 + `material_tags` + 多租户隔离 |

原型里的交互结论可以直接迁移，但**不要把 `prototypes` 的脚本直接搬进正式代码**；正式实现遵循本文的目录、类型与安全约束。

### 2.2 目标部署拓扑

```text
桌面浏览器（最新 Chrome / Edge / Safari）
        │ HTTPS
        ▼
Next.js 16 应用（Node.js 24；函数区域 sin1 / 或 VPS）
├─ App Router 页面（RSC + 客户端交互岛）
├─ Route Handlers：/api/*
├─ Server Actions：站内表单
└─ 领域模块 + 适配层
   ├─ accounts / auth / tenant
   ├─ ingest（抓取、正文提取、快照）
   ├─ annotate / lexicon / knowledge
   ├─ tags（统一标签树、分配、AI 推荐校验）
   ├─ srs（ts-fsrs）
   ├─ stats（月度时间线、标签分析）
   ├─ llm（网关、缓存、预算、降级）
   └─ shared（R2、邮件、调度、日志）
        │
        ├──────────────► Supabase
        │                 Postgres（业务 + RLS + Auth + llm_cache + usage）
        │
        ├──────────────► Cloudflare R2（私有桶）
        │                 快照 / 图片 / 未来音频录音 / 备份
        │
        ├──────────────► LLM Provider（DeepSeek 为主，可切换）
        │
        └──────────────► Resend（邮件）
                         Sentry（错误监控）
                         GitHub Actions / QStash / Cloudflare Cron（外部调度）
```

### 2.3 典型请求链路

1. **打开阅读器**：浏览器请求 `/reader/[contentId]` → RSC 在服务端通过 `withUserTx` 校验用户身份并读取内容、词条、句子、小知识、文章标签与用户标签树 → 返回首屏 HTML；客户端只接管查词弹层、选区、标签弹窗、字体调整等交互。
2. **点击单词查词**：客户端调用 `POST /api/contents/:id/lookup` → 服务端鉴权 → 校验归属 → 查 `llm_cache` → 未命中且预算允许时调用 LLM 网关 → Zod 校验结果 → 写入缓存与用量 → 返回结构化释义、音标、等级、AI 推荐标签建议。
3. **调整标签**：客户端提交 `PATCH /api/materials/:type/:id/tags` → 校验 `tag_id` 属于当前用户标签树 → 更新 `material_tags`，`source` 置为 `user` → 返回最新标签列表与来源状态。
4. **评论 / 小知识生成**：通过 `POST /api/knowledge/generate` 调用 LLM 网关，按预设板块生成结构化内容；AI 标签建议只从现有标签树中选择，不自动创建新标签；用户可再手动补充或修改。
5. **FSRS 复习评分**：客户端可直接提交 `POST /api/reviews`（不强制先请求释义）→ 服务端在事务中读取 Card、用 `ts-fsrs` 计算新状态与 Review Log、写 `cards` / `reviews`、更新统计或用量 → 返回下一张卡与剩余数量。
6. **导入 URL**：`POST /api/contents/import` → 鉴权与限流 → 服务端抓取（SSRF 防护）→ Readability 提取 → 清洗 HTML / 生成正文 → 快照写入 R2 → 调用 AI 推荐题材与多维标签 → 保存内容与标签分配 → 调用 LLM 按段翻译全文并保存逐段译文。

---

## 3. 前端实现

### 3.1 核心技术

- **Next.js 16（App Router）**、**React 19**、**TypeScript**（`strict` + `noUncheckedIndexedAccess`）。
- **Tailwind CSS** 作为样式工具；**shadcn/ui + Radix** 提供对话框、下拉、Tabs、Toast、Popover 等可访问组件；图标用 `lucide-react`。
- **Server Components**：页面壳、阅读器初始数据、列表、统计页首屏。
- **客户端组件**：阅读器选区 / 查词、标签选择器、笔记本弹窗、FSRS 复习卡、导入表单、图表交互。
- **TanStack Query**：客户端服务端状态缓存与乐观更新；**Server Actions**：站内表单提交；对外 / 扩展接口统一 Route Handlers。
- **Zod**：客户端与服务端共享请求/响应 schema 的校验规则；Drizzle 生成类型作为数据库类型来源。
- **React Hook Form（可选）**：复杂表单再引入；简单表单直接用原生表单 + Server Action + Zod。

### 3.2 交互功能到实现的映射

| 功能 | 前端实现要点 |
| --- | --- |
| 阅读器 | 正文以纯文本 / 受控 Markdown 渲染；选区使用 DOM `Range`，offset 统一 UTF-16 半开区间 `[start, end)`；查词 Popover；已加入词条与句子高亮；每段后提供「查看翻译」按钮展开 AI 逐段译文；字号 / 护眼底色 / 进度（图片 / 音频以后扩展） |
| 查词与加入词条 | 查词请求走 TanStack Query mutation；失败 / 超时只影响查词区域并显示重试，不阻塞阅读；加入词条后乐观更新并置 `AI 推荐` 标签来源 |
| 笔记本 | 词条 / 句子 / 小知识三个 Tab；表格分页或虚拟列表（条目多时再引入 `@tanstack/react-table` / 虚拟滚动）；弹窗表单与 AI 拉取用 client component |
| 统一标签选择器 | 递归树形组件；支持搜索、多选 / 单选、内联新增 / 编辑 / 移动 / 删除标签；每次变更后刷新树；文章、词条、句子、小知识复用同一个组件（对应原型的 `openTagPicker`） |
| 复习页 | 卡片正面渲染、可选显示释义；**评分按钮默认可用**，无需先显示释义；键盘 `1–4` 对应 Again / Hard / Good / Easy，空格显示 / 收起释义；Again 回队尾由服务端返回队列或本地乐观处理；评分说明固定在侧栏 |
| 内容库 / 导入 | 多维度分类树（`root_key = 'content_category'`：内容分类 → 新闻 / 招聘广告 / 学术论文 → 题材、行业、学科子分类；`root_key = 'content_source'`：来源网站，如 Silicon Republic）左侧按维度筛选与分类徽章；URL 抓取与手动粘贴双路径，导入时可选各维度分类（内容分类未选则本地规则推荐，来源网站按文章站点自动归类）；URL 导入成功后自动调用 LLM 逐段翻译全文并在阅读器正文每段后提供「查看翻译」按钮；导入状态分区显示成功 / 失败 / 降级提示；失败时保留手动粘贴输入 |
| 时间线 / 统计 | 月度聚合、阶段标签自主维护；图表优先用 **Recharts**（或简单场景用 SVG / CSS）；标签分析从服务端聚合接口取数 |
| 设置 | 档案、时区、出生年月、学习上限、AI 预算 / 用量、导出 JSON、删除账号二次确认；阶段标签维护 |
| 认证 / 邀请 | 登录、魔法链接 / 密码、邀请码 / 白名单状态提示；未登录访问统一重定向 |

### 3.3 状态与数据请求约定

- 服务端状态以数据库为准；客户端不把 `localStorage` 当作业务数据存储，只可放非关键的界面偏好（字号、护眼模式、展开状态）。
- RSC 读取首屏数据；交互后的数据更新用 Server Action + `revalidatePath` / `revalidateTag`，或 TanStack Query 调用 Route Handler 并做乐观更新。
- 统一 Loading / Skeleton / Error / Empty 状态；LLM 查词、AI 标签推荐、AI 小知识生成必须有独立 loading 与失败重试反馈。
- 原型中的 `localStorage` 键只做演示；正式产品对应到 Postgres 表（见第 5 节）。

### 3.4 样式与可访问性

- 保留原型的中文界面、桌面端三栏阅读布局与卡片式视觉；用 CSS 变量定义设计 token（颜色、圆角、间距、字体），Tailwind 消费这些 token。
- 不只依赖颜色表达状态（标签来源同时有文字 `AI 推荐` / `已手动调整`）。
- 弹窗焦点管理、Esc 关闭、按钮可键盘访问；书签、评分、标签操作有可读的 `aria-label`。
- 阶段一不做移动端 / PWA / 离线模式；页面至少保证桌面常见宽度（1280–1920）不横向溢出。

### 3.5 明确不引入的前端重器

- 不做全局 Redux 类状态管理；页面内状态优先，跨页缓存交给 TanStack Query。
- 不引入重型富文本编辑器；M1 阅读与手动粘贴以纯文本 / 受控 Markdown 为主。
- 不在第一阶段引入 PWA、离线缓存、React Native / Flutter 或微前端。

---

## 4. 后端逻辑实现

### 4.1 模块化单体

- 一个 Next.js 应用即完整后端：页面、Route Handlers、Server Actions 共用同一套领域模块与服务层。
- **领域逻辑与框架解耦**：`modules/*/domain` 纯 TypeScript，不 import Next.js / React / 数据库 / 全局 `fetch`；便于单测与将来拆 worker。
- **Route Handler / Server Action 是薄层**：只做鉴权、解析输入、调用 service、映射错误；业务逻辑只写一份在 service / domain。
- 统一错误码与响应格式；日志带 `requestId`、`userId`（脱敏）与模块名。
- 所有跨边界输入（HTTP body、Server Action 参数、URL、LLM 返回、抓取内容、环境变量）必须经过 Zod 校验。

### 4.2 `apps/web` 预期目录

```text
apps/web/
├─ src/
│  ├─ app/                     # App Router 页面、布局、Route Handlers（薄层）
│  │  ├─ (auth)/               # 登录 / 邀请
│  │  ├─ (app)/                # 今日、时间线、内容库、阅读器、笔记本、统计、设置
│  │  ├─ admin/                # M3 管理后台
│  │  └─ api/                  # 对外 / 扩展接口
│  ├─ modules/
│  │  ├─ accounts/             # 档案、角色、邀请、时区
│  │  ├─ ingest/               # URL 抓取、正文提取、快照、手动粘贴
│  │  ├─ annotate/             # 词条、句子、小知识引用、选区标注
│  │  ├─ tags/                 # 统一标签树、标签分配、来源、AI 推荐校验
│  │  ├─ lexicon/              # 词汇库、词条状态
│  │  ├─ srs/                  # ts-fsrs 调度、复习日志
│  │  ├─ stats/                # 时间线聚合、标签分析与统计
│  │  ├─ llm/                  # 网关、Provider、Prompt、缓存、预算
│  │  └─ catalog/              # M3 公共目录（后置）
│  ├─ shared/                  # auth、tenant(withUserTx)、storage(R2)、fetcher、mail、logger
│  └─ db/                      # Drizzle schema、client、roles.sql、migrations/
├─ tests/                      # unit / integration / tenant / e2e / fixtures
├─ drizzle.config.ts
└─ package.json
```

### 4.3 接口风格

- 站内表单可使用 **Server Actions**；浏览器交互与未来移动端调用统一走 **Route Handlers `/api/*`**。
- 关键资源示例：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/contents` | 内容列表 / URL 入库或手动粘贴 |
| GET / DELETE | `/api/contents/:id` | 内容详情 / 删除（含快照清理） |
| POST | `/api/contents/:id/lookup` | LLM 查词（含缓存、预算与降级） |
| PATCH | `/api/contents/:id` | 更新标题 / 复习状态 / 等 |
| PATCH | `/api/materials/:type/:id/tags` | 更新原始材料（文章 / 词条 / 句子 / 小知识）标签 |
| GET / POST / PATCH / DELETE | `/api/tags`、`/api/tags/:id` | 统一标签树的查询、新增、改名 / 移动、删除 |
| POST | `/api/knowledge/generate` | 小知识 AI 生成（预设内容板块） |
| GET / POST | `/api/reviews`、`/api/reviews/queue` | 复习队列 / 提交评分（可直接评分，无需先取释义） |
| GET | `/api/stats/timeline`、`/api/stats/tags` | 月度时间线 / 标签维度统计 |
| POST | `/api/export` | 导出当前用户全量 JSON |
| GET | `/api/health` | 服务存活与依赖状态 |
| `/api/admin/*` | 管理后台接口（M3） | 公共目录、角色、额度、审计 |

- 评分、导入、AI 生成等可重试操作使用 **幂等键**（如 `Idempotency-Key` 或客户端请求 ID），避免重复扣额度 / 重复写日志。
- 审核与越权校验在 service 层做第二道防线，不只依赖 RLS 或前端隐藏按钮。

### 4.4 认证与多租户隔离（硬要求）

- **认证**：Supabase Auth；邮箱 + 密码 / 魔法链接，邮件走 Resend 自定义 SMTP；默认邀请制（邀请码 / 邮箱白名单）；公开注册 M7 且合规完成后再启用；OAuth 后续可选；不以微信登录作为国内主方式。
- **角色**：`user_roles(user_id, role)`，`learner` / `content_editor` / `admin`；`requireRole()` 只读数据库角色，不信任客户端声明；管理员默认不能读取用户私有内容。
- **数据库隔离**：共享 schema 的池化多租户；所有私有表带 `user_id`；启用行级安全 RLS；使用专用非 owner、`NOBYPASSRLS` 的数据库角色连接运行时；每个请求 / 事务通过 `withUserTx` 设置 `app.user_id`；无用户上下文时查询 fail-closed。
- **应用层双保险**：即使 RLS 生效，repository 查询仍显式带 `user_id` 条件；“按 id 获取”必须同时校验归属。
- **对象存储隔离**：R2 私有桶；私有内容 `users/{userId}/...`；公共目录 `catalog/...`；服务端鉴权后短时预签名或应用代理，不暴露公开桶。
- **跨用户测试进入 CI**：用户 A 不能读 / 写用户 B 的任意私有表、缓存、快照、统计；普通用户不能修改公共目录；无 `app.user_id` 查询不返回数据。

### 4.5 关键业务模块

#### 内容入库与正文提取（`modules/ingest`）

- 支持 URL 抓取与手动粘贴两条路径；URL 抓取必须做 **SSRF 防护**（仅 http/https、DNS 解析后拒绝私网/回环/元数据地址、重定向重新校验、响应体积 / 超时限制）。
- 用 `@mozilla/readability` + `linkedom` 提取正文与标题；生成规范化正文（LF 换行、`\n\n` 分段、NBSP 归一）与 `content_hash`；清洗快照 HTML（去 script / `on*` / 危险 URL / iframe 等），快照写 R2。
- 抓取失败或内容质量差时降级提示用户手动粘贴，不阻塞内容库存量。
- 无头浏览器（Playwright worker / Browserless）成本高，M1 后置；先覆盖常见静态文章站点并保留手动粘贴兜底。

#### 原始材料与标注（`modules/annotate` / `lexicon`）

- **原始材料**包括：文章、基于文章记录的词条、句子、小知识引用；它们分别持久化并保留来源文章 `content_id`、上下文语境、选区 quote / offsets。
- 词条是独立实体，但会记录每次遇见 / 在文章上下文中出现；句子与小知识引用与原文 `content_id` 关联。
- 所有原始材料都通过统一 `material_tags` 关联标签（见第 5 节），而不是各自维护孤立的分类字段。
- 删除文章 / 用户账号时按所有者校验并清理关联标注、标签分配与 R2 文件。

#### 统一标签与 AI 推荐（`modules/tags`）

- 一棵多层级统一标签树；`parent_id` 自关联；新增根 / 子标签、改名、移动父标签、级联删除；删除同步清理 `material_tags` 指向该标签及后代的分配。
- 标签树带有维度 / 根分组语义：例如「内容分类 → 新闻 → 教育/语言」「内容分类 → 学术论文 → 工程技术 → 计算机/人工智能」「来源网站 → Silicon Republic」「语言学习 → 语法 → 从句 → 宾语从句」「阅读题材 → 教育/语言」「小知识 → 历史 → 饮食」。内容库支持多个独立分类维度：文章在「内容分类」维度下分配一个标签（单选，取最深节点展示路径），在「来源网站」维度下分配一个来源标签（单选，如 Silicon Republic），不再另建一套自由文本分类；「阅读题材」等其他分支保留为多维标签，界面在「文章标签」卡片中按维度提供分类下拉，其余标签使用多选弹窗。
- **AI 推荐标签**：初始分配 `source = 'ai'`，用户通过标签选择器修改后 `source = 'user'`；界面显示 `AI 推荐` / `已手动调整` 来源徽章。
- AI 推荐只能引用当前用户标签树中已存在的标签 ID（可带置信度）；不允许 AI 自动创建新标签，避免分类树被模型随意扩张；用户可在标签选择器内手动新增 / 编辑标签。
- 标签选择与编辑能力内置于选择弹窗（新增、编辑、移动、删除），「标签管理」页做全局维护与使用次数统计；两处修改共用同一服务层。

#### FSRS 复习（`modules/srs`）

- 使用 `ts-fsrs` 6.x（Node 24）；`cards` 表保存完整 FSRS 字段（state、due、stability、difficulty、elapsed_days、scheduled_days、learning_steps、reps、lapses、last_review 等），`reviews` 保存每次评分日志供后续参数优化。
- 评分四档 Again / Hard / Good / Easy 对应 `ts-fsrs` rating 1–4；**允许用户直接评分，不强制先显示释义**；释义显示是可选查看行为。
- 服务端计算下次到期时间；时间统一以 UTC 存储，用户时区（IANA）只用于“今日到期”边界、月度时间线和提醒。
- 卡片与复习状态按用户隔离；重复提交评分需幂等保护；卡片的来源（词条 / 句子）可追溯。

#### 时间线、阶段标签与统计（`modules/stats`）

- 时间线按真实时间戳与用户时区自动生成月份；阶段标签是用户自维护的自由文本区间（`life_phases`），只用于回顾标注，不作为权限或内容分类依据。
- 统计先做最小口径（阅读篇数、词条数、复习量、连续天数等）；标签分析用 SQL 按 `tag_id`、`material_type`、时间聚合，未来可做物化视图与交叉分析。
- 统计查询与缓存键必须带 `user_id`，不能跨用户复用。

#### 公共目录与管理后台（M3）

- 公共目录由 `admin` / `content_editor` 发布，所有登录用户只读；用户导入内容默认私有，不能自行发布。
- 轻量后台（Next.js `/admin` 路由 + 角色 + RLS / service 层），不用重型 CMS；管理员默认不读取用户私有内容，管理操作写审计日志。

### 4.6 异步任务与调度

- 备份、保活、提醒、失败重试、M4+ 音频转写 / 评分等不依赖 Vercel Hobby 的 Cron；优先使用 **外部调度**（GitHub Actions / 本地脚本 / QStash / Cloudflare Cron）。
- M2 起可用 Postgres `jobs` 表 + 外部 worker 处理长任务；任务必须带 `user_id`、幂等键与重试上限。
- 任务失败不连累主流程：例如 R2 写入失败仍可读 `body_md`；备份失败告警；LLM 失败降级到缓存或提示。

### 4.7 搜索与分析

- M1 使用 **Postgres 全文检索 + `pg_trgm`** 完成文章标题 / 词条形态的搜索与模糊匹配，不引入独立搜索引擎。
- 标签分析与时间线统计使用普通 SQL 聚合；数据量增长后按需要加复合索引 / 物化视图，先不引入 ClickHouse 等分析型数据库。
- 语义搜索 / 相似文章推荐后置；如未来需要，优先启用 Supabase 的 `pgvector` 扩展，而不是立刻引入独立向量数据库。

---

## 5. 数据存储选型

### 5.1 数据库：Supabase Postgres + Drizzle ORM

- **唯一业务数据库**是 Supabase 管理的 Postgres；业务数据、认证关联、RLS、`llm_cache`、用量、统计与审计都在其中完成，减少组件数量。
- **ORM**：Drizzle ORM + Drizzle Kit 迁移；schema 即 TypeScript 类型来源；迁移文件进入 Git，线上不手改表。
- **连接**：运行时使用事务连接池（`prepare: false`）与专用非 owner 角色；迁移使用独立直连 / session 连接串（`MIGRATION_DATABASE_URL`），两者分离；`withUserTx` 在每个事务内设置 `app.user_id`；该组合在 P0 用真实连接实测。
- **规范**：Postgres 负责时间戳、外键、唯一约束、检查约束与 RLS；关键写操作放在事务中；大字段正文可放 `body_md`，媒体文件不放进数据库。

### 5.2 主要数据域

| 领域 | 主要表 / 形态 | 说明 |
| --- | --- | --- |
| 账号与权限 | `profiles`、`user_roles`、`invitations`、`audit_logs` | 认证由 Supabase Auth 管理；应用表与 `auth.users` 关联；角色与邀请走应用表 |
| 原始材料-文章 | `contents`、`content_segments`（可选） | 标题、来源 URL、正文、`content_hash`、`snapshot_key`、`extractor_version`；私有 / 公共可见性 |
| 原始材料-词条 | `lexicon_items` / 词条表、`encounters`（可后置） | 词形、音标、词义、等级、首次 / 最近遇见、来源文章与上下文 |
| 原始材料-句子 | `sentence_items`（或统一 `annotations` 表中 `kind='sentence'`） | 原文 quote、翻译、来源文章、offsets、上下文 |
| 原始材料-小知识 | `knowledge_items`（或统一 `annotations` 表中 `kind='knowledge'`） | AI 生成板块（`ai_options` / `ai_blocks`）、用户补充、来源引用、来源文章 |
| 统一标签 | `tags`、`material_tags` | 见 5.3；标签树、标签分配、来源（ai / user）、置信度（可选） |
| 复习 | `cards`、`reviews` | FSRS 卡片字段与评分日志；关联词条 / 句子等来源 |
| AI 与用量 | `llm_cache`、`usage_events`、`usage_counters`、`jobs` | 缓存、按用户 / 平台的用量与预算、异步任务 |
| 时间线 | `life_phases`、事件 / 统计聚合 | 阶段标签只是用户自维护区间；月度聚合由查询或物化统计产生 |
| 公共目录 | `catalog_contents` 或 `contents` 的 `visibility = 'public'` + 公共标签分配 | M3 起；管理员 / 内容编辑发布，用户只读 |

> 具体列、默认值、索引与约束在 M1 的 Drizzle migration 中定稿；这里约定的是领域边界与存储形态。

### 5.3 统一标签与多维度分析的数据模型（重点）

产品语义：**文章、词条、句子、小知识都是原始材料，都可打多个维度的标签；标签来自统一标签树，初始由 AI 推荐，用户可手动调整；未来基于标签做多维度分析。**

建议的数据形态（M1 简化版）：

```sql
-- 标签树：支持多层级；用户私有树与系统公共树通过 owner_user_id 区分
create table tags (
  id            uuid primary key default gen_random_uuid(),
  owner_user_id uuid null references auth.users(id), -- null = 系统 / 公共标签
  parent_id     uuid null references tags(id),
  root_key      text null,       -- 维度根标识：reading_topic / language / knowledge / ...
  name          text not null,
  sort_order    int  not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (owner_user_id, parent_id, name) -- 实际迁移用表达式唯一索引处理大小写
);

-- 原始材料与标签的多对多分配
create table material_tags (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id),
  material_type text not null check (material_type in ('content','word','sentence','knowledge')),
  material_id   uuid not null,
  tag_id        uuid not null references tags(id) on delete cascade,
  source        text not null default 'user' check (source in ('ai','user')), -- 初始 AI 推荐 / 用户手动调整
  confidence    numeric null,      -- 可选：AI 推荐置信度
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (material_type, material_id, tag_id)
);

create index on material_tags (user_id, tag_id, material_type);
create index on material_tags (user_id, material_type, material_id);
```

说明：

- **多租户下的标签归属**：M1–M2 用户私有内容使用每用户标签树（注册 / 首次使用时由系统模板复制，用户可自由新增、改名、移动、删除）；M3 公共目录引入系统标签树（`owner_user_id is null`），由管理员维护，普通用户只读。不同用户的标签修改互不影响；公共内容使用系统标签，用户私有内容使用个人标签。
- **统一维护**：原型中单个演示用户的「标签管理」页与选择弹窗内联编辑，正式产品中分别对应个人标签树管理与用户标签 CRUD 接口；公共系统标签只能由后台维护。无论哪里编辑，都走同一 `modules/tags` service，删除标签时级联清理后代与 `material_tags` 引用。
- **文章多维度分类不单独存列**：`contents` 上的内容库分类展示来自该文章在 `root_key = 'content_category'`、`root_key = 'content_source'` 等分类维度分支下分配的标签（每个维度最多一个标签，读写走专门的 `setContentDimension` / `setContentCategory`；通用标签保存会保留所有维度分类分配）；`topic` 字段仍可读 `root_key = 'reading_topic'` 的题材标签用于多维分析。如为了列表查询性能需要，可额外存可重建的缓存字段，但真实来源仍是 `material_tags`。
- **多维度分析**：未来统计按 `material_tags` 分组即可按标签、材料类型、时间窗口统计引用次数 / 覆盖率 / 趋势；可进一步做“同标签文章与词条关联”“按标签查看学习时间线”等分析。写入时保留 `source` 与 `created_at`，便于比较 AI 推荐与用户调整。
- 外键与完整性：`material_id` 为多态引用，应用 service 在删除原始材料时同步删除对应 `material_tags`；如需数据库级强约束，可拆成每类材料独立的 join 表（`content_tags` / `word_tags` / `sentence_tags` / `knowledge_tags`）并建 `material_tags` 视图，M1 先保持单表简单实现。
- 标签来源徽章（`AI 推荐` / `已手动调整`）直接读 `source`；AI 不自动创建新标签，推荐结果必须校验为当前用户可见树中的有效 `tag_id`。

### 5.4 对象存储：Cloudflare R2

- 私有桶 + S3 API；服务端通过 `StorageAdapter` 封装，方便替换。
- 路径约定：
  - 公共目录：`catalog/{contentId}/...`
  - 私有内容快照 / 图片：`users/{userId}/contents/{contentId}/snapshot.html`、`/images/...`
  - 未来录音 / 音频：`users/{userId}/audio/...`、`/recordings/{attemptId}...`
  - 备份：`backups/YYYY-MM-DD.sql.gz`
- 快照访问：短时预签名或应用代理；展示在 `iframe sandbox`（无 `allow-same-origin`）并带快照内 CSP；不把未清洗 HTML 直接注入页面。
- 删除内容 / 账号时异步清理对应前缀；备份保留 30 天并启用版本控制；每日外部导出 + 定期恢复演练。

### 5.5 缓存、队列与搜索：先不加独立组件

- **缓存**：`llm_cache` 存结构化 AI 结果（带 provider / model / prompt_version / input_hash / 过期时间）；私有内容缓存按用户隔离；先不引入独立 Redis。
- **队列 / 异步**：M2 起用 Postgres `jobs` + 外部调度；M4+ 音频等重任务再按 P0 评估 QStash / Cloudflare Queues / 小型 VPS worker。
- **搜索**：Postgres 全文检索 + `pg_trgm`；不先引入 Elasticsearch / Meilisearch。
- **向量**：语义检索 / 相似推荐后置；有明确需求时再启用 `pgvector`，避免早期多一个数据库。

### 5.6 备份、保留与导出

- 每日外部逻辑备份到 R2（`pg_dump` / Supabase CLI → gzip → R2，保留 30 天）；多用户前升级 Supabase Pro 并把自动备份作为第二层；RPO ≤ 24h、RTO ≤ 1h，定期恢复演练。
- 用户可导出全量 JSON；账号删除删除 / 匿名化个人数据 + 清理 R2 前缀；备份在保留期内自然过期。
- 录音等未来敏感媒体默认保留期限可配置（如 90 天），可一键删除，不用于第三方训练。

---

## 6. AI 对接方案

### 6.1 LLM 网关与 Provider 抽象

- 所有 LLM 调用必须经过单一出口 `modules/llm/gateway.ts`，业务模块不直接调用任何 SDK。
- Provider 适配层支持 OpenAI 兼容协议；**默认 DeepSeek**，通过配置切换 OpenAI / Claude / Gemini 等，不需要改业务代码。
- SDK 选择：Vercel AI SDK 或 OpenAI 兼容 SDK + 自定义 Provider 层；选一个即可，重业务逻辑放网关。
- 调用流程固定为：`鉴权 → 预算/限流检查 → 缓存查询 → 提示词构建 → Provider 调用（超时/重试一次）→ Zod 结构化校验 → 用量记账 → 写缓存 → 返回`。

```ts
// 规划中的接口形态（示意）
export interface LlmGateway {
  lookupWord(input: LookupWordInput, ctx: UserCtx): Promise<LookupWordResult>;
  suggestTags(input: SuggestTagsInput, ctx: UserCtx): Promise<TagSuggestion[]>;
  generateKnowledge(input: KnowledgeInput, ctx: UserCtx): Promise<KnowledgeBlocks>;
  analyzeSentence(input: SentenceInput, ctx: UserCtx): Promise<SentenceAnalysis>;
  reviewWriting?(input: WritingInput, ctx: UserCtx): Promise<WritingFeedback>;
}
```

### 6.2 主要 AI 任务与模型选择

| 任务 | 说明 | 模型 / 策略 |
| --- | --- | --- |
| 查词 | 语境义、音标、词性、等级、例句、搭配 | LLM-first，不用本地词典；结构化 JSON；优先低延迟、低成本模型 |
| AI 推荐标签 | 为文章 / 词条 / 句子 / 小知识从统一树中推荐多维标签（可带置信度） | 轻量快速模型；输入当前用户标签树摘要与材料内容；只能返回已有 `tag_id` |
| 句式 / 语法分析 | 句子结构、语法要点、关键词汇、仿写例句 | 与查词共用网关；按用户语言水平调整提示词 |
| 小知识生成 | 按预设板块（文化背景 / 词汇延伸 / 历史常识 / 科学常识 / 语言表达）生成内容 | 结构化输出；用户补充为可选项；可先缓存公共材料结果 |
| 文章双语 / 整段翻译 | 抓取导入后自动调用 LLM 逐段翻译全文，阅读器每段后可展开译文 | 译文按段落与正文一起保存；未配置 AI Key 或翻译失败时文章照常保存并提示暂无译文 |
| 写作反馈 / 出题 | M5 写作；结构化反馈，不默认整篇代写 | 使用现有 LLM 网关 + Zod + prompt 版本 |
| 口语文本反馈 | M6 的文本层反馈 | 与 LLM 网关共用；发音评分不交给 LLM |

### 6.3 结构化输出、缓存与预算

- 所有 AI 返回都要通过 **Zod** 校验；校验失败不写缓存，可按策略重试一次或降级提示。
- `llm_cache` 键至少包含：`task`、`provider`、`model`、`prompt_version`、`input_hash`、`user_id`（私有内容必须按用户隔离；公共目录内容可另设共享范围）；带过期时间与定期清理。
- 按用户做日 / 月预算与请求频率限制；平台另有总预算上限；`usage_events` / `usage_counters` 记录 token、调用次数、估算成本。
- 提示词版本化：Prompt 文本与版本随代码管理，缓存键带版本号；修改提示词不会误用旧缓存。
- 标签推荐、知识生成、查词都要有明确 prompt 模板与输入裁剪策略（只传必要上下文，控制 token 成本）。
- 超预算或 Provider 故障时的降级顺序：**可用缓存 → 轻量模型 / 备用 Provider → 提示不可用**；查词 / AI 失败绝不阻塞阅读与复习主流程。
- 配置 `DEEPSEEK_API_KEY` 后，进入应用时客户端会自动调用 `/api/ai/backfill` 分批补全此前等待 AI 的内容（`待 AI 标注` / 本地演示释义词条、缺少译文的句子、抓取文章的缺失段落译文），在顶部显示进度与完成提示，完成后刷新当前页面；未配置 Key 时不发起补全请求。
- 关键运行事件与失败原因写入租户私有 `runtime_logs`（RLS 隔离），包括 LLM 失败码 / 错误信息 / HTTP 状态、文章段落翻译失败、快照上传失败与待补全队列完成；`/logs` 页面可按级别筛选并展开详情。日志写入失败只记服务端控制台，不阻塞主流程。

### 6.4 AI 标签推荐的约束

- 推荐结果包含标签树中的 `tagId`（或可校验的唯一路径）与可选 `confidence`；服务端只接受属于当前用户可见树（M1 个人树；M3 公共内容用系统树）的有效 ID。
- AI **不创建新标签**；如果模型建议了树外概念，丢弃该建议并可在界面提示用户手动新增标签。
- AI 推荐写入 `material_tags` 时 `source = 'ai'`；用户手动改标签（新增 / 移除 / 替换）后 `source = 'user'`；同一事务内更新，避免来源漂移。
- 新原始材料入库（词条、句子、小知识）可异步 / 同步附带 AI 推荐标签；用户先看到推荐，再自行调整。推荐需记录可追溯的 prompt 版本与任务日志（不把完整隐私正文写入普通日志）。

### 6.5 AI 隐私与合规

- LLM / 语音 API 密钥仅服务端环境变量；不入库、不进仓库、不下发浏览器。
- 明确供应商数据处理条款（DPA）；不将用户内容用于供应商训练；尽量最小化发送内容；敏感内容可配置不发送或脱敏。
- AI 结果标注「AI」、可编辑、可重试；用户自己的版本优先；对外展示前经过服务端校验。

### 6.6 非 LLM 的 AI 能力（后置但提前定边界）

- **TTS**（文章转听力 / 示范音）：Edge TTS / Azure Speech / OpenAI TTS 候选，M4/M6 POC 后定；浏览器 Web Speech 可作轻量兜底。
- **ASR / 转写**：Whisper / faster-whisper 自托管 worker 或云 ASR；长音频走异步任务。
- **发音评估**：Azure Speech Pronunciation Assessment 或同类专用服务；**不让 LLM 凭空打分**。
- 语音供应商统一通过适配器隔离；录音私有存储，默认保留期可配、可删除、不用于第三方训练。

---

## 7. 部署与运维

### 7.1 环境分层

| 环境 | 托管 | 说明 |
| --- | --- | --- |
| 开发 / 个人调试 | Vercel Hobby + Supabase Free + R2 免费额度 | 仅个人使用；Hobby / Free 的限额、暂停、无自动备份等限制不作为生产依赖 |
| 多用户内测 / 正式 | Vercel Pro + Supabase Pro，或 VPS（香港 / 新加坡 / 欧洲）+ 自管 Postgres / 备份 | 有第二个真实用户前迁移；函数区域 `sin1`（与 Supabase 新加坡同区）或按网络实测决定；赴爱尔兰后可评估迁欧洲区 |
| 备选 VPS | Docker + Caddy + 自管 Postgres / 备份 / 监控 | 运维成本高；P0 验证国内网络与成本后再决定 |

- 阶段一桌面 Web；不做 PWA / 原生 App / 手机专项适配。
- 中国大陆访问 `*.vercel.app` 通常不稳定，需要自有域名并在 P0 用真实宽带桌面浏览器实测 Vercel / Supabase / R2 / LLM 延迟；必要时改用 VPS（HK/SG）。

### 7.2 调度、邮件与监控

- **外部调度**（GitHub Actions / 本地脚本 / QStash / Cloudflare Cron）负责每日备份、失败重试、M2 提醒、M4+ 音频任务触发；Vercel Pro Cron 可作为补充，不依赖 Hobby 15 分钟 Cron。
- **备份 workflow**：每日 `pg_dump` / Supabase CLI 导出 → gzip → R2 `backups/`；保留 30 天；R2 开启版本控制；定期恢复演练。
- **邮件**：Resend 作为 Supabase 自定义 SMTP；发件域名认证（SPF / DKIM / DMARC）；用于验证码 / 魔法链接 / 邀请 / 复习提醒。
- **监控**：Sentry 捕获错误；pino 输出结构化日志（脱敏、带请求 / 用户作用域）；告警预算超限、备份失败、跨租户异常、R2 失败率。
- 健康检查 `/api/health` 报告 DB / R2 / LLM 连通性。

### 7.3 环境变量（规划示例）

参考 [`apps/web/.env.example`](../apps/web/.env.example)：`APP_URL`、`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`DATABASE_URL`（运行时非 owner 角色，RLS 生效，`prepare=false`）、`MIGRATION_DATABASE_URL`（仅迁移）、`SUPABASE_SERVICE_ROLE_KEY`（仅后台任务）、R2 账号 / 桶 / 密钥 / endpoint、`LLM_PROVIDER` / `DEEPSEEK_API_KEY` / `LLM_DEFAULT_MODEL` / `LLM_MONTHLY_BUDGET_CNY` / `LLM_PLATFORM_MONTHLY_BUDGET_CNY`、`RESEND_API_KEY` / `EMAIL_FROM`、`CRON_SECRET`、`ALLOWED_EMAILS` / `INVITE_CODES`、`SENTRY_DSN` 等。密钥只保存在托管平台环境变量或本地 `.env.local`，不进入仓库。

### 7.4 云端部署性价比建议（阶段一）

> 以下为量级估算，价格随厂商促销、汇率、地域和用量变化，以实际订购页为准；不含一次性域名费用或按年摊销的域名（约 ¥60–100/年）。

| 方案 | 典型组成 | 现金成本估算（月） | 优点 | 缺点 | 适合 |
| --- | --- | --- | --- | --- | --- |
| **A. 香港 / 新加坡 VPS 全家桶（推荐）** | 2 vCPU / 4GB 内存 VPS + Docker（Next.js standalone）+ Caddy + PostgreSQL + 可选 R2 / B2 备份；用 Dokploy / Coolify 管理 | VPS 约 **¥50–120** + 备份 R2 免费档通常够用 + Resend / Sentry 免费档 + LLM 约 **¥5–30**；合计约 **¥70–160/月（≈$10–22）** | 现金成本最低、网络和地区可控、没有 Serverless 冷启动 / 免费层暂停问题 | 需要自己维护 TLS、更新、备份与监控；单机故障需要靠备份恢复 | 单人 / 小团队邀请制内测（≤ 几十人）、愿投入初始化运维 |
| **B. Vercel Pro + Supabase Pro** | Vercel Pro + Supabase Pro（新加坡）+ R2 + Resend + Sentry | 约 **$45–50/月（≈¥320–360）** + LLM ¥5–30 | 托管省心、自动备份 / 回滚、部署与预览环境成熟 | 固定月费对早期小规模偏高；国内直连需 P0 实测并用自有域名 | 时间比 ¥200/月更重要、或团队无人愿意维护服务器 |
| **C. Railway / Render / Fly.io + 托管 Postgres** | 应用平台 + 小规格 Postgres / 持久卷 | 约 **$15–35/月（≈¥110–250）**（按用量） | 比纯 VPS 省运维、比 Vercel + Supabase Pro 便宜；可快速部署 Docker | 地区 / 中国访问、按量计费与休眠策略需实测；备份仍需自己确认 | 想用 Docker 又不想管操作系统 |
| **D. 国内云（大陆 / 香港轻量）** | 香港 / 新加坡轻量服务器，或大陆 ECS + RDS PostgreSQL + OSS/COS + 国内大模型 | 香港轻量约 **¥30–100/月**；大陆 ECS + RDS + OSS 合规方案通常约 **¥150–400/月**起（另需 ICP 备案等） | 大陆用户访问更稳、国内 AI 与对象存储就近 | 大陆方案要备案、隐私与跨境合规评估；RDS 规格与费用要核算 | 用户主要在中国大陆、且愿意处理备案 / 合规 |
| **E. 免费层（仅开发 / 演示）** | Vercel Hobby + Supabase Free + R2 免费额度 | ¥0（不含 LLM / 域名） | 零成本验证网络、查词与流程 | Supabase Free 会闲置暂停、无自动备份；Vercel Hobby 仅个人非商业且有函数 / Cron 限制；**不能承载真实多用户数据** | P0 验证、作品演示，不用于内测 |

**结论：阶段一邀请制内测（约 3–10 位真实用户）性价比最高的是方案 A**：一台香港 / 新加坡的 2 vCPU / 4GB VPS，Docker + Caddy + Next.js + PostgreSQL，备份异地到 R2 / B2，邮件用 Resend，AI 用 DeepSeek，总现金成本约 **¥70–160/月**，比 Vercel Pro + Supabase Pro 每月省约 ¥200+。前提是你接受一次性的部署初始化（约半天）和每月少量维护（更新、查看备份 / 告警、演练恢复）。

如果「时间」比「每月 ¥200」更贵，或团队没人想维护 Linux / 备份，选 **方案 B** 也完全合理；等用户增长、有合规要求或大陆访问成为瓶颈时，再迁移到方案 B / D。因为代码层面已经限定标准 Postgres、Drizzle、S3 API 与 LLM Gateway，**从 A 迁到 B / D 主要是部署和连接串变更，不需要重写业务**。

**无论选哪种都必须配套**：每日 `pg_dump` / Supabase CLI 导出到 R2 或另一家对象存储（保留 30 天、定期恢复演练）；Caddy 自动 TLS + 自有域名；SSH 密钥登录并关闭密码；密钥只放服务端环境变量；Resend 发邮件（VPS 通常封 25 端口，不要自建 SMTP）；Sentry 错误告警与预算告警。**没有异地备份的便宜 VPS 不叫省钱。**

### 7.5 本地自托管部署（不上云）是否可行

可行。核心栈（Next.js、TypeScript、Postgres、Drizzle、RLS、`ts-fsrs`、LLM 网关）都可以在同一台电脑、迷你主机或 NAS 上运行；需要替换的是云端托管组件。**「不上云」不等于「不联网」**：调用 DeepSeek 等 AI API 仍需外网，但应用本身可以部署在本机。

| 组件 | 云端方案 | 本地自托管替换 |
| --- | --- | --- |
| Web 应用 | Vercel / VPS | Node 24 `next build && next start`，或 Docker Compose 运行 Next.js standalone 容器；局域网内其他设备可通过本机 IP 访问 |
| 数据库 | Supabase 托管 Postgres | 本机 Docker Postgres（数据卷持久化）；Drizzle 迁移与 RLS 原样可用；用 `pg_dump` 做备份 |
| 认证 | Supabase Auth | 自托管 Supabase（Docker Compose，组件较多）或 **Better Auth / Auth.js + Postgres**；单人使用可简化为本地密码 / 会话 |
| 对象存储 | Cloudflare R2 | 本机磁盘 / NAS 目录（通过 `StorageAdapter` 抽象）；需要 S3 API 时可接本机 **Garage / SeaweedFS**（MinIO 社区版已停更） |
| 邮件 | Resend | 本地开发用 Mailpit / MailHog；不需要邮件登录时用密码 / 魔法链接可关闭；需要外发时仍可用 Resend |
| AI | DeepSeek 云端 API | 联网调用 DeepSeek / 其他 OpenAI 兼容 API（无需云主机，只需 API Key）；**完全离线**则用本机 Ollama / vLLM 提供 OpenAI 兼容端点，质量与硬件要求需实测 |
| 定时任务 | GitHub Actions / QStash | systemd timer、cron、Windows 任务计划程序或容器内调度 |
| 监控 | Sentry | pino 本地结构化日志 + 文件轮转；单机自托管 Sentry 过重，可不装 |
| 备份 | R2 / 云存储 | 每日 `pg_dump` + 快照 / 媒体目录备份到外接硬盘、NAS 或另一台机器，保留 30 天并恢复演练 |
| 访问与 TLS | 自有域名 + TLS | 本机 `localhost` 或局域网 IP；需要远程访问时用 Tailscale / WireGuard 等私有网络，不要把数据库端口直接暴露公网 |

**本地对象存储实现进展**：`StorageAdapter` 已支持 `s3` 驱动（AWS SDK v3，连接本地 Silo 或线上 R2 只需换 endpoint / region / 凭证）与 `local` 文件系统驱动；本地 `docker-compose.yml` 已加入 Silo 服务（`pgsty/silo`，S3 API `127.0.0.1:9000`，控制台 `127.0.0.1:9001`，数据卷 `vocaevo_silo_data`），`npm run storage:init` 负责创建桶。URL 导入会清洗原页 HTML 后上传 `users/{userId}/contents/{contentId}/snapshot.html` 并记录 `snapshot_key`，阅读器通过鉴权接口 + 严格 CSP + 全沙箱 iframe 查看；对象存储上传失败不影响正文保存。当前快照中的图片仍引用原站 http(s) 地址，图片本地化 / 音频 / 录音存储列入后续；Silo 许可证为 AGPL-3.0-or-later，本地与内部自用注意合规，正式对外分发前需审查。

**硬件与系统建议**：2 vCPU / 4GB 的迷你主机、旧笔记本或 NAS 足够运行 Next.js + Postgres；本地大模型另需显存 / 内存，小模型质量通常低于云端 API，建议仍优先用 API。Windows 上可用 WSL2 + Docker Desktop 运行容器，或直接安装 Node 24 + 本机 Postgres；定时备份可用任务计划程序。

**几点边界提醒**：

- `prototypes/` 已经是**完全本地、无构建依赖**的静态原型，直接双击 HTML 或用本地静态服务器打开即可，不存在「必须上云」的问题；第 7.5 节讨论的是正式产品栈的本地化。
- 只给自己用且不上公网时，可以省掉邀请、公网 TLS、复杂邮件流程；保留 `user_id`、RLS 与标签模型即可，不必为了单用户重写数据模型。
- 想多用户使用但坚持不买云，可以把内网服务器作为小范围私有部署；但要自行承担机器在线率、远程访问、HTTPS、备份与恢复。若用户不在同一局域网或需要稳定外网访问，VPS / 托管方案仍然更省心。
- AI 完全离线需要本地模型；当前默认的 DeepSeek 是云端 API。LLM 网关已把 Provider 做成配置，切换本地 Ollama / vLLM 的 OpenAI 兼容端点不需要改业务模块。

### 7.6 演示环境与生产环境隔离

本地与后续云端部署都必须明确区分 **演示环境** 与 **生产环境**；两者使用独立数据库 / 实例，不能共用同一份数据。

| 规则 | 实现 |
| --- | --- |
| 环境标识 | 服务端读取 `APP_ENV=demo` 或 `APP_ENV=production`（`src/shared/env.ts`）。未设置时：生产构建默认 `production`，本地开发默认 `demo`；显式环境变量优先 |
| 登录页与界面 | 演示环境可预填演示账号并显示演示说明；生产环境不出现演示账号 / 演示密码，页面与侧栏 / 顶栏显示「演示环境」或「生产环境」 |
| 演示数据 | `npm run db:seed` 写入演示用户、示例文章、词条、句子、小知识、卡片、阶段标签；脚本在 `APP_ENV !== 'demo'` 且未显式设置 `ALLOW_DEMO_SEED=true` 时直接退出（exit 1） |
| 生产空系统 | 生产数据库只执行 `npm run db:migrate`（建表 / 索引 / RLS，不插入数据）后保持空库；演示数据只存在于演示环境 |
| 首次初始化 | 生产环境首次打开 `/login` 时，若 `users` 为空则显示「首次使用 · 创建管理员账号」。`/api/setup` 在一个事务内用 advisory lock 防止并发，仅当系统无用户时创建**第一个管理员账号**；不创建任何文章、词条、句子、小知识、卡片、阶段标签或标签，系统保持空白。初始化后重复请求返回 403。如果部署者希望预置统一标签模板，可显式设置 `INITIALIZE_DEFAULT_TAGS=true`（49 个内置标签属于系统配置，不是演示数据；默认关闭） |
| 环境变量文件 | 本地演示使用 `.env.local`（`APP_ENV=demo`）；生产使用 `.env.production.example` 派生的生产环境变量（`APP_ENV=production`、`NODE_ENV=production`、独立 `DATABASE_URL` / `MIGRATION_DATABASE_URL`） |
| 验证 | 单元测试覆盖 `APP_ENV` 解析与安全回退；验证 `APP_ENV=production npm run db:seed` 被拒绝；用独立空库启动 `APP_ENV=production` 服务验证首次初始化、重复初始化 403、演示账号登录失败、首页 / 内容库 / 笔记本 / 复习均为空 |

> 后续接入 Supabase Auth / 云端部署时，继续沿用 `APP_ENV` 与独立数据库规则；生产环境仍需保证不自动写入任何演示数据。

---

## 8. 测试与工程化

- **代码规范**：TypeScript `strict` + `noUncheckedIndexedAccess`；ESLint（禁用 `any`）+ Prettier 或 Biome（按 M1 工程骨架确定其中一种）；Zod 校验所有外部输入；领域边界用 ESLint `no-restricted-imports` 约束。
- **测试分层**：

| 层级 | 工具 | 重点 |
| --- | --- | --- |
| 领域单测 | Vitest | 标签树操作、FSRS 评分、Zod 校验、抓取正文清洗 |
| 集成测试 | Vitest + 测试 Postgres（或 PGlite） | 注册→建档→导入→查词 / 标注→标签→建卡→复习主链路 |
| 租户隔离 | Vitest + 真实 RLS 角色 / 策略 | 用户 A 不能读写用户 B 的任何私有数据；公共内容不可被普通用户修改；无 `app.user_id` fail-closed |
| E2E | Playwright | 阅读、标签选择与编辑、复习直接评分、导入失败降级、导出等关键路径 |
| 原型回归 | 当前仓库的 jsdom + Playwright 检查脚本 | 静态原型的交互回归，不代表生产代码测试 |

- **CI（GitHub Actions）**：`typecheck → lint → test → build` 全绿；RLS 跨用户测试必须通过；每日备份 workflow；`main` 保持绿。
- **依赖与仓库**：按目录组织的 monorepo，只保留 `apps/web` 与 `apps/mobile`；根目录不使用 pnpm workspace / Turborepo，不设 `packages/`；各应用独立管理依赖、脚本与构建；移动端阶段二仅通过服务端 HTTP API 消费能力。
- **迁移纪律**：Drizzle 迁移文件进 Git；线上不手改表；schema 变更附迁移与回滚说明；删除列分两步；RLS 策略与角色 / 授权脚本随迁移进 Git 并可重建。

---

## 9. 备选方案与否决项

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| Vue + Spring Boot | 不选 | 双栈、单人开发与迭代成本高；FSRS 需要另实现 |
| Firebase / Firestore | 不选 | NoSQL 绑定深；关系与 RLS / 复杂统计不匹配 |
| Neon | 不选 | 只有 Postgres，无 Auth；需另搭认证 |
| 自建 Postgres（直接起步） | 备选 | 运维面大；作为 VPS 备选而非首选 |
| MinIO 社区版 | 不选 | 社区版归档停更；选 R2 |
| 自写 SM-2 | 不选 | 采用成熟的 `ts-fsrs`（FSRS） |
| 本地全量词典 ECDICT | 不选 | 容量 / 维护成本高；LLM-first 查词已覆盖 |
| 仅靠应用层 `user_id` 过滤 | 不选 | 多用户后不可接受；必须 RLS + 应用层双保险 |
| 每用户独立 schema / 数据库 | 不选 | 过度设计；共享 schema 的池化多租户足够 |
| 独立向量数据库 / 搜索引擎（M1） | 后置 | Postgres 全文检索与 `pgvector` 预留足够覆盖早期需求 |
| 独立 Redis（M1） | 后置 | 先用 Postgres 缓存 / 通知 / 调度；出现明确瓶颈再加 |
| 重型 CMS | 不选 | 管理后台轻量自建，Next.js + 角色 + 审计即可 |
| 无头浏览器抓取（M1） | 后置 | Serverless 成本高；先手动粘贴 / 扩展，后续再加 Playwright worker / Browserless |
| 用 LLM 直接给发音打分 | 不选 | 发音评估交给专用服务；LLM 只做文本反馈 |
| 在 Vercel Hobby / Supabase Free 上直接承载公开多用户 | 不选 | 限额、暂停、无自动备份、Cron 受限；仅用于开发 / 个人调试 |
| 微信 / Telegram 通知、实时音视频 | 阶段一不做 | 不在当前范围；后续按需求评估 |

---

## 10. 分场景的其他技术方案推荐

> 结论先行：**默认仍推荐第 1 节的当前组合**（Next.js + TypeScript + Supabase Postgres/Auth/RLS + Cloudflare R2 + DeepSeek 网关 + `ts-fsrs`）。下面按团队背景、网络 / 预算、AI 与分析比重列出可替换或演进的方案，用于决策对比，不是要求同时采用。

### 10.1 整体组合对比

| 方案 | 适合场景 | 组成 | 优点 | 代价 / 风险 | 建议 |
| --- | --- | --- | --- | --- | --- |
| **A. 当前默认（BaaS 全栈 TS）** | 单人 / 小团队，快速把 M1–M3 做出来 | Next.js 16 + TS + Supabase Postgres/Auth + Drizzle + RLS + R2 + DeepSeek 网关 + `ts-fsrs` | 一种语言、开发快、认证 / 数据库 / RLS 开箱可用；生态成熟 | 依赖 Supabase / Vercel 免费层有限制；多用户前需迁 Pro；国内网络需 P0 实测 | **首选**；本仓库方案即此 |
| **B. 便携自托管（VPS 优先）** | 中国大陆访问稳定性、月成本、数据落在自有环境优先 | Next.js standalone（Docker + Caddy）+ Postgres（Supabase Pro / 自建 / Neon 均可）+ 对象存储（R2 或其他 S3 兼容）+ LLM 网关 + 外部备份 | 不依赖 Serverless 平台；区域与网络可控；成本可预估 | 要自己负责 TLS、升级、监控、备份与恢复；需验证 `ts-fsrs` / 数据库连接池在 Docker 中的表现 | 若 P0 发现 Vercel 直连不稳或 Pro 成本不合适，**保持代码栈不变，只替换部署层**，首选替代 |
| **C. 去 Supabase 的 TS 组合** | 想避免 BaaS 绑定，但保持全栈 TypeScript | Next.js + Neon / 自建 Postgres + Drizzle + Better Auth（或 Auth.js / Clerk）+ R2 + Resend | 数据库是标准 Postgres，认证可迁移；RLS 仍可在 Postgres 内做 | 认证、备份、角色、邀请、限流、邮件都要自己拼；更多集成面 | 不是必须；如果长期不愿依赖 Supabase Auth，可作为 B 的认证替代 |
| **D. 前后端分离 + Python AI / 数据服务** | 团队以 Python 为主；未来多维度分析、批量 AI 任务、数据处理比重很高 | 前端 React / Vue + 后端 FastAPI（或 Django）+ Postgres + S3 + Redis / worker；或保留 Next.js 前端，只把 AI / 分析抽成 Python 服务 | Python AI 与数据生态强；长任务 / 批处理独立扩展 | 双语言、双部署、契约与类型需要额外维护；M1 阶段明显过度设计 | **不建议从 M1 开始**；到 M4+ 或标签分析任务明显变重时，优先从单体中**抽出独立 worker / analytics service**，而不是重写整个后端 |
| **E. Vue / Nuxt 前端** | 团队更熟 Vue 生态 | Nuxt 3 + Vue 3 + TypeScript + Tailwind（或 Element Plus / shadcn-vue）+ Supabase / 独立 API | 开发体验贴近 Vue；同样可做 SSR | 需替换现有 Next.js 计划；两套框架无绝对优劣 | 只有当团队 Vue 熟练度明显更高时才值得切换；否则保持 Next.js 避免无收益重写 |
| **F. 本地优先 / 单用户方案** | 仅个人自用、离线、零云成本、不打算多用户 | PWA + SQLite（OPFS / Dexie）+ 本地文件备份，AI 通过用户自带 Key 调 API | 无服务器成本、离线可用、数据全在本地 | 多用户强隔离、跨设备同步、备份、协作与 AI 密钥管理弱；语音等大文件需另解 | 与「云端 Web + 多用户隔离」的既定方向不符，**不推荐替代**；可作为个人离线阅读器的小实验 |

### 10.2 各层可替换项小结

| 层 | 默认选择 | 可选替代 | 替换建议 |
| --- | --- | --- | --- |
| 前端框架 | Next.js 16（App Router） | Nuxt 3（Vue）、React Router 7（Remix）、SvelteKit | 团队技术栈优先；没有充分理由不换 |
| 前端请求 / 状态 | RSC + Server Actions + TanStack Query | tRPC（全栈 TS 内部接口）、SWR + 手写 fetch | tRPC 可减少接口类型重复，但对外 / 移动端仍需要 HTTP API；当前 TanStack Query 足够 |
| 后端框架 | Next.js Route Handlers 模块化单体 | Hono / Fastify（独立 API 服务）、NestJS（更大团队）、FastAPI（Python） | M1–M3 单应用最简单；等出现独立 worker / 多客户端 API 压力再拆 |
| ORM / 数据库访问 | Drizzle ORM + Postgres 原生 SQL | Prisma、Kysely、sqlc（若用 Go） | Prisma 生态更成熟但抽象更重；Drizzle 更贴近 SQL 与连接池，符合当前选型 |
| 数据库 | Supabase Postgres | Neon、自建 Postgres、AWS RDS / 阿里云 RDS | 需要「托管 + 备份 + 可迁移」；不建议为早期引入 MySQL / MongoDB / Firestore；SQLite / Turso 不适合多用户 + RLS + 复杂分析 |
| 认证 | Supabase Auth | Better Auth、Auth.js、Clerk、Keycloak（自托管但重） | 用 Supabase 时 Auth 很省事；若走 B / C 自托管，Better Auth 是轻量替代；Clerk 上手快但有费用 / 数据路径考虑 |
| 对象存储 | Cloudflare R2 | AWS S3、Backblaze B2、Wasabi、腾讯云 COS / 阿里云 OSS | R2 出站免费、S3 API 兼容；若需中国大陆内直连可换国内对象存储（需评估备案与隐私）；MinIO 社区版已停更，不推荐作为新部署基础 |
| AI 接入 | 自定义 LLM 网关 + OpenAI 兼容 SDK / Vercel AI SDK，DeepSeek 为主 | LiteLLM Proxy、OpenRouter、Cloudflare AI Gateway、各厂商原生 SDK | 先保留薄适配层；出现「多 Provider 集中路由 / 预算 / 可观测性」需求时再上 LiteLLM 或 OpenRouter，避免早期多一层代理 |
| 自托管模型 | 暂不使用 | vLLM / Ollama + Qwen、DeepSeek 蒸馏模型，或未来 BYOK | 数据不能出域、规模化降本时再评估；需要 GPU 运维与质量 / 结构化输出验证，不作为 M1 前提 |
| 异步任务 / 工作流 | 外部调度 + Postgres `jobs` | QStash、Inngest、Trigger.dev、Cloudflare Queues、自建 Redis + BullMQ | M4+ 音频 / 长任务变多后再选；优先托管队列减少运维 |
| 监控 / 产品分析 | Sentry + pino | Axiom / Grafana Cloud、PostHog（产品分析）、Metabase / Superset（内部数据看板） | 早期先错误监控与日志；产品分析后置，注意隐私与脱敏 |
| 搜索 / 向量 | Postgres 全文检索 + `pg_trgm`；`pgvector` 后置 | Meilisearch / Typesense（更好的站内搜索体验）、独立向量库（Qdrant 等） | 数据量不大时 Postgres 足够；搜索体验成为瓶颈再换 Meilisearch；向量库不先引入 |

### 10.3 针对「多维度标签分析」的演进建议

1. **M1–M2**：所有标签分配以 `material_tags` 为准，用户 / 管理界面直接 SQL 聚合；加 `(user_id, tag_id, material_type)` 等索引即可。
2. **M3+**：如果标签筛选、交叉统计查询变慢，增加按用户 / 月份 / 标签汇总的物化视图或定时聚合表；面向用户的统计仍由 Next.js 接口返回，不直接暴露 SQL。
3. **内部数据看板**：需要运营或内容团队自由探索时，再引入 Metabase / Superset 连接只读副本；注意个人数据脱敏与权限。
4. **更大量级再考虑数仓**：事件量到千万 / 亿级、需要复杂多维 OLAP 时，再评估 ClickHouse / DuckDB（离线分析）等，不必在 M1 为未来分析提前引入。

### 10.4 最终建议

- **M1–M3 坚持当前方案 A**：Next.js + TypeScript + Supabase Postgres/Auth/RLS + Drizzle + R2 + LLM 网关（DeepSeek 为主）+ `ts-fsrs`。它最大程度压缩单人 / 小团队的工程面，让精力集中在「阅读闭环、统一标签、AI 推荐与复习」这些产品价值上。
- **最值得预留的两个替代口子**：
  1. **部署可搬**：代码不绑定 Vercel / Supabase 专有 API；P0 如果发现中国大陆访问 Vercel / Supabase 不稳定或 Pro 成本不合适，改部署到新加坡 / 香港 VPS（Docker + Caddy + Postgres）即可，保持 Next.js + Postgres + S3 兼容存储 + LLM 网关不变。
  2. **AI Provider 可切换**：从第一天就走网关与环境变量配置；未来接第二家 Provider 或需要统一预算 / 审计时，再接 LiteLLM Proxy / OpenRouter 等，而不是把厂商 SDK 散落在业务模块里。
- **不建议**：早期拆前后端 + 微服务、用 Firebase / MongoDB 替代 Postgres、用 SQLite 做多用户正式库、自写 SM-2、本地全量词典、把标签分析提前做成独立大数据平台、用 LLM 做发音评分。

### 10.5 扩展候选清单（按层速查）

下表是除当前默认与 10.1 已列方案外的更多可选技术；「适合度」针对本项目当前阶段（桌面 Web、多用户隔离、阅读 + FSRS + AI，后续扩展听说写）判断，不是要求全部采用。

| 层 | 更多候选 | 适合度 / 说明 |
| --- | --- | --- |
| 整体 BaaS / 后端平台 | **Nhost**（Postgres + Hasura + Auth + Storage + Functions）、**Convex**（TS 响应式后端 + 自带库）、**Appwrite**、**PocketBase**、**Directus** | Nhost 最接近 Supabase 的替代，但 GraphQL/Hasura 权限模型需重新学习；Convex 开发体验好但绑定自有数据库，SQL 分析与 RLS 弱；Appwrite 用 MariaDB，关系分析不如 Postgres；PocketBase 是 SQLite 单文件，只适合原型 / 单用户；Directus 偏 CMS，不适合作为业务后端 |
| 全栈框架 | **Rails（Hotwire）+ Sidekiq / GoodJob**、**Django + DRF / HTMX + Celery**、**Phoenix LiveView + Oban** | 如果团队熟悉 Ruby / Python / Elixir，它们的认证、后台管理、ORM、后台任务更「电池齐全」；代价是换语言、AI 与前端交互需要额外集成；当前团队未体现这些背景，默认不换 |
| React 替代框架 | **React Router 7（Remix 模式）**、**SvelteKit**、**Astro + islands**、**Vite React SPA + 独立 API** | React Router 7 表单 / 数据加载更传统，适合偏表单型应用；SvelteKit 轻量但生态与 Next 有差距；Astro 适合内容站、不适合交互密集的阅读 / 复习工作台；Vite SPA 最简单，但失去 SSR/RSC 与部分服务端一体化 |
| 样式 / 组件 | **Ant Design**、**Mantine**、**Chakra UI**、**shadcn-vue（Vue 场景）** | 中文后台 / 表格密集页面用 Ant Design 很成熟；shadcn/ui 的优势是代码可控、Tailwind 原生；看团队偏好，不要同时混用多套 |
| 数据访问 / 接口 | **tRPC**、**Kysely**、**Prisma**；**GraphQL（Apollo / urql）** | 全栈 TS 内部接口用 tRPC 可省类型定义，但移动端 / 公共 API 仍要 REST；Kysely 是轻量 SQL builder，几乎无魔法；Prisma 生态大、迁移工具成熟，但抽象更重；GraphQL 对当前客户端数量是过度设计 |
| 独立后端框架 | **Hono**、**Fastify**、**NestJS**；**Go（Chi / Echo）**、**Java（Spring Boot）** | Hono / Fastify 可做成轻量独立 API 服务，便于自托管 VPS；NestJS 适合多人团队与清晰依赖注入；Go / Java 适合团队已有后端能力或强性能要求，但会引入双栈与 FSRS 重复实现，当前不推荐 |
| 托管平台 | **Railway**、**Render**、**Fly.io**、**Google Cloud Run + Cloud SQL**、**AWS（Amplify / Lambda / Aurora + Cognito + Bedrock）**、**Azure（Container Apps + Flexible Server）**、**Cloudflare（Workers + Hyperdrive + R2 + Queues）** | 小团队可看 Railway / Render / Fly（注意区域与中国访问）；需要企业合规 / 托管 AI 可看 AWS（Bedrock）或 GCP；Cloudflare 适合边缘轻服务 / R2 / 队列，但 Workers 的 Node 兼容与 D1 不适合直接承载当前复杂 Postgres + RLS 核心；AWS / Azure 对该阶段偏重 |
| 中国大陆部署 | **阿里云 ECS / SAE + RDS PostgreSQL + OSS + 通义 / 百炼**、**腾讯云 CVM / 云开发 + TencentDB + COS + 混元**、**华为云** | 若大陆用户成为主要受众，需要评估 ICP 备案、跨境数据与网络；优点是访问稳定、对象存储就近；建议保留 Postgres + S3 兼容抽象，后续再迁而非现在锁死 |
| 数据库 / 分析 | **Neon**、**Railway / Fly 托管 Postgres**、**Aurora Serverless v2**、**Google Cloud SQL / AlloyDB**；**ClickHouse / DuckDB**（大量事件后的分析）；**Cube / Metabase / Superset / PostHog / Umami**（看板与产品分析） | 核心仍是 Postgres + RLS；Neon 的 branching 对开发环境友好；Aurora / AlloyDB 属更大规模 / 企业场景；多维度标签分析先用 SQL + 物化视图即可，事件量到很大再考虑 ClickHouse / DuckDB；内部看板后置用 Metabase / Superset；产品分析可用 PostHog / Umami，注意隐私脱敏 |
| 认证 | **Better Auth**、**Auth.js**、**Clerk**、**Ory（Kratos / Hydra）**、**Keycloak**、**Zitadel** | Better Auth 轻量自托管、适配 Postgres；Clerk 上手快但有成本与数据路径；Ory / Keycloak / Zitadel 面向组织级 SSO / 合规，功能重；M1 用 Supabase Auth 最省，迁自托管时优先看 Better Auth |
| 对象存储 | **AWS S3**、**Backblaze B2**、**Wasabi**、**Google Cloud Storage**、**Azure Blob**、**阿里云 OSS / 腾讯云 COS**；自托管 **Garage / SeaweedFS / Ceph** | S3 API 兼容让切换成本低；B2 / Wasabi 便宜但需评估速度与地区；国内云 OSS / COS 大陆访问好；Garage 适合小规模自托管，Ceph 运维重；MinIO 社区版停更，不作为新部署基础 |
| 搜索 / 向量 | **Meilisearch**、**Typesense**、**OpenSearch / Elasticsearch**、**Algolia**（托管）；**pgvector**、**Qdrant / Weaviate / Milvus / Pinecone** | 站内搜索先用 Postgres 全文 + `pg_trgm`；需要更好搜索体验再换 Meilisearch / Typesense；Algolia 贵且数据出境；语义检索先用 pgvector，独立向量库等数据量和性能证明需要再上 |
| 缓存 / 限流 / 实时 | **Upstash Redis**、**Cloudflare KV / Durable Objects**、自建 **Redis / Valkey**；**Supabase Realtime**、**Ably / Pusher**、**PartyKit**；AI 流式输出用 **SSE / fetch streams** | M1 用数据库与内存限流足够；高并发限流 / 缓存再用 Upstash 或自建 Valkey；协作 / 推送再考虑 Ably / Supabase Realtime；AI 回复用 SSE 最简单，实时语音 M6/M7 再用 WebSocket / WebRTC |
| 后台任务 / 工作流 | **BullMQ（Redis）**、**Inngest**、**Trigger.dev**、**Temporal**、**QStash**、**Cloudflare Queues**、**Sidekiq（若 Rails）** | 现有 `jobs` + 外部调度足够 M2；任务变多、需要重试 / 可视化 / 长时间运行时选 Inngest / Trigger.dev / QStash；Temporal 面向非常复杂的长事务工作流，早期过重 |
| 内容抓取 | **Readability + linkedom**（当前）、**Playwright Worker / Browserless / Firecrawl**、**RSS / 官方 API / 浏览器扩展** | 当前优先手动粘贴 + 静态抓取；对 SPA 或少见站点再评估托管抓取服务（Firecrawl/Browserless），注意成本、版权与 ToS |
| AI 模型 Provider | **DeepSeek**、**通义千问 Qwen（DashScope）**、**Kimi（Moonshot）**、**智谱 GLM**、**豆包（火山方舟）**、**SiliconFlow / OpenRouter / Together / Fireworks / DeepInfra / Groq / Cerebras**、**OpenAI / Anthropic / Gemini** | 中文解释与结构化输出为主，按查词准确度、JSON 稳定性、延迟、价格、隐私条款评测选 1 主 + 1 备；OpenRouter / SiliconFlow 可快速切换多家；Groq / Cerebras 适合低延迟；国内 Provider 在大陆网络与备案上更省心；不要只依赖单一厂商 |
| AI 网关 / 可观测 | 自定义 Provider 层 + **Vercel AI SDK / OpenAI SDK**（默认）；**LiteLLM Proxy**、**OpenRouter**、**Cloudflare AI Gateway**；**Langfuse / Helicone / Promptfoo / Braintrust** | 薄适配层最可控；需要统一预算 / 多模型路由 / 重试时加 LiteLLM 或 OpenRouter；需要 prompt 版本对比、成本追踪与离线评测时加 Langfuse / Helicone / Promptfoo；注意不要把用户隐私正文写入可观测平台 |
| 结构化输出 / RAG | **JSON mode / tool calling + Zod**（默认）；**Instructor / BAML**（Python 或提示词复杂时）；**pgvector + 开源 / 云 embedding（BGE / Qwen / OpenAI）** | 固定任务用 JSON schema + Zod 即可，避免正则解析；Instructor / BAML 适合大量结构化抽取管线；RAG 只在需要「语义搜我的文章 / 推荐相似内容」时引入，不做通用聊天 Agent |
| 自托管模型 | **vLLM / SGLang / TGI + DeepSeek / Qwen 等开源权重**；**Ollama**（本地开发 / 个人试用） | 数据不能出域或规模化后成本敏感时评估；需要 GPU、模型运维、稳定性与结构化输出验证；M1 不采用，个人开发者可本地 Ollama 调试 |
| 语音（M4/M6） | ASR：**faster-whisper / whisper.cpp 自托管、Deepgram / AssemblyAI / Groq Whisper**；TTS：**Edge TTS、Azure Speech、OpenAI TTS、ElevenLabs、Kokoro / Fish Speech 自托管**；发音评估：**Azure Speech Pronunciation Assessment、Speechace** | 按 POC 比较中文环境可达性、准确度、延迟、价格与隐私；发音评分用专用服务，不让 LLM 打分；TTS 可兼作文章转听力材料 |
| Agent / 工作流编排 | **Mastra（TS）**、**LangGraph（Python）**、**Temporal / Inngest** | 当前查词 / 标签 / 小知识都是确定性单步任务，用提示模板 + Zod + 状态机足够；以后出现多步骤、可重试、长时运行的 AI 工作流再评估，不要为「看起来智能」引入 Agent 框架 |
| 部署 / 运维 | **Dokploy / Coolify / Dokku**（VPS 自托管 PaaS）、**Hetzner / OVH / DigitalOcean / 轻量云 HK·SG**、**Docker + Caddy + GitHub Actions**；**UptimeRobot / Better Stack** 监控与告警 | 推荐路径：先 Vercel Pro 或 HK/SG VPS；Dokploy / Coolify 降低 VPS 部署门槛；备份、恢复演练与告警必须配套；避免为了省几十美元把多用户备份与隔离省掉 |
| 客户端未来形态 | **PWA、Capacitor、React Native / Expo、Flutter**；离线本地优先可看 **PowerSync / ElectricSQL / WatermelonDB** | 阶段一明确不做移动端；Web 流程稳定后按真实用户反馈选型；移动端只通过 HTTP API 消费服务端能力，不直连数据库 |

**在这些扩展选项里，最值得你进一步调研 / 做 POC 的四项**：① Neon 或自建 Postgres + Better Auth（去 Supabase 依赖）；② 通义千问 / Kimi / GLM 作为 DeepSeek 备用 Provider；③ HK/SG VPS + Dokploy + Caddy（中国访问与成本备选）；④ LiteLLM / Langfuse（多模型路由与 AI 质量 / 成本可观测性）。

---

## 11. 阶段演进

- **M1（多用户基础 + 阅读闭环）**：Next.js 骨架、Supabase Auth / RLS、Supabase Postgres + Drizzle、R2、URL / 手动粘贴入库、LLM 查词、统一标签树与 AI 推荐标签、词条 / 句子 / 小知识、FSRS 复习（可直接评分）、最小统计与时间线、导出、每日备份。`ts-fsrs` 使用 Node 24。
- **M2（阅读 LLM 增强）**：整句详解、双语对照、异步扫描、完形卡、AI 纠错、用量页、复习提醒邮件、`jobs` 与外部调度完善。
- **M3（平台加固）**：公共目录、系统标签树与管理后台、技能 / CEFR / 主题标签、账号删除流程、隐私 / 协议初稿、审计日志、导入导出完善。
- **M4（听）**：音频 / TTS、转写对齐、精听 / 听写 / 理解题；录音 / 音频存 R2 私有前缀；异步任务与专用 worker 按 POC 引入。
- **M5（写）**：写作任务、编辑器、LLM 结构化反馈、修改稿、错题本 / SRS；继续复用 LLM 网关与预算体系。
- **M6（说）**：浏览器录音、R2 预签名上传、ASR、专用发音评估、TTS 示范音；隐私保留期与删除策略落地。
- **阶段二及以后**：Web 流程稳定后再评估移动端形态（PWA / Flutter / React Native / Capacitor，先最小试点）；移动端只通过服务端 API 消费能力；标签分析可按数据量增加物化视图、`pgvector` 与更丰富的统计报表。

---

## 12. 待确认与 P0 前置验证

### 待确认 / 默认项

1. **标签树归属模型（M3 公共目录前需确认）**：本文默认「用户私有树 + 系统公共树」；如希望只有管理员维护一套全局标签树、普通用户不能编辑，需要调整产品权限与原型中用户编辑标签的交互。
2. **托管与预算**：多用户内测前选 Vercel Pro + Supabase Pro（约 $45/月固定）还是 VPS（约 ¥50–200/月 + 运维）；域名与费用。
3. **包管理器与格式化工具**：M1 工程骨架时在 `apps/web` 内确定（README 已说明根目录不做 workspace）。
4. **LLM 模型与每用户预算**：DeepSeek 模型档位、月预算默认值、是否启用备用 Provider；标签推荐等轻任务的成本测算。
5. **P0 实测**：中国大陆桌面浏览器访问 Vercel / Supabase / R2 / LLM 的网络与延迟；`vector` / 搜索需求是否需要 `pgvector` 后再定。
6. **语音能力**：TTS / ASR / 发音评估供应商在 M4 / M6 POC 前不定型。

### P0 验证清单（摘要）

- `ts-fsrs` v6 往返：空卡 → 四档评分 → 持久化完整 Card 字段 → 重载后继续评分；固定时间断言到期时间可重复。
- Supabase 连接与备份：Drizzle 通过 transaction pooler `prepare:false` 正常读写；`set_config` 在连接归还后不泄漏；`pg_dump` / Supabase CLI 导出到 R2 并成功恢复一次。
- **多租户 RLS POC**：建非 owner `NOBYPASSRLS` 角色、两个测试用户；验证 A 无法读写 B 的任意私有表；公共内容只读；无 `app.user_id` fail-closed。
- 网络连通性：自有域名 / Vercel / Supabase / R2 / LLM 延迟可接受；否则先评估 VPS（HK / SG）。
- LLM 查词质量 / 成本；URL 抓取 + Readable + 快照清洗与 5 个站点 fixture 回归。

---

## 13. 相关文档

- [docs/PROJECT_PLAN.md](./PROJECT_PLAN.md)：项目总方案（唯一有效设计基线）
- [README.md](../README.md)：项目入口与当前状态
- [apps/web/README.md](../apps/web/README.md)：Web 应用职责与预期目录
- [apps/web/.env.example](../apps/web/.env.example)：环境变量示例
- [docs/adr/README.md](./adr/README.md)：架构决策记录约定与模板
- [prototypes/README.md](../prototypes/README.md)：静态原型页面与交互说明
