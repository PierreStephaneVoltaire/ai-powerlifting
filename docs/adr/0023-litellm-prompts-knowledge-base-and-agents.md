# ADR 0023 — Consolidate Prompts, Knowledge Base, Guardrails, Caching, and Agent Governance onto LiteLLM

**Status** Proposed · **Date** 2026-12-06

> This ADR is intentionally written as a **Proposed** detailed design ready for `/grill-me` stress-testing before implementation begins. Every open architectural fork is marked under [Open Design Decisions](#open-design-decisions-for-grill-me).

## Context

Both `litellm` and `reference-litellm` in namespace `powerlifting` already run **`ghcr.io/berriai/litellm:v1.108.8`**, backed by CNPG PostgreSQL (`litellm-postgres`) and wired into Istio Ambient Mesh. Today, however, NoLift uses LiteLLM almost exclusively as a model router and MCP pass-through (`mcp_servers` in `terraform/k8s/app/litellm.tf`), while maintaining a large amount of hand-rolled AI plumbing across six services and three auxiliary cache deployments:

### Current hand-rolled inventory

1. **Prompts scattered across 6 services in 4 formats**
   - `src/services/assistant/internal/agent/prompt.go` — Go string constants (`baseRules`, `orchestratorRules`, `historyRules`) and manual `strings.Builder` assembly.
   - `src/services/assistant/internal/activities/security.go` — inline `securityInstructions` and `securityPrompt()`.
   - `src/services/assistant/internal/activities/reference.go` — inline private-reference reader system prompt.
   - `src/services/assistant/internal/workflow/reference.go` — inline `referenceIntentMessages` classifier and `webGapMessages` prompts.
   - `src/services/analytics-ai/internal/prompts/templates/*.tmpl` (`block_evaluation_system`, `correlation_system`, `correlation_user`, `multi_block_comparison_system`, `program_evaluation_system`) + `tools/*.json`.
   - `src/services/glossary/internal/estimate/templates/*.tmpl` (`batch_system`, `batch_user`, `e1rm_backfill_system`, `fatigue_system`, `glossary_text_system`, `lift_transfer_system`, `muscle_group_system`, `shared`).
   - `src/services/lift_profiles/internal/service/*_prompt.txt` (`fatigue_prompt`, `muscle_prompt`, `stimulus_prompt`, `suggest_prompt`).
   - `src/services/templates/internal/evaluation/{system.txt,formula.txt}`.
   - `src/services/runtime/prompts/import_parse_system.j2` (embedded via `include_str!` in `src/services/imports/src/inference.rs`).
   - Updating a single prompt rule currently requires recompiling, building, and redeploying the owning Go or Rust service image.

2. **Hand-rolled Reference Knowledge Base & ingestion loop (`src/services/assistant/internal/reference/`)**
   - Every `pl-assistant` replica (4 replicas) runs background S3 polling, PDF text extraction, 1200-char/150-char chunking, batch embedding via `reference-litellm`, and custom pgvector SQL queries over `assistant-postgres` for private supplement guides (`scope = "supplements"`) and federation rulebooks (`scope = "federation:<id>"` + `effective_date`).
   - Legacy conversation snippet embeddings in `src/services/assistant/internal/store/retrieval.go` and `internal/activities/retrieve.go` remain in the codebase even though `ConversationTurn` in `internal/workflow/turn.go` already bypasses them behind the `five-turn-history` Dapr patch in favor of deterministic 5-turn loading + `read_conversation_history` (ADR 0007 update).

3. **Hand-rolled Guardrails, Rate Limiting, and Security Subagent**
   - `src/services/assistant/internal/activities/guard.go` implements regex prompt-injection patterns, a 2000-character limit, and custom PostgreSQL per-minute rate counters (`Store.RateHit`).
   - `src/services/assistant/internal/activities/security.go` implements a custom LLM-as-judge risk classifier (`verdict: allow | require_approval | block`).

4. **Hand-rolled Semantic Prompt Cache (`pl-prompt-cache`, `pl-prompt-cache-api`, `pl-prompt-cache-mcp`)**
   - Four domain services (`analytics-ai`, `glossary`, `lift_profiles`, `templates`) call `http://pl-prompt-cache-api:8000` (`src/services/prompt-cache/`), backed by a dedicated Qdrant deployment (`ghcr.io/qdrant/qdrant/qdrant:v1.15.5`, currently errored in-cluster), `pl-prompt-cache-mcp`, `pl-valkey`, and a separate direct `OPENAI_API_KEY` secret that bypasses LiteLLM spend tracking and routing.

5. **Hand-rolled Agent Routing, Surface Tool Catalogs, and Delegation Plumbing**
   - `src/services/assistant/internal/orchestration/models.go`, `internal/tools/catalog.go`, and `internal/workflow/agent.go` manually manage model-tier selection (`low`/`medium`/`high` → `pl-responder-fast`/`pl-coordinator`/`pl-strong`), surface profiles (`general`, `session-design`, `template-phase`, `goals`, `supplements`, `biometrics`, `research`), and `PL_DOMAIN_OPERATION_AI` JSON env maps (`deploy/argocd/app/assistant.yaml`).

### Verified capabilities of live LiteLLM `v1.108.8`

Inspection of `deploy/litellm`'s live OpenAPI schema and installed modules confirms that `v1.108.8` ships natively with:
- **Prompt Management** (`/prompts`, `/prompts/{id}/versions`, `/prompts/test`) supporting **`dotprompt`** templates (`prompt_id` + `prompt_variables` passed on `/v1/responses` and `/v1/chat/completions`), plus `generic_prompt_management`, `langfuse`, `bitbucket`, `gitlab`, `arize_phoenix`, and `custom`.
- **Vector Stores & RAG** (`/v1/vector_stores*`, `/v1/vector_stores/{id}/search`, `/v1/rag/ingest`, `/v1/rag/query`) with built-in providers including **`s3_vectors`** (direct AWS API via `BaseAWSLLM` / IRSA), **`pg_vector`** (HTTP client to `BerriAI/litellm-pgvector`), **`valkey`** (direct RESP `FT.SEARCH` via `valkey-search`), **`bedrock`**, **`openai`**, **`milvus`**, and **`ragflow`**.
- **Guardrails** (`/guardrails`, `/apply_guardrail`, `/policies/{id}/resolved-guardrails`) including **`litellm_content_filter`** (regex/keyword/length), **`decision_model`** (LLM-as-judge), **`custom_code`**, and **`generic_guardrail_api`**, attachable per key, model, or agent in pre-call / post-call / during-call modes.
- **Agent Gateway & A2A Registry** (`/v1/agents`, `/a2a/{agent_id}`, `/v1/a2a/discover`, `/v1/agents/{id}/kill_switch`, `/v1/skills`) with Agent Cards, per-agent virtual keys, `object_permission` (`models`, `mcp_servers`, `mcp_access_groups`, `mcp_toolsets`, `mcp_tool_permissions`, `agents`), RPM/TPM limits, and per-agent spend/trace analytics.
- **MCP Access Groups & Toolsets** (`/v1/mcp/access_groups`, `/toolset/{name}/mcp`, semantic MCP tool filtering) and **Auto-Router** (`/auto_router/*`) for complexity-tier routing.
- **Native Proxy Caching** (exact + semantic caching backed by Valkey/Redis, plus upstream provider prompt caching visibility).

---

## Decision

Move **prompt storage/versioning, reference knowledge base ingestion/retrieval, pre/post-call guardrails, LLM response caching, MCP toolset grouping, complexity routing, and A2A agent registry/governance** onto LiteLLM `v1.108.8`, and delete the corresponding hand-rolled implementations.

At the same time, draw a **hard architectural boundary**: LiteLLM is an **AI control plane and A2A/MCP gateway, not a durable workflow runtime or authorization authority**. The following invariants from [ADR 0007](0007-assistant-on-dapr-durable-workflows.md) and [ADR 0008](0008-signed-job-identity-for-ai-tool-calls.md) explicitly stay in our thin Go/Dapr runtime (`pl-assistant`) and domain services:

1. **ADR 0008 signed job identity & object-level RBAC**: `pl-assistant` resolves the requester live via Profile `access_context` and mints short-lived per-call ES256 job JWTs forwarded through LiteLLM MCP (`x-mcp-{alias}-authorization`). Neither LiteLLM config nor prompt instructions can ever widen an athlete's scope.
2. **Human-in-the-loop `propose_change` durability**: Dapr durable workflows remain the state machine for multi-step checkpointing, proposal storage, waiting indefinitely for Person approval/rejection, version re-checks, and idempotent commits.
3. **Private conversation history & private log notes**: Per-conversation history (last 5 turns + `read_conversation_history`) stays in `assistant-postgres` with strict visibility/permission filtering (`CONTEXT.md`). Athlete conversation text is never indexed into a shared LiteLLM vector store.
4. **Copyright / anti-recitation enforcement for private reference guides**: Private guides (supplement guides and federation rulebooks) remain behind Zero Data Retention (`zdr: true`, `data_collection: deny`, `turn_off_message_logging: true`) and an 8-word verbatim recitation check so copyrighted passages cannot be echoed to users or logged by model providers.

```mermaid
flowchart TB
  subgraph Clients
    WEB[Web / Mobile Portal]
    DISC[pl-coach-discord]
    DOM[Domain Services<br/>analytics-ai, glossary, imports,<br/>lift_profiles, templates]
  end

  subgraph ThinRuntime["Thin Durable Runtime (Go + Dapr)"]
    ASST[pl-assistant<br/>Dapr Workflows · Propose/Approve ·<br/>ES256 Job JWT · 5-turn PG History]
    SYNC[litellm-sync Job<br/>GitOps reconciler for keys, prompts,<br/>guardrails, MCP toolsets, A2A agents]
    INGEST[reference-ingest Job<br/>S3 -> reference-litellm /v1/rag/ingest]
  end

  subgraph LiteLLMPlane["LiteLLM Control Plane (v1.108.8)"]
    LLM[litellm<br/>Dotprompt · Guardrails · Auto-Router ·<br/>Valkey Cache · MCP Toolsets · A2A Registry]
    RLLM[reference-litellm (ZDR)<br/>Zero-logging Vector Store Search +<br/>Reference Reader Prompt]
    LPG[(litellm-postgres)]
    VAL[(pl-valkey)]
  end

  subgraph StorageAndTools["Backing Stores & Domain MCP"]
    VS[(Vector Store<br/>pg_vector sidecar or S3 Vectors)]
    APG[(assistant-postgres<br/>Dapr state · conversations · proposals · audit)]
    MCP[12+ Domain MCP Services<br/>verify ES256 JWT + access_context]
  end

  WEB & DISC --> ASST
  DOM -->|/v1/jobs| ASST
  ASST -->|prompt_id + vars + guardrails| LLM
  ASST -->|A2A / MCP + ES256 JWT| LLM
  ASST -->|reference lookup| RLLM
  ASST <--> APG
  LLM <--> LPG
  LLM <--> VAL
  LLM -->|x-mcp-*-authorization| MCP
  RLLM <--> VS
  INGEST --> RLLM
  SYNC --> LLM
  SYNC --> RLLM
```

---

### 1. Declarative GitOps Sync into LiteLLM (`litellm-sync` Job)

- Extend the existing `litellm-keys` post-deploy Job pattern (`deploy/argocd/app/litellm-keys.yaml`) into a single idempotent **`litellm-sync`** Job (sync-wave `1`, triggered by content checksum annotation) that reconciles Git-committed manifests into LiteLLM's PostgreSQL DB via its REST API:
  - Virtual keys & `object_permission` (`mcp_servers`, `mcp_toolsets`, `models`, `agents`, `vector_stores`)
  - Versioned `dotprompt` definitions (`prompts/*.prompt`)
  - Guardrail definitions & policy attachments (`/guardrails`)
  - MCP access groups & toolsets (`/v1/mcp/access_groups`)
  - A2A Agent Cards & kill-switch endpoints (`/v1/agents`)
- Keep `STORE_MODEL_IN_DB: 'False'` for model routing (models and provider credentials stay Terraform-rendered in `litellm-config` via `terraform/k8s/app/litellm.tf`), while prompts, guardrails, keys, vector-store metadata, and A2A agent cards live in `litellm-postgres` with **Git as the canonical source of truth**.
- Prompt iteration in the LiteLLM UI (`/prompts/test`) is allowed for experimentation, but production prompt versions are promoted through PRs to `prompts/` so every change is code-reviewed and reproducible across cluster rebuilds.

### 2. Centralized Prompt Management (`dotprompt`)

- Create a repository-level `prompts/` directory using Dotprompt (`.prompt` with YAML frontmatter for `model`, `input.schema`, and `output.schema`, plus Handlebars `{{var}}` templating):
  - **Assistant prompts:** `coach-base.prompt`, `coach-orchestrator.prompt`, `coach-security-review.prompt`, `reference-intent.prompt`, `reference-reader.prompt`, `web-gap-researcher.prompt`.
  - **Domain AI job prompts:** `analytics-correlation.prompt`, `analytics-program-eval.prompt`, `analytics-block-eval.prompt`, `analytics-multiblock.prompt`, `glossary-batch.prompt`, `glossary-fatigue.prompt`, `glossary-muscle.prompt`, `glossary-transfer.prompt`, `glossary-e1rm-backfill.prompt`, `glossary-text.prompt`, `lift-profile-fatigue.prompt`, `lift-profile-muscle.prompt`, `lift-profile-stimulus.prompt`, `lift-profile-suggest.prompt`, `template-evaluate.prompt`, `import-parse.prompt`.
- Services stop building system prompt strings in Go/Rust. Instead:
  - `pl-assistant` and domain job builders pass `prompt_id` (pinned to a major version or alias) + structured `prompt_variables` (pinned session/template IDs, athlete metrics, sanitized context) to LiteLLM `/v1/responses`.
  - Structured output JSON schemas currently stored as ad-hoc `tools/*.json` / Rust `json!({...})` stay aligned with Dotprompt `output.schema` so schema + instructions evolve atomically.
- Delete all inline `.tmpl`, `_prompt.txt`, `system.txt`, `import_parse_system.j2`, and `agent/prompt.go` rule strings once each caller is migrated and golden-tested.

### 3. Reference Knowledge Base on LiteLLM Vector Stores & `/v1/rag/ingest`

- Remove the in-process S3/PDF/chunker/embedder/pgvector stack (`src/services/assistant/internal/reference/`). `pl-assistant` pods should never hold AWS S3 reference-bucket read loops or run PDF extraction on startup across 4 replicas.
- Move ingestion into a standalone **`reference-ingest` Kubernetes Job / CronJob** (or S3-triggered batch task) that reads new/changed PDFs from the private reference S3 bucket and uploads them to **`reference-litellm` `POST /v1/rag/ingest`** with explicit chunking (`1200` chars / `150` overlap), `pl-embed`, and structured metadata (`collection`, `scope`, `federation_id`, `edition`, `effective_date`, `source_key`, `content_sha256`).
- **Keep `reference-litellm` isolated as the ZDR proxy** (`turn_off_message_logging: true`, `disable_spend_logs: true`, `disable_error_logs: true`, `data_collection: deny`, `zdr: true`, stdout/stderr discarded) for both ingestion embeddings and reference search/reader synthesis.
- **Recommended vector store backend (default proposal — confirm in `/grill-me`):**
  - **Option A (Recommended default): `pg_vector` via `BerriAI/litellm-pgvector` sidecar** backed by the existing CNPG PostgreSQL cluster (`assistant-postgres` dedicated schema `reference_kb`).
    - *Why:* Zero new AWS infrastructure, supports exact SQL metadata predicates (critical for `federation:<id>` + `effective_date <= meet_date` ordering by latest effective edition), keeps private guide chunks inside the cluster, and matches LiteLLM's OpenAI-compatible `/v1/vector_stores` + `/v1/rag/ingest` contract.
  - **Option B: AWS `s3_vectors`** (`S3VectorsVectorStoreConfig`, built into `v1.108.8`).
    - *Why consider:* Serverless, zero cluster RAM/sidecar, native IRSA auth via `BaseAWSLLM`.
    - *Caveat to verify before choosing:* Confirm `v1.108.8` `s3_vectors` supports `/v1/rag/ingest` writes cleanly (`get_vector_store_endpoints_by_type` currently lists `write: []` on `S3VectorsVectorStoreConfig` while using `s3_vectors_ingest_target` in the RAG pipeline) and supports `effective_date` range filtering without post-filtering truncation.
  - **Option C (Rejected): `valkey` vector search** — requires loading the `valkey-search` module into `pl-valkey` and stores durable KB documents in volatile cache memory.
- **Anti-recitation guard:** Keep the deterministic 8-word verbatim check (`containsPassageRecitation`) either as a LiteLLM `custom_code` post-call guardrail on `reference-litellm` or in the thin `ReferenceLookup` wrapper before returning `{coverage, finding, gap}` to the main orchestrator.
- **Dead conversation retrieval cleanup:** Remove `internal/store/retrieval.go`, `internal/activities/retrieve.go`, and `conversation_embeddings` writes once all in-flight workflows pre-dating the `five-turn-history` patch have drained.

### 4. Guardrails & Native Caching (Retiring `guard.go` and `pl-prompt-cache*`)

- **Guardrails:**
  - Replace `activities/guard.go` regex injection checks and 2000-char limit with LiteLLM **`litellm_content_filter`** + pre-call regex/length guardrails attached to the assistant virtual key.
  - Replace `Store.RateHit` PostgreSQL rate counters with LiteLLM per-user (`user` metadata = `person_pk`) RPM/TPM limits.
  - Replace `activities/security.go` pre-call risk review with a LiteLLM **`decision_model`** guardrail (using `pl-light` → fallback `pl-coordinator` + `coach-security-review.prompt`) returning structured risk signals. Retain a thin workflow check in `pl-assistant` **only** for destructive/approval-dependent `propose_change` commits (where the verdict must tighten the workflow's `runState.Floor` and block direct commits).
- **Retire `pl-prompt-cache`, `pl-prompt-cache-api`, and `pl-prompt-cache-mcp`:**
  - Enable LiteLLM's native **Valkey cache** (`cache: { type: redis, host: pl-valkey... }` + semantic cache using `pl-embed` where appropriate) on `litellm`.
  - Migrate `analytics-ai`, `glossary`, `lift_profiles`, and `templates` off `PROMPT_CACHE_URL` (`internal/cache/prompts.go`) onto standard LiteLLM caching headers (`x-litellm-cache-key` / `cache-control` / deterministic input version hash already computed by each service).
  - Delete `src/services/prompt-cache/`, `deploy/argocd/app/prompt-cache*.yaml`, `terraform/k8s/app/prompt_cache*.tf`, the `pl-prompt-cache-api` egress rule in `deploy/argocd/app/external-egress.yaml`, the Qdrant PVC (`pl-prompt-cache-data`), and the standalone `OPENAI_API_KEY` secret — reclaiming ~768 MiB–1 GiB cluster RAM and closing the unmonitored OpenAI key bypass.

### 5. Agent Registry (A2A), MCP Toolsets, and Complexity Routing

- Register NoLift's specialist agents in LiteLLM `/v1/agents` with typed Agent Cards, per-agent virtual keys, `object_permission`, and kill switches:
  - **`coach-orchestrator`** — primary user-facing conversational agent (`pl-assistant`), allowed read-only MCP toolsets + A2A calls to specialist agents; write operations still route exclusively through `propose_change` in Dapr.
  - **`reference-researcher`** — ZDR-isolated supplement guide & federation rulebook researcher (calls `reference-litellm` vector stores + optional `pl-web` for explicit gaps only).
  - **`analytics-reporter`** — wraps `analytics-ai` domain jobs (`correlation_analysis`, `program_evaluation`, `block_*`, `multi_block_comparison`).
  - **`program-importer`** — wraps `imports` (`import_parse_file`) with `pl-documents`.
  - **`catalog-estimator`** — wraps `glossary`, `lift_profiles`, and `templates` AI estimation/evaluation jobs.
- Replace `internal/tools/catalog.go` surface profiles and `PL_DOMAIN_OPERATION_AI` env JSON with **LiteLLM MCP Access Groups / Toolsets** (`/v1/mcp/access_groups`, `/toolset/{name}/mcp`) and **LiteLLM Auto-Router** (complexity tiers replacing `internal/orchestration/models.go`).
- **Preserve ADR 0008 untouched:** Every MCP tool call from any A2A agent still carries a short-lived ES256 job token minted by `pl-assistant` for `(person_pk, athlete_pk, workflow_id, allowed_operations)` and forwarded via `x-mcp-{alias}-authorization`. Domain services continue verifying signature, expiry, audience, and live `access_context` independently of LiteLLM.

---

## Phased Migration Order

Each phase is independently deployable, verifiable against the live cluster, and reversible without touching production user data:

| Phase | Scope | Exit Bar / Live Verification | Hand-Rolled Code Removed |
|---|---|---|---|
| **Phase 1 — GitOps Sync & Prompt Management** | Build `litellm-sync` Job (extending `litellm-keys`); author `prompts/*.prompt` for all 6 services; add `prompt_id` + `prompt_variables` support to `pl-assistant` and domain job inference callers. | All prompts visible in `/prompts/list` with Git SHA/version; golden-output regression tests match existing `testdata/` across `analytics-ai`, `glossary`, `imports`, `lift_profiles`, `templates`, and `assistant`. | `analytics-ai/internal/prompts/templates/`, `glossary/internal/estimate/templates/`, `lift_profiles/internal/service/*_prompt.txt`, `templates/internal/evaluation/{system,formula}.txt`, `runtime/prompts/import_parse_system.j2`, rule constants in `assistant/internal/agent/prompt.go`. |
| **Phase 2 — Guardrails & Cache Cutover** | Enable LiteLLM Valkey caching; migrate 4 domain services off `PROMPT_CACHE_URL`; register pre-call content/rate/decision-model guardrails in `litellm-sync`. | Injection/length/rate tests return expected refusals from LiteLLM; cache hit ratio verified in Valkey; zero traffic to `pl-prompt-cache-api`; `OPENAI_API_KEY` direct secret removed. | `src/services/prompt-cache/`, `deploy/argocd/app/prompt-cache*.yaml`, `terraform/k8s/app/prompt_cache*.tf`, `*/internal/cache/prompts.go`, `assistant/internal/activities/guard.go`, pre-call path in `activities/security.go`. |
| **Phase 3 — Reference KB Cutover & Retrieval Cleanup** | Deploy chosen vector store backend (`litellm-pgvector` or `s3_vectors`) wired to `reference-litellm`; run `reference-ingest` Job over S3 reference bucket; point `lookup_reference` to `/v1/vector_stores/{id}/search` + `reference-reader.prompt`; drain and delete legacy conversation snippet retrieval. | Supplement & federation rulebook eval suite passes (including `effective_date` edition accuracy); verbatim 8-word recitation test blocked; `reference-litellm` logs remain empty (ZDR verified); `pl-assistant` startup no longer touches S3. | `src/services/assistant/internal/reference/`, `internal/store/retrieval.go`, `internal/activities/retrieve.go`, `PL_REFERENCE_BUCKET` + AWS S3 read loop from `pl-assistant`. |
| **Phase 4 — A2A Agents, MCP Toolsets & Auto-Router** | Register specialist A2A agents in `/v1/agents`; define MCP access groups/toolsets in LiteLLM; replace `internal/orchestration/models.go` and `PL_DOMAIN_OPERATION_AI` with Auto-Router / agent-scoped model bindings; wire `/v1/agents/{id}/kill_switch`. | End-to-end chat, Discord, and mobile assistant turns pass; ADR 0008 negative tests (cross-athlete access, unmapped operation, expired JWT, approval bypass) all denied by domain services; agent spend & traces visible in LiteLLM/OTel. | `assistant/internal/orchestration/models.go`, surface-profile routing in `internal/tools/catalog.go`, `PL_DOMAIN_OPERATION_AI` JSON blob in `deploy/argocd/app/assistant.yaml`. |

---

## Consequences

### Positive
- **Single AI control plane:** Prompt changes, model routing, guardrails, caching, KB search, MCP toolsets, and agent kill switches all live in LiteLLM with unified spend/OTel telemetry and GitOps reconciliation.
- **Smaller blast radius & lower memory footprint:** Removes 3 deployments (`pl-prompt-cache` Qdrant, `pl-prompt-cache-api`, `pl-prompt-cache-mcp`), removes an untracked direct `OPENAI_API_KEY` secret, eliminates 4x redundant S3/PDF ingestion loops from `pl-assistant`, and shrinks `pl-assistant` to a thin durable Dapr orchestrator + ADR 0008 token mint.
- **Faster prompt iteration:** Prompts can be tested via LiteLLM `/prompts/test` and rolled out via `litellm-sync` without rebuilding Go or Rust service containers.

### Negative / Risks
- **Stronger dependency on `litellm` + `litellm-postgres` availability:** Today `litellm` runs `replicas: 1` with `strategy: Recreate` (because of the `ReadWriteOnce` `litellm-chatgpt-token` PVC). Moving prompts, guardrails, cache, and A2A routing onto `litellm` makes HA (`replicas: 2`, removing or isolating the RWO ChatGPT PVC) much more important.
- **LiteLLM version coupling:** Prompt Management (`dotprompt`), `/v1/rag/*`, Guardrails, and `/v1/agents` are rapidly evolving LiteLLM APIs; upgrades must be pinned and verified against a smoke-test script in CI/staging before rolling out.
- **Dual-proxy complexity if `reference-litellm` stays separate:** `litellm-sync` must reconcile both `litellm` and `reference-litellm` (though `reference-litellm` only needs `reference-reader.prompt`, its vector store registration, and the anti-recitation guardrail).

---

## Open Design Decisions (for `/grill-me`)

1. **Vector store backend for private Reference KB:**
   - **Proposed default:** `pg_vector` via `BerriAI/litellm-pgvector` sidecar on existing CNPG PostgreSQL (exact `scope` + `effective_date` filtering, zero new AWS infra).
   - **Alternative:** AWS `s3_vectors` (zero cluster RAM/sidecar, but requires Terraform AWS resources + verifying `/v1/rag/ingest` write path and date-range filtering in `v1.108.8`).
2. **ZDR isolation (`reference-litellm` vs consolidated `litellm`):**
   - **Proposed default:** Keep `reference-litellm` as a dedicated zero-logging, zero-spend-log, ZDR-only Deployment so a misconfiguration in `litellm` UI/logging can never capture private copyrighted guides.
   - **Alternative:** Consolidate onto a single `litellm` Deployment using per-model `turn_off_message_logging` + `zdr: true` (simpler ops, weaker blast-radius isolation).
3. **GitOps-only vs UI-editable Prompts & Guardrails:**
   - **Proposed default:** Git (`prompts/*.prompt`) is authoritative and reconciled by `litellm-sync`; LiteLLM UI is for testing/observability only.
   - **Alternative:** Allow live hot-edits in LiteLLM UI with periodic export/pinning back to Git (faster tuning, risk of drift/unreviewed prompt changes).
4. **Agent execution layer behind LiteLLM A2A:**
   - **Proposed default:** Keep thin Go + Dapr durable workflows (`pl-assistant`) as the execution runtime behind LiteLLM A2A agents (preserves durable multi-day approval waits, crash recovery, and ADR 0008 ES256 token minting with zero new language/runtime).
   - **Alternative:** Replace the Go agent loop with a Python/TS agent framework (e.g. ADK/LangGraph/PydanticAI) exposed as A2A servers behind LiteLLM (more off-the-shelf agent patterns, but re-introduces Python runtime and duplicates Dapr durability/ADR 0008 wiring).
5. **LiteLLM HA (`replicas: 1` → `2`):**
   - **Proposed default:** Remove or separate the unused/legacy RWO `litellm-chatgpt-token` PVC from `deploy/argocd/app/litellm.yaml` so `litellm` can run `replicas: 2` with `RollingUpdate` before Phase 2 cutover.
6. **Domain AI jobs (`analytics-ai`, `glossary`, `imports`, `lift_profiles`, `templates`) invocation path:**
   - **Proposed default:** Keep the `/v1/jobs` durable continuation protocol through `pl-assistant` (ADR 0007) for long-running async jobs, while switching the inference payload to `prompt_id` + `prompt_variables` so domain services own data preparation and LiteLLM owns prompts/models/caching.
   - **Alternative:** Have lightweight synchronous estimators (`glossary`, `lift_profiles`) call LiteLLM directly with their own scoped virtual keys, keeping Dapr `/v1/jobs` only for long-running async jobs (`analytics-ai`, `imports`, `template_evaluate`).
