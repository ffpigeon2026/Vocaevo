# 架构决策记录（ADR）

本目录用于记录 Vocaevo 的重要架构/产品技术决策，方便贡献者理解决策背后的取舍与被否方案。

## 现有决策基线

当前基线 ADR（ADR-001 至 ADR-029）汇总在 [docs/PROJECT_PLAN.md](../PROJECT_PLAN.md) 的 **§10 架构决策记录（ADR 摘要）** 中，包括：

- 模块化单体（Next.js + TypeScript）
- Supabase（Postgres + Auth）+ 多用户阶段升级到 Pro/VPS
- Cloudflare R2 + StorageAdapter，不用 MinIO 社区版
- FSRS（`ts-fsrs`）
- 查词 LLM-first（缓存、Zod、预算、降级）
- 快照清洗 + `iframe sandbox`、UTF-16 offset + `quote` 重锚定
- 外部调度/备份（不依赖 Vercel Hobby 15 分钟 Cron）
- 多租户 RLS + 专用非 owner 角色 + 请求级 `app.user_id`（取代仅应用层过滤）
- 公共目录 vs 用户私有内容
- 时间为主轴、阶段标签由用户自主维护（`life_phases`）
- 分阶段开放（成人邀请制内测 → 之后评估公开/未成年人/计费）
- 阶段一只开发桌面 Web；移动端延后到阶段二（ADR-027）
- 仓库按代码结构做 monorepo：仅 `apps/web` + `apps/mobile` 两个应用；不使用 pnpm workspace、不设 `packages/` 目录、各应用独立管理依赖（ADR-029 取代 ADR-028）

## 什么时候写 ADR

- 改动会影响数据模型、安全/隔离、多租户、外部依赖、部署/成本模型、用户隐私、AI 行为原则或产品边界时；
- 在多个可行方案之间有长期取舍（例如更换数据库、增加原生客户端、公开 UGC、计费方式等）；
- 新决策会取代某条既有 ADR 时，请新增 ADR，并在新 ADR 中注明 `Supersedes: ADR-XXX`，不要把旧记录改写成另一件事（可在旧文件顶部标注被取代）。

小的实现细节、普通的 bug fix、中文本地化文案调整不需要 ADR；写在 PR/Issue 中即可。

## 文件命名与编号

- 文件名：`NNNN-short-kebab-case-title.md`，例如 `0030-mobile-pilot.md`。
- 编号从 `0030` 开始递增（现有基线到 ADR-029）；模板为 [0000-template.md](0000-template.md)。
- 文件放本目录下；语言以中文为主，可在末尾附简短英文摘要。

## ADR 状态

- `Proposed`（提议中，等待评审）
- `Accepted`（已接受）
- `Superseded by ADR-XXX`（被取代）
- `Rejected` / `Withdrawn`（未采纳）

## 如何提交

1. 先开 Issue 或 Discussion 简短说明问题与备选方案（重大变更需要讨论）。
2. 复制模板为新的 ADR 文件，填写 Context / Decision / Consequences / Alternatives。
3. 在 PR 中链接该 ADR，并同步更新 `docs/PROJECT_PLAN.md` 中对应的决策摘要（如适用）。
4. 评审通过后由维护者标记状态；合并后保留历史，不删除已采纳的旧 ADR。
