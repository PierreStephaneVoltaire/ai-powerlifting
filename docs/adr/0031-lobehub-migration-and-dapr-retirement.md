# ADR 0031 — Migrate Dapr Durable Workflows (`pl-assistant`) to LobeHub Coach, Stateless MCP/RAG Facade, and Direct LiteLLM Inference

- **Status:** Proposed
- **Date:** 2026-12-25
- **Supersedes:** ADR 0007 (Assistant on Dapr Durable Workflows), ADR 0025 Phase B (ADK Go Domain Agents behind LiteLLM A2A)
- **Amends:** ADR 0008 (Signed Job Identity — preserved for legacy path during transition, superseded by Authentik OIDC user token verification per ADR 0030), ADR 0023 (§2 restored for direct domain inference; §4 ZDR Reference KB preserved on `pl-mcp-facade`), ADR 0028 & ADR 0029 (LobeHub multi-user isolation, webhooks, OTLP, no-web policy), ADR 0030 (moves `/mcp` facade off `pl-assistant` to stateless `pl-mcp-facade`)

## 1. Context

NoLift currently runs two overlapping conversational/agentic stacks in namespace `powerlifting`:
1. **`pl-assistant` on Dapr 1.18.10 (`dapr-system`) + ADK Go v2 + LiteLLM A2A** (`ADR 0007`, `ADR 0025`): 5 Dapr control-plane components (`dapr_operator`, `dapr_placement`, `dapr_scheduler`, `dapr_sentry`, `dapr_sidecar_injector`), a Dapr sidecar per `pl-assistant` pod, 4 Dapr workflows, 16 activities, 5 A2A domain agents, and 12 legacy per-domain MCP servers.
2. **Self-hosted LobeHub (`PierreStephaneVoltaire/lobehub`, ECR `lobehub`) + `lobehub-gateway`** (`ADR 0028`, `ADR 0029`, `ADR 0030`), backed by the `lobechat` database on `assistant-postgres`, RustFS, `pl-valkey`, Authentik OIDC, and LiteLLM.

Maintaining Dapr + ADK + A2A alongside LobeHub duplicates chat persistence, tool orchestration, HITL approvals, Discord integration, and cluster memory overhead (~1–1.5 GiB Dapr control plane + 2× `pl-assistant` replicas + Dapr sidecars) while complicating observability and single-node k3s resilience.

---

## 2. Complete Dapr & `pl-assistant` Inventory

### 2.1 Cluster Control Plane & Charts
- **Helm release:** `deploy/terraform/k8s/argocd/platform.tf#L3-L32` (`dapr`, repo `https://dapr.github.io/helm-charts/`, version `1.18.10`, namespace `dapr-system`, `prune = true`) + `AppProject` destination (`platform.tf#L406`).
- **Helm values:** `deploy/argocd/platform/dapr/values.yaml#L1-L40` (`global.ha.enabled: false`; `dapr_scheduler`, `dapr_placement`, `dapr_operator`, `dapr_sentry`, `dapr_sidecar_injector`).
- **Namespace:** `deploy/terraform/k8s/core/namespace.tf#L27-L38` (`kubernetes_namespace_v1.dapr_system`).

### 2.2 Kubernetes Manifests, Scaling, Mesh, Network & Secrets
- **Deployment / Sidecar / Dapr Component:** `deploy/argocd/app/assistant.yaml` — `Deployment/pl-assistant` (2 replicas, `if-powerlifting-assistant`, Dapr sidecar annotations lines 21–28), `Service/pl-assistant:8000`, `ServiceAccount/pl-assistant`, `VaultDynamicSecret/assistant-db` (`assistant-db-dynamic`), `Role`/`RoleBinding pl-assistant-secret-reader` (lines 277–309), and `dapr.io/v1alpha1` `Component/assistant-workflow-state` (`state.postgresql` v2, `actorStateStore: true`, lines 311–339).
- **KEDA & Idle Gate:**
  - `deploy/argocd/app/idle-scaling.yaml#L24-L47,L156-L189`: `TriggerAuthentication/nolift-assistant-work` (OpenBao `database/creds/assistant-keda-ro`) and `ScaledObject/pl-assistant`. **Critical:** all ~20 domain `ScaledObject`s in `idle-scaling.yaml` also query `assistant-postgres-rw` (`turns` + `domain_jobs`).
  - `deploy/argocd/app/idle-gate.yaml#L22,L147-L185`: `Role/nolift-idle-gate` and `initContainer/wait-spec-2` wait for `deployment/pl-assistant` (`spec.replicas=2`).
  - `deploy/argocd/app/pod-disruption-budgets.yaml#L49-L55`: `PDB/pl-assistant`.
- **Istio Ambient Mesh & NetworkPolicies:**
  - `deploy/argocd/app/mesh.yaml#L179-L265,L1348-L1368`: `pl-assistant-allowed-callers`, `pl-assistant-dapr-peers` (port 50002), `pl-assistant-waypoint-only`, `pl-assistant-a2a` (`/a2a/*` from `sa/litellm`), plus `sa/pl-assistant` in 18+ domain `AuthorizationPolicy` rules and `deploy/argocd/litellm/mesh.yaml#L14`.
  - `deploy/argocd/app/network-policy.yaml#L237-L370,L1609,L1742`: `pl-assistant-isolation` (egress to `dapr-system` ports 6500/50005/50006/50001, `assistant-postgres:5432`, `authentik:9000`, `keda:8080`, `nolift-waypoint:15008`, `kube-dns:53`, API CIDRs via `deploy/terraform/k8s/argocd/network_policy.tf#L27`).
  - `deploy/argocd/litellm/network-policy.yaml#L84-L103`: `litellm-a2a-egress` (`litellm -> pl-assistant:8000,15008`).
  - `deploy/argocd/app/external-egress.yaml#L481,L611`: `sa/pl-assistant` access to `aws-dataset` and `aws-s3vectors`.
- **OpenBao, Terraform, IAM & Packer:**
  - `deploy/argocd/app/openbao-auth.yaml#L15-L26`, `deploy/terraform/k8s/argocd/platform.tf#L190-L335` (`assistant` DB connection, `assistant-app`, `assistant-keda-ro`).
  - `deploy/terraform/k8s/app/{assistant_job_token,domain_caller_keys,litellm_mcp,litellm,argocd,network_policy}.tf`, `deploy/terraform/k8s/core/assistant_postgres.tf`, `deploy/terraform/workload_identity.tf#L47,L77,L90,L100,L242-L244`, `deploy/docker/powerlifting-assistant.pkr.hcl`.
  - **Shared CNPG Cluster Constraint:** `deploy/argocd/app/databases.yaml` (`Cluster/assistant-postgres`) also hosts LobeHub `Database/lobechat` (`deploy/argocd/lobe/database.yaml`). The CNPG cluster **stays**; only the `assistant` logical database is retired later.

### 2.3 Go `pl-assistant` Workflows, Activities, A2A & Co-Located Components (`src/services/assistant/`)
- **4 Dapr Workflows** (`internal/workflow/agent.go#L44-L55`, `types.go#L10-L14`, `domain.go#L13`): `ConversationTurn`, `SubagentTask`, `SecurityAssessment`, `DomainAgent`.
- **16 Registered Dapr Activities** (`internal/activities/deps.go#L64-L82`, `types.go#L16-L32`): `ResolveIdentity`, `MintToken`, `Guard`, `SecurityReview`, `RecordOrchestration`, `ReferenceLookup`, `History`, `ListTools`, `ModelCall`, `ToolCall`, `Propose`, `ExpireProposal`, `Commit`, `Deliver`, `DomainStep`, `DomainApproval` (`NameRetrieve` constant is unused).
- **5 A2A Domain Agents** (`internal/a2a/{domains,dapr,server}.go`, `litellm.tf#L341-L396`): `pl-imports`, `pl-analytics`, `pl-templates`, `pl-glossary`, `pl-lift_profiles` — called via `src/services/a2acall/` (Go) and `src/services/imports/src/a2a.rs` (Rust).
- **Non-Dapr components co-located in `pl-assistant` that MUST be extracted first:**
  1. `internal/mcpfacade/facade.go` (ADR 0030 `/mcp` + `/.well-known/oauth-protected-resource`, serving 182 operations from `src/services/operations/*.json`).
  2. `internal/s3vectors/client.go` + `internal/activities/{reference,supplements}.go` (ZDR S3 Vectors lookup, 8-word anti-recitation, supplement compound validation).
  3. `cmd/reference-ingest/` (`deploy/argocd/app/reference-ingest.yaml` CronJob sharing `if-powerlifting-assistant` image).
- **Portal Backend Coupling:** `src/backend/src/routes/assistant.ts` (`ASSISTANT_URL -> pl-assistant:8000`) and `src/backend/src/routes/jobs.ts` (`IF_API_URL -> pl-assistant:8000` in `deploy/argocd/app/powerlifting-app-backend.yaml#L26-L27`).

---

## 3. Target Architecture & Decisions

### 3.1 Extract Stateless `pl-mcp-facade` (Dapr-Free, Postgres-Free)
Create a lean Go service `src/services/mcp-facade` (`Deployment/pl-mcp-facade`, 2 replicas, zero Dapr sidecar, zero Postgres dependency, zero Kubernetes Secret RBAC):
- Hosts `/mcp` and `/.well-known/oauth-protected-resource` (`internal/mcpfacade`), loading all 182 schemas from `/operations/*.json` minus `internal_only` from `/permissions.json`.
- Hosts the deterministic fail-closed `reference_lookup` MCP tool (`s3vectors:QueryVectors` IAM role only; zero S3 document bucket read) and `validateSupplementCompounds()` write-boundary check.
- Dispatches directly to `http://pl-{domain}.powerlifting.svc.cluster.local:8000/operations/{op}` with transparent KEDA `/__wake`.
- Decouple `cmd/reference-ingest` into its own build target/entrypoint (`if-powerlifting-reference-ingest` or `if-powerlifting-mcp-facade` without Dapr).
- Switch LiteLLM `nolift` MCP upstream (`litellm_mcp.tf`) from `pl-assistant:8000/mcp` to `pl-mcp-facade:8000/mcp` and retire the 12 legacy per-domain `/mcp` servers + ADR 0008 ES256 job-token minting once `pl-assistant` drains.

### 3.2 Coach Agent & Skills Replacing Analysis, Estimation & Chat
- **Interactive Chat, Coaching Analysis, Ad-Hoc Estimation & HITL Proposals:** Owned by LobeHub **NoLift Coach** agent backed by LiteLLM models (`pl-coordinator`, `pl-standard`, `pl-strong`, `pl-light`), LiteLLM guardrails (`pl-content-filter`, `pl-risk-judge`), LobeHub native PostgreSQL topic/message storage (`lobechat` DB), and the `nolift` MCP server.
  - Mount/sync repo skills (`src/skills/powerlifting-math/SKILL.md`, `src/skills/powerlifting-stats/SKILL.md`, plus new `src/skills/powerlifting-coach/SKILL.md` distilled from `internal/adk/instructions/{coach-base,coach-orchestrator}.md`) into LiteLLM Skills and LobeHub Coach declarative agent config so every calculation and statistical interpretation routes through deterministic MCP tools (`pl-calculations`, `analytics.weekly`, `analytics.lifetime`, `analytics.compare`, `analyze_progression`, `analyze_rpe_drift`, `pl-rankings`, `pl-competition`).
  - Mutating MCP operations (`Mutating: true` in `permissions.json`/operation catalog) require explicit human confirmation in LobeHub (and surfaced via webhook to portal proposal cards) before `pl-mcp-facade` executes the write, preserving version checks and idempotency.
- **Structured Domain Batch Pipelines (`imports`, `analytics-ai`, `templates`, `glossary`, `lift_profiles`):** Replace `a2acall` / `a2a.rs` → LiteLLM `/a2a/pl-<domain>` → Dapr `DomainAgent` with direct LiteLLM `/v1/responses` calls using scoped model-only virtual keys, strict JSON Schema outputs, embedded/skill-sourced instructions, and per-athlete + `analysis_version` `redis-semantic` cache namespaces (`pl-valkey`). This eliminates Dapr, ADK v2, A2A, `domain-caller-key-*`, and `assistant-caller-public-keys` while keeping strict structured contracts for portal/mobile UIs.

### 3.3 Bidirectional Webhook Topic Sync & Minimal Generic Fork Gaps
- **Topic Ownership & Mapping:** LobeHub `lobechat` DB is the canonical conversation store. `powerlifting-app-backend` maps NoLift scopes (`general`, `session-design`, `template-phase`, `goals`, `supplements`, `biometrics`, `research`) and Discord channels (`powerlifting:{athlete}:discord:*`) to LobeHub `topicId`s using opaque topic metadata (`externalThreadKey`) persisted in existing DynamoDB `if-webhooks` (or a dedicated topic-map table) with `deliveryId` dedupe.
- **Portal → LobeHub:** `src/backend/src/routes/assistant.ts` (gated by `ASSISTANT_BACKEND=dapr|lobehub`) forwards authenticated user turns using the user OIDC Bearer token + `X-Idempotency-Key` + `origin: "portal"` to LobeHub headless topic API.
- **LobeHub → Portal (Webhook):** LobeHub emits signed webhooks (`POST http://powerlifting-app-backend.powerlifting.svc.cluster.local:3005/internal/webhooks/lobehub`) on `topic.message.created`, `topic.message.completed`, `topic.tool_approval.requested`, and `topic.tool_approval.resolved` with `X-LobeHub-Signature` (HMAC-SHA256 using SSM-backed shared secret), `X-LobeHub-Timestamp` (≤300s replay check), `X-LobeHub-Delivery-Id` (idempotency), and `origin` (echo suppression so portal-originated user messages are not re-broadcast). Istio `AuthorizationPolicy` restricts `/internal/webhooks/lobehub` to `cluster.local/ns/powerlifting/sa/lobechat`.
- **Minimal Generic Fork Gaps (`PierreStephaneVoltaire/lobehub`):** Limited strictly to the 7 generic capabilities listed in the summary above (no NoLift-specific logic in the fork; built via `build-push-ecr.yml` to AWS ECR `lobehub`).

### 3.4 Discord & IF via Facade & Operations
- **Discord:** Retire `pl-coach-discord` (`ADR 0030`). Reuse Terraform/SSM-managed `discord_client_id`, `discord_client_secret`, and `discord_bot_token` with LobeHub native Discord bot (`lobehub-gateway` + `lobechat`). Every Discord user must map to a verified Authentik user with linked `discord_subjects` (`identity.tf#L171-L181`); unlinked Discord IDs fail closed with a link-account prompt. Discord replies sync to portal `/assistant/history/:id` via LobeHub webhooks.
- **IF & External Agents:** Protect live `if-agent-*` / `app=if-agent-api` in `if-portals` (zero mutation). Audit and remove legacy `src/backend/src/routes/jobs.ts` (`IF_API_URL -> pl-assistant`) once confirmed unused after ADR 0023 retired `DomainJob`. All `IF` and third-party agent access to NoLift goes strictly through LiteLLM `/mcp` → `pl-mcp-facade` using expiring Authentik OAuth2 tokens (`nolift-mcp`, 60 min TTL) bound to a scoped Authentik service account/user in `pl-profile`.

### 3.5 Scoped OIDC User Isolation
- **Two Separate Access Tiers (Zero Privilege Bleed):**
  - **Operator / Engineering Tier (`litellm_users` admins only):** Access to Engineering Assistant, `ops-mcp` (`github`, `knowledge`), Execution Devices (`lh connect`), and `lobehub-sandbox`, backed by `lobechat-ops` LiteLLM virtual key.
  - **Athlete / Coach / Handler Tier (`authentik_group.pro` + portal roles):** Access strictly to NoLift Coach agent + `nolift` MCP (`lobechat-coach` LiteLLM virtual key: athlete models only, zero `pl-web`, zero `ops-mcp`, zero execution devices).
- **End-to-End Cryptographic Identity:**
  - Upgrade `nolift-lobechat` OIDC provider (or add dedicated `nolift-coach-oidc` client in `deploy/terraform/k8s/core/lobechat_identity.tf`) with `sub_mode = "hashed_user_id"`, `access_token_validity = "minutes=60"`, and scopes `openid`, `email`, `profile`, `offline_access`, `powerlifting_groups`, `powerlifting_roles`, `verified_discord_subjects` (matching `nolift-mcp`).
  - LobeHub forwards the **signed-in user own Authentik Bearer token** on every `nolift` MCP call (while passing `x-litellm-api-key` for LiteLLM key auth).
  - `pl-mcp-facade` verifies JWT signature/issuer/audience/expiry against Authentik JWKS, resolves `{person_pk, athlete_pk}` via `pl-profile /operations/identity_resolve`, enforces live `pl-profile /operations/access_context` on every tool call, overwrites/rejects conflicting athlete-scope fields in arguments, and enforces `CONTEXT.md` Private Log Note rules (`person_pk == target_athlete_pk` only).
  - Align with `ADR 0029` (`oauth2-proxy-chat` edge gate): browser routes remain edge-gated; headless Bearer/device paths use narrow `--skip-auth-route` only where LobeHub cryptographically verifies the token.

### 3.6 Deterministic Fail-Closed Supplement & Federation Routing (RAG-Only, Citations/Refusal, No Web)
Replacing `pl-assistant` legacy `useWeb()` fallback (`internal/workflow/reference.go#L61-L63`) with strict fail-closed RAG:
1. **No Web Search Anywhere on Coach / Reference Path:** Exclude `pl-web` from `lobechat-coach` LiteLLM virtual key; disable SearXNG/crawler for the Coach agent via LobeHub per-agent policy lock; remove broad internet egress (`0.0.0.0/0:80,443`) from non-admin paths or isolate SearXNG strictly to admin Engineering Assistant.
2. **Deterministic Intent Interception:** Both `powerlifting-app-backend` (for portal/mobile turns) and LobeHub Coach tool policy deterministically classify supplement (compounds, dosing, stacks, efficacy) and federation-rule (equipment approval, weigh-ins, commands, qualifying totals, rulebook) queries and force invocation of `reference_lookup` on `pl-mcp-facade`.
3. **Fail-Closed `reference_lookup` Contract (`pl-mcp-facade`):**
   - Queries AWS S3 Vectors (`powerlifting-reference` in `ca-central-1`, SigV4) with mandatory metadata filters: `scope = "supplements"` OR `scope = "federation:<id>"` + `collection` + `effective_date_epoch <= meet_date_epoch`. Missing `federation_id` returns `status: "clarification_required"` (never guesses).
   - Uses ZDR routes only: `pl-reference-embed` and `pl-reference` (`zdr: true`, `data_collection: deny`, `turn_off_message_logging: true`, `no-log`, `no-cache: true`, bypassing non-ZDR guardrails).
   - Enforces deterministic 8-word verbatim anti-recitation check (`containsPassageRecitation`).
   - **Mandatory Citations or Hard Refusal:** Returns structured `{ status: "grounded" | "refused" | "clarification_required", citations: [{ source_key, edition, effective_date }], finding, refusal_reason }`. If S3 Vectors returns 0 hits, below similarity threshold, `coverage == "none"`, ZDR error, SigV4 error, or recitation violation, returns `status: "refused"` instructing the Coach to refuse cleanly — **zero fallback to parametric memory, zero fallback to web search**.
   - Deterministic `validateSupplementCompounds()` runs on `pl-mcp-facade` for all supplement write operations (`CONTEXT.md`: individual compounds, total daily doses, no capsule/pill counts, no reporting filler).

### 3.7 Loki, Tempo, Grafana OTLP & NetworkPolicy
- **Existing Pipeline (`deploy/argocd/monitoring/`):** `otel-collector.monitoring.svc.cluster.local` (`:4317` gRPC, `:4318` HTTP/protobuf) → traces to `tempo:4317`, logs to `loki:3100/otlp`, metrics to Prometheus `:8889`; Promtail scrapes `/var/log/containers/*_powerlifting_*.log`; Grafana already correlates Loki ↔ Tempo via `trace_id`/`traceId` derived fields (`grafana.tf#L38-L55`).
- **Required Changes:**
  1. **Add OTLP NetworkPolicy Egress** (`namespaceSelector: kubernetes.io/metadata.name=monitoring`, `podSelector: app=otel-collector`, TCP `4317` & `4318`) to `lobechat-isolation` and `lobehub-gateway-isolation` (`deploy/argocd/lobe/network-policy.yaml`), `litellm-isolation` (`deploy/argocd/litellm/network-policy.yaml`), and `pl-mcp-facade-isolation` (`deploy/argocd/app/network-policy.yaml`).
  2. **Add Webhook & Backend Mesh/NetPol:** Allow `powerlifting-app-backend -> lobechat:3210` and `lobechat -> powerlifting-app-backend:3005` (`/internal/webhooks/lobehub` only) in `lobe/network-policy.yaml`, `app/network-policy.yaml`, `lobe/mesh.yaml`, and `app/mesh.yaml`.
  3. **Wire OTLP Env Vars:** Set `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector.monitoring.svc.cluster.local:4318`, and `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` on `pl-mcp-facade`, `lobechat`, `lobehub-gateway`, and LiteLLM (`callbacks: ["otel"]`) so Tempo traces span `backend/discord -> lobechat -> litellm -> pl-mcp-facade -> pl-<domain>`.
  4. **ZDR Redaction in Telemetry:** Never log or attach retrieved S3 Vectors passage text or `pl-reference*` prompts/completions to OTLP span attributes or Loki logs; emit only `{scope, collection, status, coverage, latency_ms, citation_count, trace_id}`.
  5. **Grafana Dashboard (`deploy/terraform/k8s/core/dashboards/ai-calls.json`):** Add panels for `pl-mcp-facade` tool call latency/denials, `reference_lookup` grounded vs. refused counts, LobeHub Coach error/latency, and webhook delivery lag.

---

## 4. Zero-Downtime Migration & Rollback Plan

| Phase | Scope | Exit Bar | Instant Rollback |
|---|---|---|---|
| **Phase 1 (Safe Foundation)** | Deploy stateless `pl-mcp-facade` (with `/mcp`, fail-closed `reference_lookup`, `validateSupplementCompounds`, OTLP) + decoupled `reference-ingest`; add OTLP NetworkPolicy egress (`monitoring/otel-collector:4317,4318`) to `lobe`, `litellm`, `app`; add scoped OIDC/virtual key split (`lobechat-ops` vs `lobechat-coach`). **Zero live traffic shifted; `pl-assistant` & Dapr untouched.** | `pl-mcp-facade` healthy; unit + RAG refusal/citation/anti-recitation tests pass; Tempo receives spans from `pl-mcp-facade` & `lobechat`; `pl-assistant` unaffected. | Delete `pl-mcp-facade` manifest; zero user impact. |
| **Phase 2 (MCP + Discord Cutover)** | Point LiteLLM `nolift` MCP upstream from `pl-assistant:8000/mcp` to `pl-mcp-facade:8000/mcp`; enable LobeHub Discord bot using `nolift` MCP; verify OIDC token pass-through & cross-user isolation with `luna`/`new`/`coach` personas (`ADR 0026`). | Live MCP calls succeed for `luna`/`coach`, cross-tenant access denied, Discord bot answers & refuses unlinked users, `reference_lookup` fails closed with zero web calls. | Flip `litellm_facade_mcp_servers.nolift.url` back to `pl-assistant:8000/mcp`. |
| **Phase 3 (Domain Batch Cutover)** | One PR per service (`imports`, `analytics-ai`, `templates`, `glossary`, `lift_profiles`): switch from `a2acall`/`a2a.rs` (`/a2a/pl-<domain>`) to direct LiteLLM `/v1/responses` + JSON Schema + skills/instructions + `redis-semantic` cache. Retire `litellm_agents`, `domain_caller_keys`, `src/services/a2acall`. | Golden output tests & live API checks pass per service; zero traffic on `/a2a/*` in Tempo/Loki. | Revert single service PR; `/a2a/*` remains live until all 5 complete. |
| **Phase 4 (Portal Chat & Webhook Sync)** | Ship minimal `PierreStephaneVoltaire/lobehub` fork gaps; enable bidirectional webhook topic sync (`ASSISTANT_BACKEND=lobehub` feature flag in `powerlifting-app-backend`); verify web (desktop + mobile) and Android UIs + HITL approvals (`ADR 0026` screenshots). | End-to-end chat, scope switching, Discord-to-web sync, HITL approvals, supplement/federation RAG-only citations & refusal verified on `luna`/`new`/`coach`. | Flip `ASSISTANT_BACKEND=dapr` in `powerlifting-app-config`; `pl-assistant` resumes immediately. |
| **Phase 5 (Dapr & `pl-assistant` Retirement)** | Drain active Dapr workflows (`turns` `queued`/`running` == 0, `proposals` `pending` == 0); remove `assistant-postgres` KEDA triggers from `idle-scaling.yaml` & `pl-assistant` from `idle-gate.yaml`; scale `pl-assistant` to 0 for 7-day bake; then remove `pl-assistant`, 12 legacy domain `/mcp` configs, `assistant_job_token`, OpenBao `assistant-*` roles, `dapr` Helm app (`platform.tf`), and `dapr-system` namespace. Keep `assistant-postgres` CNPG cluster (`lobechat` DB). Archive `assistant` logical DB to S3 before operator drop. | 7 days at `pl-assistant` replicas=0 with zero errors; ArgoCD prunes `dapr-system` cleanly; all 20 domain `ScaledObject`s `READY=True` via `nolift-wake`. | During 7-day bake: scale `pl-assistant` back to 2 + flip flag. Post-prune: revert Git PR + ArgoCD sync re-installs `dapr`. |

---

## 5. Safe Phase 1 Specification, Exact Validation/Apply Commands & Approval Gates

### Safe Phase 1 Work Items (Non-`feature/*` Branch, e.g. `k8s/lobehub-migration-phase1`)
1. Extract `src/services/mcp-facade/` + Packer HCL `deploy/docker/powerlifting-mcp-facade.pkr.hcl` (reusing `mcpfacade`, `s3vectors`, `reference`, `supplements`, `otel`; zero Dapr/Postgres deps; add `reference_lookup` fail-closed MCP tool + unit tests).
2. Add `deploy/argocd/app/mcp-facade.yaml` (`Deployment/pl-mcp-facade`, `Service`, `SA`), `mesh.yaml` & `network-policy.yaml` entries (including `monitoring/otel-collector:4317,4318` egress), and `external-egress.yaml` (`aws-s3vectors` for `sa/pl-mcp-facade`).
3. Add `monitoring/otel-collector:4317,4318` egress to `deploy/argocd/lobe/network-policy.yaml` and `deploy/argocd/litellm/network-policy.yaml`, plus `OTEL_*` env vars to `deploy/argocd/lobe/lobechat.yaml` and `lobehub-gateway.yaml`.
4. Add `pl-mcp-facade` AWS workload identity (`s3vectors:QueryVectors` only) in `deploy/terraform/workload_identity.tf` (separate AWS-scope PR if needed) and `lobechat-coach` vs `lobechat-ops` virtual keys in `deploy/terraform/k8s/app/litellm_mcp.tf`.

### Read-Only Validation Commands (No Approval Needed)
```bash
# Go & workspace verification
cd src/services/assistant && go test -race ./...
cd src/services/mcp-facade && go test -race ./...
cd src && npm run typecheck && npm run build

# Kustomize render validation
kubectl kustomize deploy/argocd/app >/dev/null
kubectl kustomize deploy/argocd/lobe >/dev/null
kubectl kustomize deploy/argocd/litellm >/dev/null
kubectl kustomize deploy/argocd/monitoring >/dev/null
kubectl kustomize deploy/argocd/network >/dev/null

# Terraform read-only fmt/validate/plan (never cross scopes)
terraform -chdir=deploy/terraform fmt -check -recursive && terraform -chdir=deploy/terraform validate
for stack in core app argocd; do
  terraform -chdir="deploy/terraform/k8s/$stack" fmt -check && \
  terraform -chdir="deploy/terraform/k8s/$stack" validate
done

# Live read-only cluster baseline
kubectl -n powerlifting get deploy,po,scaledobject,component,authorizationpolicy,networkpolicy
kubectl -n dapr-system get deploy,po
kubectl -n monitoring get deploy,po,svc
```

### Apply / Mutation Commands Requiring Explicit Operator Approval (Do NOT Run Without Approval)
1. **PR Merge to `master`:** Operator merges PR (agents never commit/push `master` or merge PRs; `AGENTS.md` Rule 4).
2. **AWS Scope (`deploy/terraform/` — IAM for `pl-mcp-facade`):** Applied by CI on merge (or operator-approved plan/apply):
   - `terraform -chdir=deploy/terraform plan -out=tfplan && terraform -chdir=deploy/terraform apply tfplan`
3. **K8s Terraform Scopes (exact CI pipeline order: `core` → `app` → `argocd`, operator approval required before any live apply):**
   - `terraform -chdir=deploy/terraform/k8s/core plan -var-file="$K8S_TFVARS"` → operator approves → `terraform -chdir=deploy/terraform/k8s/core apply -var-file="$K8S_TFVARS"`
   - `terraform -chdir=deploy/terraform/k8s/app plan -var-file="$K8S_TFVARS"` → operator approves → `terraform -chdir=deploy/terraform/k8s/app apply -var-file="$K8S_TFVARS"`
   - `terraform -chdir=deploy/terraform/k8s/argocd plan -var-file="$K8S_TFVARS"` → operator approves → `terraform -chdir=deploy/terraform/k8s/argocd apply -var-file="$K8S_TFVARS"`
4. **Live Cluster Mutations (Phase 5 drain/scale & verification — operator approval required):**
   - Drain check (read-only): `kubectl -n powerlifting exec assistant-postgres-1 -- psql -U assistant -d assistant -c "SELECT status, count(*) FROM turns WHERE status IN ('"'"'queued'"'"','"'"'running'"'"') GROUP BY 1; SELECT state, count(*) FROM proposals WHERE state = '"'"'pending'"'"' GROUP BY 1;"`
   - Bake scale-down (mutation): `kubectl -n powerlifting scale deployment/pl-assistant --replicas=0`
   - Logical DB archive before drop (operator-only): `kubectl -n powerlifting exec assistant-postgres-1 -- pg_dump -U assistant -Fc assistant` (streamed to operator S3 archive; never drop `assistant-postgres` cluster).
5. **Fork & Host CLI Updates (operator approval / CI workflow):**
   - Trigger `PierreStephaneVoltaire/lobehub` `build-push-ecr.yml` for ECR `lobehub` image; update host `lh` only via `npm install -g https://github.com/PierreStephaneVoltaire/lobehub/releases/download/cli-latest/lobehub-cli.tgz && systemctl --user restart lh-connect.service` (never `lh update`).
6. **Hard Prohibitions:** Never delete AWS resources (give operator the command), never run `terraform destroy`, never run `kubectl cordon/drain`, never touch `if-agent-*` / `app=if-agent-api` in `if-portals`.

### Critical Files for Implementation
- `src/services/assistant/internal/mcpfacade/facade.go`
- `src/services/assistant/internal/activities/reference.go`
- `deploy/argocd/app/idle-scaling.yaml`
- `deploy/argocd/lobe/network-policy.yaml`
- `deploy/terraform/k8s/app/litellm_mcp.tf`

---

## 6. Verification Addendum (2026-12-25, `general-purpose-agy`)

- **Authorship & Source**: Sections 1–5 are preserved verbatim from `plan-agy` (read-only planning topic `tpc_FsxmB2HQrZtH`, message `msg_G4ZKvUpfnO182nolfH`).
- **Maintained Fork OTEL Verification (`PierreStephaneVoltaire/lobehub` `v2.3.11`)**:
  - `src/instrumentation.ts`: Enables `./instrumentation.node` when `NODE_ENV === 'production'`, `ENABLE_TELEMETRY` is truthy, and `NEXT_RUNTIME === 'nodejs'`.
  - `src/instrumentation.node.ts`: Calls `register({ version })` from `@lobechat/observability-otel/node`.
  - `packages/observability-otel/src/node.ts`: Starts `NodeSDK` with `OTLPTraceExporter` and `OTLPMetricExporter` (`@opentelemetry/exporter-*-otlp-http`, HTTP/protobuf on `:4318`), `PgInstrumentation`, `HttpInstrumentation`, and `getNodeAutoInstrumentations()`. No prompt/body content capture or unrelated product telemetry is enabled.
  - **Refined Gap #6 Caveats**:
    1. `metricsExporterInterval` defaults to `1000` ms (1 Hz); mitigated in Phase 1 by setting `OTEL_METRICS_EXPORTER_INTERVAL='60000'` to keep incremental cost at ~`$0.00/month`.
    2. `attributesCommon()` hardcodes `service.name='lobehub'` and `register({ version })` omits `options.name`, so Tempo/Prometheus may report `service.name=lobehub` rather than `lobechat` until the fork honors `OTEL_SERVICE_NAME`.
    3. No OTLP log exporter is configured in `node.ts`; logs flow via stdout → Promtail → Loki, and structured JSON `trace_id` logging remains a fork gap for Loki↔Tempo correlation.
- **Phase 1 LobeHub-Only Telemetry Implemented (`docs/lobehub-migration`, no commit/push, no apply)**:
  - `deploy/argocd/lobe/lobechat.yaml`: Added `ENABLE_TELEMETRY='1'`, `OTEL_SERVICE_NAME=lobechat`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector.monitoring.svc.cluster.local:4318`, `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`, `OTEL_METRICS_EXPORTER_INTERVAL='60000'`.
  - `deploy/argocd/lobe/network-policy.yaml`: Added narrow egress rule on `lobechat-isolation` allowing TCP `4318` only to namespace `kubernetes.io/metadata.name: monitoring`, pod `app: otel-collector`.
  - **Validation**: `kustomize build deploy/argocd/lobe` (36 YAML docs) and `yaml.safe_load_all` passed (exit `0`). GitOps YAML only; `terraform fmt/validate` N/A for this slice.
  - **Cost**: Reuses existing in-cluster collector, Tempo, Loki, Prometheus, and Grafana; expected incremental cloud cost `$0.00/month` (well below a few cents/month).
- **Exact Approval-Gated Argo CD Rollout (Phase 1)**:
  - **Live read-only check**: `nolift-lobe` (namespace `argocd`) has automated `prune` and `selfHeal` enabled tracking `master`; **operator merge to `master` is the rollout approval point**. Collector selector `app=otel-collector` and port `4318` were verified live. Existing sandbox `Degraded` status is tracked in issue `#174` (unrelated).
  - Manual app-only sync is optional after merge if automated sync needs retriggering (never use broad sync):
  ```bash
  argocd app sync nolift-lobe --app-namespace argocd
  kubectl -n powerlifting rollout status deploy/lobechat
  kubectl -n powerlifting get netpol lobechat-isolation -o yaml
  kubectl -n monitoring logs deploy/otel-collector --tail=50
  ```
