# Vocaevo

**A lifelong English learning platform · Listening / Speaking / Reading / Writing · Organized by time**

[简体中文](README.md) | [English](README.en.md)

> **Status: Pre-alpha / design stage.** This repository is currently a monorepo-layout skeleton: `apps/web` (Phase 1, placeholder), `apps/mobile` (reserved for Phase 2, placeholder), design documents, and open-source scaffolding — no application code yet. Phase 1 (M1–M6) is an **invite-only, desktop-Web-first beta**; mobile is not being developed at this stage. See [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) for the full baseline (currently in Chinese).

## What is Vocaevo?

Vocaevo is an open-source project for lifelong English learning. It turns real content (news articles, audio/video, writing prompts, study materials) into practice and feedback across four skills — **listening, speaking, reading, and writing** — while collecting vocabulary, expressions, and mistakes in one place, scheduling memory with FSRS, and showing long-term growth on a timeline.

**The timeline is month-first** (e.g., January 2025, February 2025, …): the system aggregates each month's activity in the user's timezone. Life phases such as “primary school”, “university”, “postgraduate”, or “study abroad” are **user-maintained labels over date ranges** — not a fixed system enum, and not a driver of content taxonomy or recommendations.

For multiple users, the project uses a shared database with strict isolation: private content, vocabulary, reviews, timelines, and recordings of one user are not visible to another.

## Core design principles

- **One learning model across four skills**: content, segments, tasks, attempts, feedback, lexical items, error items, cards, and reviews are shared; FSRS only schedules memory items, while skill practice is tracked via tasks/attempts/feedback.
- **Time-first timeline**: activity is timestamped and shown by month; user-defined phase labels can overlap, be blank, be renamed, or be removed without affecting any learning data.
- **Multi-tenant isolation by design**: Postgres RLS + a dedicated non-owner role + per-request `app.user_id` + application-level checks, with cross-user tests in CI.
- **Public catalog vs. private content**: admins/editors publish a read-only catalog; user-imported content stays private and cannot be self-published.
- **LLM-first lookup, without blocking learning**: context-aware lookups use an LLM by default, with Zod validation, caching, per-user budgets, and graceful failure. Dedicated speech assessment is not replaced by LLM guesses.
- **AI gives feedback, not ghostwritten answers**: no default full-essay rewriting; AI results are traceable and correctable.
- **Privacy and minors are launch gates**: invite-only adult beta first; no self-registration for minors until guardian-consent, child-account, and safety work is complete.

## Scope and roadmap

**Phase 1 (M1–M6): desktop Web only.** The goal is to make every flow work smoothly on the Web first: accounts/invites → timeline & user-maintained phase labels → content import/catalog → reading/lookup/annotation → vocabulary & FSRS review → stats → export; then listening, writing, and speaking Web workspaces.

| Milestone | Scope (summary) |
| --- | --- |
| P0 | Feasibility: network, LLM lookup quality/cost, scraping + snapshots, ts-fsrs round-trip, Supabase connection/backup, RLS proof-of-concept |
| M1 | Multi-user foundation + reading loop: auth/invites, profile, timeline & phase labels, RLS isolation, per-user quotas, URL/manual import, LLM lookup, lexicon, recognition cards, FSRS review, minimal stats, export, backups |
| M2 | Reading LLM enhancements: sentence explain, bilingual view, async scan, cloze cards, AI corrections, usage page |
| M3 | Experience + platform hardening: public catalog with skill/CEFR/topic tags, minimal admin, account deletion, privacy/terms drafts, imports/exports |
| M4 | Listening: audio/TTS, transcript alignment, player, intensive listening, dictation, comprehension |
| M5 | Writing: tasks, editor, structured AI feedback, revisions, error book/SRS |
| M6 | Speaking: recording, ASR, pronunciation assessment, read-aloud/shadowing/guided Q&A |
| M7+ / Phase 2 | Ongoing: public-launch readiness, minors/guardian work (if opened), billing, advanced timeline reviews, real-time conversation; **mobile (PWA/Flutter/React Native/Capacitor) is deferred and evaluated only after Phase 1 Web flows are stable** |

Milestone windows and acceptance details are in [ROADMAP.md](ROADMAP.md) and [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) (dates are indicative, based on roughly 8–10 hours/week of maintainer effort).

## Planned technology stack

> Planned, not implemented yet. The authoritative baseline is [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md).

| Layer | Planned choice |
| --- | --- |
| Frontend/full-stack | Next.js 16 (App Router), TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Next.js Route Handlers (modular monolith); independent workers later if needed |
| Database/Auth | Supabase Postgres + Auth; Drizzle ORM; enforced Postgres RLS |
| Object storage | Cloudflare R2 (private buckets; separate catalog and user prefixes) |
| Spaced repetition | `ts-fsrs` (FSRS; Node 24) |
| Lookup/LLM | LLM-first (DeepSeek primary, provider switchable) + Zod + cache + per-user budgets |
| Email | Resend (custom Supabase SMTP, reminders) |
| Testing | Vitest, Playwright; tenant-isolation integration tests |
| Hosting | Dev: Vercel Hobby + Supabase Free; before multi-user beta: Vercel Pro + Supabase Pro, or VPS |

The repository uses a monorepo layout but **no root-level workspace or dependency manager** (no pnpm workspaces, no Turbo, no shared `packages/` directory). Each app manages its own dependencies, scripts, and build; `apps/web` has no application code, dependencies, or runnable scripts yet. Node.js 24 is the planned Web runtime; setup, migration, and test instructions will be added inside `apps/web` with the M1 scaffold.

## Repository layout

This is a **monorepo by directory layout only**: future cloud Web and mobile application code lives in the same repository under `apps/`. Phase 1 only ships the desktop Web app in `apps/web`; `apps/mobile` is reserved for Phase 2 (technology TBD). There is no shared `packages/` directory; the two apps do not share source code and the mobile client consumes the server HTTP API only. See the full tree in [README.md](README.md) (Chinese) and the placeholders in [apps/web/README.md](apps/web/README.md) and [apps/mobile/README.md](apps/mobile/README.md).

Key files: [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md), [ROADMAP.md](ROADMAP.md), [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [docs/adr/README.md](docs/adr/README.md), [LICENSE](LICENSE).

## Contributing

Early design feedback, Issues, and documentation improvements are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). **Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md)** — do not open a public issue with vulnerability details.

## Not goals (at least for Phase 1)

- Social features, public profiles, user-to-user sharing/leaderboards, stranger communities;
- A full LMS, teacher console, school administration, or course marketplace;
- Whole-site crawling or redistributing copyrighted textbooks, exam papers, or audiobooks;
- AI ghostwriting / fully automated learning; pronunciation scores are practice feedback, not exam equivalents;
- Self-registration for minors without guardian consent;
- PWA/native mobile apps, phone-specific layout, or offline mode in Phase 1;
- WeChat/Telegram notifications or real-time audio/video calls.

## License

[MIT](LICENSE). Unless stated otherwise, contributions are released under MIT, with DCO sign-off as described in [CONTRIBUTING.md](CONTRIBUTING.md).

> Vocaevo is a working name (initial same-name product/domain checks done; formal trademark clearance is planned before public launch). Timeline windows in the plan are indicative and not delivery commitments.
