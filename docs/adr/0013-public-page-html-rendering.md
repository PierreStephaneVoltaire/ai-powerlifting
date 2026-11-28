# ADR 0013 — Server-rendered HTML for public pages and dynamic sitemap

**Status** Proposed · **Date** 2026-11-28

## Context

The public surface of NoLift consists of four unauthenticated routes — `/`, `/about`, `/profiles`, and `/profiles/:nickname` — alongside `/robots.txt`, `/llms.txt`, `/openapi.json`, and `/sitemap.xml`. All remaining routes belong to the authenticated portal and are disallowed in `robots.txt`.

`powerlifting-app-frontend` currently runs `serve -s /app/dist -l 3001`, which returns the same static Vite SPA shell (`<div id="root"></div>`) for every HTML route. Route-specific `<title>`, `<meta name="description">`, canonical URLs, and JSON-LD (`usePageMeta`) are only injected after JavaScript executes. Most AI web fetchers and crawlers (`ChatGPT-User`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`) as well as social-card scrapers do not execute JavaScript, so they receive empty body markup and cannot read `/about` or individual `/profiles/:nickname` pages.

Two secondary gaps compound this:

- `/sitemap.xml` is a static file in `src/frontend/public/sitemap.xml` listing only `/`, `/about`, and `/profiles`; individual public `/profiles/{nickname}` pages are never advertised to crawlers.
- Even though `/llms.txt`, `/openapi.json`, and public `GET /api/profiles/*` endpoints return `HTTP 200`, AI web readers given a page URL fetch that HTML URL directly rather than translating it into API calls. `/about` has no JSON endpoint, and published-domain API reads require the `X-Selected-Athlete-Pk` header, which standard web-fetch tools do not send.

## Decision

Replace `serve -s /app/dist` in `powerlifting-app-frontend` (already built on `node:20-alpine`) with a lightweight Node HTTP server that serves static assets from `/app/dist` as before, serves the plain SPA shell for authenticated routes, and injects complete semantic HTML and per-route metadata into the initial HTTP response for the four public routes and `/sitemap.xml`.

### 1. Public route rendering

- **Static public pages (`/` and `/about`)**: Pre-render semantic HTML fragments and `<head>` metadata at frontend build time from the same shared content modules used by the React pages (including `FORMULA_DESCRIPTIONS` and `CAPTURED_DATA_ITEMS`), so crawler-visible content cannot drift from the UI.
- **Public profile directory (`/profiles`)**: Fetch public profiles on request via `GET /api/profiles/search` and render a semantic directory with display names, handles, roles, federations, weight classes, approved tags, and `<a href="/profiles/{nickname}">` links so crawlers can discover profiles without JavaScript.
- **Public lifter profiles (`/profiles/:nickname`)**: Fetch `GET /api/profiles/{nickname}` (and, when enabled by the Athlete's publication flags, read-only published summary/block context) and render semantic HTML (`<h1>`, bio, roles, federations, weight class, approved tags, published lift totals/DOTS, published lift profiles, lift video catalog, and published training/analysis summaries) plus `ProfilePage` JSON-LD and Open Graph tags. Private or unknown nicknames return `HTTP 404` with `noindex` metadata rather than a soft-200 SPA shell.
- **Dynamic `/sitemap.xml`**: Generate the sitemap on request (with a short in-memory TTL cache) from the static public routes (`/`, `/about`, `/profiles`) plus every public `/profiles/{nickname}` returned by paginated `GET /api/profiles/search`. Derive canonical URLs from the deployment's configured `APP_DOMAIN` rather than a hardcoded host.

### 2. No React SSR hydration and no User-Agent cloaking

- Every client — browsers, search engines, AI fetchers, and social scrapers — receives the same initial HTML for public routes. There is no User-Agent branching.
- In browsers, React continues to mount via `createRoot(document.getElementById('root')!).render(...)`, cleanly replacing the server-injected semantic markup inside `#root` once the bundle loads. No `hydrateRoot`, Mantine SSR style extraction, or full-app SSR framework is introduced.
- Keep initial server-injected markup lightly styled (or matched to the dark theme background) so real browsers do not flash unstyled light content before React mounts.

### 3. Preserving the ADR 0006 trust boundary

Per ADR 0006, `powerlifting-app-backend` accepts traffic only from `oauth2-proxy` (`powerlifting-app-backend-oauth2-proxy-only`), and any workload allowed to call domain services (`pl-*`) can assert an acting Person. This ADR keeps that boundary intact:

- `powerlifting-app-frontend` is **never** allowed to call `powerlifting-app-backend` or any `pl-*` domain service directly.
- Instead, `powerlifting-app-frontend` sends internal read-only `GET /api/...` requests to `http://oauth2-proxy.powerlifting.svc.cluster.local:4180`, where `oauth2-proxy` already permits unauthenticated `GET /api/` traffic (`--skip-auth-route=GET=^/api/`) and strips untrusted identity headers before forwarding to `powerlifting-app-backend`.
- The frontend server **never** forwards incoming `Cookie`, `Authorization`, `X-Auth-Request-*`, or arbitrary client headers on these internal fetches; every SSR data fetch is strictly anonymous and passes through the backend's existing public-visibility checks and private-note stripping.
- Update `deploy/argocd/app/mesh.yaml` (expand the `oauth2-proxy` `AuthorizationPolicy` to include `cluster.local/ns/powerlifting/sa/powerlifting-app-frontend` on port `4180`) and `deploy/argocd/app/network-policy.yaml` (allow `powerlifting-app-frontend` egress to `oauth2-proxy` over mesh port `15008` and corresponding `oauth2-proxy` ingress).
- Bound internal fetches with a short timeout (e.g., 2–3 seconds) and fall back to serving the static SPA shell on upstream error so browser navigation never breaks during backend restarts.

### 4. Caching

- Dynamic profile HTML and `/sitemap.xml` may use a short in-memory TTL cache (e.g., 60–300 seconds) and matching `Cache-Control` headers (`public, max-age=60, stale-while-revalidate=300`) to avoid repeated backend fan-out during crawler bursts.
- Private/authenticated routes remain `Cache-Control: no-cache` and bypass HTML injection completely.

## Alternatives considered

- **Full Vite React SSR (`renderToString` + `hydrateRoot`) or Next.js migration**: Rejected. More than 35 routes are authenticated and disallowed from indexing; paying full SSR and Mantine/Zustand/PWA hydration complexity for four public routes is disproportionate.
- **Headless browser prerendering (Playwright sidecar / Prerender.io / Cloudflare Browser Rendering)**: Rejected. Adds substantial memory/CPU or an external dependency, increases tail latency on cold fetches, and typically relies on User-Agent detection, which breaks as new AI crawlers appear and risks cloaking issues.
- **Markdown-only endpoints (`/about.md`, `/profiles/:nickname.md`) without HTML rendering**: Rejected as a standalone solution. AI assistants visiting a canonical URL request that URL expecting HTML. Optional `Accept: text/markdown` content negotiation or `.md` endpoints can be layered onto the same frontend Node server later if desired.
- **Serving public HTML from `powerlifting-app-backend` or calling `pl-profile` directly**: Rejected. Coupling frontend HTML and asset delivery into the API service tangles deployments, and granting the frontend direct access to `powerlifting-app-backend` or `pl-*` services weakens ADR 0006.

## Consequences

- AI readers (`ChatGPT-User`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`), search engines, and social-preview scrapers immediately see full semantic content, accurate `<title>`/Open Graph/canonical tags, and JSON-LD on `/`, `/about`, `/profiles`, and `/profiles/:nickname`, and discover all public profiles via `/sitemap.xml`.
- No new pods, databases, or browser runtimes are added; `powerlifting-app-frontend` stays within its existing `node:20-alpine` container and resource envelope.
- A compromised `powerlifting-app-frontend` pod still cannot impersonate any Person or read private data because it can reach `powerlifting-app-backend` only anonymously through `oauth2-proxy`.
- Public profile HTML templates must be kept aligned with `ProfilePage` and `ProfilesPage` when new public fields are introduced (mitigated by sharing types/constants and keeping templates focused on semantic text rather than visual layout).
- Making a public profile private takes effect on server-rendered HTML and `/sitemap.xml` once the short TTL cache expires (within minutes), while `/api` reads enforce privacy immediately.
- `powerlifting-app-frontend` requires `APP_DOMAIN` (or equivalent canonical origin env var) in its Kubernetes deployment manifest alongside the `mesh.yaml` and `network-policy.yaml` updates.
