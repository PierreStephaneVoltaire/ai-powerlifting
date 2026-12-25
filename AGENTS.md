# Powerlifting Meet-Prep Portal (NoLift)

Competition-geared meet-prep portal for powerlifters. Domain terms are in
[CONTEXT.md](CONTEXT.md) and decisions are indexed in
[docs/adr/INDEX.md](docs/adr/INDEX.md). The orchestrator routes and delegates
without reading repo files to plan; specialists read scoped files named in the
handoff. When ADRs conflict, the newest wins.

## Layout

- `src/frontend/` — React + Vite app
- `src/mobile/` — Expo React Native app (iOS / Android)
- `src/backend/` — Express API (Node)
- `src/services/` — eighteen typed HTTP/MCP domain services; one folder per service (`<domain>/` plus shared `runtime/`),
  with manifests in `operations/`.
- `src/lambda/` — the retained `video-thumbnail` and `master-sync` AWS Lambdas only.
- `deploy/terraform/` — AWS and Cloudflare (applied by CI), plus `k8s/` and `coach/`
  Kubernetes stacks (see "Terraform scopes" below).
- `deploy/docker/` — Packer image build definitions
- `utils/scripts/` — test-persona, screenshot, and CI helper scripts
- `src/skills/` — repo-root skills (`powerlifting-math`, `powerlifting-stats`)

## Terraform scopes — do not cross them

- `deploy/terraform/` → AWS resources only, applied by CI.
- `deploy/terraform/k8s/{core,perms,network,mesh,app}` → the Powerlifting Kubernetes resources, one state each, applied by the in-cluster runner.

Keep infrastructure deployment and verification in the [pipeline](.github/workflows/build-images.yml). Document the architecture in the README and architecture guide. Omit operator runbooks.

## LobeHub fork & host CLI

- LobeHub server (`chat.nolift.training`) and host CLI (`lh`, `lh-connect.service`) both come from the maintained fork `PierreStephaneVoltaire/lobehub` (not upstream npm/Docker).
- Server images publish to AWS ECR `lobehub` (`build-push-ecr.yml`); patched CLI tarballs publish to the rolling `cli-latest` GitHub Release (`https://github.com/PierreStephaneVoltaire/lobehub/releases/download/cli-latest/lobehub-cli.tgz`, built by `build-release-cli.yml`). Update host `lh` via `npm install -g <cli-latest-url>` and restart `lh-connect.service`; never run `lh update`.

## Run

```bash
cd src
npm install
npm run dev:backend    # Express API
npm run dev:frontend   # Vite dev server
npm run build          # build all workspaces
npm run typecheck      # typecheck all workspaces
```

## Operating rules

1. **Diagnose live bugs from the live env.** For bugs in the deployed system,
   check pod logs, `kubectl describe`, `kubectl get events`, and AWS resources
   before reading code. For other work, start from the code.
2. **Ask before live changes & protect the live IF agent API.** Non-targeted
   `terraform apply`, all `terraform destroy`, `kubectl cordon/drain` (single-node
   cluster), and destructive kubectl verbs targeting `if-agent-*` / `app=if-agent-api`
   or broad `all`/`--all` blasts in `if-portals` are hook-blocked. Ask for explicit
   operator approval before any live cluster mutation or `terraform apply -target=...`;
   otherwise give the operator the command. Read-only `kubectl` (`get`/`describe`/`logs`/`events`)
   and `terraform fmt/validate/plan` are fine.
3. **Never delete AWS resources.** Give the operator the command.
4. **No git operations on `master`, never merge PRs, and follow branch naming rules.**
   - Never commit to or push `master` directly, and never merge pull requests (hand merges to the operator).
   - **`feature/*` branches** trigger a live deployment when a PR is open. Use `feature/*` **only** for large features touching significant infrastructure, and **never have two open `feature/*` PRs at the same time** (they overwrite each other).
   - **Non-`feature/*` branches** (e.g. `fix/*`, `chore/*`, `k8s/*`, `ui/*`) only build and test — use these for Kubernetes changes, small service changes, frontend changes, and mobile changes (mobile and frontend changes should not trigger live deploys).
5. **Code first; don't over-plan (workers only).** Start implementing. Plan
   part 1 → implement → plan part 2 → implement. No hours of planning before
   code.
6. **No comments in code.** Self-documenting code; default zero comments.
7. **Prefer modules over stuffing one file.** Split by concern.
8. **When stuck after two attempts, stop and report `BLOCKED`** with what you
   tried.
9. **Stay in scope — no rabbit holes.** Report unrelated bugs to the
   orchestrator, which files them as GitHub issues.
10. **"Pivot" means full pivot.** Drop current requirements, do the new ones.

## Build bar

Workers run scoped tests. The orchestrator runs `npm run build` in `src/` once,
before the PR.

## Live test personas & UI screenshot verification

Three Authentik test accounts cover all portal views (ADR 0026):
- **Populated athlete:** `acceptance-luna-20260915` (`person_be8959131fea4ca395a38e8f`) — cloned from `operator`/`sir_simpalot` training records via `node utils/scripts/clone_athlete_data.mjs --confirm`.
- **Fresh athlete:** `acceptance-new-athlete` — zero training data for onboarding and empty-state checks.
- **Coach & handler:** `acceptance-coach` — Coach + Handler roles with active grants targeting `acceptance-luna-20260915`.

Create a short-lived headless OIDC session for any persona with:

```bash
node utils/scripts/test-auth-session.mjs --persona luna   # or: new, coach
```

It creates a ten-minute Authentik app password, logs in through OIDC, saves `/tmp/nolift-test-session*.json` with owner-only permissions, and deletes the password. Keep saved session files out of the repo.

**Mandatory UI screenshot rule (UI runner only):** Whenever web (`src/frontend/`) or mobile (`src/mobile/`) UI is modified, the UI runner MUST capture the affected screens into `./utils/imgs/` using the canonical screen filename (overwriting in place — never timestamped), visually inspect the PNGs, and commit the updated screenshots in the same PR:
- Web (desktop 1440×900 AND mobile iPhone SE 375×667, dark theme): `node utils/scripts/capture-web-screenshots.mjs --screens <screen1,screen2>` → `utils/imgs/web/<screen>.png` and `utils/imgs/web/mobile/<screen>.png` (captures both viewports by default; use `--check-overflow` to fail on horizontal overflow)
- Mobile (Android app on Pixel 7 AVD `nolift_pixel`, dark theme): `bash utils/scripts/capture-android-screenshots.sh <screen>` → `utils/imgs/mobile/<screen>.png`

`node utils/scripts/test-live-api.mjs` reuses the `luna` session for direct HTTP checks. `node utils/scripts/test-live-browser.mjs` checks training sessions in headless Chromium.
