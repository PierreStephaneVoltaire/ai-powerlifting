# ADR 0023 — Consolidate Prompts, Guardrails, Semantic Caching, and Reference KB onto LiteLLM

**Status** Implemented (Phases 1–3 complete on branch; awaiting CI/ArgoCD rollout & live exit-bar verification) · **Date** 2026-12-06

## Context

`litellm` and `reference-litellm` in namespace `powerlifting` both run **`ghcr.io/berriai/litellm:v1.108.8`**, with `litellm` backed by CNPG PostgreSQL (`litellm-postgres`) and wired into Istio Ambient Mesh. Today, however, NoLift uses LiteLLM almost exclusively as a model router and MCP pass-through (`mcp_servers` in `deploy/terraform/k8s/app/litellm.tf`), while maintaining hand-rolled AI plumbing across six services, four auxiliary deployments, and an obsolete domain-job continuation protocol:

### Current hand-rolled inventory

1. **Prompts scattered across 6 services in 4 formats**
   - `src/services/assistant/internal/agent/prompt.go` — Go string constants (`baseRules`, `orchestratorRules`, `historyRules`) and manual `strings.Builder` assembly, plus 7 surface hint strings in `internal/tools/catalog.go`.
   - `src/services/assistant/internal/activities/security.go` — inline `securityInstructions` and `securityPrompt()`.
   - `src/services/assistant/internal/activities/reference.go` — inline private-reference reader system prompt.
   - `src/services/assistant/internal/workflow/reference.go` — inline `referenceIntentMessages` classifier and `webGapMessages` prompts.
   - `src/services/analytics-ai/internal/prompts/templates/*.tmpl` (`block_evaluation_system`, `correlation_system`, `correlation_user`, `multi_block_comparison_system`, `program_evaluation_system`) + `tools/*.json`.
   - `src/services/glossary/internal/estimate/templates/*.tmpl` (`batch_system`, `batch_user`, `e1rm_backfill_system`, `fatigue_system`, `glossary_text_system`, `lift_transfer_system`, `muscle_group_system`, `shared`).
   - `src/services/lift_profiles/internal/service/*_prompt.txt` (`fatigue_prompt`, `muscle_prompt`, `stimulus_prompt`, `suggest_prompt`).
   - `src/services/templates/internal/evaluation/{system.txt,formula.txt}`.
   - `src/services/runtime/prompts/import_parse_system.j2` (embedded via `include_str!` in `src/services/imports/src/inference.rs`).
   - Updating a single prompt rule currently requires rebuilding and redeploying the owning Go or Rust service image.

2. **Legacy `DomainJob` / `needs_inference` / `domain_resume` continuation loop**
   - Five domain services (`analytics-ai`, `glossary`, `imports`, `lift_profiles`, `templates`) enqueue Dapr `DomainJob` workflows on `pl-assistant` (`/v1/jobs`), hand back `needs_inference` challenges, and wait for `pl-assistant` to call LiteLLM and post back `domain_resume` (originally built for Codex delegation in retired `pl-coach`), configured via the `PL_DOMAIN_OPERATION_AI` JSON blob in `deploy/argocd/app/assistant.yaml`. Each long-running service (`analytics-ai`, `imports`, `templates`) already owns its own execution/status store (e.g., `analytics-ai`'s DynamoDB generation table).

3. **Hand-rolled Reference Knowledge Base & 4x redundant ingestion loop (`src/services/assistant/internal/reference/`)**
   - Every `pl-assistant` replica (4 replicas) runs background S3 polling, PDF text extraction, 1200-char/150-char chunking, batch embedding via `reference-litellm`, and custom pgvector SQL queries over `assistant-postgres` for private supplement guides (`scope = "supplements"`) and federation rulebooks (`scope = "federation:<id>"` + `effective_date`).
   - Legacy conversation snippet embeddings in `src/services/assistant/internal/store/retrieval.go` and `internal/activities/retrieve.go` remain in the codebase even though `ConversationTurn` in `internal/workflow/turn.go` already bypasses them behind the `five-turn-history` Dapr patch in favor of deterministic 5-turn loading + `read_conversation_history` (ADR 0007 update).

4. **Hand-rolled Guardrails, Rate Limiting, and Security Subagent**
   - `src/services/assistant/internal/activities/guard.go` implements regex prompt-injection patterns, a 2000-character limit, and custom PostgreSQL per-minute rate counters (`Store.RateHit`), alongside non-blocking workflow signal extraction (`Signals()`, `HistoryReference()`).
   - `src/services/assistant/internal/activities/security.go` implements a custom LLM-as-judge risk classifier.

5. **Hand-rolled Semantic Prompt Cache (`pl-prompt-cache`, `pl-prompt-cache-api`, `pl-prompt-cache-mcp`)**
   - Four domain services (`analytics-ai`, `glossary`, `lift_profiles`, `templates`) call `http://pl-prompt-cache-api:8000` (`src/services/prompt-cache/`), backed by three separate deployments — Qdrant (`pl-prompt-cache`), `mcp-server-qdrant` (`pl-prompt-cache-mcp`), and `pl-prompt-cache-api` — plus `pl-valkey` and a standalone direct `OPENAI_API_KEY` secret that bypasses LiteLLM spend tracking and routing.

6. **Duplicate LiteLLM proxy and single-replica bottleneck**
   - `reference-litellm` runs as a separate Deployment (512Mi–2Gi RAM) purely to hold ZDR OpenRouter routes.
   - `litellm` runs `replicas: 1` with `strategy: Recreate` only because it mounts the unused RWO PVC `litellm-chatgpt-token` (`/data/chatgpt`); live `litellm-config` has zero `chatgpt/` models.

### Verified OSS capabilities of live LiteLLM `v1.108.8`

Direct audit of `/app/.venv/lib/python3.13/site-packages/litellm` in the live `ghcr.io/berriai/litellm:v1.108.8` container confirmed that every feature adopted by this ADR is **open-source / free-tier (no Enterprise license gate)** and natively configurable in `config.yaml`:
- **Declarative `prompts:` (`dotprompt`):** Native `config.yaml` support (`prompt_integration: "dotprompt"` pointing to mounted `.prompt` files); config-loaded prompts are automatically UI read-only (`prompt_type: "config"`).
- **Guardrails (`guardrails:` + `/apply_guardrail`):** `litellm_content_filter`, `decision_model`, and `/apply_guardrail` have no Enterprise gate (unlike `secret_detection`).
- **Semantic Caching (`cache: { type: redis-semantic }`):** Native Valkey/Redis semantic cache using `pl-embed` and `valkey-search`, with no Enterprise gate.
- **Vector Stores & RAG (`vector_store_registry:` + `/v1/rag/ingest` + `/v1/vector_stores/{id}/search`):** Native AWS `s3_vectors` support (including `ca-central-1` endpoint `s3vectors.ca-central-1.api.aws` and metadata filtering), with no Enterprise gate.
- *(Enterprise-gated or intentionally excluded: `/auto_router/*` management endpoints require Enterprise; Valkey vector store explicitly rejects `filters` on search and does not support `/v1/rag/ingest`.)*

---

## Decision

Consolidate **prompts, pre-call guardrails/rate limiting, semantic caching, ZDR reference routes, and reference KB ingestion/search** onto a **single HA `litellm` Deployment** configured declaratively by ArgoCD (`config.yaml` + mounted `.prompt` ConfigMap), retire `reference-litellm`, `pl-prompt-cache*`, and the `DomainJob` / `needs_inference` protocol, and keep `pl-assistant` as a thin Go + Dapr durable conversational runtime.

### Hard architectural boundaries (unchanged from ADR 0007 & ADR 0008)

1. **ADR 0008 signed job identity & object-level RBAC:** `pl-assistant` resolves the requester live via Profile `access_context` and mints short-lived per-call ES256 job JWTs forwarded through LiteLLM MCP (`x-mcp-{alias}-authorization`). `internal/tools/catalog.go` remains the authoritative operation metadata table (`Permission`, `Mutating`, `Destructive`). Neither LiteLLM config nor prompt instructions can widen an athlete's scope.
2. **Human-in-the-loop `propose_change` durability:** Dapr durable workflows in `pl-assistant` remain the state machine for multi-step checkpointing, proposal storage, waiting indefinitely for Person approval/rejection, version re-checks, and idempotent commits.
3. **Explicit complexity escalation:** `src/services/assistant/internal/orchestration/models.go` keeps deterministic tier mapping (`low`/`medium`/`high` → `pl-responder-fast` / `pl-standard` / `pl-strong`) and `escalate_from` retries; LiteLLM Auto-Router is not used.
4. **Private conversation history & private log notes:** Per-conversation history (last 5 turns + `read_conversation_history`) stays in `assistant-postgres` with strict visibility/permission filtering (`CONTEXT.md`). Athlete conversation text is never indexed into a shared vector store.
5. **ZDR & anti-recitation enforcement for private reference guides:** Even on the single consolidated `litellm` Deployment, private guides remain strictly isolated behind ZDR routes (`zdr: true`, `data_collection: deny`, `turn_off_message_logging: true` / `no-log`, `no-cache: true`, bypassing non-ZDR guardrails) and the 16-line deterministic 8-word verbatim check (`containsPassageRecitation`) in `pl-assistant`.

```mermaid
flowchart TB
  subgraph Clients
    WEB["Web and Mobile Portal"]
    DISC["pl-coach-discord"]
    DOM["Domain Services: analytics-ai, glossary, imports, lift_profiles, templates"]
  end

  subgraph Runtime["Go and Dapr Runtime"]
    ASST["pl-assistant: Dapr Workflows, Propose/Approve, ES256 JWT, 5-turn PG History, Signals and Recitation Guard"]
    INGEST["reference-ingest CronJob: S3 diff to LiteLLM /v1/rag/ingest"]
    KEYS["litellm-keys Job: Virtual keys and MCP server grants"]
  end

  subgraph LiteLLM["Single Consolidated LiteLLM HA - 2 replicas"]
    LLM["litellm v1.108.8: ArgoCD config.yaml, Dotprompt ConfigMap, Guardrails, Semantic Cache, MCP Gateway, S3 Vectors"]
    LPG[("litellm-postgres")]
    VAL[("pl-valkey: valkey-bundle with valkey-search")]
  end

  subgraph Backing["Backing Stores and Domain MCP"]
    S3V[("AWS S3 Vectors ca-central-1")]
    S3REF[("Private Reference S3 Bucket")]
    APG[("assistant-postgres: Dapr state, conversations, proposals, audit")]
    MCP["12 Domain MCP Services: verify ES256 JWT and access_context"]
  end

  WEB --> ASST
  DISC --> ASST
  DOM -->|"Direct /v1/responses + prompt_id + scoped key"| LLM
  ASST -->|"/apply_guardrail + /v1/responses + /v1/vector_stores + MCP"| LLM
  ASST <--> APG
  LLM <--> LPG
  LLM <--> VAL
  LLM -->|"x-mcp-*-authorization"| MCP
  LLM <--> S3V
  INGEST --> S3REF
  INGEST -->|"/v1/rag/ingest"| LLM
  KEYS --> LLM
```

---

### 1. Single Consolidated HA `litellm` Deployment (Retiring `reference-litellm`)

- **Consolidate `reference-litellm` into `litellm`:** Add dedicated ZDR model aliases (`pl-reference` and `pl-reference-embed`) to `litellm-config` with `extra_body: { provider: { data_collection: "deny", zdr: true } }` and `turn_off_message_logging: true`. Every reference lookup and ingestion embedding call must set `no-log`, `no-cache: true`, and bypass non-ZDR guardrails so copyrighted passages never enter `litellm-postgres` logs, `pl-valkey`, or non-ZDR decision models. Delete `deploy/argocd/app/reference-litellm.yaml` and its ConfigMap/Service/ServiceAccount once Phase 3 cutover is verified.
- **Enable LiteLLM HA before Phase 2:** Remove unused `chatgpt` provider support from `deploy/terraform/k8s/app/litellm.tf` and unmount the RWO `litellm-chatgpt-token` PVC from `deploy/argocd/app/litellm.yaml` (leaving PVC deletion to the operator per repo rules). Switch `litellm` to **`replicas: 2`** with **`strategy: RollingUpdate`** and raise its container memory limit from `1Gi` to `1.5Gi`–`2Gi` (net cluster RAM drops substantially after retiring `reference-litellm` and all three `pl-prompt-cache*` deployments).
- **No `litellm-sync` Job:** `prompts:`, `guardrails:`, `vector_store_registry:`, `cache:`, and `mcp_servers:` are all declared natively in `litellm-config` (`config.yaml`) and mounted ConfigMaps reconciled by ArgoCD (checksum annotation triggers `RollingUpdate`). Keep only the existing lightweight `litellm-keys` Job (`deploy/argocd/app/litellm-keys.yaml`) to register virtual keys (`assistant` plus the 5 scoped model-only domain service keys).

### 2. Declarative Dotprompt Management (`prompts/*.prompt`) & Direct Domain Calls

- Create a repository-level `prompts/` directory using Dotprompt (`.prompt` files with YAML frontmatter for `model`, `input.schema`, and `output.schema`, plus Handlebars `{{var}}` templating), packaged into a Kubernetes ConfigMap mounted read-only into `litellm` and referenced under `prompts:` (`prompt_integration: "dotprompt"`) in `config.yaml`:
  - **Assistant prompts:** `coach-base.prompt`, `coach-orchestrator.prompt` (incorporating the 7 surface hint strings currently in `tools/catalog.go`), `coach-security-review.prompt`, `reference-intent.prompt`, `reference-reader.prompt`, `web-gap-researcher.prompt`.
  - **Domain AI prompts:** `analytics-correlation.prompt`, `analytics-program-eval.prompt`, `analytics-block-eval.prompt`, `analytics-multiblock.prompt`, `glossary-batch.prompt`, `glossary-fatigue.prompt`, `glossary-muscle.prompt`, `glossary-transfer.prompt`, `glossary-e1rm-backfill.prompt`, `glossary-text.prompt`, `lift-profile-fatigue.prompt`, `lift-profile-muscle.prompt`, `lift-profile-stimulus.prompt`, `lift-profile-suggest.prompt`, `template-evaluate.prompt`, `import-parse.prompt`.
- Because prompts are loaded from `config.yaml` (`prompt_type: "config"`), they are read-only in the LiteLLM UI — Git + ArgoCD is strictly authoritative with zero drift.
- **Direct LiteLLM invocation from all 5 domain services:** `analytics-ai`, `glossary`, `imports`, `lift_profiles`, and `templates` call `http://litellm:4000/v1/responses` directly with `prompt_id` + `prompt_variables`, authenticating with their own scoped virtual keys (allowed models only, **zero MCP servers**). Long-running services (`analytics-ai`, `imports`, `templates`) drive their own existing async/status records directly.
- **Delete the legacy continuation protocol:** Remove `DomainJob`, `src/services/assistant/internal/domainjobs/`, `needs_inference` / `domain_resume` challenge plumbing across the 5 domain services, and `PL_DOMAIN_OPERATION_AI` from `deploy/argocd/app/assistant.yaml`. Delete all inline `.tmpl`, `_prompt.txt`, `system.txt`, `import_parse_system.j2`, and `agent/prompt.go` rule strings once golden-tested.

### 3. Guardrails & Semantic Caching on `pl-valkey` (`valkey-bundle`)

- **Guardrails & Security Review on LiteLLM:**
  - Configure `litellm_content_filter` (injection/exfiltration regex rules + 2000-char limit) and `decision_model` (pre-call allow/block risk judge backed by `pl-light` → fallback `pl-coordinator` + `coach-security-review.prompt`) under `guardrails:` in `config.yaml`.
  - Before starting a turn, `pl-assistant` calls LiteLLM **`POST /apply_guardrail`** against the **raw user message only** (avoiding false positives from system rules, 5-turn history, or tool outputs), failing closed on guardrail errors.
  - Replace `Store.RateHit` PostgreSQL rate counters with LiteLLM per-user (`user = person_pk`) RPM/TPM limits tuned to accommodate multi-call turns.
  - Retain only the lightweight non-blocking `Signals()` / `HistoryReference()` extractors and `propose_change` workflow floor tightening in `pl-assistant` (deleting `guard.go` rejection/rate code and pre-call `security.go` LLM plumbing). Explicitly bypass non-ZDR guardrails on `pl-reference` / `pl-reference-embed` calls.
- **Semantic Caching on `pl-valkey` (retiring `pl-prompt-cache*`):**
  - Upgrade `pl-valkey` from `valkey/valkey:7.2.5` to a pinned tag of **`public.ecr.aws/valkey/valkey-bundle`** (official AWS ECR Public image — no DockerHub — bundling `valkey-search`).
  - Configure LiteLLM's native **`redis-semantic`** cache in `config.yaml` backed by `pl-valkey` and `pl-embed`.
  - Migrate `analytics-ai`, `glossary`, `lift_profiles`, and `templates` off `PROMPT_CACHE_URL` (`internal/cache/prompts.go`) onto LiteLLM cache headers with strict per-athlete and `analysis_version` cache namespaces (preventing cross-athlete or stale-number semantic hits). Enforce `no-cache: true` on all conversational turns and ZDR reference calls.
  - Delete `src/services/prompt-cache/`, `deploy/argocd/app/prompt-cache*.yaml`, `deploy/terraform/k8s/app/prompt_cache*.tf`, `PROMPT_CACHE_URL` env vars across all deployments, the `pl-prompt-cache-api` egress rule in `deploy/argocd/app/external-egress.yaml`, and the standalone direct `OPENAI_API_KEY` secret (leaving PVC `pl-prompt-cache-data` cleanup to the operator if needed).

### 4. Reference Knowledge Base on AWS `s3_vectors` (`ca-central-1`) & `reference-ingest` CronJob

- **Provision AWS S3 Vectors (`deploy/terraform/` AWS scope, CI-applied):** Create an S3 Vector bucket and index in `ca-central-1` (`s3vectors.ca-central-1.api.aws`) with `non_filterable_metadata_keys: ["source_text"]` and filterable metadata keys (`collection`, `scope`, `federation_id`, `edition`, `effective_date_epoch`, `source_key`, `content_sha256`), and grant `litellm`'s IRSA role least-privilege `s3vectors:*` access to that index.
- **Register in LiteLLM `config.yaml`:** Declare the S3 Vectors store under `vector_store_registry:` using `pl-reference-embed` (ZDR).
- **Standalone in-cluster `reference-ingest` CronJob:** Schedule a daily Kubernetes `CronJob` (also triggerable on demand via `kubectl create job --from=cronjob/reference-ingest ...`) with IRSA read-only access to the private reference S3 bucket and direct ClusterIP access to `http://litellm:4000/v1/rag/ingest`. The job diffs `(source_key, etag/sha256)`, ingests only new/changed PDFs with chunking (`1200` chars / `150` overlap) and structured metadata, and removes stale vectors for replaced/deleted documents.
- **Thin `ReferenceLookup` + anti-recitation guard:** Point `pl-assistant`'s `ReferenceLookup` activity at LiteLLM `POST /v1/vector_stores/{id}/search` (filtering by `scope` and `effective_date_epoch <= meet_date_epoch`) followed by `reference-reader.prompt` on `pl-reference` (ZDR, `no-log`, `no-cache: true`). Keep the 16-line deterministic 8-word verbatim check (`containsPassageRecitation`) in `src/services/assistant/internal/activities/reference.go` where both the retrieved passages and paraphrased finding are already in memory.
- **Delete legacy KB & conversation retrieval code:** Remove `src/services/assistant/internal/reference/`, `PL_REFERENCE_BUCKET` + S3 read credentials from `pl-assistant`, and legacy `internal/store/retrieval.go` + `internal/activities/retrieve.go` (`conversation_embeddings`) once pre-`five-turn-history` workflows have drained.

---

## Phased Migration Order

Each phase is independently deployable, verifiable against the live cluster, and reversible without touching production athlete data:

| Phase | Scope | Exit Bar / Live Verification | Hand-Rolled Code & Infra Removed |
|---|---|---|---|
| **Phase 1 — LiteLLM HA, Dotprompt & Direct Domain Inference** | Unmount `litellm-chatgpt-token`, drop `chatgpt` provider, scale `litellm` to `replicas: 2` (`RollingUpdate`, `1.5–2Gi` RAM); author `prompts/*.prompt` mounted via ConfigMap and declared in `config.yaml`; register scoped model-only virtual keys in `litellm-keys` for the 5 domain services; switch `analytics-ai`, `glossary`, `imports`, `lift_profiles`, `templates`, and `pl-assistant` to `prompt_id` + `prompt_variables` (direct `/v1/responses` for domain services). | Zero-downtime rolling restart of `litellm` verified; all 22 prompts active from `config.yaml`; golden-output tests pass across all 6 services; end-to-end chat + domain reports/estimates/imports succeed. | `analytics-ai/internal/prompts/templates/`, `glossary/internal/estimate/templates/`, `lift_profiles/internal/service/*_prompt.txt`, `templates/internal/evaluation/{system,formula}.txt`, `runtime/prompts/import_parse_system.j2`, rule constants in `assistant/internal/agent/prompt.go`, `assistant/internal/domainjobs/`, `needs_inference` / `domain_resume` plumbing, `PL_DOMAIN_OPERATION_AI`. |
| **Phase 2 — Guardrails & `valkey-bundle` Semantic Cache Cutover** | Upgrade `pl-valkey` to pinned `public.ecr.aws/valkey/valkey-bundle`; enable `redis-semantic` cache + `litellm_content_filter` + `decision_model` guardrails in `config.yaml`; migrate 4 domain services off `PROMPT_CACHE_URL` onto namespaced LiteLLM semantic cache; switch `pl-assistant` to `/apply_guardrail` on raw user messages + LiteLLM per-user RPM/TPM. | Injection, length, pre-call risk block, and rate-limit tests return expected refusals (fail-closed verified); Valkey semantic cache hit ratio verified with zero cross-athlete/stale-version hits; zero traffic to `pl-prompt-cache-api`; `OPENAI_API_KEY` direct secret removed. | `src/services/prompt-cache/`, `deploy/argocd/app/prompt-cache*.yaml`, `deploy/terraform/k8s/app/prompt_cache*.tf`, `PROMPT_CACHE_URL` envs, `*/internal/cache/prompts.go`, rejection/rate logic in `assistant/internal/activities/guard.go`, pre-call LLM path in `activities/security.go`. |
| **Phase 3 — Reference KB on `s3_vectors`, `reference-ingest` CronJob & ZDR Consolidation** | Provision S3 Vector bucket/index (`ca-central-1`) + IRSA in `deploy/terraform/`; add ZDR routes (`pl-reference`, `pl-reference-embed`) and `vector_store_registry:` to `litellm-config`; deploy `reference-ingest` CronJob and run initial sync; point `ReferenceLookup` at `/v1/vector_stores/{id}/search` + `reference-reader.prompt`; drain and delete legacy conversation snippet retrieval; retire `reference-litellm`. | Supplement & federation rulebook eval suite passes (including `effective_date` edition accuracy); 8-word verbatim recitation test blocked; ZDR verified (`litellm-postgres` spend/message logs and `pl-valkey` contain zero reference content); `pl-assistant` has zero S3 access. | `deploy/argocd/app/reference-litellm.yaml` + ConfigMap/Service/SA, `src/services/assistant/internal/reference/`, `internal/store/retrieval.go`, `internal/activities/retrieve.go`, `PL_REFERENCE_BUCKET` + S3 IAM access on `pl-assistant`. |

---

## Considered Alternatives (Rejected)

- **Separate `reference-litellm` Deployment:** Rejected in favor of a single HA `litellm` Deployment to eliminate duplicate proxy RAM and dual-config management, enforcing ZDR via per-model `zdr: true` / `data_collection: deny`, `turn_off_message_logging: true`, `no-log`, `no-cache: true`, and guardrail bypass.
- **`litellm-sync` post-deploy REST reconciler Job:** Rejected because LiteLLM `v1.108.8` loads `prompts:`, `guardrails:`, `vector_store_registry:`, `cache:`, and `mcp_servers:` natively from `config.yaml` + mounted ConfigMaps, letting ArgoCD manage them declaratively with zero drift.
- **Keeping domain services on `pl-assistant` `/v1/jobs` (`DomainJob`):** Rejected because the `needs_inference` / `domain_resume` loop was a legacy Codex holdover and long-running domain services already manage their own async generation records.
- **LiteLLM A2A Agent Registry, Auto-Router, and `mcp_access_groups`:** Rejected — once the 5 domain services call Prompts directly, only `pl-assistant` remains as an agent (no external A2A caller), `/auto_router/*` management is Enterprise-gated and breaks deterministic `escalate_from` tier progression in `models.go`, and `catalog.go` must remain in `pl-assistant` for ADR 0008 ES256 scope minting anyway.
- **Reference KB on `pg_vector` (`litellm-pgvector` sidecar) or `valkey`:** `valkey` vector store in LiteLLM explicitly rejects search `filters` (required for `scope` + `effective_date`) and lacks `/v1/rag/ingest`; `pg_vector` adds a Python connector sidecar with weaker `/v1/rag/ingest` support compared to native AWS `s3_vectors` in `ca-central-1`.
- **DockerHub `valkey/valkey-bundle` image:** Rejected in favor of the official AWS ECR Public image `public.ecr.aws/valkey/valkey-bundle`.

---

## Consequences

### Positive
- **Leaner control plane & smaller cluster footprint:** Retires 4 deployments (`reference-litellm`, `pl-prompt-cache`, `pl-prompt-cache-api`, `pl-prompt-cache-mcp`), removes the untracked direct `OPENAI_API_KEY` secret, removes 4x redundant S3/PDF ingestion loops and S3 IAM permissions from `pl-assistant`, and deletes the entire `DomainJob` / `needs_inference` / `domain_resume` continuation protocol.
- **Pure ArgoCD declarative AI config:** Prompts, guardrails, semantic cache, vector store registration, and MCP servers all roll out via Git PRs and ArgoCD ConfigMap updates across a 2-replica HA `litellm` Deployment — no container rebuilds for prompt edits and no custom API sync Job.
- **100% OSS LiteLLM `v1.108.8`:** Zero Enterprise license dependencies.

### Negative / Risks
- **Single-proxy blast radius for ZDR & availability:** Consolidating `reference-litellm` into `litellm` means a misconfigured global logging callback or cache setting on `litellm` could expose private reference chunks unless Phase 3 verification asserts `no-log` / `no-cache` isolation on `pl-reference` and `pl-reference-embed`. Running `litellm` at `replicas: 2` (`RollingUpdate`) mitigates availability risk.
- **Semantic cache correctness discipline:** `redis-semantic` on `pl-valkey` requires strict per-athlete + `analysis_version` cache namespace isolation on domain services and explicit `no-cache: true` on chat and reference calls so semantically similar requests never leak across athletes or stale blocks.
- **Pure vector vs hybrid search on Reference KB:** Moving from Postgres `to_tsvector` + pgvector to AWS `s3_vectors` drops lexical `ts_rank_cd` boosting; Phase 3's supplement and federation rulebook eval suite must verify retrieval precision before deleting `internal/reference/`.
- **LiteLLM version coupling:** Dotprompt, `/apply_guardrail`, `redis-semantic`, and `/v1/rag/ingest` (`s3_vectors`) evolve quickly across LiteLLM releases; upgrades must remain pinned and verified against a smoke test before rollout.

---

## Implementation Notes (Verified Against Live `ghcr.io/berriai/litellm:v1.108.8`)

- **Dotprompt template syntax & model routing:** Live `litellm:v1.108.8` renders `.prompt` bodies with Jinja2 (`{% if %}`). Each `prompts:` entry inlines `dotprompt_content` so `/prompts/{id}/info` and the LiteLLM UI display both template content and frontmatter `model:` (working around `v1.108.8`'s `len(template) == 1` guard in `_get_prompt_template` for multi-file directories), while setting `ignore_prompt_manager_model: true` only on multi-tier coach prompts (`coach-base`, `coach-orchestrator`) so fixed-model domain prompts route using their declared frontmatter `model:`.
- **Semantic cache & guardrails:** Live `v1.108.8` requires `litellm_settings.cache: true` with settings under `litellm_settings.cache_params` (`redis_semantic_cache_embedding_model`), and `POST /apply_guardrail` takes singular `{guardrail_name, text}` returning HTTP 200 `{response_text}` on allow and HTTP 400 on block. Both guardrails run with `default_on: false` so ZDR reference routes are never inspected by non-ZDR guardrails.
- **AWS `s3_vectors` direct metadata filtering & ingestion:** Direct source audit of `v1.108.8` (`S3VectorsVectorStoreConfig._query_request` and `S3VectorsRAGIngestion.store`) confirmed that `v1.108.8` neither forwards `filters` to AWS `QueryVectors` nor stores custom structured metadata (`scope`, `effective_date_epoch`, `edition`, `source_key`, `content_sha256`) on `/v1/rag/ingest`. Consequently, LiteLLM owns ZDR LLM + embedding routes (`pl-reference`, `pl-reference-embed` with `zdr: true`, `data_collection: deny`, `turn_off_message_logging: true`, `no-log`, `no-cache`) and registers `powerlifting-reference` in `vector_store_registry` (backed by read-only `s3vectors` IRSA on `litellm`) for UI visibility and inspection, while `cmd/reference-ingest` and `pl-assistant` (`internal/s3vectors`) call AWS S3 Vectors directly with SigV4 for native metadata filtering (`scope`, `collection`, `effective_date_epoch <= meet_date_epoch`) and stale-vector cleanup. `pl-assistant` holds zero S3 bucket access (`PL_REFERENCE_BUCKET` and `s3:*` removed) and only least-privilege `s3vectors:QueryVectors`.
- **Platform Skills, Unified Access Groups, and OSS Advanced Logging (Follow-up Completion):**
  - **Skills (`src/skills/powerlifting-stats/SKILL.md`, `src/skills/powerlifting-math/SKILL.md`):** Mounted via `litellm-skills` ConfigMap and synced by `litellm-keys` to both `/claude-code/plugins` (LiteLLM `/skills` UI + access group assignment) and `/v1/skills?custom_llm_provider=litellm_proxy` (hosted skills API + `litellm_skills` callback + semantic search via `pl-embed`), with `public_skills_index: false`.
  - **Access Groups:** Models carry `model_info.access_groups`, domain MCP servers carry `access_groups: ["pl-domain-mcp"]`, and `litellm-keys` reconciles 7 Unified Access Groups (`/v1/access_group`: `nolift-assistant`, `nolift-analytics-ai`, `nolift-glossary`, `nolift-imports`, `nolift-lift-profile`, `nolift-templates`, `nolift-reference-ingest`) linked to each virtual key via `access_group_ids`.
  - **OSS Advanced Logging & Metrics:** `general_settings.store_prompts_in_spend_logs: true` enables prompt/response inspection in LiteLLM Spend Logs UI while per-model `turn_off_message_logging: true` redacts ZDR `pl-reference*` calls; `litellm_settings.success_callback` / `failure_callback: ["prometheus"]` with `require_auth_for_metrics_endpoint: false` exposes `/metrics` for in-cluster Prometheus scraping (`litellm_skills` is loaded automatically via `PROXY_HOOKS`). (`store_audit_logs` DB writes remain Enterprise-gated in `v1.108.8` and are not enabled.)
