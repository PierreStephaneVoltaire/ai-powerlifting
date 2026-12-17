# ADR 0020 — Public landing page redesign and self-service sign-up

**Status** Accepted · **Date** 2026-12-01

## Context

The unauthenticated entry surface of NoLift (`/` and `/login`) had three problems:

1. **Generic marketing copy and sparse layout**: `LandingPage` vertically centered a narrow block inside `Center mih="calc(100dvh - 140px)"` with generic SaaS phrasing (`"NOLIFT TRAINING"`, `"Train with a plan. Peak with proof."`, `"Sessions, readiness, and meet targets in one focused place."`), omitted the `NoLift` wordmark from `PublicLayout`, and gave visitors no concrete sense of what the portal computes. By contrast, `AboutPage` (`/about`) already established a direct, factual tone grounded in `CONTEXT.md`.
2. **No first-class Sign Up action**: `PublicLayout`, `LandingPage`, and `LoginPage` exposed only `Sign in`. `LoginPage` also displayed stale pre-ADR-0006 copy (`"Without signing in, you'll see shared demo data."`).
3. **Broken direct return path from Authentik enrollment**: Authentik already defines the self-service enrollment flow `nolift-enrollment` (`deploy/terraform/k8s/core/enrollment.tf`: Username, Name, Email, Password, Password repeat → `UserWriteStage` → `UserLoginStage`) and Discord OAuth enrollment (`default-source-enrollment`). However, Authentik's `FlowExecutorView._flow_done()` rejects external absolute `?next=` URLs (`is_url_absolute`) and falls back to Authentik's internal `/if/user/` portal when `next` is omitted, bypassing OAuth2 Proxy's PKCE and CSRF session setup. In addition, `authentik_application.powerlifting` (`nolift-powerlifting`) had an empty `meta_launch_url`.

## Decision

### 1. Editorial and visual grammar

Align `/` and public navigation with `AboutPage`:

- Top-aligned `Container size="lg" px={0}` with `Stack gap="xl"` and `<Divider />` sectioning rather than vertically centered empty-space cards.
- Mantine `Paper withBorder`, `Table`, `Badge`, `Button`, and `TextInput` styled exclusively through the existing light/dark CSS tokens in `src/frontend/src/main.tsx` (`--bg-base`, `--bg-surface`, `--bg-elevated`, `--border-subtle`, `--text-primary`, `--text-secondary`, `--accent-blue`, `--lift-squat`, `--lift-bench`, `--lift-deadlift`), `DM Sans` prose, and `IBM Plex Mono` (`tabular-nums`) numerical cells.
- Use literal ubiquitous-language terms from `CONTEXT.md` (Program, Block, Session, Competition Entry, Athlete, Coach, Handler, Grant, Qualification Standard, e1RM, DOTS, IPF GL, INOL, EWMA ACWR, Banister fitness–fatigue, PRR calibration) and prohibit marketing slogans.

### 2. Public navigation (`PublicLayout` and server-rendered `html.mjs`)

- **Left**: Brand link (`<Activity />` icon + `NoLift` wordmark) to `/`.
- **Right**: `Search` (`/profiles`), `About` (`/about`), `Sign in` (`/login`, light button), and primary `Sign up` (`/api/auth/signup`, filled button). Fits a single row at `390px` viewport width with `minHeight: 44px` touch targets on primary interactive buttons.
- Mirror the same five navigation links in `src/frontend/server/html.mjs` (`publicPage`) for server-rendered `/profiles` and `/profiles/:nickname` responses (ADR 0013).

### 3. Three-section landing page (`/`)

1. **Hero and example attempt plan (`SimpleGrid cols={{ base: 1, md: 2 }}`)**:
   - *Left column*: `<h1>Powerlifting meet-prep notebook</h1>`, concise factual description of blocks, logged sets (kg, reps, RPE, failed sets), and deterministic peaking outputs; primary `Sign up` (`/api/auth/signup`) and secondary `Sign in` (`/oauth2/start?rd=%2F`) links rendered as real `<a>` elements for prerender compatibility; factual note on username/password registration, Discord sign-in, and default-private records.
   - *Right column*: Compact, read-only `Paper` labeled `Target entry` with an `Example` badge (`83 kg · Raw · BW 82.6 kg`) showing Squat (`212.5` e1RM → `195.0 / 205.0 / 210.0` kg), Bench (`140.0` → `127.5 / 135.0 / 137.5` kg), and Deadlift (`250.0` → `227.5 / 240.0 / 247.5` kg) in `IBM Plex Mono`, with a footer displaying `Planned total 595.0 kg`, `DOTS 402.8`, and `Readiness 84 / 100`.
2. **Core scope (`What the portal tracks`, two-column grid)**:
   - Four plainspoken blocks: **Programs & sessions**, **Peaking & fatigue math**, **Coach & Handler grants**, and **Signal over logging friction**.
3. **Directory search and methodology cards (`SimpleGrid cols={{ base: 1, md: 2 }}`)**:
   - **Search public profiles**: Inline `<form action="/profiles" method="get">` (`q` text input + `Search` submit + `Browse full directory` link to `/profiles`), matching the `SearchAction` JSON-LD and functioning with or without JavaScript.
   - **Methodology & formulas**: Summary with direct links to `/about` (`About the methodology`) and `/about#data-collected` (`Data inventory`).

### 4. Self-service sign-up preserving ADR 0006 and ADR 0013

- Set `meta_launch_url = "https://${var.app_domain}/oauth2/start?rd=%2F"` on `authentik_application.powerlifting` in `deploy/terraform/k8s/core/identity.tf`.
- Add unauthenticated `GET /api/auth/signup` on `powerlifting-app-backend` (anonymously reachable through OAuth2 Proxy's existing `--skip-auth-route=GET=^/api/`). The handler derives the Authentik origin and application slug from `AUTHENTIK_ISSUER_URL` and `AUTHENTIK_CLIENT_ID` (keeping auth hostnames out of frontend bundles) and returns `302` to:
  `https://<auth_domain>/if/flow/nolift-enrollment/?next=%2Fapplication%2Flaunch%2F<client_id>%2F`.
- Update `AuthProvider`, `LoginOptions`, and `LoginPage` (`/login`) to expose both `Sign in` (`data-testid="signin-authentik"`) and `Create account` (`data-testid="signup-authentik"`) and replace the stale `"shared demo data"` copy with accurate registration and privacy guidance.
- Discord self-service sign-up remains available via `Sign in` → `"Continue with discord"` (`default-source-enrollment`). Because `nolift-enrollment` uses `denied_action = "message_continue"`, an already-authenticated Authentik session hitting `Sign up` is forwarded through `/application/launch/nolift-powerlifting/` into `/oauth2/start?rd=%2F`.

```mermaid
sequenceDiagram
  participant B as Browser
  participant BE as powerlifting-app-backend
  participant AK as Authentik
  participant OP as OAuth2 Proxy
  participant SPA as NoLift SPA

  B->>BE: GET /api/auth/signup
  BE-->>B: 302 /if/flow/nolift-enrollment/?next=%2Fapplication%2Flaunch%2Fnolift-powerlifting%2F
  B->>AK: Submit username, name, email, password
  AK-->>B: Create user + Authentik session, 302 /application/launch/nolift-powerlifting/
  B->>AK: GET /application/launch/nolift-powerlifting/
  AK-->>B: 302 https://<app_domain>/oauth2/start?rd=%2F
  B->>OP: GET /oauth2/start?rd=%2F
  OP-->>B: Set PKCE/CSRF cookie + 302 /application/o/authorize/...
  B->>AK: Authorize (already logged in, implicit consent)
  AK-->>B: 302 /oauth2/callback?code=...
  B->>OP: Create Valkey session cookie, 302 /
  B->>SPA: !is_onboarded -> Navigate /onboarding
```

## Consequences

- Build-time static prerendering (`src/frontend/server/prerender.mjs`, ADR 0013) emits complete semantic HTML for `/` with working `<a href="/api/auth/signup">`, `<a href="/oauth2/start?rd=%2F">`, `<form action="/profiles">`, and `<a href="/about">` links before JavaScript mounts.
- ADR 0006 trust boundaries are unchanged: OAuth2 Proxy still owns PKCE, CSRF cookies, token exchange, and Valkey sessions; `powerlifting-app-frontend` remains strictly static/anonymous.
- Deploying self-service sign-up end-to-end requires deploying the updated `powerlifting-app-backend` and `powerlifting-app-frontend` images and reconciling `deploy/terraform/k8s/core` so `authentik_application.powerlifting.meta_launch_url` is populated in Authentik.
