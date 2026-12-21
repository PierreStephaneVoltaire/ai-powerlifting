# Context — Powerlifting Meet-Prep Portal (NoLift)

The ubiquitous-language glossary for the powerlifting meet-prep domain. This is a
glossary only: it defines what the domain terms *mean*, not how they are stored,
typed, or computed. Implementation details live in `docs/ARCHITECTURE.md` and the
code.

The portal is a competition-geared meet-prep notebook: an athlete is always
preparing for a meet, and the meet provides the standards and timeline that
anchor everything else.

## People & Roles

**Person** — The human behind a verified login. A Person may select one or more
Athlete, Coach and Handler roles. A Coach-only or Handler-only Person can finish
profile onboarding without creating personal training data. Active role is the
purpose of the current view; selected Athlete is the owner of the records being
viewed. Neither selection grants permission.

**Athlete** — The role that owns a Program, Sessions, Attempts and other personal
training records. Personal training requires Athlete basics. Only the Athlete
administers grants on their records.

**Coach** — A Person offering ongoing training collaboration. A Coach works on
an Athlete's records under a Coach grant and uses a roster to select Athletes.

**Handler** — A Person supporting an Athlete around competition day. A Handler
works under a Handler grant and uses a competition-day roster.

**Grant** — Permission issued by an Athlete to a distinct Person. Coach grants
default to broad training reads and writes. Handler grants default to
competition-day writes and read-only training context. The Athlete may explicitly
choose additional domains. Both require tied Competition Entries and expire
seven days after the latest stored tied competition date. An Athlete has at most
one active Coach and one active Handler. A separate peer grant confers only
specified reads; a favorite is private and confers no access.

**Public profile** — A profile the Athlete has made public. It acts as a read grant
to everyone for each domain the Athlete publishes. Sessions and Analysis on a public
profile are shown read-only on the profile itself. Viewing them does not select the
Athlete. Public Sessions cover the current block only.

**Profile tag** — A label an Athlete submits for their profile. The operator
approves tags directly in DynamoDB, and only approved tags are shown.

**Private log note** — A dated Block note the Athlete marks private. Only the
Athlete sees it; Coaches, Handlers, viewers and public profiles do not. The
Athlete's own AI coach, exports and analysis still use it. A delegate editing
Block notes cannot see, mark or remove private entries. Programs, Sessions and
Attempts remain Athlete-owned even when a delegate edits them.

## Competition

**Competition Event** — A powerlifting meet sanctioned by a Federation, at which
an Athlete attempts the squat, bench, and deadlift for a total. An Event exists
in the competition directory independently of any Athlete's participation.
Informal synonym: **meet**, used especially for the day-of event.

**Competition Entry** — An Athlete's participation in a Competition Event: their
targets and projections when upcoming, their results and post-meet report when
completed. An Athlete has many Competition Entries across their history, but a
Program is anchored to one target Entry at a time. A Competition Entry has its
own store and lifecycle independent of the Program.

> Capability test: a domain concept gets its own function (and thus its own
> uniform portal + agent path) when it has its own store, its own identity, and
> its own lifecycle independent of the Program aggregate. Competition Entries,
> Sessions, Goals, and the Weight Log pass this test; sub-collections
> that live inside the Program document do not.

**Federation** — An organization that sanctions Competition Events and publishes
the Qualification Standards (required totals per sex, equipment, weight class,
and season) that an Athlete must hit to compete at a higher-level meet.

**Qualification Standard** — A Federation-published required total (per sex,
equipment, weight class, and season) that an Athlete must achieve to qualify to
enter a given Competition Event.

**Lift Results** — The squat, bench, deadlift, and total (in kilograms) achieved
at a Competition Entry, or set as a target for one. The canonical four-number
outcome of the three lifts.

**Attempt** — A single competition lift try: the 1st (opener), 2nd, or 3rd
attempt at one discipline (squat, bench, or deadlift) in a Competition Entry.

**Attempt Selection** — The choice of the three attempt weights for a discipline
at an upcoming Competition Entry, derived from projected maxes and configurable
opener / second / third percentages. Also the name of a retrospective miss
category (when a missed attempt is attributed to a poor weight choice).

**Post-Meet Report** — The retrospective debrief after a Competition Entry: each
attempt's outcome and miss reasons, sleep, travel, warm-up timing, fueling,
caffeine, equipment issues, and an attempt-selection grade (1–5).

## Training

**Program** — The Athlete's training plan, anchored to the target Competition
Event being prepared for. A Program is structured into Blocks, Phases, and
Sessions, and carries the Athlete's competition history, diet notes, supplements,
and lift profiles.

**Block** — A coarse training period within a Program. The active period is the
"current" block; completed periods become named past blocks. Training weeks are
counted within a block, not on the calendar.

**Phase** — A named sub-division of a Block, spanning a block-local week range
with a single training intent (e.g. hypertrophy, strength, peaking). A Block
contains one or more Phases.

**Supplement Phase** — A supplement protocol for a week range within one Block.
Each item names an active ingredient or compound and its total daily amount
across all products used in that phase. Notes explain the compound's purpose and
flag whether the recorded dose is within an established effective range, or
whether effectiveness is uncertain. They contain no reporting disclaimers,
product-source arithmetic or filler. Combination products are broken
down into their verified compounds; unknown quantities are never invented.
Past-block protocols are read-only and are not carried into the current Block
unless the Athlete explicitly requests it.

**Session** — A single training day within a Program. A Session belongs to a
Block and a Phase, and carries the planned exercises (the intent) and the logged
exercises (what actually happened), plus wellness, RPE, notes, and video
attachments.

**Planned Exercise** — An exercise as intended before a Session: its sets, reps,
load, and RPE target.

**Exercise** — An exercise as logged after a Session: per-set execution state
(completed, failed, skipped, pending), failure reasons, and executed RPE.

**Template** — A reusable Program blueprint. Applying a Template creates a
Program (and records the Template's lineage on it); a Template can also be
generated from a Block.

**Lift Profile** — The per-discipline (squat / bench / deadlift) technique
description and tuning parameters: style, sticking points, primary muscle,
volume tolerance, the e1RM multiplier, the AI-tuned stimulus coefficient, and
INOL thresholds. Used both deterministically (stimulus modifies INOL) and as
context for AI analysis.

## Performance

**Max** — The heaviest load achieved for a lift, scoped to a date range (a
window, a block, or all-time). Because a Max is range-scoped, two Maxes for the
same lift are not comparable unless their ranges match. A Max is resolved from
competition results, logged session tops, or a manual value the Athlete sets.

**Estimated 1RM** — An estimate of a one-rep max derived from a set's load,
reps, and RPE. Distinct from a Max: an Estimated 1RM is a *projection* from
sub-maximal performance, not an achieved load. Backed by a single shared
function, so every interface computes it identically.

**Max History** — The dated record of Maxes over time, with bodyweight and
context, used to track progression.

> Invariant: for the same method and the same date range, every interface must
> produce the same Max or Estimated 1RM. Any divergence between interfaces is a
> bug, fixed by routing both through one shared function.

## Analysis

**Analysis** — The analytics surface over training data. Analysis has
deterministic sections computed from sessions and program data, and AI-generated
reports produced on demand.

**Analysis Section** — A deterministic, computed slice of Analysis. The five
sections are: overview, fatigue readiness, peaking, workload, and alerts.

**Correlation** — An AI report that tests whether accessory-exercise volume
trends correlate with improvements in the competition lifts.

**Program Evaluation** — An AI report that assesses the current training block
against the Athlete's context and the deterministic analytics, producing a
conservative program assessment.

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
