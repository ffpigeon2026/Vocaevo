# Changelog

本文件记录 Vocaevo 的重要变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本语义参考 [Semantic Versioning](https://semver.org/lang/zh-CN/)。  
项目当前处于 **Pre-alpha / 设计阶段**，尚无应用代码或可发布版本。

## [Unreleased]

### Added

- 开源仓库骨架：
  - 中英文入口 `README.md` / `README.en.md`
  - `LICENSE`（MIT）、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`SECURITY.md`
  - `ROADMAP.md`、`CHANGELOG.md`
  - 根级通用配置：`.editorconfig`、`.gitattributes`、`.gitignore`
  - `.github/` Issue 表单、PR 模板
  - `docs/adr/README.md`、`docs/adr/0000-template.md`
- **Monorepo 结构（纯目录约定）**：
  - 仅保留 `apps/web/README.md`（阶段一唯一交付桌面 Web 应用，占位，M1 起加入代码）与 `apps/mobile/README.md`（阶段二预留，技术未定，阶段一不开发）
  - 应用级配置归位：`apps/web/.nvmrc`（Node 24）、`apps/web/.env.example`（Web 环境变量占位，仅示例）
  - **不设 `packages/` 目录；不使用 pnpm workspace / 根 `package.json`**；各应用在自身目录独立管理依赖、脚本与构建
- 项目设计基线 `docs/PROJECT_PLAN.md`（v1.6，2026-12-17；Web-only + 目录式 monorepo）：
  - 明确**阶段一只开发桌面 Web、移动端暂不开发**；先保证所有流程在 Web 端走通走顺
  - 仓库按目录式 monorepo 组织：只有 `apps/web` 与 `apps/mobile` 两个应用；阶段一只落地 `apps/web`；无共享 `packages/`、无根级 workspace 工具
  - 多用户 + 强隔离（Postgres RLS、专用角色、请求级 `app.user_id`）
  - 时间为主轴、人生阶段由用户自主维护（`life_phases`）
  - 四维（听/说/读/写）统一学习模型与分阶段里程碑（P0–M6、M7+/阶段二）
  - 查词 LLM-first、FSRS 记忆边界、AI 反馈不代写、隐私/未成年人合规与成本约束

### Notes

- **尚无应用代码**：仓库已有 `apps/web` / `apps/mobile` 占位说明，但暂不包含可运行的应用源码、依赖、数据库迁移或测试；也没有根级依赖管理配置或共享包目录。M1 工程骨架合入后会在此记录并补充本地启动说明。
- 历史设计草稿与本地协作文档不纳入本仓库（已在 `.gitignore` 中排除）。
