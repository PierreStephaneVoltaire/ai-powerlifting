# ADR 0029 — Edge SSO Gate for `chat.nolift.training`

**Status** Proposed · **Date** 2026-12-18 · **Amends** ADR 0028

## Context

ADR 0028 puts LobeHub behind Authentik SSO, but the only enforcement is LobeHub's own NextAuth check inside its API calls. The `chat` HTTPRoute (`deploy/argocd/network/routes.yaml`) forwards every request straight to the KEDA interceptor with no gate in front of it.

Verified against the live cluster on 2026-12-18 with a cookie-less headless browser:

- `/` redirects to `/chat` and the full chat UI renders. There is no redirect to Authentik.
- `config.getGlobalConfig` and the marketplace list are readable anonymously. The global config discloses the enabled providers and model lists.
- Every user-scoped call (`session.getSessions`, `user.getUserState`, `aiChat.sendMessageInServer`) and the model proxy (`/webapi/chat/openai`) return `401`. Models and MCP tools are not reachable anonymously.

So there is no data or spend exposure today, but "only reachable through Authentik SSO" is not enforced at the edge. It depends on every LobeHub route continuing to check the session, and every unauthenticated route (config, marketplace, future additions on upgrade) is public. The app and portal routes already follow the stricter pattern: `oauth2-proxy` in front of the upstream.

## Decision

Put a dedicated `oauth2-proxy` instance in front of `chat.nolift.training`. Anonymous requests are redirected to Authentik before any byte of LobeHub is served. LobeHub keeps its own NextAuth login: the Authentik session already exists after the edge gate, so that second hop is silent, and LobeHub still gets its own user identity.

### 1. Dedicated `oauth2-proxy-chat` instance

- New Deployment/Service/ServiceAccount `oauth2-proxy-chat` in `powerlifting`, modelled on `deploy/argocd/app/oauth2-proxy.yaml`.
- Not shared with the portal instance. That instance has a fixed `--redirect-url` for the portal domain, portal-specific `--api-route`/`--skip-auth-route` rules, and a different client.
- Key arguments:
  - `--provider=oidc`, issuer `https://auth.nolift.training/application/o/nolift-chat-edge/`
  - `--redirect-url=https://chat.nolift.training/oauth2/callback`
  - `--upstream=http://keda-add-ons-http-interceptor-proxy.keda.svc.cluster.local:8080/`
  - `--cookie-name=__Host-pl_chat_oauth2_proxy`, `--cookie-secure=true`, `--cookie-httponly=true`, `--cookie-samesite=lax`
  - `--session-store-type=redis` against `pl-valkey`
  - `--code-challenge-method=S256`, `--skip-provider-button=true`, `--reverse-proxy=true`
  - `--upstream-timeout=300s` (covers the 110 s KEDA cold start plus streaming responses) and `--pass-authorization-header=false` (LobeHub must never receive a forwarded token)
- No `--skip-auth-route` for `/`, `/chat`, `/trpc/*`, `/webapi/*`, `/api/auth/*` or any static asset. LobeHub's `/api/auth/callback/authentik` stays gated: the browser reaches it after Authentik with the edge cookie already set.

### 2. Route changes (`routes.yaml`)

- `chat` HTTPRoute keeps the `X-NoLift-Route: lobechat` header modifier and the `chat-headers` SnippetsFilter, but its backend becomes `oauth2-proxy-chat:4180` instead of the interceptor.
- A `/oauth2` prefix rule routes to the same Service so the proxy's own endpoints (`/oauth2/start`, `/oauth2/callback`) work.
- oauth2-proxy forwards request headers, so the route header reaches the interceptor and the existing `lobechat-wake` `InterceptorRoute` is unchanged.

### 3. Authentik

- New OAuth2 provider and application `nolift-chat-edge` in `deploy/terraform/k8s/core/lobechat_identity.tf`, redirect URI `https://chat.nolift.training/oauth2/callback` (strict), bound to the same `litellm_users` expression policy as `nolift-lobechat`. A separate client keeps the edge cookie, token lifetime and revocation independent of LobeHub's OIDC client.
- Client ID/secret and the oauth2-proxy cookie secret are generated in Terraform, stored in SSM under `/powerlifting/lobechat/edge_{client_id,client_secret,cookie_secret}`, and pulled into a Kubernetes Secret by `k8s/app`, per ADR 0028. No manual secrets.
- Verify the live `litellm_users` policy and the `lobechat_users` binding while implementing. The Terraform binds the app to the policy, but it has not been inspected live, so "who can sign in" is still unconfirmed.

### 4. Mesh and network

- `deploy/argocd/app/mesh.yaml`: add `cluster.local/ns/powerlifting/sa/oauth2-proxy-chat` to the `keda-interceptor` AuthorizationPolicy principals (port 8080). `lobechat-edge-only` is unchanged, since it still sees the interceptor as the caller.
- `deploy/argocd/app/network-policy.yaml`: `oauth2-proxy-chat` egress only to the KEDA interceptor (8080), `pl-valkey` (6379), `authentik-server` (80/443 via the existing external route) and `kube-dns`.
- `deploy/argocd/app/external-egress.yaml` follows the existing `oauth2-proxy` entries.

### 5. Non-browser clients

The edge gate rejects clients that cannot complete a browser redirect. ADR 0028's `lh` CLI Execution Device and any coding-harness or MCP client that talks to `chat.nolift.training` would be blocked.

- Before implementing, identify the exact paths those clients call on the LobeHub domain.
- Allow them with `--skip-auth-route=<METHOD>=<regex>` only for those paths, and only where LobeHub authenticates them itself with a bearer or device token. Anything that is not self-authenticating stays gated.
- If an `lh` path cannot be narrowed safely, move it to a separate hostname that does not carry the browser UI.

## Consequences

- **Positive:** an unauthenticated request receives a redirect to Authentik and nothing from LobeHub, including config, marketplace and static bundles. Future LobeHub upgrades cannot silently add a public route. The edge gate and LobeHub's own check are two independent layers.
- **Negative:** one more pod (about 20 Mi, always on) plus its Terraform/SSM/Authentik resources. A cold start now passes through oauth2-proxy before reaching the interceptor, but this adds no wake time, since the interceptor still triggers the scale-up. One extra silent OIDC hop on first login.
- **Risk:** the `lh` Execution Device and other non-browser clients (section 5) are the main regression risk and must be tested before cutover.
- **Rollback:** point the `chat` HTTPRoute backend back at the interceptor. No state is stored by the gate besides Valkey sessions.

## Implementation Plan

1. **Authentik + SSM (`deploy/terraform/k8s/core/lobechat_identity.tf`, `deploy/terraform/k8s/app/`):** add the `nolift-chat-edge` provider, application and `litellm_users` binding; generate and store the edge secrets in SSM and sync them to a Kubernetes Secret.
2. **Deploy `oauth2-proxy-chat` (`deploy/argocd/app/oauth2-proxy-chat.yaml`, `service-accounts.yaml`, `kustomization.yaml`, `mesh.yaml`, `network-policy.yaml`, `external-egress.yaml`):** Deployment, Service and mesh/network allowances. Verify it is healthy before any route change.
3. **Identify non-browser clients:** enumerate the paths used by `lh` and the coding harness, then add narrowly scoped `--skip-auth-route` entries or a separate hostname.
4. **Cut over the route (`deploy/argocd/network/routes.yaml`):** `chat` backend → `oauth2-proxy-chat`, add the `/oauth2` rule.
5. **Verify with a cookie-less client:** `/`, `/chat`, `/api/auth/session`, `/trpc/lambda/config.getGlobalConfig` and `/webapi/*` must all return a redirect to `auth.nolift.training`. An authenticated browser must reach the chat UI and send a message. The `lh` device must still connect.
6. **Update `docs/ARCHITECTURE.md`** with the edge gate, and mark ADR 0028's "HTTPS Ingress" bullet as amended by this ADR.
