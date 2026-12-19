# ADR 0028 — Self-Hosted LobeHub Operator Chat, Full LiteLLM Model & MCP Access, Authentik SSO & Native Execution Devices

**Status** Accepted · **Date** 2026-12-17

## Context

NoLift already runs LiteLLM (`ghcr.io/berriai/litellm:v1.108.8`), Authentik OIDC, CNPG PostgreSQL (`assistant-postgres` with `pgvector`), Valkey (`pl-valkey`), Istio Ambient Mesh (`nolift-waypoint`), Gateway API (`edge`), and KEDA HTTP idle-scaling in namespace `powerlifting`, with the k3s control plane running on the Ubuntu dev machine (`nolift-k3s-server` over Tailscale).

We want a voice-enabled (TTS/STT) web/mobile engineering chat accessible while away from home on `chat.nolift.training` that:

1. Has access to **all models configured in LiteLLM** and **all** cluster MCP servers (`pl-domain-mcp` + GitHub) to investigate bugs on `master`, plan features, file GitHub issues, and draft ADRs.
2. **Never writes or executes code itself** in the planning/triage chat.
3. Delegates coding tasks to a real coding harness on `nolift-k3s-server` pointed at LiteLLM, with clean separation between `ai-powerlifting` work and throwaway scratchpad tasks — without container-per-task RAM/disk bloat or custom orchestration plumbing.

---

## Decision

```mermaid
flowchart LR
    USER["Operator (Phone / Desktop)\nHTTPS chat.nolift.training\nWeb Speech STT / EdgeSpeech TTS"]
    EDGE["Gateway API (edge)\nHTTPRoute chat + KEDA Interceptor"]
    AUTH["Authentik OIDC\nOperator / Admin Policy Binding"]
    LOBE["LobeHub (lobehub/lobehub 2.3.10)\nKEDA 0..1 · Ambient Mesh"]
    GW["lobehub-gateway (0.5.3)\nagent :8787 · device :8788\nalways on"]
    PG["assistant-postgres (CNPG)\nDeclarative Database: lobechat + pgvector"]
    S3["RustFS (private S3)\nlocal PVC · lobechat bucket"]
    LLM["LiteLLM Proxy (:4000)\nAll models + pl-domain-mcp + ops-mcp"]
    DMCP["12 pl-domain-mcp Services\nRead-only ES256 JobToken auth"]
    GH["GitHub MCP (ops-mcp)\napi.githubcopilot.com/mcp/"]
    DEV["Host Execution Device (nolift-k3s-server)\nlh CLI systemd user service\nOpenCode locked to LiteLLM"]

    USER --> EDGE --> LOBE
    LOBE <--> AUTH
    LOBE <--> PG
    LOBE <--> S3
    LOBE -->|"lobechat virtual key"| LLM
    LLM --> DMCP
    LLM --> GH
    LOBE <-->|"AGENT_GATEWAY_URL\nDEVICE_GATEWAY_URL"| GW
    GW <-->|"lh connect"| DEV
    DEV -->|"coding-harness virtual key"| LLM
```

### 1. Lean LobeHub Deployment on k3s (Reuse DB + KEDA Scale-to-Zero)

- **Workload:** Deploy `lobehub/lobehub` (2.x server-DB image) in namespace `powerlifting` under Istio Ambient (`istio.io/dataplane-mode: ambient`, `istio.io/use-waypoint: nolift-waypoint`), pinned by digest to `lobehub/lobehub:2.3.10@sha256:9748a076…ea389`. `lobehub/lobe-chat-database` v1.143.3 lacks Execution Devices, `lh connect`, the Device Gateway and `S3_INTERNAL_ENDPOINT`. `APP_URL` is the bare `https://chat.<zone>`; NextAuth is replaced by Better Auth (`AUTH_SECRET`, `AUTH_SSO_PROVIDERS=authentik`, `AUTH_DISABLE_EMAIL_PASSWORD=1`, `AUTH_AUTHENTIK_ID/SECRET/ISSUER`) and NextAuth variables are removed. The CNPG cluster has no `pg_search` extension, so `FTS_SEARCH_PROVIDER=pg_like`; Redis uses the existing `pl-valkey` (`REDIS_URL`, `REDIS_PREFIX=lobechat`). The image runs schema migrations at startup and has no `/api/health` route, so probes stay TCP on port 3210.
- **Database and object-storage reuse:** Add a `lobechat` managed role and declarative CNPG `Database` (`postgresql.cnpg.io/v1`, `name: lobechat`, `owner: lobechat`, `extensions: [{ name: vector, ensure: present }]`) to existing `assistant-postgres` (`deploy/argocd/app/databases.yaml`), reusing `pgvector`. Run one RustFS 1.1.0 replica with a 10 GiB PVC and a private `lobechat` bucket for user uploads. Do not add Langfuse or SearXNG.
- **File uploads:** Use a private RustFS S3-compatible `lobechat` bucket backed by a 10 GiB PVC. Terraform generates the RustFS credentials into the `rustfs-credentials` Kubernetes Secret; no AWS workload identity is granted to LobeChat for file storage. The server uses `S3_INTERNAL_ENDPOINT=http://rustfs.powerlifting.svc.cluster.local:9000` for its own S3 requests while `S3_ENDPOINT=https://objects.<zone>` signs browser presigned URLs, so the pod no longer needs the `rustfs-browser-endpoint` external egress.
- **Scale-to-Zero:** Front LobeHub with a dedicated KEDA HTTP `InterceptorRoute` (header-matched via `X-NoLift-Route: lobechat`) and `ScaledObject` (`idleReplicaCount: 0`, `minReplicaCount: 1`, `maxReplicaCount: 1`) in `deploy/argocd/app/lobechat.yaml` so it consumes **0 MiB RAM** when idle without coupling to `nolift-idle-gate`. The always-on `lobehub-gateway` described in section 4 holds in-flight runs and device WebSockets while LobeHub scales down.
- **NetworkPolicy & Mesh:** Add `lobechat-isolation` to `deploy/argocd/app/network-policy.yaml` allowing egress to `nolift-waypoint` (`15008`), `assistant-postgres` (`5432`), `litellm` (`4000`), `authentik-server` (`80`), and `kube-dns` (`53`). RustFS receives S3 requests only through the waypoint; Istio `AuthorizationPolicy` restricts its callers to LobeChat, the bucket bootstrap Job, and edge for browser uploads, plus the waypoint. External Authentik egress remains allowed for OIDC sign-in.
- **RustFS uploads:** LobeChat v1.143.3 has `S3_ENDPOINT`, but no `S3_INTERNAL_ENDPOINT`; `S3_ENDPOINT` is used by the server to generate presigned URLs which are sent directly to the browser. Route `objects.<zone>` over HTTPS through the existing Cloudflare Tunnel and edge Gateway, with the same endpoint reachable inside the cluster. LobeChat uses path style and `S3_SET_ACL=0`; set `LLM_VISION_IMAGE_USE_BASE64=1` so private object URLs are not sent to external vision providers. A sync-hook bootstrap Job creates the `lobechat` bucket and applies CORS for the chat origin, while leaving the bucket private. The RustFS console is disabled; only LobeChat, the bootstrap Job, and edge Gateway are allowed to reach S3 port 9000 through the waypoint.

### 2. Authentik SSO, SSM-Backed Secrets & HTTPS Edge Route

- **Same Domain (`chat.nolift.training`):** Derive `chat.${var.app_zone}` in root `deploy/terraform/` (`module.tunnel`) and `chat.<zone>` from `llm_domain` in `deploy/terraform/k8s/{core,argocd}/` so no extra domain variable is required.
- **Authentik OIDC:** Provision a dedicated Authentik OAuth2/OIDC provider and application (`nolift-lobechat`) for `https://chat.nolift.training/api/auth/callback/authentik` in `deploy/terraform/k8s/core/lobechat_identity.tf`, restricted via `authentik_policy_binding` (`litellm_users`) to admin/operator users.
- **SSM Parameter Store Source of Truth:** Persist all generated LobeHub secrets (`/powerlifting/lobechat/{sso_client_id,sso_client_secret,db_password,key_vaults_secret,next_auth_secret}`) and the GitHub MCP PAT (`/powerlifting/litellm/mcp_tokens/github_mcp`) in AWS SSM Parameter Store and pull them via Terraform (`data "aws_ssm_parameter"` / `data "aws_ssm_parameters_by_path"`) into Kubernetes Secrets (`lobechat-secrets` and `litellm-keys`) — never manual Kubernetes secrets. The GitHub MCP token must exist in SSM **before** the `k8s/app` stack applies, and `k8s/core` (`lobechat_identity.tf`) applies before `k8s/app` (`lobechat.tf`).
- **RustFS Secret:** Terraform generates non-default RustFS S3 keys and stores them in `rustfs-credentials`, shared only with the RustFS pod, LobeChat, and its bucket bootstrap Job. These credentials are persisted in Terraform state and must be retained for PVC restore.
- **HTTPS Ingress:** Add a `chat` `HTTPRoute` on `Gateway` `edge` in `deploy/argocd/network/routes.yaml` injecting `X-NoLift-Route: lobechat` and forwarding to the KEDA HTTP interceptor proxy. Serving over HTTPS unlocks browser microphone access for STT.

### 3. Unified Access to All LiteLLM Models & MCP Servers

- **Centralized MCP Registry (`deploy/terraform/k8s/app/litellm_mcp.tf`):**
  - Keep all 12 domain MCP servers in `litellm_mcp_domains` (`pl-domain-mcp`).
  - Add `github` (Streamable HTTP GitHub MCP at `https://api.githubcopilot.com/mcp/` authenticated via `GITHUB_MCP_TOKEN` from SSM `/powerlifting/litellm/mcp_tokens/github_mcp`, with Istio `external-egress.yaml` allowlist for `litellm`) under `ops-mcp`.
  - Keep `pl-assistant` strictly restricted to `pl-domain-mcp` only.
- **Virtual Keys (`deploy/terraform/k8s/app/litellm_mcp.tf` + `deploy/argocd/app/litellm-keys.yaml`):**
  - `lobechat` consumer: granted **all configured LiteLLM models** (`sort(keys(var.litellm_models))`, `$100/30d` cap) plus **both** `pl-domain-mcp` and `ops-mcp` (`sort(keys(local.litellm_mcp_servers))`).
  - `coding-harness` consumer: dedicated LiteLLM virtual key granted **all configured LiteLLM models** (`$100/30d` cap, no MCP servers) and persisted to SSM Parameter Store (`/powerlifting/litellm/coding_harness_api_key`) so coding CLI spend and rate limits on `nolift-k3s-server` are tracked separately from LobeHub chat.
- **Domain MCP Auth Forwarding:** Because `pl-domain-mcp` enforces `extra_headers = ["authorization"]` (ADR 0008), pass an authorized short-lived read-only ES256 operator `JobToken` on LiteLLM `/mcp` calls so domain tool queries pass identity checks without weakening `pl-domain-mcp` security. When configuring the LiteLLM MCP endpoint in LobeHub, the `lobechat` virtual key can be sent as `x-litellm-api-key` so `Authorization` stays free for the operator bearer token the domain MCPs expect.

### 4. Native Execution Devices + External Coding Harness on `nolift-k3s-server`

- **Gateway Service:** Deploy `ghcr.io/lobehub/lobehub-gateway:0.5.3@sha256:bcc856e0…e4c08` as a single always-on replica (no KEDA) exposing `:8787` (Agent Gateway) and `:8788` (Device Gateway). LobeHub gets `ENABLE_AGENT_GATEWAY=1`, `AGENT_GATEWAY_URL=https://gateway.<zone>`, `AGENT_GATEWAY_INTERNAL_URL=http://lobehub-gateway.powerlifting.svc.cluster.local:8787`, `AGENT_GATEWAY_SERVICE_TOKEN`, `DEVICE_GATEWAY_URL=http://lobehub-gateway.powerlifting.svc.cluster.local:8788`, `DEVICE_GATEWAY_PUBLIC_URL=https://device-gateway.<zone>` and the private `JWKS_KEY`; the gateway gets only `SERVICE_TOKEN` and `JWKS_PUBLIC_KEY`, with `LOBE_API_BASE_URL=http://lobechat.powerlifting.svc.cluster.local:3210`. Both hosts are published through the Cloudflare Tunnel and Gateway API `edge` with WebSocket upgrade/timeout snippets.
- **Device Pairing (Zero Custom Dispatcher):** Install the **LobeHub CLI (`lh`)** on Ubuntu `nolift-k3s-server` and sign in via OIDC device flow against `https://chat.<zone>`. `utils/scripts/setup-lobehub-host-device.sh` writes the SSM-sourced `coding-harness` key to a `0600` env file, generates the LiteLLM-only OpenCode config, and enables the `lh-connect.service` user systemd unit running `lh connect --gateway https://device-gateway.<zone>` so `nolift-k3s-server` stays registered as an online **Execution Device** reachable from web/mobile while away from home.
- **Coding Harness (LiteLLM-backed):** Run **OpenCode** (primary — native OpenAI-compatible LiteLLM `/v1` support across any model) on `nolift-k3s-server`, strictly locked to LiteLLM with `enabled_providers: ["litellm"]`, the `/v1/models` catalog, and the `coding-harness` LiteLLM virtual key (no master key, direct provider keys unset in the service). It automatically reads `AGENTS.md`, `.agents/skills/`, `.claude/`, and `.codex/`, and subagents use `litellm/opencode/*` model ids.
- **Agent Separation (Hard No-Coding Boundary + No Repo Pollution):**

| LobeHub Agent | Backing Runtime | Execution Device / Folder | Purpose |
| --- | --- | --- | --- |
| **Engineering Assistant** | Native LobeHub agent (LiteLLM + `ops-mcp`) | **None** (no execution device, no sandbox) | Bug triage on `master`, feature planning, GitHub issues, ADR drafting (`to-issues`, `to-prd`, `triage`, `ADR-FORMAT`). Cannot touch files or run shell commands. |
| **Live Cluster Investigator** | Native LobeHub agent (LiteLLM + read-only `pl-domain-mcp` + GitHub read) | **None** (read-only) | Investigates live athlete/app state against `master` code and hands off confirmed bugs to GitHub issues / Engineering Assistant. |
| **Repo Coder** | External Agent (OpenCode / Claude Code / Codex) | `nolift-k3s-server` → `~/worktrees/` or `ai-powerlifting` | Implements approved GitHub issues on non-`feature/*` branches by default, honors `.agents/hooks/block-pr-merge.sh` / git guardrails, opens draft PRs. |
| **Scratchpad Coder** | Separate External Agent (OpenCode / Claude Code) | `nolift-k3s-server` → `~/scratch/` | Throwaway scripts, prototypes, and experiments with zero repo context and zero risk of polluting `ai-powerlifting`. |

### 5. TTS & STT

- **Default (0 MiB Cluster RAM):** Use LobeHub's built-in **EdgeSpeech TTS** + **Browser Web Speech API STT** over the HTTPS `chat.nolift.training` route.
- **Optional LiteLLM Audio:** Expose `/v1/audio/transcriptions` (`whisper-1` / `gpt-transcribe`) and `/v1/audio/speech` (`tts-1`) in `var.litellm_models`; because `lobechat` receives all LiteLLM models dynamically, audio endpoints become available automatically with zero local GPU/RAM overhead.

---

## Considered Options

- **Custom Dapr + Cline MCP Dispatcher:** Rejected once the coding harness became flexible; LobeHub's built-in Execution Devices + Connect External Agents (OpenCode / Claude Code / Codex) provide live diffs, streaming tool output, and per-agent working directories with zero custom cluster services or worker plumbing to maintain.
- **NVIDIA OpenShell / Container-per-Task Sandboxes:** Rejected due to RAM/disk overhead on `nolift-k3s-server` from duplicating Go/Rust/Node/Expo toolchains and adding an extra sandbox control plane when host process isolation is not required.
- **Open WebUI + Tether:** Strong alternative with the same host-device model, but LobeHub is chosen for native multi-agent separation, built-in MCP/Skills ecosystem, and direct compatibility with `.agents/skills/` and `AGENTS.md`.

---

## Consequences

- **Positive:** LobeChat remains idle at 0 MiB RAM via KEDA and runs the pinned upstream image; no LobeChat custom image, image patch, LobeChat AWS role, or ECR repository is needed. It has access to all LiteLLM models and all 12+ MCP servers behind LiteLLM, Authentik SSO on `chat.nolift.training`, Terraform-managed secrets, private in-cluster object storage, and strict folder isolation between scratchpad tasks and `ai-powerlifting`.
- **Trade-offs:**
  - `lh` CLI on `nolift-k3s-server` must stay online for remote coding from work (managed via systemd).
  - First chat request after an idle window incurs a ~10–20s KEDA cold start.
  - Because `Repo Coder` runs unisolated on the host, rely on branch-only worktrees, `.agents/hooks/block-pr-merge.sh`, and external-agent approval prompts for destructive commands.
  - RustFS persists files on a single node-local PVC, not a replicated object-store service. Node/disk loss can lose LobeChat uploads; provision and periodically verify backups of the PVC and retain the `rustfs-credentials` secret with them.

---

## Implementation Plan

1. **Provision Authentik OIDC, SSM secrets, RustFS credentials and storage, and CNPG DB role (`deploy/terraform/k8s/core/` + `deploy/terraform/k8s/app/` + `deploy/argocd/app/databases.yaml`):**
   Add admin-gated `nolift-lobechat` Authentik OIDC provider/app for `chat.nolift.training`, store generated secrets in SSM Parameter Store, pull them into Kubernetes Secrets in `app`, and add the `lobechat` managed role and declarative CNPG `Database` (`vector` extension) to `assistant-postgres`.
2. **Update LiteLLM MCP registry and virtual keys (`deploy/terraform/k8s/app/litellm_mcp.tf`, `litellm.tf`, `argocd.tf`, `deploy/argocd/app/litellm-keys.yaml`):**
   Pull `/powerlifting/litellm/mcp_tokens` from SSM into `litellm-keys`, register `github` under `ops-mcp`, and sync both `lobechat` (all models + `pl-domain-mcp` + `ops-mcp`) and `coding-harness` (all models, key exported to SSM `/powerlifting/litellm/coding_harness_api_key`).
3. **Deploy LobeHub and RustFS with KEDA, NetworkPolicy, Mesh, and HTTPS routes (`deploy/argocd/`):**
   Deploy `lobechat.yaml` with dedicated KEDA `InterceptorRoute` + `ScaledObject` (`0..1`), `lobechat-isolation` and `rustfs-isolation` in `network-policy.yaml`, `AuthorizationPolicy`s in `mesh.yaml` & `external-egress.yaml`, and `chat`/`objects` `HTTPRoute`s in `routes.yaml`. Bootstrap the private bucket and CORS policy from the RustFS Sync hook.
4. **Configure `lh` CLI Execution Device & External Coding Harness on `nolift-k3s-server`:**
   Keep `lh` online via systemd on `nolift-k3s-server` and pair OpenCode (and/or Claude Code / Codex) backed by the `coding-harness` LiteLLM key.
5. **Configure LobeHub agents & TTS/STT (`docs/ARCHITECTURE.md`):**
   Configure Engineering Assistant (no execution device, using `.agents/skills/` workflows) and Live Cluster Investigator in LobeHub, connect Repo Coder (`ai-powerlifting` / `~/worktrees`) and Scratchpad Coder (`~/scratch`) via Connect External Agents, and document the architecture in `docs/ARCHITECTURE.md`.
