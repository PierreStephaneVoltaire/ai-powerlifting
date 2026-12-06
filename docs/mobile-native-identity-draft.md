# Native Identity Design Draft — ADR 0022 Task 3 (proposal for review)

**Status: DRAFT for operator review. No live changes made by this document.**

## Current state (verified against the repo)

Browser chain: edge Gateway → `powerlifting-app` HTTPRoute (`deploy/argocd/network/routes.yaml`, host annotation `nolift.io/hostname: app`) → `oauth2-proxy` (`--redirect-url=https://$(APP_DOMAIN)/oauth2/callback`, `--skip-provider-button=true`, upstream = `keda-add-ons-http-interceptor-proxy`) → backend. `requireSameOrigin` (`src/backend/src/middleware/meshAuth.ts`) enforces the portal Origin on unsafe methods; `identityFromToken` (`src/backend/src/auth/oidcIdentity.ts`) validates a proxy-supplied ID token (iss == `AUTHENTIK_ISSUER_URL`, aud contains `AUTHENTIK_CLIENT_ID`, exp, sub) and resolves the Person via the `identity_resolve` operation. Mesh edge policy (`deploy/argocd/app/mesh.yaml`) admits only the cloudflared principal.

The browser token is an **ID token** with client-id audience. A native public client will get an **access token** whose claims (azp, scope, aud) must be proven against the real Authentik configuration before any trust decision — per the ADR this is the integration gate.

## Proposal

### 1. Authentik native OIDC client (per environment)

- Public client, no secret. Flow: authorization code + mandatory PKCE S256.
- Redirect URIs: dev bootstrap `training.nolift.mobile:/oauth2/callback` (exact); distributed builds add app-claimed HTTPS links with iOS Associated Domains (`webcredentials` + `applinks`) and Android App Links for the chosen callback host.
- Reuse the portal's existing authorization/enrollment/MFA/Discord-source flows and subject mappings. **Subject mode must match the portal provider** (see identity continuity below).
- Property mapping: standard claims plus `groups`, `roles`, `discord_subjects`, and an explicit access scope claim (e.g. `scope: nolift_api`) so the native verifier can bind the audience.
- Short-lived access token; refresh token enabled with rotation per the current Authentik config.

### 2. Dedicated native API ingress

- New HTTPRoute on the edge Gateway, host `api.nolift.training` (or a path prefix behind the existing host if the operator prefers fewer DNS records), routing **directly to the `backend` service** (`deploy/argocd/app/powerlifting-app-backend.yaml`) — bypassing oauth2-proxy and the KEDA interceptor proxy.
- The backend gains a second listener/mount (or an env-gated middleware chain) that:
  - strips any caller-supplied identity assertion headers and cookies before anything else,
  - verifies the bearer access token with an established OIDC verifier (JWKS from the allowlisted issuer, rotating keys): signature, alg allowlist, iss, aud bound to the native client id, exp/nbf, sub presence, and the dedicated scope,
  - on success constructs the **same verified request context** (`identity_resolve` → settings/permissions) the browser path uses, so domain routes are unchanged,
  - denies anonymous private reads/writes and rejects the browser cookie path entirely on this listener.
- Browser deployment/ingress keeps cookie + proxy validation + header stripping + Origin policy untouched. Mesh policy: the native listener gets a narrow AuthorizationPolicy (only the edge gateway principal for the new host); no request-header- or client-Origin-selected trust modes.
- Public native discovery (search/profiles/tags/federations GETs) may keep calling the existing public endpoints; all private calls go over the new verified entry.

### 3. Token lifecycle on device

- Access token kept in memory only; refresh token in Expo SecureStore; refresh serialized across callers; rotated credential replaced before releasing waiting requests.
- 401/403/revoked grant/role change/account change → invalidate affected cached screens before any other Person's UI is shown.
- Retry safe reads once after successful refresh; replay mutations only when idempotency/revision semantics are proven (ADR offline rules).
- Logout: clear credentials, cancel work, purge private cache, attempt provider revocation, show account chooser next login.

### 4. Identity continuity gate (blocking)

Two Authentik providers can emit different issuers or subject modes for the same human. Before enabling native enrollment:
1. Configure the native provider with the **existing stable subject** (same sub as the portal provider).
2. In staging, inspect the verified (issuer, sub) pair for an Authentik-only account and a Discord-linked account.
3. If they match under the agreed mode: canonicalize the allowlisted native issuer into the portal identity namespace **after** validation at the native boundary (identity pointers use issuer+subject — see `src/services/profile/internal/service/identity.go`).
4. If they differ: **stop** and design verified identity linking first. No email/display-name matching.

### 5. Integration evidence checklist (ADR "Integration evidence")

On a signed preview per OS: sign in → `GET /api/auth/me` → read a protected Session → authorized reversible edit on a disposable fixture → observe in browser. Plus: refresh after backgrounding; cancellation; expired grant; revoked credential; wrong audience; ID token presented as access token (must fail); sign-out/relaunch; issuer key rotation; provider/network outage; stale responses after switching Athlete; denial for unsigned caller identity headers. Re-run browser flow + public profile + protected mutation + anonymous access. Staging only for provider changes; the APK job never mutates the live cluster.

## Open questions for the operator

1. Native API host: dedicated subdomain (`api.nolift.training`) vs path prefix on the existing app host?
2. Which Authentik provider/object will host the native client (existing provider vs new provider with same subject mapping)?
3. Refresh token lifetime/rotation policy to verify against the live Authentik config.
4. Whether the native ingress ships behind the same Cloudflare tunnel edge Gateway (recommended) or a separate listener.
5. Staging deployment target for the provider changes and identity-continuity inspection.

## Next steps once approved

1. Register the native client in Authentik (staging first) with the mapping above.
2. Implement the backend native listener + verifier middleware (new module under `src/backend/src/auth/`, e.g. `nativeAuth.ts`, mirroring `meshAuth.ts` structure) with unit tests for the claim matrix (positive + negative, real access and ID tokens).
3. Add the native HTTPRoute + mesh policy to `deploy/argocd/` (Argo-managed; operator applies).
4. Wire the app: `expo-auth-session` redirect flow replacing the current `browserHandoffAdapter`, callback route `/auth/callback`, SecureStore refresh storage.
5. Run the evidence checklist on both platforms; record results in the brief.