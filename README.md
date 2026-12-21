# Vocaevo

**终身英语学习平台 · 听 / 说 / 读 / 写 · 以时间为轴**

[简体中文](README.md) | [English](README.en.md)

> **项目状态：Pre-alpha / 开发启动。** 仓库按目录组织为 monorepo：`apps/web`（阶段一）已落地 **M1 本地纵向切片**（Next.js 16 + 本地 Postgres/Drizzle/RLS + 本地认证 + 本地 Silo 对象存储（S3 兼容，可切换 R2）+ LLM 网关本地回退），可本地运行阅读、统一标签、笔记本、AI 小知识、原页快照与 FSRS 复习；已区分演示环境（`APP_ENV=demo`，带演示数据）与生产环境（`APP_ENV=production`，空系统启动、首次访问时创建管理员）。`apps/mobile`（阶段二预留）仍为占位。Supabase Auth、云托管与云部署等云端组件尚未接入。本地启动与环境区分见 [apps/web/README.md](apps/web/README.md)。计划详情、架构与决策基线见 [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)。

---

## 这是什么

Vocaevo 是一个面向终身英语学习的开源项目：把真实内容（新闻文章、音频/视频、写作题目、学习材料）变成覆盖**听、说、读、写**四个维度的练习与反馈，统一沉淀词汇、表达与错题，并用 FSRS 调度复习、用时间线记录长期成长。

**时间线的月份是主轴**（如 2025年1月、2025年2月……），系统按用户时区自动汇总每个月的学习活动；“小学、中学、大学、研究生、留学、职场”等人生阶段由用户**自主维护**为时间段标签，不是系统固定枚举，也不主导内容分类或推荐。

多用户使用时，默认**共享数据库 + 强隔离**：每个用户的私有内容、词汇、复习、时间线、录音互相不可见。

## 核心设计

- **四维一体**：读、听、写、说共享同一套内容、词汇库、错题本与统计；FSRS 只管理需要记住的条目，技能练习用任务/尝试/反馈/复练管理。
- **时间为主轴**：学习记录按真实时间戳进入月度时间线；阶段标签由用户在任意月份区间自由标注，可重叠、留空、修改、删除。
- **统一学习模型**：`Content → Segment → Task → Attempt → Feedback → LexicalItem / ErrorItem → Card → Review`，阶段标签、技能、错题与统计都挂在这条链上。
- **多用户隔离**：Postgres RLS + 专用非 owner 角色 + 请求级 `app.user_id` + 应用层校验；跨用户隔离测试进入 CI。
- **公共目录 vs 用户私有内容**：管理员/编辑发布公共内容，所有登录用户只读；用户导入的内容默认私有，不能自行发布。
- **LLM-first 查词，但不阻塞学习**：查词默认由大模型给出语境义、搭配、例句并缓存；超时/限流/预算用尽时降级提示，阅读与复习照常。LLM 不替代发音评估等专用能力。
- **AI 是反馈不是代写**：写作默认给结构化反馈而非整篇范文；口语评分仅作练习参考；AI 结果可追溯、可纠正。
- **隐私与未成年人是上线门槛**：默认邀请制成人内测；未成年人注册、家长子档案与内容安全方案完成前不开放；语音等敏感数据私有存储、可删除。

## 当前范围与里程碑

**阶段一（M1–M6）：只交付桌面 Web。** 目标是把所有流程在 Web 端走通走顺：

- **P0 预研**：网络连通性、LLM 查词质量/成本、抓取+快照、ts-fsrs 往返、Supabase 连接/备份、多租户 RLS POC。
- **M1 多用户基础 + 阅读闭环**：邮箱登录/邀请制、档案、时间线与阶段标签、RLS 隔离、每用户额度、URL/手动粘贴入库、LLM 查词、生词本/认词卡、FSRS 复习、最小统计、导出、每日备份。
- **M2 阅读 LLM 增强**：整句详解、双语对照、异步扫描、完形卡、AI 纠错、用量页。
- **M3 体验 + 平台加固**：公共目录与管理员发布、技能/CEFR/主题标签、管理后台、账号删除、隐私/协议初稿、导入导出等。
- **M4 听**：音频/TTS、转写对齐、播放器、精听、听写、理解题。
- **M5 写**：写作任务、编辑器、AI 结构化反馈、修改稿、错题本/SRS。
- **M6 说**：录音、ASR、发音评估、朗读/影子跟读/引导问答。

**阶段二（Web 流程走通走顺并验证后）**：再评估移动端（PWA / Flutter / React Native / Capacitor 等，先做最小试点）。阶段一不做 PWA/原生 App/手机专项适配。

更完整的里程碑、时间窗口与验收标准见 [ROADMAP.md](ROADMAP.md)，技术决策见 [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)。

## 计划中的技术栈

> 以下是目标技术栈；当前本地 M1 切片已落地其中一部分（Next.js 16、TypeScript、Tailwind、Postgres + Drizzle + RLS、本地认证、LLM 网关回退、`ts-fsrs`、Vitest），Supabase Auth、R2、云部署与 Resend 等尚未接入。以 [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) 为准。
> 更完整的技术选择理由、架构、数据模型、AI 对接与部署说明见 [docs/TECH_STACK.md](docs/TECH_STACK.md)。

| 层 | 计划选型 |
| --- | --- |
| 前端/全栈 | Next.js 16（App Router）、TypeScript、Tailwind CSS、shadcn/ui |
| 后端 | Next.js Route Handlers（模块化单体），未来按需加独立 worker |
| 数据库/认证 | Supabase Postgres + Auth；Drizzle ORM；Postgres RLS 强制隔离 |
| 对象存储 | Cloudflare R2（私有桶；公共目录与用户媒体前缀分离） |
| 间隔重复 | `ts-fsrs`（FSRS，Node 24） |
| 查词/LLM | LLM-first（DeepSeek 为主、Provider 可切换）+ Zod + 缓存 + 按用户预算 |
| 邮件 | Resend（Supabase 自定义 SMTP、提醒） |
| 测试 | Vitest、Playwright；租户隔离集成测试 |
| 托管 | 开发：Vercel Hobby + Supabase Free；多用户内测前转 Vercel Pro + Supabase Pro 或 VPS |

阶段一运行环境：Node.js 24。`apps/web` 已包含 Next.js 应用代码、本地 Docker Postgres 配置、Drizzle 迁移、种子数据与 Vitest 测试；本地启动、迁移、测试与当前实现边界见 [apps/web/README.md](apps/web/README.md)。各应用独立管理依赖与构建，仓库根目录不做统一的 workspace/依赖管理。

## 仓库结构（Monorepo）

本仓库采用**代码结构上的 monorepo**：`apps/web`（阶段一唯一交付的桌面 Web 应用）与 `apps/mobile`（阶段二预留的移动端，技术未定）两个应用放在同一个仓库里。**根目录不使用 pnpm/Turborepo 等统一的依赖或构建管理工具，也不设共享 `packages/` 目录**；每个应用在自身目录内独立管理依赖、脚本、构建与发布。阶段一只有 `apps/web` 落地代码，`apps/mobile` 仅保留说明文件。各目录说明见 [apps/web/README.md](apps/web/README.md)、[apps/mobile/README.md](apps/mobile/README.md)。

```text
.
├─ apps/
│  ├─ web/                       # 阶段一唯一交付的云端 Web 应用（桌面浏览器优先）
│  │  ├─ README.md               # 本地启动、M1 现状、迁移与测试说明
│  │  ├─ src/                     # Next.js 应用代码（本地 M1 切片）
│  │  ├─ drizzle/                 # Drizzle SQL 迁移与 RLS 策略
│  │  ├─ docker-compose.yml       # 本地 Postgres 17
│  │  ├─ .nvmrc                  # Node 24（仅 Web 应用）
│  │  └─ .env.example            # Web 环境变量示例
│  └─ mobile/                    # 阶段二预留；技术未定（PWA/Flutter/RN/Capacitor），阶段一不开发
│     └─ README.md
├─ README.md                     # 中文入口
├─ README.en.md                  # English entry
├─ LICENSE                       # MIT
├─ ROADMAP.md                    # 里程碑与当前范围
├─ CHANGELOG.md                  # 变更记录
├─ CONTRIBUTING.md               # 贡献指南
├─ CODE_OF_CONDUCT.md            # 行为准则
├─ SECURITY.md                   # 安全报告
├─ .editorconfig / .gitattributes / .gitignore
├─ .github/                      # Issue / PR 模板
├─ docs/
│  ├─ PROJECT_PLAN.md            # 唯一有效的项目总方案（设计基线）
│  └─ adr/                       # 架构决策记录模板与约定
└─ apps/web 内包含应用源码、迁移、测试；CI 与部署配置待补
```

`archive/`（历史设计草稿）与 `.workbuddy/`（本地协作文档）已在 `.gitignore` 中排除，不纳入本仓库。

## 参与贡献

项目处于早期设计阶段，欢迎：

- 对产品定位、四维学习模型、多用户隔离、隐私/未成年人方案提出 Issues / Discussions 建议；
- 修正文档、翻译、ADR 与路线图；
- 等 M1 工程骨架合入后参与代码贡献——请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

提交前请遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。**发现安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开提交 Issue。**

## 非目标（至少在阶段一）

- 社交、公开个人主页、用户间分享/排行榜、陌生人社区；
- 完整 LMS/教师端/学校教务/课程交易市场；
- 全站爬虫或再分发受版权保护的教材、考题、有声书；
- AI 自动代写/全自动替你学；口语评分不等于考试分数；
- 未获监护同意的未成年人自助注册；
- 阶段一做 PWA/原生 App/手机专项适配与离线模式；
- 微信/Telegram 通知、实时音视频通话。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) | 项目总方案（唯一有效设计基线）：定位、功能模块、架构、数据模型、安全/合规、路线、ADR |
| [docs/TECH_STACK.md](docs/TECH_STACK.md) | 技术选型说明：前端、后端、AI 对接、数据库 / 对象存储、部署与测试，以及分场景备选方案 |
| [apps/web/README.md](apps/web/README.md) | Web 应用本地启动、已实现的 M1 切片、数据库迁移与测试说明 |
| [ROADMAP.md](ROADMAP.md) | 里程碑、阶段范围与验收摘要 |
| [CHANGELOG.md](CHANGELOG.md) | 重要变更记录 |
| [docs/adr/README.md](docs/adr/README.md) | ADR 约定与模板入口 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 如何贡献、规范与 DCO |
| [SECURITY.md](SECURITY.md) | 安全报告与范围 |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | 社区行为准则 |
| [README.en.md](README.en.md) | English README |

## 许可证

本项目采用 [MIT License](LICENSE) 开源。除非另有说明，贡献即表示你同意以 MIT 许可证发布你的贡献，并按 `CONTRIBUTING.md` 使用 DCO sign-off。

> Vocaevo 为当前项目工作名（已做初步同名产品/域名检查；正式对外发布前会完成正式商标核验）。项目计划中的时间窗口按约 8–10 小时/周的维护投入估算，均为指示性，不构成交付承诺。
