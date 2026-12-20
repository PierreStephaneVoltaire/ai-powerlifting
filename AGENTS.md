# Powerlifting Meet-Prep Portal (NoLift)

Competition-geared meet-prep portal for powerlifters. Domain terms in
[CONTEXT.md](CONTEXT.md); decisions in [docs/adr/](docs/adr/). Read both before
working — this file is only layout + operating rules.

## Layout

- `src/frontend/` — React + Vite app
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

1. **Diagnose from the live env, not the code.** Check pod logs, `kubectl
describe`, `kubectl get events`, and AWS resources first. Live cluster is the
   source of truth — never guess from code.
2. **Protect the live IF agent API.** Non-targeted `terraform apply` and all
   `terraform destroy` are hook-blocked. `kubectl cordon/drain` are blocked
   (single-node cluster). Destructive kubectl verbs are blocked only when they
   target the IF agent API (`if-agent-*` / `app=if-agent-api`) or a broad `all`/
   `--all` blast in `if-portals`; this portal's backend/frontend may be mutated
   freely. `terraform apply -target=...` needs explicit operator approval.
   Otherwise give the operator the command. Read-only kubectl and `terraform
fmt/validate/plan` are fine.
3. **Never delete AWS resources.** Give the operator the command.
4. **No git operations on `master`, never merge PRs, and follow branch naming rules.**
   - Never commit to or push `master` directly, and never merge pull requests (hand merges to the operator).
   - **`feature/*` branches** trigger a live deployment when a PR is open. Use `feature/*` **only** for large features touching significant infrastructure, and **never have two open `feature/*` PRs at the same time** (they overwrite each other).
   - **Non-`feature/*` branches** (e.g. `fix/*`, `chore/*`, `k8s/*`, `ui/*`) only build and test — use these for Kubernetes changes, small service changes, frontend changes, and mobile changes (mobile and frontend changes should not trigger live deploys).
5. **Code first; don't over-plan.** Start implementing. Plan part 1 → implement →
   plan part 2 → implement. No hours of planning before code.
6. **No comments in code.** Self-documenting code; default zero comments.
7. **Prefer modules over stuffing one file.** Split by concern.
8. **When stuck, hand off and move on.** More than ~4 "but wait"/"let me
   reconsider" cycles on one problem → write the stuck point to `HANDOFF.md`, move
   to the next task. Come back only when the queue is done.
9. **Stay in scope — no rabbit holes.** Unrelated bug → `bug.md`. Unrelated
   instruction dropped mid-task → `todo.md`.
10. **"Pivot" means full pivot.** Drop current requirements, do the new ones.

## Build bar

`npm run build` must pass before declaring work done.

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

**Mandatory UI screenshot rule:** Whenever you modify web (`src/frontend/`) or mobile (`src/mobile/`) UI, you MUST capture the affected screens into `./utils/imgs/` using the canonical screen filename (overwriting in place — never timestamped), visually inspect the PNGs, and commit the updated screenshots in the same PR:
- Web (desktop 1440×900 AND mobile iPhone SE 375×667, dark theme): `node utils/scripts/capture-web-screenshots.mjs --screens <screen1,screen2>` → `utils/imgs/web/<screen>.png` and `utils/imgs/web/mobile/<screen>.png` (captures both viewports by default; use `--check-overflow` to fail on horizontal overflow)
- Mobile (Android app on Pixel 7 AVD `nolift_pixel`, dark theme): `bash utils/scripts/capture-android-screenshots.sh <screen>` → `utils/imgs/mobile/<screen>.png`

`node utils/scripts/test-live-api.mjs` reuses the `luna` session for direct HTTP checks. `node utils/scripts/test-live-browser.mjs` checks training sessions in headless Chromium.


  - No client-side timeouts.
