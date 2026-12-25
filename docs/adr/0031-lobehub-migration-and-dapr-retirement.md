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
- Hosts the dedicated direct specialist endpoints (`POST /v1/reference/supplements` and `POST /v1/reference/federations`) returning server-rendered grounded/clarification/refusal payloads with zero Coach LLM post-processing, alongside the fail-closed `reference_lookup` MCP tool (`s3vectors:QueryVectors` IAM role only; zero S3 document bucket read) and `validateSupplementCompounds()` write-boundary check.
- Dispatches directly to `http://pl-{domain}.powerlifting.svc.cluster.local:8000/operations/{op}` with transparent KEDA `/__wake`.
- Decouple `cmd/reference-ingest` into its own build target/entrypoint (`if-powerlifting-reference-ingest` or `if-powerlifting-mcp-facade` without Dapr).
- Switch LiteLLM `nolift` MCP upstream (`litellm_mcp.tf`) from `pl-assistant:8000/mcp` to `pl-mcp-facade:8000/mcp` and retire the 12 legacy per-domain `/mcp` servers + ADR 0008 ES256 job-token minting once `pl-assistant` drains.

### 3.2 Coach Agent & Skills Replacing Analysis, Estimation & Chat
- **Interactive Chat, Coaching Analysis, Ad-Hoc Estimation & HITL Proposals:** Owned by the **NoLift Coach** agent running exclusively in the isolated athlete runtime (`lobechat-coach`, §3.5), backed by LiteLLM models (`pl-coordinator`, `pl-standard`, `pl-strong`, `pl-light`), LiteLLM guardrails (`pl-content-filter`, `pl-risk-judge`), dedicated PostgreSQL topic/message storage (`lobechat_coach` DB), and the `nolift` MCP server.
  - Mount/sync repo skills (`src/skills/powerlifting-math/SKILL.md`, `src/skills/powerlifting-stats/SKILL.md`, plus new `src/skills/powerlifting-coach/SKILL.md` distilled from `internal/adk/instructions/{coach-base,coach-orchestrator}.md`) into LiteLLM Skills and LobeHub Coach declarative agent config so every calculation and statistical interpretation routes through deterministic MCP tools (`pl-calculations`, `analytics.weekly`, `analytics.lifetime`, `analytics.compare`, `analyze_progression`, `analyze_rpe_drift`, `pl-rankings`, `pl-competition`).
  - Mutating MCP operations (`Mutating: true` in `permissions.json`/operation catalog) require explicit human confirmation in LobeHub (and surfaced via webhook to portal proposal cards) before `pl-mcp-facade` executes the write, preserving version checks and idempotency.
- **Structured Domain Batch Pipelines (`imports`, `analytics-ai`, `templates`, `glossary`, `lift_profiles`):** Replace `a2acall` / `a2a.rs` → LiteLLM `/a2a/pl-<domain>` → Dapr `DomainAgent` with direct LiteLLM `/v1/responses` calls using scoped model-only virtual keys, strict JSON Schema outputs, embedded/skill-sourced instructions, and per-athlete + `analysis_version` `redis-semantic` cache namespaces (`pl-valkey`). This eliminates Dapr, ADK v2, A2A, `domain-caller-key-*`, and `assistant-caller-public-keys` while keeping strict structured contracts for portal/mobile UIs.

### 3.3 Bidirectional Webhook Topic Sync & Minimal Generic Fork Gaps
- **Training-Data Boundary & Topic Ownership:** Athlete/coach/handler training conversations, Private Log Note contexts, and Discord training threads **never** sync into the operator `lobechat` deployment, its `lobechat` DB, or its RustFS bucket. Topic sync activates **only** after the isolated athlete runtime (`lobechat-coach`, §3.5) is approved and deployed, making `lobechat_coach` DB the canonical store for athlete topics. `powerlifting-app-backend` maps NoLift scopes (`general`, `session-design`, `template-phase`, `goals`, `supplements`, `biometrics`, `research`) and Discord channels (`powerlifting:{athlete}:discord:*`) to `lobechat-coach` `topicId`s via opaque `externalThreadKey` metadata persisted in existing DynamoDB `if-webhooks` (or a dedicated topic-map table) with `deliveryId` dedupe. Until `lobechat-coach` is approved and live, portal/Discord training conversations stay off LobeHub (`ASSISTANT_BACKEND=dapr`).
- **Portal → `lobechat-coach`:** `src/backend/src/routes/assistant.ts` (gated by `ASSISTANT_BACKEND=dapr|lobehub`) forwards authenticated user turns exclusively to `lobechat-coach` using an audience-scoped delegated token minted for `nolift-coach-oidc` (never forwarding browser tokens across audiences per §3.5) + `X-Idempotency-Key` + `origin: "portal"`.
- **`lobechat-coach` → Portal (Webhook):** Only `lobechat-coach` emits signed webhooks (`POST http://powerlifting-app-backend.powerlifting.svc.cluster.local:3005/internal/webhooks/lobehub`) on `topic.message.created`, `topic.message.completed`, `topic.tool_approval.requested`, and `topic.tool_approval.resolved` with `X-LobeHub-Signature` (HMAC-SHA256 using a dedicated SSM-backed secret not shared with operator `lobechat`), `X-LobeHub-Timestamp` (≤300s replay check), `X-LobeHub-Delivery-Id` (idempotency), and `origin` (echo suppression). Istio `AuthorizationPolicy` and `NetworkPolicy` restrict `/internal/webhooks/lobehub` strictly to `cluster.local/ns/powerlifting/sa/lobechat-coach` (never operator `sa/lobechat`).
- **Minimal Generic Fork Gaps (`PierreStephaneVoltaire/lobehub`):** Limited strictly to the 7 generic capabilities listed in the summary above (no NoLift-specific logic in the fork; built via `build-push-ecr.yml` to AWS ECR `lobehub`).

### 3.4 Discord & IF via Facade & Operations
- **Discord:** Retire `pl-coach-discord` (`ADR 0030`). Reuse Terraform/SSM-managed `discord_client_id`, `discord_client_secret`, and `discord_bot_token` with the isolated athlete runtime Discord integration (`lobechat-coach`, §3.5 — never operator `lobechat`). Every Discord user must map to a verified Authentik user with linked `discord_subjects` (`identity.tf#L171-L181`); unlinked Discord IDs fail closed with a link-account prompt. Discord replies sync to portal `/assistant/history/:id` via `lobechat-coach` webhooks.
- **IF & External Agents:** Protect live `if-agent-*` / `app=if-agent-api` in `if-portals` (zero mutation). Audit and remove legacy `src/backend/src/routes/jobs.ts` (`IF_API_URL -> pl-assistant`) once confirmed unused after ADR 0023 retired `DomainJob`. All `IF` and third-party agent access to NoLift goes strictly through LiteLLM `/mcp` → `pl-mcp-facade` using expiring Authentik OAuth2 tokens (`nolift-mcp`, 60 min TTL) bound to a scoped Authentik service account/user in `pl-profile`.

### 3.5 Scoped OIDC User Isolation, Runtime Security Boundary & Audience-Specific Delegated Access
- **Hard Runtime Security Boundary (Operator Runtime Unchanged; Provisioning Gated on Cost & Approval):**
  - The live operator deployment `Deployment/lobechat` (`deploy/argocd/lobe/lobechat.yaml`) is a **single operator runtime** carrying pod-global `SEARCH_PROVIDERS=searxng` / `CRAWLER_IMPLS=naive`, pod-global `OPENAI_API_KEY` (`litellm-virtual-key-lobechat` with all models + `ops-mcp`), pod-global `AGENT_GATEWAY_SERVICE_TOKEN` / `DEVICE_GATEWAY_SERVICE_TOKEN` / `JWKS_KEY` (`lobehub-gateway`, `lh connect`, `lobehub-sandbox`), broad outbound egress (`deploy/argocd/lobe/network-policy.yaml`), and the operator `lobechat` DB / RustFS bucket. Logical role checks inside that shared pod are insufficient for multi-tenant athlete isolation.
  - **Existing operator runtime stays unchanged and operator-only (`litellm_users` admins):** `lobechat`, `lobehub-gateway`, `lobehub-sandbox`, `searxng`, `nolift-lobechat` OIDC, and `chat.nolift.training` are not modified for athlete traffic and never accept non-admin users.
  - **Mandatory Gate Before Any Athlete/Coach/Handler Traffic:** All athlete, coach, and handler access remains **off LobeHub** (staying on `pl-assistant` / portal-native paths) until **either**:
    1. *(Primary — Gated on Operator Cost & Provisioning Approval)* A **separate athlete server/runtime security boundary** (`Deployment/lobechat-coach`, dedicated `ServiceAccount/lobechat-coach`, dedicated CNPG `Database/lobechat_coach` + role on `assistant-postgres`, dedicated RustFS bucket/credentials, dedicated `REDIS_PREFIX=lobechat-coach`, dedicated `litellm-virtual-key-lobechat-coach` limited strictly to athlete models + `nolift` MCP with zero `pl-web` and zero `ops-mcp`, **zero** `SEARCH_PROVIDERS`/`SEARXNG_URL`/`CRAWLER_IMPLS`, **zero** `ENABLE_AGENT_GATEWAY`/`AGENT_GATEWAY_*`/`DEVICE_GATEWAY_*`/`JWKS_KEY`, and strict `NetworkPolicy` + Istio `AuthorizationPolicy` denying `searxng`, `lobehub-gateway`, and public internet egress) is explicitly approved (including ~2.5–3 GiB active RAM under KEDA `0..1`, storage, and secret/OIDC review) and deployed; **or**
    2. Independently enforced server-side per-tenant isolation eliminating pod-global provider keys, search, device credentials, and shared storage is implemented and security-verified.
- **Audience-Specific OAuth Delegated Access / Token Exchange (No Cross-Audience Browser Token Forwarding):**
  - Generic browser login/session tokens (`nolift-powerlifting`, `nolift-chat-edge`, or `nolift-lobechat` UI tokens) **must never be forwarded across OAuth audiences** to `pl-mcp-facade` or other downstream APIs.
  - Provision dedicated per-audience Authentik clients (`nolift-lobechat` remains operator-only; `nolift-coach-oidc` in `deploy/terraform/k8s/core/lobechat_identity.tf` for the isolated athlete coach runtime; `nolift-mcp` in `deploy/terraform/k8s/core/mcp_identity.tf` exclusively for `pl-mcp-facade`) with `sub_mode = "hashed_user_id"`, `access_token_validity = "minutes=60"`, and scopes `openid`, `email`, `profile`, `offline_access`, `powerlifting_groups`, `powerlifting_roles`, `verified_discord_subjects`.
  - **Athlete Coach Runtime / Discord → `pl-mcp-facade`:** Mint a per-user `aud = "nolift-mcp"` delegated access token via Authentik OAuth2 Token Exchange (RFC 8693, `urn:ietf:params:oauth:grant-type:token-exchange`, constrained to the acting user and narrow scopes) or an explicit per-user secondary `nolift-mcp` authorization/refresh grant stored encrypted per user in `lobechat-coach` (refreshing transparently before expiry). Keep LiteLLM gateway auth strictly separate in `x-litellm-api-key`.
  - **Portal backend → `lobechat-coach` headless API:** Present an audience-scoped delegated token minted for `nolift-coach-oidc` (exchanged from the verified user session), never replaying the `oauth2-proxy` browser cookie or `nolift-powerlifting` token.
  - **External / `IF` agents:** Authenticate with expiring Authentik tokens minted directly for `aud = "nolift-mcp"` under a dedicated Authentik service account/user bound to explicit `pl-profile` grants.
- **Strict Verification & Fail-Closed Enforcement:**
  - `pl-mcp-facade` verifies RS256/ES256 signature against Authentik `nolift-mcp` JWKS and enforces exact `iss`, `aud == "nolift-mcp"`, `exp`, and non-empty `sub` — rejecting tokens issued for any other audience (`nolift-powerlifting`, `nolift-lobechat`, `nolift-coach-oidc`, `nolift-chat-edge`, `nolift-mobile`).
  - For every call, `pl-mcp-facade` resolves `{person_pk, athlete_pk}` via `pl-profile /operations/identity_resolve`, enforces live `pl-profile /operations/access_context`, overwrites/rejects conflicting athlete-scope fields in tool arguments, and enforces `CONTEXT.md` Private Log Note isolation (`person_pk == target_athlete_pk` only).
  - **Fail closed everywhere:** Token exchange/refresh failure, missing/expired/wrong-audience JWT, JWKS fetch failure beyond bounded cache, `identity_resolve`/`access_context` outage, or an unlinked Discord subject returns an immediate hard `401`/`403` denial — zero fallback to a shared key, static operator token, default athlete, or cached cross-user grant.
  - Align with `ADR 0029` (`oauth2-proxy-chat` edge gate): operator `chat.nolift.training` remains admin-gated; any approved athlete coach surface uses its own isolated route/client and narrow `--skip-auth-route` only where the runtime cryptographically verifies the audience-bound token.

### 3.6 Deterministic Direct Specialist Routing for Supplements & Federations (RAG-Only, No Web, Fail-Closed)
Replaces `pl-assistant` legacy `useWeb()` fallback (`internal/workflow/reference.go#L61-L63`) and removes any generative Coach/orchestrator path for regulated supplement or federation-rule answers:
1. **No Web Search Anywhere on Coach or Reference Paths:** Exclude `pl-web` from `lobechat-coach` LiteLLM virtual key; disable SearXNG/crawler for Coach via LobeHub server-enforced per-agent policy lock; grant `pl-mcp-facade` zero web/SearXNG egress.
2. **Deterministic Direct Specialist Routes (Zero Orchestrator Post-Processing):**
   - Ingress (`powerlifting-app-backend` for web/mobile and LobeHub server-side pre-router for chat/Discord) runs a deterministic pre-router (Unicode/homoglyph/leetspeak normalization + lexicon/regex + strict classifier) **before** any Coach LLM call.
   - Supplement (compounds, dosing, stacks, interactions, efficacy) and federation-rule (approved equipment, weigh-ins, commands, technical rules, qualifying standards, rulebooks) requests **bypass the general Coach LLM completely** and route directly to dedicated specialist endpoints on `pl-mcp-facade` (`POST /v1/reference/supplements` and `POST /v1/reference/federations`).
   - `pl-mcp-facade` executes the RAG lookup and **deterministically renders the final user-facing response server-side** (grounded cited payload, fixed clarification request, or fixed hard refusal). That rendered payload is persisted to the topic and returned verbatim to the caller — **no Coach/orchestrator LLM post-processing, paraphrasing, or synthesis pass ever runs on specialist output**.
3. **Fail-Closed ZDR RAG Specialist Contract (`pl-mcp-facade`):**
   - Queries AWS S3 Vectors (`powerlifting-reference` in `ca-central-1`, SigV4) with mandatory metadata filters: `scope = "supplements"` OR `scope = "federation:<id>"` + `collection` + `effective_date_epoch <= meet_date_epoch`. Missing `federation_id` returns a server-rendered `status: "clarification_required"` prompt (never guesses).
   - Uses ZDR routes only: `pl-reference-embed` and `pl-reference` (`zdr: true`, `data_collection: deny`, `turn_off_message_logging: true`, `no-log`, `no-cache: true`, bypassing non-ZDR guardrails), followed by deterministic 8-word verbatim anti-recitation verification (`containsPassageRecitation`).
   - **Mandatory Citations or Hard Refusal:** On grounded hits, server-renders structured citations (`source_key`, `edition`, `effective_date`) alongside the paraphrased finding. On 0 hits, similarity below threshold, `coverage == "none"`, ZDR/SigV4/upstream error, or anti-recitation failure, server-renders a fixed `status: "refused"` message — **zero fallback to LLM parametric memory or web search**.
4. **Ambiguous, Adversarial & Missed-Classification Defense-in-Depth:**
   - **Conservative input routing:** Prompt-injection framing, obfuscation, indirect brand/compound/rule phrasing, mixed-intent requests (e.g., programming + supplement dosing), or pre-router errors/low-confidence classifications fail closed to the direct specialist (or return the fixed refusal if the pre-router is unavailable) rather than falling through to the general Coach.
   - **General Coach output gate:** As a second server-side line of defense in case an adversarial or novel phrasing slips past input routing, a deterministic post-generation output gate (enforced before persisting to the topic or delivering to portal/Discord) scans general Coach responses for ungrounded supplement dosing/protocol/efficacy patterns (units such as `mg`/`g`/`mcg`/`IU`/`scoop`/`cap`, dosing frequencies, compound lexicon) and federation technical-rule/equipment/command/qualifying-standard assertions. Any match without a server-signed `pl-mcp-facade` reference provenance envelope is **hard-blocked and replaced server-side with the fixed refusal message** (and logged to Loki/Tempo), ensuring missed classifications cannot emit dosage or federation rules.
   - **Deterministic write validation:** `validateSupplementCompounds()` remains enforced server-side on `pl-mcp-facade` before every supplement write operation (`CONTEXT.md`: individual compounds, total daily amounts, no capsule/pill counts, no reporting filler).

### 3.7 Loki, Tempo, Grafana OTLP & NetworkPolicy
- **Existing Pipeline (`deploy/argocd/monitoring/`):** `otel-collector.monitoring.svc.cluster.local` (`:4317` gRPC, `:4318` HTTP/protobuf) → traces to `tempo:4317`, logs to `loki:3100/otlp`, metrics to Prometheus `:8889`; Promtail scrapes `/var/log/containers/*_powerlifting_*.log`; Grafana already correlates Loki ↔ Tempo via `trace_id`/`traceId` derived fields (`grafana.tf#L38-L55`).
- **Required Changes:**
  1. **Add OTLP NetworkPolicy Egress** (`namespaceSelector: kubernetes.io/metadata.name=monitoring`, `podSelector: app=otel-collector`, TCP `4317` & `4318`) to `lobechat-isolation` and `lobehub-gateway-isolation` (`deploy/argocd/lobe/network-policy.yaml`), `litellm-isolation` (`deploy/argocd/litellm/network-policy.yaml`), and `pl-mcp-facade-isolation` (`deploy/argocd/app/network-policy.yaml`).
  2. **Add Webhook & Backend Mesh/NetPol:** Allow `powerlifting-app-backend -> lobechat-coach:3210` and `lobechat-coach -> powerlifting-app-backend:3005` (`/internal/webhooks/lobehub` only, never operator `sa/lobechat`) in `lobe/network-policy.yaml`, `app/network-policy.yaml`, `lobe/mesh.yaml`, and `app/mesh.yaml`.
  3. **Wire OTLP Env Vars:** Set `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector.monitoring.svc.cluster.local:4318`, and `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` (Go/Python/LiteLLM services; LobeHub `v2.3.11` uses `http/json`, see §6) on `pl-mcp-facade`, `lobechat`, `lobehub-gateway`, and LiteLLM (`callbacks: ["otel"]`) so Tempo traces span `backend/discord -> lobechat -> litellm -> pl-mcp-facade -> pl-<domain>`.
  4. **ZDR Redaction in Telemetry:** Never log or attach retrieved S3 Vectors passage text or `pl-reference*` prompts/completions to OTLP span attributes or Loki logs; emit only `{scope, collection, status, coverage, latency_ms, citation_count, trace_id}`.
  5. **Grafana Dashboard (`deploy/terraform/k8s/core/dashboards/ai-calls.json`):** Add panels for `pl-mcp-facade` tool call latency/denials, `reference_lookup` grounded vs. refused counts, LobeHub Coach error/latency, and webhook delivery lag.

---

## 4. Zero-Downtime Migration & Rollback Plan

| Phase | Scope | Exit Bar | Instant Rollback |
|---|---|---|---|
| **Phase 1 (Safe Foundation)** | Deploy stateless `pl-mcp-facade` (with `/mcp`, fail-closed `reference_lookup`, `validateSupplementCompounds`, OTLP) + decoupled `reference-ingest`; add OTLP NetworkPolicy egress (`monitoring/otel-collector:4317,4318`) to `lobe`, `litellm`, `app`; add scoped OIDC/virtual key split (`lobechat-ops` vs `lobechat-coach`). **Zero live traffic shifted; `pl-assistant` & Dapr untouched.** | `pl-mcp-facade` healthy; unit + RAG refusal/citation/anti-recitation tests pass; Tempo receives spans from `pl-mcp-facade` & `lobechat`; `pl-assistant` unaffected. | Delete `pl-mcp-facade` manifest; zero user impact. |
| **Phase 2 (MCP + Discord Cutover)** | Point LiteLLM `nolift` MCP upstream from `pl-assistant:8000/mcp` to `pl-mcp-facade:8000/mcp`; enable isolated `lobechat-coach` Discord integration using `nolift` MCP (gated on §3.5 approval); verify audience-scoped token exchange & cross-user isolation with `luna`/`new`/`coach` personas (`ADR 0026`). | Live MCP calls succeed for `luna`/`coach`, cross-tenant access denied, Discord bot answers & refuses unlinked users, `reference_lookup` fails closed with zero web calls. | Flip `litellm_facade_mcp_servers.nolift.url` back to `pl-assistant:8000/mcp`. |
| **Phase 3 (Domain Batch Cutover)** | One PR per service (`imports`, `analytics-ai`, `templates`, `glossary`, `lift_profiles`): switch from `a2acall`/`a2a.rs` (`/a2a/pl-<domain>`) to direct LiteLLM `/v1/responses` + JSON Schema + skills/instructions + `redis-semantic` cache. Retire `litellm_agents`, `domain_caller_keys`, `src/services/a2acall`. | Golden output tests & live API checks pass per service; zero traffic on `/a2a/*` in Tempo/Loki. | Revert single service PR; `/a2a/*` remains live until all 5 complete. |
| **Phase 4 (Portal Chat & Webhook Sync)** | Ship minimal `PierreStephaneVoltaire/lobehub` fork gaps; enable bidirectional webhook topic sync from `lobechat-coach` (never operator `lobechat`; `ASSISTANT_BACKEND=lobehub` feature flag in `powerlifting-app-backend`); verify web (desktop + mobile) and Android UIs + HITL approvals (`ADR 0026` screenshots). | End-to-end chat, scope switching, Discord-to-web sync, HITL approvals, supplement/federation RAG-only citations & refusal verified on `luna`/`new`/`coach`. | Flip `ASSISTANT_BACKEND=dapr` in `powerlifting-app-config`; `pl-assistant` resumes immediately. |
| **Phase 5 (Dapr & `pl-assistant` Retirement)** | Drain active Dapr workflows (`turns` `queued`/`running` == 0, `proposals` `pending` == 0); remove `assistant-postgres` KEDA triggers from `idle-scaling.yaml` & `pl-assistant` from `idle-gate.yaml`; scale `pl-assistant` to 0 for 7-day bake; then remove `pl-assistant`, 12 legacy domain `/mcp` configs, `assistant_job_token`, OpenBao `assistant-*` roles, `dapr` Helm app (`platform.tf`), and `dapr-system` namespace. Keep `assistant-postgres` CNPG cluster (`lobechat` DB). Archive `assistant` logical DB to S3 before operator drop. | 7 days at `pl-assistant` replicas=0 with zero errors; ArgoCD prunes `dapr-system` cleanly; all 20 domain `ScaledObject`s `READY=True` via `nolift-wake`. | During 7-day bake: scale `pl-assistant` back to 2 + flip flag. Post-prune: revert Git PR + ArgoCD sync re-installs `dapr`. |

---

## 5. Safe Phase 1 Specification, Exact Validation/Apply Commands & Approval Gates

### Safe Phase 1 Work Items (Non-`feature/*` Branch, e.g. `k8s/lobehub-migration-phase1`)
1. Extract `src/services/mcp-facade/` + Packer HCL `deploy/docker/powerlifting-mcp-facade.pkr.hcl` (reusing `mcpfacade`, `s3vectors`, `reference`, `supplements`, `otel`; zero Dapr/Postgres deps; add direct specialist endpoints `POST /v1/reference/supplements` and `POST /v1/reference/federations`, fail-closed `reference_lookup` MCP tool, and unit tests).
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
2. **AWS Scope (`deploy/terraform/` — IAM for `pl-mcp-facade`):** Run `terraform fmt/validate/plan` read-only in CI; apply strictly via the CI pipeline only after explicit operator approval. Never run standalone non-targeted `terraform apply` from local workstations or agents.
3. **K8s Terraform Scopes (exact CI pipeline order: `core` → `app` → `argocd`):** Run `fmt/validate/plan` read-only and require explicit operator approval for every stateful apply through the CI/in-cluster runner (never cross scopes or run standalone non-targeted `terraform apply`). Preserve zero-downtime acceptance and stateful protections (`Cluster/assistant-postgres` hosting `Database/lobechat`, active Dapr workflows, PVCs, and IAM roles).
4. **Live Cluster Mutations (Phase 5 drain/scale & verification — operator approval required):**
   - Drain verification (read-only SQL executed via operator-approved session against the `assistant` logical database): confirm zero rows in `turns` with `status IN ('queued', 'running')` and zero rows in `proposals` with `state = 'pending'` before scaling down.
   - Bake scale-down (mutation, only after drain check passes): `kubectl -n powerlifting scale deployment/pl-assistant --replicas=0`
   - Logical DB archive before drop (operator-only): export a `pg_dump -Fc` backup of the `assistant` logical database to the operator S3 archive before dropping only the logical DB and OpenBao `assistant-*` roles (never drop `Cluster/assistant-postgres`).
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

- **Authorship & Source**: Sections 1–5 are authored by `plan-agy` (read-only planning topic `tpc_FsxmB2HQrZtH`: baseline draft `msg_G4ZKvUpfnO182nolfH`, replacement Sections `3.5`–`3.6` from `msg_KrGbg4kgqSIxAsPCcV`, and isolated runtime boundary / `§3.3` reconciliation from `msg_sHKXf7tIFxKm7hpvjI`), with cross-references in §3.1, §3.2, §3.4, §3.7, §4, and §5 reconciled for the `lobechat-coach` boundary, audience-specific token exchange, direct specialist routes, and LobeHub `v2.3.11` `http/json`.
- **Maintained Fork OTEL Verification (`PierreStephaneVoltaire/lobehub` `v2.3.11`)**:
  - `src/instrumentation.ts`: Enables `./instrumentation.node` when `NODE_ENV === 'production'`, `ENABLE_TELEMETRY` is truthy, and `NEXT_RUNTIME === 'nodejs'`.
  - `src/instrumentation.node.ts`: Calls `register({ version })` from `@lobechat/observability-otel/node`.
  - `packages/observability-otel/src/node.ts`: Starts `NodeSDK` with `OTLPTraceExporter` and `OTLPMetricExporter` (`@opentelemetry/exporter-*-otlp-http`). The installed fork dependency `exporter-trace-otlp-http` (`build/src/platform/node/OTLPTraceExporter.js`) emits `application/json` using `JsonTraceSerializer` — so Phase 1 pins `OTEL_EXPORTER_OTLP_PROTOCOL=http/json` (the existing `otel-collector` HTTP receiver on `:4318` accepts both `application/x-protobuf` and `application/json`). Uses `PgInstrumentation`, `HttpInstrumentation`, and `getNodeAutoInstrumentations()` with no options. No prompt/body content capture or unrelated product telemetry is enabled.
  - **Sensitive attribute check (`PgInstrumentation` / `HttpInstrumentation` defaults)**:
    - `PgInstrumentation()` defaults to `enhancedDatabaseReporting: false` (bound SQL parameter values are not attached), but `db.statement` SQL text is still emitted (risk only if literals are interpolated instead of parameterized).
    - `HttpInstrumentation()` does not capture request/response bodies or arbitrary headers by default, but records URL/query attributes (`url.full`, `http.target`, `url.query`) which could expose query-string tokens/PII.
    - Supported sanitization options: fork-side `requestHook` / `ignoreIncomingRequestHook` / `ignoreOutgoingRequestHook` (with `enhancedDatabaseReporting: false` kept), or collector-side `attributes` processor (`action: delete` on `db.statement`, `url.query`, etc.; current collector pipeline is `[memory_limiter, batch]` — left unchanged in Phase 1).
  - **Refined Gap #6 Caveats**:
    1. `metricsExporterInterval` defaults to `1000` ms (1 Hz); mitigated in Phase 1 by setting `OTEL_METRICS_EXPORTER_INTERVAL='60000'` to keep incremental cost at ~`$0.00/month`.
    2. `attributesCommon()` hardcodes `service.name='lobehub'` and `register({ version })` omits `options.name`, so Tempo/Prometheus may report `service.name=lobehub` rather than `lobechat` until the fork honors `OTEL_SERVICE_NAME`.
    3. No OTLP log exporter is configured in `node.ts`; logs flow via stdout → Promtail → Loki, and structured JSON `trace_id` logging remains a fork gap for Loki↔Tempo correlation.
- **Phase 1 LobeHub-Only Telemetry (Dormant Kustomize Overlay — `deploy/argocd/lobe/` base unchanged)**:
  - **Why dormant**: Stock `v2.3.11` `HttpInstrumentation` can export authorization callback query attributes (`url.full`, `http.target`, `url.query`). Because `nolift-lobe` auto-syncs `deploy/argocd/lobe` on `master`, telemetry is kept out of the base and placed in a dormant overlay until redaction is validated and approved. No shared collector rollout is included in Phase 1.
  - **Base unchanged**: `deploy/argocd/lobe/lobechat.yaml` and `deploy/argocd/lobe/network-policy.yaml` match `origin/master`.
  - **Overlay files** (`deploy/argocd/lobe-telemetry-overlay/`):
    - `kustomization.yaml`: references `../lobe` and applies the two patches below.
    - `lobechat-telemetry-patch.yaml`: adds `ENABLE_TELEMETRY='1'`, `OTEL_SERVICE_NAME=lobechat`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector.monitoring.svc.cluster.local:4318`, `OTEL_EXPORTER_OTLP_PROTOCOL=http/json`, `OTEL_METRICS_EXPORTER_INTERVAL='60000'`.
    - `lobechat-netpol-telemetry-patch.yaml` (JSON patch `op: add` on `/spec/egress/-`): appends narrow TCP `4318` egress on `lobechat-isolation` only to namespace `kubernetes.io/metadata.name: monitoring`, pod `app: otel-collector`.
  - **Validation commands** (passed, exit `0`; `diff` confirms only the 5 env vars and 1 egress rule differ):
    ```bash
    kustomize build deploy/argocd/lobe
    kustomize build deploy/argocd/lobe-telemetry-overlay
    git diff origin/master -- deploy/argocd/lobe/
    ```
  - **Cost**: Reuses existing in-cluster collector, Tempo, Loki, Prometheus, and Grafana; expected incremental cloud cost `$0.00/month` (well below a few cents/month).
- **Exact Approval-Gated Argo CD Activation (Separate Future Change, After Redaction & Render Gates)**:
  - **Argo CD sync policy**: `nolift-lobe` (namespace `argocd`) uses automated `prune` and `selfHeal` tracking `master`; **operator merge to `master` is the rollout approval point**.
  - **Render mismatch gate (required before approving activation)**: Standalone `kustomize build` of the overlay is not sufficient. Before any future activation PR is approved, rebuild the overlay together with the actual Argo CD generated `source.kustomize.patches` transforms and prove that the final rendered `NetworkPolicy` (all baseline egress/ingress rules plus the single narrow TCP `4318` rule) is preserved intact and baseline traffic continues to work with zero policy regressions.
  - **Pipeline ownership**: The future approved pipeline source configuration change owns both updating `source.path` and reconciling any generated `source.kustomize.patches` transform mismatch.
  - **Declarative path field** (`deploy/terraform/k8s/argocd/applications.tf:32`, `kubectl_manifest.application["lobe"]`, where `local.apps` includes `"lobe"` in `deploy/terraform/k8s/argocd/manifests.tf:5`): currently `spec.source.path = "deploy/argocd/${each.key}"` (evaluates to `"deploy/argocd/lobe"`). Change only `"lobe"` to `"deploy/argocd/lobe-telemetry-overlay"` inside that separate approved Terraform pipeline change.
  - **Manual sync (only after the approved change merges, if automated sync needs retriggering; never use broad sync)**:
    ```bash
    argocd app sync nolift-lobe --app-namespace argocd
    kubectl -n powerlifting rollout status deploy/lobechat
    kubectl -n powerlifting get netpol lobechat-isolation -o yaml
    kubectl -n monitoring logs deploy/otel-collector --tail=50
    ```
