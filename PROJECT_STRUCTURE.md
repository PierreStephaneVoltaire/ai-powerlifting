# Project Structure

Annotated map of `utils/powerlifting-app/`. The authoritative, line-by-line
implementation reference lives in [`docs/REFERENCE.md`](docs/REFERENCE.md) —
this file is the orientation guide.

```
powerlifting-app/
├── src/package.json         Workspace root (workspaces: dependencies/types, backend, frontend), plus package-lock.json, tsconfig.json, pytest.ini
├── src/backend/             Express API — thin transport layer over the typed services
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── server.ts        Express app assembly, middleware order, route mounting
│       ├── routes/          One file per REST domain (programs, sessions, analytics, videos, …)
│       ├── controllers/     Route handlers + DynamoDB access (one per domain)
│       ├── db/
│       │   ├── dynamo.ts    Document client + table/bucket name resolution
│       │   ├── transforms.ts DynamoDB item ⇄ typed object conversions
│       │   └── schema_*.json  Canonical JSON shapes (program, glossary, markers)
│       ├── middleware/
│       │   ├── auth.ts       mapped_pk resolution + read/write gating
│       │   ├── validate.ts   request body validation
│       │   └── errorHandler.ts centralized AppError handling
│       ├── services/        Cross-route business logic
│       │   ├── blockAnalytics.ts      Past-Blocks + Compare analytics orchestration
│       │   ├── blockAnalysisExport.ts  Per-block xlsx/markdown exports
│       │   ├── analysisCache.ts       Section/window caching + regeneration
│       │   ├── sessionStore.ts        Session table read/merge into Program
│       │   ├── userSettings.ts        if-user profile/settings reads
│       │   └── masterCopy.ts          Operator→test data copy helper
│       └── utils/
│           ├── agent.ts      invokeToolDirect → Coach jobs (AI operations)
│           ├── operations.ts  callOperation → typed operation on the owning pl-<domain> service
│           ├── operationCache.ts  In-process LRU cache + write invalidation (math/read TTLs; writes bypass + invalidate)
│           ├── logger.ts     pino logger
│           ├── countries.ts  ISO country resolution (competitions)
│           └── videoSort.ts  Video ordering helpers
├── src/frontend/               React 19 + Vite PWA (Mantine 9, Tailwind, Zustand)
│   ├── index.html
│   ├── package.json
│   └── src/
│       ├── main.tsx          App entry
│       ├── App.tsx           Routes (single source for the route table)
│       ├── api/              Axios clients (client, analytics, profiles, settings)
│       ├── auth/AuthProvider.tsx  Discord OAuth context
│       ├── pages/            ~30 route components (Dashboard, AnalysisPage, CalendarPage, …)
│       ├── components/       Feature-grouped UI
│       │   ├── layout/       AppShell, TopBar, Sidebar, SettingsDrawer
│       │   ├── analysis/     WeeklyData, AiAnalysis, BlockAnalytics, PeakingTimeline, …
│       │   ├── sessions/     SessionDrawer, RestTimer*, VideoGrid, AutoRegulationModal, …
│       │   ├── templates/    Template editor, ApplyModal, EvaluationPanel, SessionGrid, …
│       │   ├── import/       Import wizard steps (Upload → Classify → Glossary → Preview → Apply)
│       │   ├── tools/        PlateCalculator, DotsCalculator, AttemptSelector, …
│       │   ├── charts/       Recharts wrappers (Volume, Intensity, Weight, StrengthProgress, …)
│       │   ├── glossary/     ExerciseMuscleMap
│       │   ├── videos/       VideoCard, VideoPlayerModal
│       │   ├── setup/        SetupOnboarding
│       │   └── shared/       Num, LoadTypeBadge, ReadOnlyBanner
│       ├── store/            Zustand stores (program, settings, federation, competitions, ui, restTimer)
│       ├── utils/            Pure helpers (rpe, volume, units, plates, dots, ipfGl, dates, muscles, …)
│       └── constants/
│           ├── formulaDescriptions.ts  Human-facing formula prose (mirrors the math)
│           └── plates.ts                Plate inventory constants
├── src/dependencies/types/         Shared TypeScript types (@powerlifting/types)
│   ├── package.json
│   ├── tsconfig.json
│   └── index.ts             Program, Session, Exercise, Competition, Glossary, …
├── src/mobile/                Expo SDK 58 + expo-router Android app (training.nolift.mobile)
│   ├── package.json         Expo Router entry; deps pinned to SDK 58
│   ├── tsconfig.json        strict; @/* → ./src/*, @/assets/* → ./assets/*
│   ├── eslint.config.js     expo lint + no-restricted-imports domain guardrails
│   ├── app.json, plugins.cjs  config + CI signing plugin (no-op without signing env)
│   └── src/
│       ├── app/             expo-router routes only — the composition root
│       │   ├── (app)/       gated tabs: (dashboard), (log), (analysis), (sessions), (more)
│       │   └── (public)/    landing, login, about, profiles
│       ├── domains/         one folder per domain, owning its whole vertical slice
│       │   ├── about/       about-content.ts, about-view.tsx
│       │   ├── auth/        session.tsx (SessionProvider/useSession), login-view.tsx, index.ts barrel
│       │   ├── biometrics/  biometrics-view.tsx
│       │   ├── landing/     landing-view.tsx
│       │   ├── more/        more-view.tsx
│       │   ├── profiles/    profile-card, profile-filter-sheet, profile-search-view,
│       │   │                public-profile-view, search-state.ts, profiles.ts (API client)
│       │   ├── sessions/    session-detail-view.tsx
│       │   └── templates/   template-detail-view.tsx, template-edit-view.tsx
│       ├── components/      cross-domain app-shell UI (access-gate family)
│       ├── api/             transport only: env.ts, http.ts, media.ts
│       ├── lib/             route-params.ts
│       ├── i18n/            strings.ts
│       └── theme/           colors.ts
├── src/services/
│   ├── <domain>/             One package per Python domain: operation handlers, domain helpers, tests/
│   ├── runtime/              Shared Python runtime, stores, scoping, prompts, permissions.json, tests/
│   ├── analytics/ rankings/ analytics-ai/ analytics-export/   Native services
│   ├── coach/ coach_discord/ Coach services
│   ├── operations/           Typed HTTP/MCP operation manifests
├── src/lambda/
│   ├── master-sync/          Master data sync AWS Lambda
│   └── video-thumbnail/      S3-triggered thumbnail AWS Lambda
├── src/skills/              Repo-local powerlifting agent skills
│   ├── powerlifting-math/
│   └── powerlifting-stats/
├── deploy/
│   ├── argocd/              Argo CD stacks: app, coach, monitoring, network, nodes, platform
│   ├── docker/              Container build context
│   └── terraform/           Main stack, applied by CI (see AGENTS.md)
│       ├── main.tf          Module wiring: ECR, media buckets, CloudFront, DynamoDB, dataset, Lambdas, tunnel
│       ├── modules/         ecr, session_videos, cloudfront, powerlifting_dynamodb,
│       │                    powerlifting_dataset, powerlifting_master_sync, video_thumbnail_lambda, tunnel
│       ├── backend.tf       S3 state backend
│       ├── providers.tf, versions.tf, variables.tf, outputs.tf
│       ├── k8s/             Kubernetes stacks: core, perms (local), network, app (in-cluster runner)
│       └── coach/           Coach and Discord bot workloads (local)
├── utils/
│   ├── imgs/                Screenshot baselines (web, mobile)
│   └── scripts/             Auth-session, screenshot, live-test, CI matrix and k3s helper scripts
├── docs/
│   ├── ARCHITECTURE.md      Software/technical architecture deep-dive
│   ├── FORMULAS.md          Math-heavy formula breakdown and rationale
│   └── REFERENCE.md         Verbatim copy of the original implementation README
├── README.md               Human-facing readme (this project's front door)
├── PROJECT_STRUCTURE.md     This file
└── AGENTS.md                Stack + contribution guidelines for agents/humans
```

## Sources of truth

When behavior and prose disagree, the code wins. The highest-signal files:

- **Frontend behavior:** `src/frontend/src/App.tsx` (routes),
  `src/frontend/src/pages/AnalysisPage.tsx`,
  `src/frontend/src/components/analysis/WeeklyData.tsx`,
  `src/frontend/src/components/analysis/AiAnalysis.tsx`,
  `src/frontend/src/components/layout/SettingsDrawer.tsx`
- **Formula prose:** `src/frontend/src/constants/formulaDescriptions.ts`
- **Backend routes:** `src/backend/src/routes/analytics.ts`, `src/backend/src/routes/setup.ts`,
  `src/backend/src/routes/settings.ts`, `src/backend/src/routes/profiles.ts`
- **Backend services:** `src/backend/src/services/blockAnalytics.ts`,
  `src/backend/src/services/analysisCache.ts`, `src/backend/src/services/userSettings.ts`
- **Types:** `src/dependencies/types/index.ts`
- **AI plumbing:** `src/backend/src/utils/agent.ts` (invokeToolDirect → Coach jobs)
- **Service plumbing:** `src/backend/src/utils/operations.ts` (callOperation HTTP call to the owning domain service) + `src/backend/src/utils/operationCache.ts` (in-process LRU cache + write invalidation)
- **Service runtime:** `src/services/<domain>/` handlers and shared `src/services/runtime/`, packaged by `deploy/docker/powerlifting-services.pkr.hcl`.
- **AWS Lambda substrate:** `powerlifting-app/deploy/terraform/` retains only the master-sync and video-thumbnail Lambdas.
- **Infra:** `deploy/terraform/` (root, local k3s) and `powerlifting-app/deploy/terraform/` (AWS-only)
