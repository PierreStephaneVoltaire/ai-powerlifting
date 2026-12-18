# Plan: Restructure `src/mobile/src/` from flat layout into domain folders

*   **Date:** 2026-12-06
    
*   **Context:** PR #83 "Mobile app buildout" (`mobile-app-buildout` → `master`, HEAD `3943eb1`)
    
*   **Scope:** `src/mobile/src/` only. No route changes, no behavior changes, no new functionality.
    
*   **Verification bar (per repo convention):** every phase lands green — `npx tsc --noEmit`, `npx expo lint`, `npx expo export --platform android` EXIT_0 — same evidence style as commits `0781561` and `8bc626b`.
    

* * *

## 1. Problem statement

After the flatten commit (`0781561`: `features/<domain>/` → `src/views/`), `src/mobile/src/` is  
flat and mixes multiple domains in single directories:
| Directory | Contents | Problem |
| --- | --- | --- |
| `src/views/` (20 files) | public slice (landing, login, about), profiles (4 files), gate/auth UI (5 files), plus domain views: biometrics, more, session-detail, template-detail/edit | Profiles, auth-gating, about, sessions, and templates code all sit side by side with no domain boundary |
| `src/views/` non-UI files | `route-params.ts` (generic helper), `search-state.ts` (profiles-specific state), `about-content.ts` (12KB data) | Data/state/logic mixed into the "views" bucket |
| `src/api/` (4 files) | `env.ts`, `http.ts`, `media.ts` (core transport) + `profiles.ts` (one domain's client) | Domain-specific API code mixed with transport |
| `src/session/session.tsx` | `SessionProvider` / `useSession` (auth context) | Own folder for one file; auth code has no home |

`src/app/` (expo-router routes) is **not** part of the problem: it follows the Expo Router  
convention and is already organized into route groups — `(app)/(analysis)`, `(dashboard)`,  
`(log)`, `(more)`, `(sessions)`, `(public)`.

## 2. Design decisions

**D1 —** `src/app/` **stays exactly as is.** It is the router's file-system surface; moving files  
there changes URLs. AGENTS.md already mandates keeping non-route code outside `src/app/`.
**D2 — Domain-first for everything else.** Code is grouped by domain under `src/domains/<domain>/`,  
and each domain owns _all_ of its code: views, API clients, state, content, tests. This is a  
different (and broader) move than what `0781561` reversed: that commit flattened _view nesting_  
because views-only nesting added indirection without benefit at 20 files. This plan re-establishes  
domain boundaries by making each domain a folder that owns its whole vertical slice, so a domain  
never spreads across `views/`, `api/`, and `session/` again.
Naming: `domains/` — matches the ubiquitous language used across the repo's services and ADRs  
(bounded contexts: profile, session, program, competition, …). Alternatives considered and  
rejected: `features/` (rejected by operator — generic and overused), `screens/` (implies  
route-level UI only — inaccurate, these folders also own API clients and state), `modules/`  
(vague, and "module" is already overloaded by Metro/JS module resolution), `pages/` (implies  
a Next-style router; this repo already has `app/` as the pages layer, so it would confuse).
**D3 — Shared code gets exactly three homes:**

*   `src/components/` — UI used by 2+ domains or by the app shell (the access-gating family).
    
*   `src/lib/` — framework-agnostic helpers (`route-params.ts`).
    
*   `src/api/` — **transport only** (`env.ts`, `http.ts`, `media.ts`); every domain imports it,  
    so it stays top-level. Domain API clients move into their domain.
    

Plus existing unchanged top-levels: `src/i18n/`, `src/theme/`.
**D4 — Auth becomes a domain + keeps its context where it's consumed.**  
`session/session.tsx` → `src/domains/auth/session.tsx`, and `login-view.tsx` joins it.  
`SessionProvider` is wired once in `src/app/_layout.tsx` (single consumer), so it does not  
justify a top-level folder.
**D5 — Naming/imports.** New canonical prefixes: `@/domains/<domain>/…`, `@/components/…`,  
`@/lib/…`, `@/api/…`, `@/i18n/…`, `@/theme/…`. `@/views/…` and `@/session/…` disappear.  
All moves via `git mv` (history preserved — same technique as `0781561`).
**Alternative considered and rejected:** keep `src/views/` flat and only split `api/` by domain.  
Rejected — it leaves the actual complaint (domains mixed together) unfixed and perpetuates  
three parallel taxonomies (`views/`, `api/`, `session/`).

## 3. Target structure

```
src/mobile/src/
├── app/                        # UNCHANGED — expo-router (file-system routes)
│   ├── (app)/…                 #   tabs: (dashboard), (log), (analysis), (sessions), (more)
│   ├── (public)/…              #   landing, login, about, profiles
│   ├── _layout.tsx, index.tsx, +not-found.tsx
├── api/                        # transport primitives only
│   ├── env.ts
│   ├── http.ts
│   └── media.ts
├── components/                 # cross-domain / app-shell UI
│   ├── access-gate.tsx
│   ├── access-notice.tsx
│   ├── gate-button.tsx
│   ├── gated-placeholder.tsx
│   └── sign-in-prompt.tsx
├── domains/
│   ├── about/
│   │   ├── about-content.ts
│   │   └── about-view.tsx
│   ├── auth/
│   │   ├── login-view.tsx
│   │   └── session.tsx         # SessionProvider / useSession
│   ├── biometrics/
│   │   └── biometrics-view.tsx
│   ├── landing/
│   │   └── landing-view.tsx
│   ├── more/
│   │   └── more-view.tsx
│   ├── profiles/
│   │   ├── profile-card.tsx
│   │   ├── profile-filter-sheet.tsx
│   │   ├── profile-search-view.tsx
│   │   ├── profiles.ts         # API client (moved from src/api/)
│   │   ├── public-profile-view.tsx
│   │   └── search-state.ts     # search snapshot state (profiles-only)
│   ├── sessions/
│   │   └── session-detail-view.tsx
│   └── templates/
│       ├── template-detail-view.tsx
│       └── template-edit-view.tsx
├── i18n/
│   └── strings.ts              # UNCHANGED
├── lib/
│   └── route-params.ts         # generic helper (from views/)
└── theme/
    └── colors.ts               # UNCHANGED
```

Rules that keep it from decaying:

1.  A domain folder may import from `@/api`, `@/components`, `@/lib`, `@/i18n`, `@/theme` — and  
    from another domain **only through that domain's public entry** (`@/domains/<domain>`,  
    i.e. an `index.ts` barrel) once a domain grows past ~3 files.
    
2.  `@/api`, `@/components`, `@/lib`, `@/i18n`, `@/theme` must never import from `@/domains/*`.
    
3.  `src/app/` may import from anywhere (it is the composition root).
    
4.  New domain code goes to `src/domains/<domain>/` — never back into a flat bucket.
    

## 4. File-by-file move map (22 moves)

| Current path | New path | Rationale |
| --- | --- | --- |
| `views/about-content.ts` | `domains/about/about-content.ts` | about-domain static content |
| `views/about-view.tsx` | `domains/about/about-view.tsx` | about screen |
| `views/landing-view.tsx` | `domains/landing/landing-view.tsx` | public landing screen |
| `views/login-view.tsx` | `domains/auth/login-view.tsx` | auth screen |
| `session/session.tsx` | `domains/auth/session.tsx` | auth context/provider |
| `views/biometrics-view.tsx` | `domains/biometrics/biometrics-view.tsx` | biometrics screen |
| `views/more-view.tsx` | `domains/more/more-view.tsx` | More tab screen |
| `views/profile-card.tsx` | `domains/profiles/profile-card.tsx` | profiles domain |
| `views/profile-filter-sheet.tsx` | `domains/profiles/profile-filter-sheet.tsx` | profiles domain |
| `views/profile-search-view.tsx` | `domains/profiles/profile-search-view.tsx` | profiles domain |
| `views/public-profile-view.tsx` | `domains/profiles/public-profile-view.tsx` | profiles domain |
| `views/search-state.ts` | `domains/profiles/search-state.ts` | imports `@/api/profiles`; profiles-only state |
| `api/profiles.ts` | `domains/profiles/profiles.ts` | domain API client leaves transport dir |
| `views/session-detail-view.tsx` | `domains/sessions/session-detail-view.tsx` | sessions domain |
| `views/template-detail-view.tsx` | `domains/templates/template-detail-view.tsx` | templates domain |
| `views/template-edit-view.tsx` | `domains/templates/template-edit-view.tsx` | templates domain |
| `views/access-gate.tsx` | `components/access-gate.tsx` | gating UI used across gated screens |
| `views/access-notice.tsx` | `components/access-notice.tsx` | shared gating UI |
| `views/gate-button.tsx` | `components/gate-button.tsx` | shared gating UI |
| `views/gated-placeholder.tsx` | `components/gated-placeholder.tsx` | empty state for all gated screens |
| `views/sign-in-prompt.tsx` | `components/sign-in-prompt.tsx` | shared gating UI |
| `views/route-params.ts` | `lib/route-params.ts` | generic, domain-free helper |

Unchanged: `api/env.ts`, `api/http.ts`, `api/media.ts`, `i18n/strings.ts`, `theme/colors.ts`,  
entire `app/` tree.
Empty dirs to remove after moves: `views/`, `session/`.

## 5. Import rewrite plan

*   Expected blast radius: comparable to `0781561` (~105 references). Importers are mainly  
    `src/app/**` route files and `_layout.tsx` files, plus intra-`views/` references  
    (e.g. `profile-search-view` → `profile-card`, `search-state`).
    
*   Mechanical rewrite per move group (sed/`perl -pi` on `from '@/views/x'` → new specifier,  
    `from '@/session/session'` → `@/domains/auth/session`, `@/api/profiles` →  
    `@/domains/profiles/profiles`), then let `tsc --noEmit` catch every miss.
    
*   tsconfig `@/*` → `src/*` mapping is unchanged; no config edits expected (verify in Phase 0).
    
*   Final grep gate before each push: zero matches for `@/views/`, `@/session/`, `@/api/profiles`.
    

## 6. Rollout — 6 commits, each independently green

| # | Commit | Content |
| --- | --- | --- |
| 0 | `chore(mobile): baseline before src restructure` | Run and record tsc/lint/export baseline; confirm clean tree; note branch point (branch off `mobile-app-buildout`, or land after #83 merges — see Open Questions) |
| 1 | `refactor(mobile): move auth domain (session, login)` | `git mv` session.tsx + login-view.tsx → `domains/auth/`; rewrite imports |
| 2 | `refactor(mobile): extract shared gating components` | 5 gate components → `components/`; rewrite imports |
| 3 | `refactor(mobile): co-locate profiles domain (views, state, api)` | 6 files → `domains/profiles/`; rewrite imports |
| 4 | `refactor(mobile): co-locate remaining domain folders` | about (2), biometrics, landing, more, sessions, templates (2) |
| 5 | `refactor(mobile): lib helper, remove empty dirs, add import guardrails` | `route-params.ts` → `lib/`; delete `views/`, `session/`; add ESLint rules (§7); update `src/mobile/README.md` + root `PROJECT_STRUCTURE.md`; final verification pass |

Each commit message follows the repo's verified-commit style (what moved, how, verification  
evidence: "tsc clean, expo lint clean, expo export --platform android EXIT_0, zero @/views  
references remain").

## 7. Guardrails (Phase 5)

ESLint `no-restricted-imports` (expo lint already runs in CI via `mobile-apk.yml`):

*   Inside `src/domains/**`: forbid deep imports of other domains (`@/domains/*/*` except the  
    domain's own barrel) — enforce rule 1 of §3.
    
*   Everywhere except `src/app/**`: forbid `@/app/**` imports.
    
*   Forbid `@/views/**`, `@/session/**`, `@/api/profiles` permanently (dead-path tripwire).
    
*   `src/api/**`, `src/lib/**`, `src/components/**`: forbid `@/domains/**` (dependency direction).
    

If ESLint proves too blunt, escalate to dependency-cruiser — but only if needed (repo prefers  
the lighter tool; no new deps without `npx expo install` discipline).

## 8. Per-phase verification checklist

```bash
cd src/mobile
npx tsc --noEmit                            # must exit 0
npx expo lint                               # must exit 0
npx expo export --platform android          # must EXIT_0
grep -rn "@/views/" src/ || echo OK         # after phases 2–4: zero
grep -rn "@/session/" src/ || echo OK       # after phase 1: zero
grep -rn "@/api/profiles" src/ || echo OK   # after phase 3: zero
git log --follow --stat -- src/mobile/src/domains/profiles/profiles.ts  # history preserved
```

Manual smoke (phase 5, once): dev build boots, public slice renders (landing/login/about/  
profiles), gated tabs render, sign-in handoff still opens the OAuth URL.

## 9. Risks & mitigations

| Risk | Mitigation |
| --- | --- |
| Git history lost on moves | `git mv` only (precedent: `0781561` preserved history the same way) |
| Missed import specifier | tsc gate per commit + grep tripwires; `@/` alias unchanged so misses are hard errors, not silent runtime breaks |
| Case-sensitivity drift (mac dev vs Linux CI) | moves scripted in one commit each; CI export run catches case errors |
| Conflicts with other work on `src/mobile/` | keep phases small and land promptly; coordinate with #83 (already +22,180 lines) — prefer landing this on top of #83 rather than in parallel |
| Re-litigating the `0781561` flatten decision | Plan §2 D2 states the distinction explicitly: view _nesting_ was removed because it added indirection; domain folders own full vertical slices. Flag for operator sign-off before Phase 1 (Open Question 1) |
| Expo Router surprises | `src/app/` untouched; only non-route modules move; `expo export` proves route resolution each phase |

## 10. Out of scope

*   Renaming routes or changing any URL.
    
*   Implementing gated screens (they keep rendering their current placeholders).
    
*   Extracting `i18n/strings.ts` into per-domain catalogs.
    
*   Adding tests (existing test scripts under root `utils/scripts/` are untouched).
    
*   Web app (`src/frontend/`) — its flat-ish layout is a separate future discussion.
    

## 11. Open questions for the operator

1.  **Sign-off on direction:** confirm domain-first (`src/domains/<domain>/`) is wanted given  
    `0781561` recently flattened the opposite nesting — or prefer a lighter variant (split  
    `api/` only, keep `views/` flat)? If a different folder name is still preferred (the  
    operator floated "domain pages"), say so — only the D2 label changes; the structure,  
    move map, and rollout stay identical.
    
2.  **Landing placement:** `domains/landing/` (single-file domain) vs folding  
    `landing-view.tsx` into an `auth`/`public` domain alongside login? (Plan assumes separate.)
    
3.  **Barrels + ESLint now vs later:** enforce guardrails in Phase 5, or land moves first and  
    add rules in a follow-up?
    
4.  **Vehicle:** commits on top of PR #83's branch, or a follow-up PR after #83 merges?  
    (Recommendation: follow-up PR after merge — #83 is already very large.)