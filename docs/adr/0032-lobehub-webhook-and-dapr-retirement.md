# ADR 0032: LobeHub Custom Webhook, Per-User `nolift-mcp` OAuth, and Full Dapr/`pl-assistant` Retirement

- **Status:** Accepted
- **Date:** 2026-12-26
- **Supersedes:** Conflicting sections of [ADR 0031](0031-lobehub-migration-and-dapr-retirement.md) (specifically §3.2, §3.3, §3.4, §3.5, and conflicting parts of §3.1, §3.6, §4, and §5 as mapped below); finalizes retirement of ADR 0007 and ADR 0025 Phase B
- **Immutability note:** `docs/adr/0031-lobehub-migration-and-dapr-retirement.md` is kept unchanged on disk as historical record.

## 1. Context

ADR 0031 proposed migrating off Dapr and `pl-assistant` by deploying a separate isolated `lobechat-coach` runtime, adding custom bidirectional webhook sync across seven generic fork gaps, moving the five structured domain batch pipelines (`imports`, `analytics-ai`, `templates`, `glossary`, `lift_profiles`) to direct LiteLLM `/v1/responses` calls, and routing Discord replies back into portal thread history.

Following operator review, NoLift locks a simpler target architecture that keeps the existing web and mobile assistant UIs unchanged, uses LobeHub's built-in Custom Webhook channel to invoke a single normal LobeHub agent with subagent delegation, keeps all five domain jobs on that LobeHub agent with tools and `nolift` MCP attached, uses one-time per-user Authentik OAuth authorization with refresh tokens for `nolift-mcp`, hands Discord messaging to native LobeHub Discord with wake-prompt scope only, and fully retires Dapr and `pl-assistant` without patching `pl-assistant` `allowed_routes`.

## 2. Locked Operator Decisions (Verbatim)

The following six decisions are locked verbatim and govern all implementation PRs:

1. Keep existing web and mobile assistant UI unchanged; portal backend authenticates caller, runs LiteLLM guardrails (pl-content-filter, pl-risk-judge via POST /guardrails/apply_guardrail with an authorized backend key), then sends prompt to one normal LobeHub agent (operator chooses hetero CLI or native env) via LobeHub built-in Custom Webhook channel (POST /api/agent/webhooks/custom/<botId>) delegating to LobeHub subagents; models stay in LiteLLM.
2. One-time per-user Authentik OAuth authorization (nolift-mcp, authorization_code + refresh_token) so long operations (10+ min analytics) do not time out while staying strictly scoped to the signed-in user.
3. Pull and sync from the same LobeHub topic so history, /clear, and /compact keep working.
4. All 5 domain jobs (imports, analytics-ai, templates, glossary, lift_profiles) pass prompts to the single LobeHub agent with tools and nolift MCP attached (do NOT move them to direct LiteLLM).
5. Native LobeHub Discord handles Discord messaging with wake-prompt scope only (no LiteLLM guardrail check before native Discord messages); remove pl-coach-discord leftovers and portal Discord thread history, while keeping Authentik Discord identity and pl-profile Discord avatar lookup untouched.
6. Fully retire Dapr and pl-assistant (no patching pl-assistant allowed_routes); keep Cluster/assistant-postgres for Database/lobechat; lobehub-sandbox is out of scope.

## 3. Reconciliation With ADR 0031

| ADR 0031 Section | Status Under ADR 0032 | What Changes |
| --- | --- | --- |
| §1 Context | Retained | Historical problem statement remains valid context. |
| §2 Complete Dapr & `pl-assistant` Inventory | Retained | Resource inventory remains the retirement checklist baseline. |
| §3.1 Extract Stateless `pl-mcp-facade` | Retained (amended by Decision 6) | Extract stateless Dapr-free, Postgres-free `pl-mcp-facade`. Do not patch `pl-assistant` `allowed_routes`; fully retire Dapr and `pl-assistant`. |
| §3.2 Coach Agent & Skills / Domain Batch Pipelines | **Superseded** by Decisions 1 and 4 | Do not deploy a separate `lobechat-coach` runtime and do not move `imports`, `analytics-ai`, `templates`, `glossary`, or `lift_profiles` to direct LiteLLM `/v1/responses`. Portal backend runs LiteLLM guardrails (`pl-content-filter`, `pl-risk-judge` via `POST /guardrails/apply_guardrail` with an authorized backend key), then sends prompts to one normal LobeHub agent (operator chooses hetero CLI or native env) via `POST /api/agent/webhooks/custom/<botId>` delegating to LobeHub subagents; models stay in LiteLLM. All 5 domain jobs pass prompts to that single LobeHub agent with tools and `nolift` MCP attached. |
| §3.3 Bidirectional Webhook Topic Sync & Fork Gaps | **Superseded** by Decisions 1, 3, and 5 | Use LobeHub's built-in Custom Webhook channel (`POST /api/agent/webhooks/custom/<botId>`) instead of a custom `lobechat-coach` bidirectional webhook surface. Pull and sync from the same LobeHub topic so history, `/clear`, and `/compact` keep working. Remove portal Discord thread history. Keep existing web and mobile assistant UI unchanged. |
| §3.4 Discord & IF via Facade & Operations | **Superseded** by Decision 5 (Discord portion) | Native LobeHub Discord handles Discord messaging with wake-prompt scope only, with no LiteLLM guardrail check before native Discord messages. Remove `pl-coach-discord` leftovers and portal Discord thread history. Keep Authentik Discord identity and `pl-profile` Discord avatar lookup untouched. Non-Discord IF access through `pl-mcp-facade` remains valid. |
| §3.5 Scoped OIDC User Isolation & Runtime Boundary | **Superseded** by Decisions 1 and 2 | Do not require a separate `lobechat-coach` deployment, `nolift-coach-oidc` client, or mandatory RFC 8693 token exchange. Use one-time per-user Authentik OAuth authorization (`nolift-mcp`, `authorization_code` + `refresh_token`) so long operations (10+ min analytics) do not time out while staying strictly scoped to the signed-in user. Per-user strict scoping and fail-closed verification on `pl-mcp-facade` remain mandatory. |
| §3.6 Direct Specialist Routing (Supplements & Federations) | Partially superseded by Decision 1 | Non-conflicting RAG-only / no-web / fail-closed reference safety rules remain context; references to `lobechat-coach`-only routing are replaced by the single normal LobeHub agent via Custom Webhook. |
| §3.7 Loki, Tempo, Grafana OTLP & NetworkPolicy | Retained (re-targeted by Decisions 1 and 6) | Telemetry principles remain valid; target the single LobeHub deployment, LiteLLM, and `pl-mcp-facade` instead of `lobechat-coach`. |
| §4 Zero-Downtime Migration & Rollback Plan | **Superseded** where referencing `lobechat-coach`, direct LiteLLM domain jobs, or portal Discord sync | Follow Decisions 1-6. Retirement of Dapr and `pl-assistant` remains the end state while keeping `Cluster/assistant-postgres` for `Database/lobechat`. Do not patch `pl-assistant` `allowed_routes`. |
| §5 Phase 1 Spec, Validation & Approval Gates | Partially superseded (governance retained) | Replace `lobechat-coach` work items with Decisions 1-6. Read-only validation conventions, non-`feature/*` branch rules, strict Terraform scope separation (`deploy/terraform/` vs `deploy/terraform/k8s/{core,perms,network,mesh,app}`), and operator approval gates remain in force. |
| §6 Verification Addendum | Retained | Historical OTEL and fork `v2.3.11` verification facts remain unchanged context. |

## 4. Explicitly Retained and Out-of-Scope Components

- **Keep unchanged:** Existing web and mobile assistant UIs, LiteLLM model hosting, `Cluster/assistant-postgres` hosting `Database/lobechat`, Authentik Discord identity, and `pl-profile` Discord avatar lookup.
- **Remove:** Dapr, `pl-assistant` (without patching `allowed_routes`), LiteLLM A2A routes/configs, `pl-coach-discord` leftovers, and portal Discord thread history.
- **Out of scope:** `lobehub-sandbox`.

## 5. Consequences

- **Positive:** Eliminates Dapr control-plane and `pl-assistant` runtime overhead, avoids running a second LobeHub deployment, reuses built-in Custom Webhook and native Discord integrations, preserves `/clear` and `/compact` through same-topic sync, and prevents OAuth expiry during 10+ minute analytics runs via `authorization_code` + `refresh_token`.
- **Trade-offs:** Native Discord messages intentionally skip the pre-send LiteLLM guardrail check (wake-prompt scope only). The five domain jobs depend on the single LobeHub agent, its attached tools, and `nolift` MCP availability rather than bypassing LobeHub to call LiteLLM directly.
- **Operational guardrails:** All implementation PRs use non-`feature/*` branches unless explicitly approved otherwise, never push `master`, never merge PRs, and keep AWS (`deploy/terraform/`) and Kubernetes (`deploy/terraform/k8s/{core,perms,network,mesh,app}`) Terraform scopes strictly separated.
