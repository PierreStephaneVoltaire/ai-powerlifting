# ADR 0026: Test Personas, Data Cloning, and Canonical UI Screenshot Verification

**Status:** Accepted
**Date:** 2026-12-13

## Context

UI changes in both the web portal (`src/frontend/`) and the native Expo mobile app (`src/mobile/`) have repeatedly landed without visual verification, resulting in broken layouts, clipped controls, and unpolished screens. Meanwhile, the single existing test account (`acceptance-luna-20260915`) only holds four minimal synthetic sessions and cannot exercise:
- Rich, realistic training blocks, lift profiles, supplements, competitions, and analytics.
- First-run onboarding and empty states for a brand-new athlete.
- Coach and Handler delegation flows (rosters, athlete switching, private-note hiding, competition-day handling).

On Linux development machines, web UI can be verified via headless Playwright Chromium, and Android native UI can be verified via a local Android Emulator (`~/Android/Sdk`, Pixel 7 API 35 AVD `nolift_pixel`) + `adb exec-out screencap`.

## Decision

### 1. Three Dedicated Test Personas

All three accounts live in Authentik and map to distinct NoLift Persons:

| Persona | Authentik Username | Purpose | Data State |
|---|---|---|---|
| **Populated Athlete** | `acceptance-luna-20260915` (`person_be8959131fea4ca395a38e8f`) | Realistic day-to-day athlete views (dashboard, program, sessions, analytics, competitions, lift profiles, supplements, templates, assistant). | Existing synthetic items purged; populated by a one-way clone of `sir_simpalot`'s training records rewritten to `acceptance-luna`'s `person_pk`. |
| **Fresh Athlete** | `acceptance-new-athlete` | First-run onboarding, empty states, and initial program creation. | Zero training records (resettable via `utils/scripts/purge_test_athlete_items.py`). |
| **Coach & Handler** | `acceptance-coach` | Coach roster, Handler competition-day roster, athlete switching, delegated edits, and verifying private log notes remain hidden. | Coach + Handler roles enabled, with active Coach and Handler **Grants** targeting `acceptance-luna-20260915` tied to its upcoming Competition Entry. |

#### DynamoDB Cleanup & Cloning Rules (`sir_simpalot` → `acceptance-luna`)
- Extend `utils/scripts/purge_test_athlete_items.py` to cover all athlete-partitioned tables (`if-health`, `if-sessions`, `if-health-templates`, `if-user`, `if-powerlifting-requests`, `if-powerlifting-goals`, `if-powerlifting-analysis-cache`, `if-powerlifting-user-competitions`, `if-powerlifting-user-federations`, `if-powerlifting-notifications`, `if-supplements`, and athlete-scoped items in `if-powerlifting-glossary`).
- Add `utils/scripts/clone_athlete_data.py` (read-only on source, writes only to target `person_pk`):
  - Copies `sir_simpalot`'s training/program/sessions/competitions/goals/lift-profiles/supplements/templates/glossary-overlay items (including real private log notes, so Coach private-note hiding is verified against realistic data) into `acceptance-luna-20260915`, rewriting partition keys and owner IDs.
  - Excludes authentication bindings, existing grants, Discord webhooks, notification tokens, and private-only secrets.
  - Never mutates or deletes any `sir_simpalot` record.
- Extend `utils/scripts/test-auth-session.mjs` with `--persona luna|new|coach` (defaulting to `luna`) so any script can mint a short-lived headless OIDC session for any of the three accounts.

### 2. Canonical Screenshot Directory (`utils/imgs/`)

Store up-to-date screenshots in git under `utils/imgs/` using **stable, deterministic filenames matching each screen name** (overwritten in place on every UI edit — never timestamped):

```text
utils/imgs/
  web/<screen>.png              # Web app (desktop 1440x900, dark theme)
  mobile/<screen>.png           # Android app (Pixel 7 AVD nolift_pixel, dark theme) via adb screencap
```

Canonical screen names (grouped by persona):
- **Public / Fresh (`acceptance-new-athlete`):** `landing`, `onboarding`, `dashboard-empty`
- **Populated Athlete (`acceptance-luna-20260915`):** `dashboard`, `program`, `sessions`, `session-detail`, `competitions`, `analysis`, `lift-profiles`, `supplements`, `glossary`, `templates`, `assistant`, `profile`, `public-profile`
- **Coach & Handler (`acceptance-coach`):** `coach-roster`, `coach-athlete-program`, `handler-roster`, `handler-meet-day`

### 3. Automated Capture & Mandatory UI Verification Rule

- Add `utils/scripts/capture-web-screenshots.mjs` (Playwright) to authenticate as each persona, navigate to the target screens, fail on console/page errors, and overwrite `utils/imgs/web/{desktop,mobile}/<screen>.png`.
- Add `utils/scripts/capture-android-screenshots.sh` to boot `nolift_pixel` if not running, launch the Expo Android app, navigate through the target screens, and capture `utils/imgs/mobile/android/<screen>.png` via `adb exec-out screencap -p`.
- Add an operating rule in `AGENTS.md`: **every UI edit on web or mobile must re-capture the affected screens in `utils/imgs/`, visually inspect the PNGs, and include the updated screenshots in the PR.**

### 4. Local Android Emulator Toolchain

- Self-contained JDK 17 + Android SDK installed under `~/Android/` (`platform-tools`, `emulator`, `platforms;android-35`, `system-images;android-35;google_apis;x86_64`) with Pixel 7 AVD `nolift_pixel`.
- Requires `/dev/kvm` read/write access (`sudo usermod -aG kvm $USER`) for hardware-accelerated boot; falls back to `-accel off -gpu swiftshader_indirect` if KVM is unavailable.

## Implementation Plan

1. **Phase 1 — Personas & Data:**
   - Extend `utils/scripts/purge_test_athlete_items.py` and add `utils/scripts/clone_athlete_data.py`.
   - Purge `acceptance-luna-20260915` DynamoDB data and clone `sir_simpalot` data onto it.
   - Create `acceptance-new-athlete` and `acceptance-coach` in Authentik + NoLift onboarding, and issue Coach & Handler grants for `acceptance-coach` → `acceptance-luna-20260915`.
   - Update `utils/scripts/test-auth-session.mjs` to support `--persona`.
2. **Phase 2 — Screenshot Capture & Baseline:**
   - Add `utils/scripts/capture-web-screenshots.mjs` and `utils/scripts/capture-android-screenshots.sh`.
   - Generate and visually verify the initial `utils/imgs/` baseline for web (desktop + mobile viewport) and Android.
3. **Phase 3 — Guardrail:**
   - Add the mandatory screenshot capture + visual inspection rule to `AGENTS.md`.

## Decisions Confirmed (2026-12-13)

1. **Private log notes:** Copy `sir_simpalot`'s real private log notes onto `acceptance-luna`.
2. **Authentik usernames:** `acceptance-new-athlete` and `acceptance-coach`.
3. **Screenshot directory:** `./utils/imgs/` committed in git.
