# ADR 0030: Unified Thin MCP Facade, LiteLLM Proxy, and Authentik Token Auth

- **Status**: Proposed
- **Date**: 2026-12-20
- **Supersedes (for external & LobeHub MCP access)**: Direct per-domain `/mcp` registration in LiteLLM for non-assistant callers
- **Related**: ADR 0008 (Signed Job Identity), ADR 0028 (LobeHub Engineering Assistant), ADR 0029 (LobeChat Edge SSO Gate)

## Context

Three requirements need to work together without weakening backend tenant isolation or handrolling auth:

1. **Core app works unchanged**: `powerlifting-app-backend`, frontend, and mobile continue calling domain services via `POST http://pl-<domain>:8000/operations/<op>`.
2. **LobeHub acts as both web assistant and Discord bot**: LobeHub needs to call athlete operations (next workout, analytics, sessions, programs) using the user's identity so it can replace the bespoke `src/services/coach_discord` relay.
3. **Third-party agent access with expiring tokens**: External agents (e.g., Gemini, Claude, custom scripts) need a single MCP base URL and a short-lived, revocable, expiring token scoped to an athlete or virtual user — without handrolling token tables, signing keys, or expiry logic.

Exposing 12+ individual domain `/mcp` servers directly to LobeHub failed because:
- Domain `/mcp` endpoints enforce ADR-0008 ES256 job tokens minted by `pl-assistant`, which LobeHub and external clients do not possess.
- Scale-to-zero domain services (KEDA HTTP add-on) require `/__wake` handling.
- `analytics` and `rankings` were omitted from `litellm_mcp_domains`.

## Decision

1. **Single thin MCP facade on `pl-assistant` (`/mcp` + `/.well-known/oauth-protected-resource`)**:
   - Auto-loads all 182 operation schemas directly from `/operations/*.json` (`src/services/operations/*.json`, already packaged into `if-powerlifting-assistant` by Packer and watched by `ci_matrix.py`).
   - Dispatches directly to `POST http://pl-<domain>.powerlifting.svc.cluster.local:8000/operations/<op>` (no MCP-in-front-of-MCP hop).
   - Handles KEDA `/__wake` transparently when a domain service is scaled to zero.

2. **Proxied through LiteLLM (`nolift` MCP upstream)**:
   - LiteLLM registers a single `nolift` MCP server pointing to `http://pl-assistant.powerlifting.svc.cluster.local:8000/mcp` with `extra_headers = ["authorization"]`.
   - Preserves centralized AI observability, tool-call logging, and token/virtual-key accounting.
   - `lobechat` virtual key switches from 12 broken domain MCP servers to `["nolift", "github", "knowledge"]`.

3. **Authentik as the sole token authority (zero handrolled tokens)**:
   - New `authentik_provider_oauth2.mcp` (`client_id = "nolift-mcp"`) with short-lived access tokens (`minutes=60`) and existing scope mappings (`openid`, `email`, `profile`, `powerlifting_groups`, `powerlifting_roles`, `verified_discord_subjects`).
   - `pl-assistant` verifies the forwarded `Authorization: Bearer <jwt>` against Authentik's JWKS (`iss`, `aud`, `exp`, `sub`).
   - Resolves `{person, athlete}` via `POST http://pl-profile:8000/operations/identity_resolve` (same path as `powerlifting-app-backend`) and enforces per-operation authorization via `POST http://pl-profile:8000/operations/access_context` before dispatching to any domain service.
   - For third-party agents, create an Authentik service account (virtual user) with an expiring token/app-password or OAuth2 client grant, mapped in `pl-profile` with scoped athlete permissions.

4. **Retire `pl-coach-discord` in favor of LobeHub's Discord bot integration**:
   - Reuse the existing Discord application (`discord_client_id`, `discord_client_secret`, `discord_bot_token` already managed in Terraform/SSM).
   - Update Discord Developer Portal callback/interaction URLs to point to LobeHub / `lobehub-gateway` after validating live MCP tool calls.

## Consequences

- **Positive**: One MCP endpoint, auto-synced schemas from `src/services/operations/*.json`, zero handrolled token crypto/storage, full LiteLLM observability, backend cross-user isolation intact, and retirement of `src/services/coach_discord`.
- **Negative / Trade-offs**: `pl-assistant` becomes the single MCP ingress for LobeHub and external agents (mitigated by existing 4-replica `pl-assistant` deployment and Istio `AuthorizationPolicy` restricting `sa/litellm` to `/mcp` and `/.well-known/oauth-protected-resource`).
