# NoLift Mobile Buildout — Orchestration Brief

**Status: P0–P4 COMPLETE (5 December 2026). P1 shared permission map verified green and extended: routePermission now maps the mobile shell paths /dashboard and /more to null (web "/" semantics), routes.test.ts 3/3. P0 foundation built and verified (tsc clean; expo install --check up to date; expo-doctor 20/20; expo export --platform android EXIT_0; @powerlifting/types bundling proven in the HBC output). P2 public slice (15 files: LandingView, ProfileSearchView with filter sheet + cursor pagination + module-scoped search-state restoration, PublicProfileView, AboutView, LoginView, +not-found) and P3 shell (66 files: NativeTabs 5-trigger layout, AccessGate port of the web alert driven by routePermission + session status, ungated More hub with permission-filtered ADR-order destinations, 50/51 web routes resolved — /auth/callback deferred to ADR task 3) built in parallel via spawn_agent subagents (the team runtime remained plan-mode-pinned). P4 integration: adaptive app/index.tsx bridge (signed-out → LandingView, signed-in → /dashboard), full verification suite, single commit on mobile-app-buildout. Known follow-ups for ADR tasks 4–6: coarse per-route titles (group-level dictionary keys only), missing i18n keys reported by P2/P3 ("You" badge, "Read only", designer/tools subpage titles), GatedPlaceholder bodies until private data wiring. Unrelated observation logged per repo rule 9 in bug.md (Argo nolift-app Degraded / KEDA ScaledObject postgres metadata) — deliberately NOT part of this commit. Post-commit operator refactor: the features/<domain>/ view tree was flattened into src/mobile/src/views/ (one level, domain carried in filenames; imports rewritten to @/views/*) — tasks 4–6 must place views there, not under features/. Task 2 (APK pipeline) IMPLEMENTED 2026-12-05: mobile-apk.yml workflow, signing config plugin, explicit package/bundle ids (training.nolift.mobile), image/PR workflow path filters narrowed so mobile-only changes never select portal deploy jobs; pending operator keystore secrets + AVD decision (see Task 2 section). Task 3 identity DESIGN DRAFTED for operator review at docs/mobile-native-identity-draft.md — no live changes made.**
Scope source: `docs/adr/0022-native-mobile-portal.md` (task 1) plus the operator's expansion: every page in the plan becomes a real route now; private pages mount the web's access-gate state until tasks 3–6 land. Mock data, demo auth and dummy saves are forbidden.

## Approved scope

- Expo SDK 58 app at `src/mobile/` — app-local package + lockfile, NOT added to the parent `src` workspaces; the existing `npm run build` must stay green.
- Public vertical slice fully wired against the real anonymous API: landing, profiles search (+ role / tag-mode / approved-tags / federations filter sheet), public profile, about, login handoffs, not-found.
- Full authenticated navigation shell: NativeTabs **Dashboard · Sessions · Analysis · Log · More**; More = grouped destination list in ADR order (Designer, Custom Metrics, Tools, Profile, Assistant, Settings, Search, Competitions, About), permission-filtered; Roster/Inbox from role home + relationship settings; links resolve into the owning stack.
- Every `src/frontend/src/App.tsx` surface gets a mobile route (~40 files), including designer subtree (phases, sessions, goals, federations, competitions, glossary, import, templates library/new/import/detail/edit + legacy `?sk=` routes), tools + 6 calculators, log family (notes, supplements, biometrics, diet, videos), analysis (custom-frames, rankings, maxes redirect), sessions (index, `[date]`, `[date]/[index]`, calendar/list redirects), athlete, roster, inbox, onboarding, profile, settings, lift-profiles/[lift].
- Private screens: real routes behind a native `AccessGate` (ports the web's "This view needs access" alert with sign-in handoff + Search profiles + Edit onboarding actions), driven by the shared permission map.
- `routePermission` moves to `@powerlifting/types` (first real reuse); `src/frontend/src/auth/routes.ts` re-exports; `routes.test.ts` must pass against the shared implementation.
- Deferred by ADR ownership (not stubbed): `/auth/callback` + native OIDC (task 3, coordinator), APK pipeline (task 2), real private data wiring (tasks 4–6).

## Environment facts

- Expo SDK 58 stable (`expo@58.1.1` latest on npm). Node v24.14.0, npm 11.9.0.
- Expo skills locked at commit `1223b9b` in `skills-lock.json`; in-repo `.agents/skills/expo-*` dirs are empty stubs. Full pinned skill content unpacked at `/tmp/tmp.Qt1AFl4YO1/skills-1223b9b2e3e2081f6728369472601990515d9c58/plugins/expo/skills/` (still present as of the pause; re-extract from `expo/skills@1223b9b` if gone). Skills to consult: expo-router, expo-ui, expo-native-ui, expo-data-fetching, expo-dev-client.
- Git: branch `mobile-app-buildout`; never commit/push `master` (repo rule).
- Public anonymous API (Express, envelope `{ data, error }`, unwrap `response.data.data`):
  - `GET /api/profiles/search?q&tag&federation&tag_mode&role&cursor` → `{ profiles, next_cursor }`
  - `GET /api/profiles/{encodeURIComponent(nickname)}` → `PublicProfile` (404 when private/unknown)
  - `GET /api/profiles/tags` (show `status === 'approved'` only)
  - `GET /api/federations` → `MasterFederation[]` (pk, abbreviation, name)
- `PublicProfile` contract: `src/frontend/src/api/profiles.ts`. Avatar/media resolution: `src/frontend/src/utils/media.ts` (s3 key or CloudFront URL → `/api/{profiles,videos}/media/...`; mobile uses absolute `${origin}/...`).
- Staging origin used by all repo scripts: `https://dev.nolift.training` → `EXPO_PUBLIC_API_ORIGIN` with https + explicit allowlist validation at build time.
- Repo rules: no comments in code; kebab-case filenames; route files in `src/mobile/app/`, feature views by domain outside it; transport in `api/`, session in `session/`; shared types via `file:../dependencies/types` + Metro `watchFolders` + tsconfig paths.
- `@powerlifting/types` (`src/dependencies/types/index.ts`) is pure, import-free TypeScript with runtime constants/functions already (e.g. `AGE_CATEGORY_OPTIONS`, `normalizeGoalType`) — safe for Metro + `file:` dep.

## Paths, ownership and dependency edges

- **P0 — Foundation (head; everything depends on it).** Owns: `src/mobile/` scaffold (create-expo-app SDK 58 template, samples stripped), ALL package installs (single lockfile owner: template deps + `@expo/ui`, `expo-localization`, `expo-image`, `@powerlifting/types: file:../dependencies/types`), `package.json` scripts (typecheck/start/android/export), `tsconfig.json` (`@/*` + types paths), `metro.config.js` (watchFolders), `app.json` (NoLift, scheme `nolift`), `.env.example`, `api/env.ts`, `api/http.ts` (fetch, ApiError(status, code), envelope unwrap), `api/profiles.ts`, `api/media.ts`, `session/session.ts` (signed-out state + system-browser sign-in/sign-up handoff via Linking; task-3 extension point), `theme/colors.ts` (Color API pattern), `i18n/strings.ts` (EN/FR reusing web locale vocabulary), `app/_layout.tsx` (session provider + hydration gate + root Stack). Verify: `npm install`, `npx expo install --check`, `npx expo-doctor`, `npm run typecheck`.
- **P1 — Shared permission map (parallel with P0).** Owns: `src/dependencies/types/index.ts` (append `routePermission`), `src/frontend/src/auth/routes.ts` (becomes re-export), `src/frontend/src/auth/routes.test.ts` (runs against shared implementation). Verify: frontend typecheck + the repo's test runner for `routes.test.ts`.
- **P2 — Public slice (after P0).** Owns: `features/landing/`, `features/profiles/` (public-profile-types, profile-search-view, profile-card, profile-filter-sheet, public-profile-view), `features/about/`, `features/login/`, and routes `app/(public)/_layout.tsx`, `profiles.tsx`, `profiles/[nickname].tsx`, `about.tsx`, `login.tsx`. Four states everywhere (loading/error/empty/content); accessible rows (≥44pt iOS / 48dp Android); tabular-nums for kg/DOTS; cursor pagination ("Show twenty more"); filters honor web defaults (`tag_mode=and`, no role).
- **P3 — App shell + gated routes (after P0; consumes P1 contract).** Owns: `app/(app)/_layout.tsx` (NativeTabs, ADR tab order), `app/(app)/(more)/` grouped-list view + feature module, shared `AccessGate` component, and ALL private route files listed in scope (dashboard/sessions/analysis/log/more groups incl. redirects `calendar`, `maxes`, `list` aliases). No installs; no files outside its list.
- **P4 — Integration + verification (tail; after all paths).** Owns: bridge file `app/index.tsx` (adaptive home: signed-out → `LandingView`; signed-in → role-aware dashboard/roster redirect), any contract fixes, then: mobile `npm run typecheck`, `npx expo export --platform android` (proves one React instance + shared-types bundling), `npx expo install --check`, `npx expo-doctor`, `routes.test.ts`, `cd src && npm run build` (build bar), read-only curl smoke of the public endpoints on `https://dev.nolift.training`, review pass over every path's diff, commit on `mobile-app-buildout`.

## Fixed contracts (parallel-safety)

- P2 exports: `LandingView` (`features/landing/landing-view.tsx`), `ProfileSearchView` (`features/profiles/profile-search-view.tsx`, prop for signed-in context), `AboutView`, `LoginView`. P3's More-list Search/About items and P4's `app/index.tsx` import these.
- P1 exports `routePermission(path): string | null` from `@powerlifting/types`; P3's AccessGate + More-list visibility consume it; P0 does not touch it.
- Only P0 runs `npm install` / mutates `src/mobile/package.json` + lockfile. Only P4 commits. P2 and P3 own disjoint file sets; anything else is P0/P4 territory.

## Task 2 — Android APK pipeline (implemented 5 December 2026, pending operator secrets)

Workflow: `.github/workflows/mobile-apk.yml`.

**Change classification (ADR requirement).** The image and PR pipelines previously watched `.github/workflows/**` wholesale, so a mobile-only workflow change would have selected portal deploy/infra jobs. Their path filters now name workflows explicitly: `build-images.yml`, `pull-requests.yml`, `mobile-apk.yml`. A mobile-only change (src/mobile/**, src/dependencies/types/**, mobile-apk.yml) selects only the mobile workflow; the `ci`/`kubernetes`/`terraform` filter groups in `.github/image-filters.yml` were updated to match. `utils/scripts/test_ci_matrix.py` (16 tests) stays green.

**Jobs.** `checks` (all refs/PRs, unsigned): npm ci, typecheck, `expo install --check`, `expo-doctor`, `expo prebuild --platform android --no-install`, `routes.test.ts`, `expo export --platform android`, plus an artifact-contract gate (applicationId `training.nolift.mobile`, versionCode 1, executable gradlew, dist metadata). `apk` (workflow_dispatch, or push by the repository owner only): setup-java (Temurin 17) → prebuild → decode `MOBILE_RELEASE_KEYSTORE_B64` into `$RUNNER_TEMP` (0600, never in the repo or artifacts) → `:app:assembleRelease` via the generated Gradle wrapper → publish `nolift-preview-<sha>-<ts>.apk` + sha256 + SOURCE_REVISION + summary as a 14-day private artifact; `if-no-files-found: error` fails on an absent artifact. Without the signing secrets it fails loudly instead of publishing a debug-signed APK. `emulator-smoke` (dispatch only): `adb install -r`, launch `training.nolift.mobile/.MainActivity`, assert the process — the repo has no AVD toolchain yet, so this job needs the runner AVD step added before first use.

**Signing mechanism.** Config plugin `src/mobile/plugins.cjs/with-internal-release-signing.js` (registered in `app.json`; the `.cjs` directory overrides the app's ESM default so Expo can `require` it). With no signing env it is a verified no-op; with the four `MOBILE_RELEASE_*` env vars it injects an `internalRelease` signingConfig and points `buildTypes.release` at it. Local alternative also supported: `src/mobile/mobile-release.properties` (gitignored) with `MOBILE_RELEASE_STORE_FILE=...`.

**Operator setup still required.**
1. Generate the internal-test keystore once, e.g. `keytool -genkeypair -v -keystore nolift-internal.jks -alias nolift-internal -keyalg RSA -keysize 2048 -validity 3650`, and store in CI secrets: `MOBILE_RELEASE_KEYSTORE_B64` (base64 of the keystore), `MOBILE_RELEASE_STORE_PASSWORD`, `MOBILE_RELEASE_KEY_ALIAS`, `MOBILE_RELEASE_KEY_PASSWORD`. Keep the keystore out of the repo; one keystore across previews so upgrade installs preserve state.
2. Decide the AVD story for `emulator-smoke` (add AVD creation to the runner, or run the acceptance manually per ADR step 3).
3. First real run: dispatch the workflow on `mobile-app-buildout`, download the artifact, `adb install -r` on a fresh emulator, open the public profile route, then an upgrade install.

## Task 3 design draft

See `docs/mobile-native-identity-draft.md` (proposal for review; no live changes made).

1. Operator provides the exact subagent/team tool or skill name.
2. Fan out P0 ∥ P1 (disjoint trees: `src/mobile/**` vs `src/dependencies/types` + `src/frontend/src/auth`).
3. On P0 completion, fan out P2 ∥ P3 (disjoint route/feature sets, fixed contracts above).
4. P1 must be green before P3's gate/list integration check.
5. Run P4 solo; review each path's diff against this brief before committing.