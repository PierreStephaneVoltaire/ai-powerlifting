# ADR 0028 — LobeChat Engineering Secretary, Full LiteLLM Model & MCP Access, Authentik SSO & Dapr-Backed Cline Dispatch

**Status** Proposed · **Date** 2026-12-17

## Context

NoLift already runs LiteLLM (`ghcr.io/berriai/litellm:v1.108.8`), Dapr (`dapr-scheduler` + `dapr-placement`), Authentik OIDC, CNPG PostgreSQL (`assistant-postgres` with `pgvector` and `litellm-postgres`), Valkey (`pl-valkey`), Istio Ambient Mesh (`nolift-waypoint`), Gateway API (`edge`), and KEDA HTTP idle-scaling in namespace `powerlifting`, with the k3s control plane running on the home dev machine (`nolift-k3s-server` over Tailscale) where the `cline` CLI is already installed and configured against LiteLLM.

What is missing is a mobile- and desktop-accessible, voice-enabled (TTS/STT) "engineering secretary" UI reachable while away from home that can:

1. Access **all models configured in LiteLLM** and query **all** cluster MCP servers (the 12 `pl-domain-mcp` services plus ops/GitHub/dispatch tools) to investigate bugs on `master` against live app state, plan features, file GitHub issues, and draft ADRs.
2. Trigger the existing **Cline** installation asynchronously on `nolift-k3s-server` to implement approved issues in a `git worktree` — while strictly preventing the chat frontend itself from writing or executing code.
3. Fit within tight RAM and disk limits on `nolift-k3s-server` without adding heavy databases, object stores, or per-task container isolation.

---

## Decision

```mermaid
flowchart LR
    USER["Operator (Phone / Desktop)\nHTTPS + Web Speech STT / EdgeSpeech TTS"]
    EDGE["Gateway API (edge)\nHTTPRoute chat.<domain> + KEDA Interceptor"]
    AUTH["Authentik OIDC\nOperator / Admin Policy Binding"]
    LOBE["LobeChat (lobehub/lobe-chat-database)\nKEDA 0..1 · Ambient Mesh"]
    PG["assistant-postgres (CNPG)\nDeclarative Database: lobechat + pgvector"]
    LLM["LiteLLM Proxy (:4000)\nAll models + pl-domain-mcp + ops-mcp"]
    DMCP["12 pl-domain-mcp Services\nRead-only ES256 JobToken auth"]
    GH["GitHub MCP (ops-mcp)\nRead master, Issues, ADR PRs"]
    DISP["cline-dispatcher MCP (ops-mcp)\nIn-cluster + Dapr State (pl-valkey)"]
    WORKER["Host systemd Worker (nolift-k3s-server)\nAuthenticated pull/lease + existing Cline CLI\ngit worktree + block-pr-merge.sh"]

    USER --> EDGE --> LOBE
    LOBE <--> AUTH
    LOBE <--> PG
    LOBE --> LLM
    LLM --> DMCP
    LLM --> GH
    LLM --> DISP
    WORKER -->|"Pull / heartbeat / complete (Bearer token)"| DISP
    WORKER -->|"Cline inference"| LLM
```

### 1. Deployment Footprint & KEDA Idle-Scaling

- **Image & Mode:** Deploy `lobehub/lobe-chat-database` in namespace `powerlifting` (`replicas: 1` active) under Istio Ambient (`istio.io/dataplane-mode: ambient`, `istio.io/use-waypoint: nolift-waypoint`), configured with `APP_URL=https://chat.<domain>`, `KEY_VAULTS_SECRET`, and `NEXT_AUTH_SECRET` from OpenBao / Kubernetes Secrets.
- **Database Reuse (No New CNPG Cluster):** Because `assistant-postgres` already exists (`bootstrap.initdb` does not re-run), add a `lobechat` role to `assistant-postgres` `spec.managed.roles` and a declarative CNPG `Database` resource (`postgresql.cnpg.io/v1`, `name: lobechat`, `owner: lobechat`, `extensions: [{ name: vector, ensure: present }]`) in `deploy/argocd/app/databases.yaml`, reusing `pgvector` for server-side conversation history and memory. Omit Redis, MinIO/RustFS, Langfuse, and SearXNG initially to conserve RAM and disk (if file/image uploads are added later, reuse a `lobechat/*` prefix on existing S3 bucket `powerlifting-data-2b0f699b` via IRSA).
- **Scale-to-Zero:** Front LobeChat with a dedicated KEDA HTTP `InterceptorRoute` and `ScaledObject` (`idleReplicaCount: 0`, `minReplicaCount: 1`, `maxReplicaCount: 1`) in `deploy/argocd/app/idle-scaling.yaml` so it consumes **0 MiB RAM** when unused.
- **Mesh & NetworkPolicy:** Add `lobechat-isolation` to `deploy/argocd/app/network-policy.yaml` allowing egress only to `nolift-waypoint` (`15008`), `assistant-postgres` (`5432`), `litellm` (`4000`), `authentik-server` (`80` for OIDC discovery/token exchange), and `kube-dns` (`53`), plus matching Istio `AuthorizationPolicy` entries in `deploy/argocd/app/mesh.yaml`.

### 2. Authentik SSO & Edge Routing

- **Authentik Provider:** Provision a dedicated Authentik OAuth2/OIDC provider and application (`nolift-lobechat`) for `chat.<domain>` in `terraform/k8s/core/` following `litellm_identity.tf`, restricted via `authentik_policy_expression` / `authentik_policy_binding` to the operator/admin user list (`litellm_admins` / admin group) so non-admin NoLift users cannot access the secretary or dispatch Cline.
- **LobeChat Native OIDC:** Configure LobeChat's built-in Authentik SSO (`NEXT_AUTH_SSO_PROVIDERS=authentik`, `AUTH_AUTHENTIK_ID`, `AUTH_AUTHENTIK_SECRET`, `AUTH_AUTHENTIK_ISSUER`) with credentials sourced via OpenBao / SSM + Kubernetes Secret, matching `oauth2-proxy` and `litellm`.
- **HTTPS Ingress:** Add a `chat` `HTTPRoute` to `deploy/argocd/network/routes.yaml` attached to `Gateway` `edge` (routing through the KEDA HTTP interceptor service when scaled to zero). Serving over HTTPS also satisfies browser security requirements for microphone STT.

### 3. Unified Access to All LiteLLM Models & MCP Servers

- **Access to All Models in LiteLLM (`terraform/k8s/app/litellm_mcp.tf`, `litellm.tf`, `argocd.tf`, `deploy/argocd/app/litellm-keys.yaml`):**
  - Add a `lobechat` consumer to `litellm_virtual_key_consumers` with `models = sort(keys(var.litellm_models))` so `litellm_model_access_groups` in `litellm.tf` automatically includes `"nolift-lobechat"` on **every** configured model alias (`pl-*`, `openrouter/*`, `synthetic/*`, `opencode/*`, `bedrock/*`, `gemini-*`, `Qwen/*`, and any future chat or audio models).
  - Pass the full dynamic model list from `terraform/k8s/app/argocd.tf` (`lobechat_models_json = jsonencode(sort(keys(var.litellm_models)))`) into `deploy/argocd/app/litellm-keys.yaml` so the `lobechat` virtual key stays synchronized whenever `k8s.tfvars` adds or removes models.
- **Centralized MCP Registry (`terraform/k8s/app/litellm_mcp.tf`):**
  - Keep all 12 domain services in `litellm_mcp_domains` (`pl-domain-mcp`).
  - Add two Streamable HTTP MCP servers under an `ops-mcp` access group (with matching `ServiceEntry` / `AuthorizationPolicy` in `external-egress.yaml` for `api.github.com`):
    - `github`: GitHub MCP scoped strictly to `PierreStephaneVoltaire/ai-powerlifting` (read `master`, create/comment on issues, draft ADR PRs under `docs/adr/`).
    - `cline_dispatcher`: Minimal MCP server exposing `dispatch_cline_task`, `get_task_status`, and `list_worktrees`.
  - Grant the `lobechat` consumer **both** `pl-domain-mcp` and `ops-mcp` (`mcp_servers = sort(keys(local.litellm_mcp_registry))`).
- **Domain MCP Authentication (`pl-domain-mcp` ES256 JobToken Bridge):**
  - `pl-domain-mcp` servers do **not** accept Authentik OIDC JWTs directly — they verify short-lived ES256 P-256 `JobToken` JWTs (`iss = "pl-assistant"`, `aud = "pl-domain-mcp"`, `person_pk`, `athlete_pk`, `scope`) signed by `assistant-job-token` and verified with `PL_JOB_TOKEN_PUBLIC_KEY`.
  - To avoid weakening `pl-domain-mcp` verification while preventing accidental mutations from the secretary chat, mint short-lived **read-only** operator `pl-domain-mcp` job tokens (scoped exclusively to `*:read` operations for `operator`) via a tiny token-refresher/proxy sidecar or `pl-assistant` operator-only token endpoint, forwarding `Authorization: Bearer <read-only-job-token>` on LiteLLM `/mcp` calls.
- **Hard No-Coding Boundary:** Never register shell, local filesystem, or repo-edit MCP servers in LiteLLM. Pair that tool boundary with a persistent "Engineering Secretary" agent in LobeChat whose instructions embed `.agents/skills/to-issues/SKILL.md`, `.agents/skills/to-prd/SKILL.md`, `.agents/skills/triage/SKILL.md`, and `.agents/skills/domain-modeling/ADR-FORMAT.md`.

### 4. Asynchronous Cline Execution on `nolift-k3s-server` via Dapr State + Pull Worker

- **Why Async Dispatch Instead of Direct Sync Calls:** Cline runs take minutes and would time out MCP HTTP calls. `cline-dispatcher` runs in-cluster in `powerlifting` with a Dapr sidecar backed by `pl-valkey` (Dapr state store + durable job queue), immediately returning a `job_id` and tracking transitions (`queued` → `running` → `pr_opened` | `failed`) with lease timestamps and log summaries.
- **Why Authenticated Pull Instead of Exposing Valkey/Dapr to the Host:** `pl-valkey` is ClusterIP-only and protected by `network-policy.yaml`, and Dapr sidecars run inside pod networks. Rather than piercing `pl-valkey` network isolation, `cline-dispatcher` exposes an authenticated worker API (`POST /worker/claim`, `POST /worker/heartbeat`, `POST /worker/complete`, protected by a dedicated worker bearer token from OpenBao) reachable from `nolift-k3s-server`.
- **Host systemd Worker Using Existing Cline CLI (No Container Isolation):** Run a lightweight systemd worker directly on `nolift-k3s-server` (never on AWS spot workers from ADR 0011) that leverages the **already-installed `cline` CLI** and its existing LiteLLM provider config (`~/.cline/data/settings/providers.json`). For each claimed job it:
  1. Fetches `origin/master` and creates a low-disk worktree: `git worktree add ../wt-issue-<N> -b fix/issue-<N> origin/master` (using non-`feature/*` branch names by default per `AGENTS.md` rule 4 unless infrastructure deployment is explicitly requested).
  2. Executes `CLINE_TRUST_WORKSPACE=1 cline -y --json -P litellm-openrouter-free -m <model> -c ../wt-issue-<N> "<task + issue #N>"` pointed at LiteLLM (`llm` endpoint), keeping `.agents/hooks/block-pr-merge.sh` and `.agents/skills/git-guardrails-claude-code/` active.
  3. Pushes the branch, opens a draft PR referencing `#<N>` (never merging), posts a summary comment to the GitHub issue, reports completion back to `cline-dispatcher`, and prunes merged worktrees on a timer.

### 5. TTS & STT

- **Default (0 MiB Cluster RAM):** Use LobeChat's built-in **EdgeSpeech TTS** and **Browser Web Speech API STT** over the HTTPS `chat` route.
- **Optional LiteLLM Audio Upgrade:** Expose `/v1/audio/transcriptions` (`whisper-1` / `gpt-transcribe`) and `/v1/audio/speech` (`tts-1`) in `var.litellm_models` — because `lobechat` receives all LiteLLM models dynamically, audio endpoints become available automatically with zero local GPU/RAM overhead.

---

## Considered Options

- **Container-per-task devcontainers / k8s Jobs for Cline:** Rejected due to RAM and disk pressure on `nolift-k3s-server` and redundant image/dependency duplication; `git worktree` shares `.git` objects and the already-installed host `cline` CLI and toolchains with near-zero overhead.
- **Exposing `pl-valkey` / standalone host `daprd` to `nolift-k3s-server`:** Rejected because it requires punching holes through `network-policy.yaml` for cluster-internal Redis; an authenticated pull/lease worker API on `cline-dispatcher` keeps Dapr + Valkey strictly inside the mesh.
- **Forwarding Authentik OIDC JWTs directly to `pl-domain-mcp`:** Rejected because `pl-domain-mcp` only accepts ES256 `JobToken` JWTs signed by `assistant-job-token` (`iss = pl-assistant`, `aud = pl-domain-mcp`); minting short-lived read-only job tokens preserves existing domain auth and guarantees read-only access from the secretary UI.
- **Standalone LobeChat client-only mode (`lobehub/lobe-chat`):** Rejected because browser-local storage breaks cross-device continuity between work (phone/laptop) and home.
- **Registering MCP servers directly in LobeChat instead of LiteLLM:** Rejected because LiteLLM already centralizes `pl-domain-mcp`, virtual keys, observability, and Istio egress rules (ADR 0023).

---

## Consequences

- **Positive:** Single Authentik login, single LiteLLM endpoint exposing **all** configured models and all 14+ MCP servers, zero idle RAM via KEDA, reuse of existing `assistant-postgres` (`pgvector`) and host `cline` CLI, and a hard tool-level boundary between planning (LobeChat) and coding (Cline).
- **Trade-offs / Risks:**
  - Unisolated host execution means Cline runs with host user permissions; mitigate via branch-only worktrees, existing `.agents/hooks/block-pr-merge.sh` / git guardrails, and Cline `PreToolUse` hooks blocking destructive commands.
  - Cold starts after KEDA scale-to-zero add ~10–20s on the first chat request after an idle window.
  - Granting LobeChat all `pl-domain-mcp` tools increases tool-schema prompt size; group domain MCPs into a dedicated "Live Cluster Investigator" agent (or toggleable plugin set) separate from the day-to-day Engineering Secretary agent if tool-selection accuracy degrades.
  - Granting `lobechat` access to all LiteLLM models includes paid/flagship models (`openrouter/fable-5.2`, `bedrock/*`); set a monthly spend budget cap on the `lobechat` virtual key in `litellm-keys.yaml` to prevent accidental runaway spend.

---

## Implementation Plan

1. **Provision Authentik OIDC & CNPG database/role (`terraform/k8s/core/` + `deploy/argocd/app/databases.yaml`):**
   Add the admin-gated `nolift-lobechat` Authentik OIDC provider/application (following `litellm_identity.tf`), store credentials + `KEY_VAULTS_SECRET` + `NEXT_AUTH_SECRET` in OpenBao/Secrets, and add the `lobechat` managed role and declarative CNPG `Database` (`vector` extension) to `assistant-postgres`.
2. **Grant all LiteLLM models & register ops MCPs (`terraform/k8s/app/litellm_mcp.tf`, `argocd.tf`, `deploy/argocd/app/litellm-keys.yaml`, `external-egress.yaml`):**
   Add `github` and `cline_dispatcher` under `ops-mcp`, add the `lobechat` consumer with `models = sort(keys(var.litellm_models))` (plus a monthly budget cap) and both `pl-domain-mcp` + `ops-mcp`, wire dynamic `lobechat_models_json` into `litellm-keys.yaml`, and add read-only ES256 `JobToken` minting for `pl-domain-mcp` calls.
3. **Deploy LobeChat with KEDA & HTTPS route (`deploy/argocd/app/` + `deploy/argocd/network/routes.yaml`):**
   Add `lobechat.yaml` (`OPENAI_PROXY_URL=http://litellm.powerlifting.svc.cluster.local:4000/v1`, Authentik OIDC env vars), `lobechat-isolation` in `network-policy.yaml`, `AuthorizationPolicy` in `mesh.yaml`, KEDA `InterceptorRoute` + `ScaledObject` (`0..1`) in `idle-scaling.yaml`, and the `chat` `HTTPRoute` in `routes.yaml`.
4. **Build `cline-dispatcher` MCP & Dapr state service (`src/services/cline-dispatcher/`):**
   Deploy a minimal Go Streamable HTTP service in `powerlifting` using Dapr state (`pl-valkey`) for durable jobs & leases, exposing MCP tools (`dispatch_cline_task`, `get_task_status`, `list_worktrees`) to LiteLLM and authenticated pull/heartbeat/complete endpoints to the host worker.
5. **Enable host Cline dispatch worker on `nolift-k3s-server` (`systemd` + `git worktree`):**
   Add a lightweight systemd worker unit on `nolift-k3s-server` that uses the already-installed `cline` CLI and LiteLLM config, pulls claimed jobs from `cline-dispatcher`, manages `git worktree` checkouts with `.agents/hooks/block-pr-merge.sh` active, opens draft PRs referencing the GitHub issue, and prunes merged worktrees on a timer.
6. **Configure Secretary agents & TTS/STT in LobeChat:**
   Create the Engineering Secretary agent (embedding `.agents/skills/to-issues`, `to-prd`, `triage`, and `domain-modeling/ADR-FORMAT.md`) plus an optional Live Domain Investigator agent (holding `pl-domain-mcp`), enable EdgeSpeech + Web Speech STT (or LiteLLM audio), and verify end-to-end: voice bug report → GitHub issue → Cline draft PR.
