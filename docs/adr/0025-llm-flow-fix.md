# Plan: Vault dynamic DB credentials, then ADK Go domain agents behind LiteLLM A2A

Order: **Phase A (Vault)** → **Phase B (ADK + A2A)**, one domain at a time. Every PR goes on a non-`master` branch and must pass `npm run build` plus the relevant `go test` / `cargo test`. The operator merges and runs any targeted apply.

> [!IMPORTANT]
> Checking your plan against the repo turned up **8 places where it doesn't match the code as written** (listed in §0). The phases below already include the fixes. Please confirm the **open decisions in §5** before Phase A3 and Phase B1 start.

---

## B0 Spike results (verified 2026-12-12, throwaway module `/tmp/adk-spike`)

**Pivot:** the platform secrets store is **OpenBao with a static (file) seal**, not HashiCorp Vault with AWS KMS auto-unseal. The OpenBao pod carries **zero AWS credentials**: a Terraform-generated 32-byte key is stored in SSM Parameter Store (`/powerlifting/openbao/unseal_key`) and delivered to the pod as a mounted Kubernetes Secret; `seal "static"` reads it via `file://`. No KMS key, no IAM role, no projected service-account token. Self-initialization uses OpenBao's `initialize` stanza (requires an auto-unseal mechanism — static seal qualifies); it generates **no recovery keys** and revokes the root token after use. Human auth is **OIDC against Authentik**; service auth (VSO) is **Kubernetes**. See `terraform/k8s/core/secrets.tf` and `deploy/argocd/platform/openbao/`.

**B0.1 — ADK Go builds against the assistant's dependency set: PASS, with one toolchain change.**
- `google.golang.org/adk/v2 v2.9.2` requires **Go ≥ 1.26.10** (every v2.x does). The repo toolchain is **Go 1.26.1**, so `GOTOOLCHAIN=local` fails. With `GOTOOLCHAIN=auto` Go fetches 1.26.10 and the build succeeds. **Decision needed:** bump the assistant's `go` directive to `1.26.10` (and the CI/BuildKit toolchain) or pin a Go ≥ 1.26.10 base image.
- `google.golang.org/adk/v2 v2.9.2` + `github.com/dapr/durabletask-go v0.15.1` + `google.golang.org/grpc` coexist and compile together (`go build` exit 0). No dependency conflict.
- **The plan's B2 import paths are wrong.** Real v2.9.2 package paths: `tool/toolconfirmation` (not `toolconfirmation`), `model/openaimodel` (not `openaimodel`), `server/adka2a` (not `a2a/server.go`), `tool/mcptoolset`. Real symbols: `openaimodel.NewModel`, `adka2a.NewExecutor`, `toolconfirmation.ToolConfirmation`. The A2A protocol library is `github.com/a2aproject/a2a-go/v2` (`a2aclient`/`a2asrv`), pulled in transitively by ADK.

**B0.3 — LiteLLM A2A gateway: PRESENT, NOT Enterprise-gated, but the route shape differs from the plan.** Verified against the live image pulled locally (`ghcr.io/berriai/litellm:v1.108.8`), which needs no deploy:
- `litellm.a2a_protocol` and `litellm.proxy.a2a` both import cleanly.
- The gateway is **not** Enterprise- or premium-gated: `agent_endpoints/a2a_routing.py` raises only ordinary config errors (`HTTPException`, `ProxyModelNotFoundError`), with no license or premium check. The routes are tagged `[beta] A2A Agents`.
- **Real HTTP routes** (`agent_endpoints/a2a_endpoints.py`): `GET /a2a/{agent_id}/.well-known/agent-card.json`, `GET …/.well-known/agent.json`, `POST /a2a/{agent_id}`, `POST /a2a/{agent_id}/message/send`, `POST /v1/a2a/{agent_id}/message/send`.
- **`tasks/get` is reachable, but only as a JSON-RPC method name, not a URL path.** `_PASCAL_TO_WIRE` maps `GetTask → tasks/get`, `ListTasks → tasks/list`, `CancelTask → tasks/cancel`, `SendMessage → message/send`. So there is no `POST /a2a/<agent>/tasks/get`; a client must `POST /a2a/<agent_id>` with a JSON-RPC body. **This corrects §B4's plan for `imports`, which says "poll `tasks/get`" as if it were an endpoint** — the Rust client must send JSON-RPC `GetTask` to the agent root.

**B0.2 — `openaimodel` header passthrough: does NOT work as planned; resolved at the transport.** The plan assumed `openaimodel` would pass `user`, `metadata` and the `x-litellm-*` headers through to LiteLLM. It passes none of them, and this is deliberate in ADK v2.9.2:
- `model/openaimodel` **ignores `HTTPOptions.Headers`** — `IgnoredHTTPOptionFields = []string{"Headers"}` (`internal/shared/config.go`), documented at `model/openaimodel/doc.go` ("Ignored `HTTPOptions.Headers` … headers addressed to another backend must not reach OpenAI").
- `buildParams` (`internal/completions/request.go`) never sets `params.User` or `params.Metadata`, so the body carries neither field either.

Fix that keeps the ADK surface and the existing LiteLLM attribution contract: `internal/adk/transport.go` installs a `Passthrough` `http.RoundTripper` through `openaimodel.ClientConfig.HTTPClient`, which reads the caller `Identity` from the request context and re-applies `x-litellm-customer-id` / `-session-id` / `-tags` plus the `user` and `metadata` body fields that `internal/llm/client.go` already sends. Proven by `TestNewModelForwardsIdentityThroughOpenAIMode` through the real `openaimodel` stack, not just the `RoundTripper`.

**B1 delivered.** `internal/a2a/server.go` now backs the `server_test.go` contract that Part A left orphaned (it existed with no `server.go`, and its `TestMessageSendRoundTrip` passes once the executor is wired). `adka2a.NewExecutor` + `a2asrv.NewHandler` + `a2asrv.NewJSONRPCHandler` compose, and `/a2a/<domain>` is mounted next to the existing httpapi routes via `a2a.RouterWith`, so no current route is shadowed. Domain instructions are `go:embed` files under `internal/a2a/instructions/` (`imports.md`, `analytics.md`), migrated from the dotprompt bodies with a provenance marker, per §0 item 6.

**D3 confirmed by reading the code, and it is a blocker for per-Person attribution.** `adka2a` derives `userID`/`sessionID` from `a2asrv.CallContext.User` (set by *auth middleware*) and `reqCtx.ContextID` — **not** from message metadata. A caller-supplied `metadata` field is therefore unauthenticated, which is exactly the weakness §5-D3(b) describes. Part B1 reads `person`/`athlete`/`source` from `ExecutorContext.Metadata` and `Message.Metadata` so the plumbing is proven, but that path must be replaced by the D3(a) signed ES256 caller assertion before any mutating tool is exposed over A2A.

**B0.4 — correction: the ADK half needs no Dapr sidecar at all.** An earlier revision of this note said B0.4 required a running sidecar. That was wrong, and only the final cluster end-to-end check (two real pods resuming `WaitForExternalEvent`) needs one.

The core question — whether a pause produced by one ADK runner can be resumed by a *fresh* runner reading the same `session.Service` — is a plain Go unit test. `runner/agent_node.go` documents the mechanism directly ("HITL rides on LongRunningToolIDs … park on `LongRunningToolIDs`"), and `durabletask-go` ships `sqlite.NewSqliteBackend("")`, which `tests/orchestrations_test.go` uses to drive the whole client → workflow-worker → activity-worker stack in-process.

`internal/adk/resume_test.go` now proves it: runner A emits a `FunctionCall` for an `IsLongRunning: true` tool and parks with a non-empty `LongRunningToolIDs`; runner B — a separate `runner.New(...)` over the same `session.InMemoryService()` — resumes and returns the post-approval answer. No Dapr, no sidecar, no network.

**Still to come:** the HITL bridge and the `pgx` `session.Service`; Part B1 uses `session.InMemoryService()` so the A2A path could land and be verified on its own.

---

## 0. Where the repo differs from your plan

| # | Your plan says | What the repo actually has | Change to the plan |
|---|---|---|---|
| 1 | "IRSA role `nolift-vault`" | No EKS/IRSA. Pods get AWS access through self-hosted OIDC workload identity (ADR 0010), defined in [workload_identity.tf](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/workload_identity.tf#L177-L195). The trust `sub` is fixed to `var.workload_identity_namespace` (`powerlifting`). | Let each account set its own namespace (`vault:vault`) and add a `vault` role scoped to the KMS key only. |
| 2 | Vault auth and DB roles configured "somewhere in Terraform" | The CI order is `core` → `app` → `argocd` ([build-images.yml#L606-L628](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/.github/workflows/build-images.yml#L606-L628)). Vault is deployed by `argocd`, so it doesn't exist yet when `core` runs. | Add a new state, `terraform/k8s/vault/`, applied **after** `argocd` (needs your approval, §5-D1). |
| 3 | All three CNPG clusters are in Terraform | `assistant-postgres` and `litellm-postgres` are ArgoCD manifests in [databases.yaml](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/databases.yaml). Only `authentik-postgres` is Terraform ([core/postgres.tf](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/core/postgres.tf#L49-L76)). | Create `vault_admin` in both places, using each cluster's own mechanism. |
| 4 | `GRANT <owner> TO "{{name}}"` | Grant alone means tables created by migrations (Authentik, LiteLLM Prisma, assistant `Bootstrap`) end up owned by the short-lived user. Revoking that user later then fails. | Creation SQL also runs `ALTER ROLE "{{name}}" SET ROLE <owner>`. Revocation runs `REASSIGN OWNED BY "{{name}}" TO <owner>; DROP OWNED BY "{{name}}"; DROP ROLE`. |
| 5 | `pgxpool` `BeforeConnect` reload | The DB password reaches the pod through env `secretKeyRef` ([assistant.yaml#L88-L116](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/assistant.yaml#L88-L116)). Env vars never update while the pod runs. The Dapr `state.postgresql` component reads its secret once, at sidecar start. | Mount the VSO Secret as a **volume**, and have `BeforeConnect` re-read the file. VSO renews leases until `max_ttl`, then issues new credentials and restarts the pod (`rolloutRestartTargets`). That restart is what refreshes Dapr. |
| 6 | Delete `prompts/*.prompt` | `prompts/` also holds the assistant's own prompts (`coach-base`, `coach-orchestrator`, `conversation-compact`, `reference-*`, …). They are used by [compact.go](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/src/services/assistant/internal/workflow/compact.go#L34) and the agent loop. | Move each prompt into a `go:embed` instruction file under `internal/agents/<domain>/` before deleting it. |
| 7 | Domain callers swap `prompts/client.go` | Each Go service already sends its AI calls through one file, `internal/promptgate/gateway.go` (analytics-ai, glossary, lift_profiles, templates). Rust imports uses [litellm.rs](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/src/services/imports/src/litellm.rs). | Replace only the promptgate internals. The `execution.Inferer` signatures stay the same, so no other domain code changes. |
| 8 | (not mentioned) | ADR 0023 §2 decided "domain services call `/v1/chat/completions` with `prompt_id`, scoped keys get zero MCP". Your plan reverses that. | Write ADR 0025 (ADK + A2A, supersedes 0023 §2) and ADR 0026 (Vault dynamic credentials). Update ARCHITECTURE/README. No runbooks. |

---

## Phase A — Vault dynamic DB credentials

### A1. AWS: KMS key and Vault workload identity (`terraform/`, applied by CI)
- New `terraform/vault_unseal.tf` with:
  - `aws_kms_key.vault_unseal`, with rotation on and `prevent_destroy`
  - alias `alias/nolift-vault-unseal`
- [workload_identity.tf](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/workload_identity.tf):
  - Change `workload_identity_accounts` so each entry carries `{namespace, statements}`, defaulting to `powerlifting`.
  - The trust `sub` uses `each.value.namespace`.
  - Add a `vault` account (`vault` namespace) allowed only `kms:Encrypt`, `kms:Decrypt` and `kms:DescribeKey` on that key.
  - It must still sit within the `nolift-workload-boundary` permissions boundary. Check whether the boundary allows KMS; if it doesn't, give the operator the policy change.
- Outputs: `vault_kms_key_id`, `vault_role_arn`.
- **Done when:** `terraform plan` shows only new resources and in-place trust edits (no replacement of existing roles, since `prevent_destroy` is set on them).

### A2. Platform: Vault and VSO through ArgoCD
- [platform.tf](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/argocd/platform.tf): add two entries to the platform Helm map:
  - `vault` (`https://helm.releases.hashicorp.com`, chart `vault`, namespace `vault`)
  - `vault-secrets-operator` (same repo, namespace `vault-secrets-operator-system`)
  - Both use values files under `deploy/argocd/platform/vault/`.
- `deploy/argocd/platform/vault/`:
  - `values.yaml`:
    - `server.ha.enabled=true`, `raft.enabled=true`, `replicas=1` (single node), with a PVC on the existing StorageClass.
    - `seal "awskms"` stanza.
    - Projected SA token (`aud: sts.amazonaws.com`), with `AWS_ROLE_ARN` and `AWS_WEB_IDENTITY_TOKEN_FILE` set the same way as the other workloads.
    - `injector.enabled=false`, UI on, TLS off inside the mesh (Ambient HBONE gives mTLS).
  - `vso-values.yaml`: a default `VaultConnection` (`http://vault.vault.svc:8200`) and a default `VaultAuth` method `kubernetes`.
  - Namespace manifest with an `istio.io/dataplane-mode: ambient` label.
- **Init (operator):** `kubectl -n vault exec vault-0 -- vault operator init -recovery-shares=1 -recovery-threshold=1`. Where the root token and recovery key are stored is decision D2. The agent hands over the command and does not run it.
- Network policies, following [core/network_policy.tf](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/core/network_policy.tf) and [network-policy.yaml](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/network-policy.yaml):
  - Allow Vault egress to `assistant-postgres-rw`, `litellm-postgres-rw` and `authentik-postgres-rw` on :5432, plus `kms.<region>.amazonaws.com:443` and STS (add a ServiceEntry in `external-egress`).
  - Allow ingress to Vault :8200 from VSO, `keda-operator` (keda ns), `pl-assistant` and kube-apiserver (TokenReview).
  - Keep the ADR 0010 constraints: HBONE 15008, DNS, probes.
- **Done when:** `vault status` shows `Sealed false`, `Seal Type awskms`. After deleting `vault-0`, it comes back unsealed without anyone touching it.

### A3. Vault configuration: new `terraform/k8s/vault/` state (after `argocd` in the pipeline)
- Providers: `hashicorp/vault`, authenticating with a dedicated `terraform-runner` k8s-auth role. The root token is used only once, to bootstrap that role (D2).
- `auth.tf`: `vault_auth_backend kubernetes` plus these roles:

  | Vault role | Bound SA / namespace | Policy |
  |---|---|---|
  | `pl-assistant` | `pl-assistant` / `powerlifting` | read `database/creds/assistant-app` |
  | `keda` | `keda-operator` / `keda` | read `database/creds/assistant-keda-ro` |
  | `vso-litellm` | `litellm` / `powerlifting` | read `database/creds/litellm-app` |
  | `vso-authentik` | `authentik` / authentik ns | read `database/creds/authentik-app` |

- `database.tf`: one `vault_database_secrets_mount` with three `postgresql` connections:
  - `connection_url` is `postgresql://{{username}}:{{password}}@<cluster>-rw.<ns>.svc:5432/<db>?sslmode=require`, connecting as `vault_admin`.
  - After the first apply, `rotate-root` each connection, as an operator one-off.
- Dynamic roles (`default_ttl=1h`, `max_ttl=24h`, see D5):
  - `assistant-app`, `litellm-app`, `authentik-app`. Creation SQL:
    - `CREATE ROLE "{{name}}" LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}' IN ROLE <owner> INHERIT;`
    - `ALTER ROLE "{{name}}" SET ROLE <owner>;`
  - Revocation SQL for those three: `REASSIGN OWNED …; DROP OWNED …; DROP ROLE IF EXISTS …`.
  - `assistant-keda-ro`: login role with `CONNECT`, `USAGE ON SCHEMA public`, `SELECT` on `turns`, `domain_jobs`.
    - Check the live schema before writing this: `domain_jobs` may have been dropped by ADR 0023. If so, use exactly the tables in the KEDA query from [idle-scaling.yaml](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/idle-scaling.yaml).
- `vault_admin` user:
  - **assistant/litellm:** add `spec.managed.roles` (`vault_admin`, `createrole`, `login`, `inRoles: [<owner>]`, `passwordSecret: <cluster>-vault-admin`) to [databases.yaml](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/databases.yaml).
  - **authentik:** do the same in the `kubectl_manifest.authentik_postgres` spec.
  - After `rotate-root`, remove `passwordSecret` from the managed role. CNPG keeps the role and stops reconciling its password, so CNPG and Vault don't fight over it.
- Pipeline: add an `init` + `apply` step for `terraform/k8s/vault` right after the `argocd` apply, using the same backend bucket. It has its own state, so no other scope is touched.
- **Done when:**
  - `vault read database/creds/assistant-app` returns credentials that can `SELECT` from and `CREATE TABLE` in `assistant`, and the new table is owned by `assistant`.
  - Revoking the lease removes the role.

### A4. Switch consumers one at a time (PR per consumer, each reversible on its own)
1. **KEDA** ([idle-scaling.yaml#L24-L47](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/idle-scaling.yaml#L24-L47)): `TriggerAuthentication/nolift-assistant-work` changes:
   - `secretTargetRef` for user/password → `spec.hashiCorpVault`:
     - `address: http://vault.vault.svc:8200`, `authentication: kubernetes`, `role: keda`, `mount: kubernetes`
     - `secrets` maps `userName` / `password` from `database/creds/assistant-keda-ro`
   - Host, port and db stay literal values.
   - Lowest risk, so it goes first. Check: `kubectl get scaledobject -n powerlifting` is `READY=True` and KEDA logs show no auth errors.
2. **pl-assistant**:
   - `VaultDynamicSecret` `assistant-db` (role `pl-assistant`, `path: assistant-app`, `renewalPercent: 67`, `rolloutRestartTargets: [Deployment/pl-assistant]`) writes Secret `assistant-db-dynamic`. A VSO `transformation.templates` entry also renders a `connectionString` key.
   - [store.go](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/src/services/assistant/internal/store/store.go#L25-L46): `Open` uses `pgxpool.ParseConfig`, and `BeforeConnect` reads `/secrets/db/{username,password}`. New file `internal/store/credentials.go` holds the file reader; `PGUSER` and `PGPASSWORD` stay as fallbacks for local dev. Unit test: rotating the files changes the next connection's credentials.
   - [assistant.yaml](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/assistant.yaml):
     - Mount `assistant-db-dynamic` at `/secrets/db` and remove the `PGUSER`/`PGPASSWORD` env refs.
     - The Dapr `state.postgresql` component's `connectionString` gets its value from `secretKeyRef` → `assistant-db-dynamic`.
     - Keep `secretStore: kubernetes`. A Dapr `secretstores.hashicorp.vault` component would need its own Vault token, which adds a second credential path for no gain.
   - Also update the `reference-ingest` CronJob if it uses the same Secret (check first).
3. **litellm**:
   - In [litellm.tf#L292](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/app/litellm.tf#L292), remove `DATABASE_URL` and the `db_password` SSM lookup.
   - `VaultDynamicSecret` `litellm-db` renders `DATABASE_URL`, with `rolloutRestartTargets: [Deployment/litellm]`. [litellm.yaml](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/litellm.yaml) adds an `envFrom` for it.
   - LiteLLM has 2 replicas with RollingUpdate, so the daily restart doesn't cause downtime.
4. **authentik** ([core/authentik.tf#L50-L54](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/core/authentik.tf#L50-L54)):
   - Remove `__USER` and `__PASSWORD` from `authentik-env`.
   - `VaultDynamicSecret` `authentik-db` renders those two keys and restarts the server and worker Deployments.
   - Helm `global.envFrom` adds the Secret.
   - Authentik is the login path for everything (ADR 0006), so it is **switched last**, after ≥48h of clean rotations on the other three.
5. **Cleanup PR** (only after every consumer has run ≥1 full `max_ttl` cycle):
   - Remove `random_password.{assistant_postgres,litellm_postgres,postgres}`, the SSM DB password parameters, `kubernetes_secret_v1.assistant_postgres_connection`, and the `pl-assistant-secret-reader` RBAC ([assistant.yaml#L247-L272](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/assistant.yaml#L247-L272)).
   - Use `removed {}` blocks so Terraform stops tracking them instead of destroying them. The CNPG bootstrap `*-app` Secrets stay because initdb references them; their passwords are now stale, and no workload reads them anymore. Deleting the SSM parameters is a command for the operator.

---

## Phase B — ADK Go domain agents behind LiteLLM A2A

### B0. Spike (one PR, throwaway branch, ≤1 day)
Prove four things before building on them:
1. `google.golang.org/adk/v2` builds with the assistant's `go 1.26`, `grpc v1.83`, `durabletask-go v0.15` versions without dependency conflicts.
2. `openaimodel` → `http://litellm:4000/v1` works with a virtual key and passes through `user`, `metadata` and the `x-litellm-*` headers.
3. LiteLLM **v1.108.8** accepts top-level `agents:` and proxies `POST /a2a/<agent>` JSON-RPC, including `input-required` and `tasks/get`. Check by reading the source inside the live container, the same way ADR 0023 did. If the A2A gateway is missing or Enterprise-only in that version, do a LiteLLM version bump as a separate PR first.
4. When an ADK `toolconfirmation` request comes out of a runner that is run inside one Dapr activity, it can be resumed by a *new* activity on another replica.

The spike results go into ADR 0025.

### B1. Durability design (the core of `pl-assistant`)

```mermaid
flowchart LR
  A2A["adka2a handler /a2a/domain"] --> SCHED["Dapr: schedule DomainAgentWorkflow"]
  SCHED --> S1["Activity: wire deps - identity, JWT, MCP toolset, channel"]
  S1 --> S3["Activity: ADK runner step - loopagent + llmagent"]
  S3 -->|"confirmation requested"| P["Persist proposal + A2A task input-required"]
  P --> W["WaitForExternalEvent approval - no timeout"]
  W --> S3
  S3 -->|"done"| S4["Activity: post-hooks + channel shaping"]
  S4 --> R["Complete A2A task"]
```

- The **Dapr orchestrator** owns the stage order and the HITL wait. The **ADK runner** runs inside activities, so every stage is checkpointed. Each activity rebuilds the runner from persisted ADK session state, so replays never call the LLM again.
- ADK session storage: a pgx-backed `session.Service` in `internal/adk/session/`, with tables `adk_sessions` and `adk_events` added in `store/schema.go`. If v2 ships a SQL session service that fits, use that instead.
- **HITL bridge:**
  1. Mutating tools (`Mutating: true` in [catalog.go](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/src/services/assistant/internal/tools/catalog.go)) are wrapped with `toolconfirmation`.
  2. The confirmation event ends the activity with `PendingConfirmation{toolCallID, args}`.
  3. The orchestrator writes a row to the existing `proposals` table, so the portal approval UI and the Discord `approve <id>` command both work without changes. It then sets the A2A task to `input-required` and calls `WaitForExternalEvent("approval")`.
  4. [approvals.go](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/src/services/assistant/internal/httpapi/approvals.go) and an A2A `message/send` with the same `taskId` both call `Engine.RaiseApproval`.
  5. The version re-check and idempotent commit stay as they are.

### B2. Package layout (new, split by concern)
```
src/services/assistant/internal/
  adk/model.go          openaimodel → LiteLLM, header passthrough, ZDR flags
  adk/session/          pgx session.Service
  adk/callbacks/        before_agent.go  identity, JWT, toolset, channel
                        before_model.go  /apply_guardrail, no-log/no-cache, trace headers
                        before_tool.go   catalog scope check, confirmation wrap
                        after_agent.go   schema validate, containsPassageRecitation
  adk/toolset.go        MCP toolset → litellm:4000/mcp/ with x-mcp-{alias}-authorization
  adk/shape/            web.go, document.go, discord.go
  agents/<domain>/      agent.go + instruction*.md (go:embed) + output schema
  workflow/domain.go    DomainAgentWorkflow + activity registration
  a2a/server.go         adka2a.NewExecutor → a2asrv JSON-RPC at /a2a/<domain>
  a2a/identity.go       caller assertion verification (D3)
```
- The `cmd/assistant/main.go` mux mounts `/a2a/{domain}` next to the existing httpapi routes.
- Model tiers stay deterministic through [orchestration/models.go](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/src/services/assistant/internal/orchestration/models.go).
- OTel: ADK spans go to Tempo through the existing `src/services/otel` setup.

### B3. LiteLLM registration (`terraform/k8s/app/`)
- [litellm.tf](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/app/litellm.tf): `local.litellm_agents` is built from a list of domains, with one entry per domain:
  - `agent_name = "pl-<domain>"`
  - `agent_card_params`: `url` and `supportedInterfaces[0]` set to `http://pl-assistant.powerlifting.svc.cluster.local:8000/a2a/<domain>`, `protocolBinding: JSONRPC`, `protocolVersion: "1.0"`, skills
  - Merge it into `local.litellm_config` as `agents:`.
- [litellm_mcp.tf](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/app/litellm_mcp.tf) / `litellm-keys`:
  - Each domain key gets `agent_access_groups: ["nolift-<domain>"]`.
  - Its model access is removed **only when that domain switches over**.
  - The `assistant` key keeps model + MCP access, since ADK calls models through LiteLLM.
- Mesh ([mesh.yaml](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/deploy/argocd/app/mesh.yaml)):
  - New `AuthorizationPolicy pl-assistant-a2a`: `/a2a/*` on `pl-assistant` is allowed only from `sa/litellm`.
  - Check that the existing `litellm-allowed-callers` includes the domain SAs.
- NetworkPolicy: allow `litellm` egress and `pl-assistant` ingress on :8000.

### B4. Switch callers over, one domain per PR
Each PR does the same five things:
1. Add the ADK agent and embed the old prompt(s) as instructions.
2. Register the LiteLLM agent.
3. Swap the caller.
4. Narrow the key.
5. Run the live checks.

| Order | Domain | Caller change | Prompts retired |
|---|---|---|---|
| 1 | imports | New `a2a.rs` next to [litellm.rs](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/src/services/imports/src/litellm.rs) (`message/send` with `blocking:false`, poll `tasks/get`), called from `inference.rs`. Existing import status records keep driving the UI. | `import-parse` |
| 2 | analytics-ai | `internal/promptgate/gateway.go` → shared `a2acall` client against `:4000/a2a/pl-analytics`. Keep the `Inferer` shape; tool-call outputs become A2A `DataPart`. | `analytics-*` (4) |
| 3 | templates | same promptgate swap | `template-evaluate` |
| 4 | glossary | same | `glossary-*` (6) |
| 5 | lift_profiles | same | `lift-profile-*` (4) |
| 6 | coach | httpapi turns run the coach ADK workflow internally; the web portal keeps its direct SSE path. Discord sends `channel="discord"` (D4). | `coach-*`, `conversation-compact`, `reference-*`, `web-gap-researcher` |

- Add a shared Go module, `src/services/a2acall/`, wrapping `a2aclient`, the virtual key and the caller assertion (D3). It replaces `src/services/prompts/`, which is deleted in the last PR.
- Today `promptgate.cacheControl` sets the cache namespace. That moves into A2A metadata, and `before_model.go` turns it back into LiteLLM `cache` controls.

### B5. Retire the prompt registry (final PR)
- Remove `prompts/`, `kubernetes_config_map_v1.litellm_prompts` ([litellm.tf#L309-L316](file:///home/sirsimpalot/Downloads/discord-ai-bot/utils/ai-powerlifting/terraform/k8s/app/litellm.tf#L309-L316)), the `prompts:` block, `local.litellm_prompts*`, the prompts variable, and the ConfigMap mount.
- `grep -r prompt_id src/` must come back empty.

---

## 4. Verification for each step
- **Build:** `cd src && npm run build && npm run typecheck`. Also `go test ./...` in each touched Go module and `cargo test` in `imports`.
- **Infra:** `terraform fmt -check`, `validate` and `plan` for every touched state. Apply is done by CI or by the operator.
- **Live (read-only):**
  - `kubectl get vaultdynamicsecret -A`, `kubectl describe`, `kubectl get events`.
  - `node scripts/test-auth-session.mjs`, then `test-live-api.mjs` and `test-live-browser.mjs` against `acceptance-luna-20260915`.
  - For each migrated domain, run one AI operation and check the Tempo trace runs `domain svc → litellm /a2a → pl-assistant → litellm /v1 + /mcp`.
- **HITL:** a coach proposal over Discord waits for approval, survives a `pl-assistant` pod deletion, and resumes after `approve <id>`.
- **Rotation:** use a temporary role with `max_ttl=10m`. Confirm the VSO restart, no failed connections, and that the old role is gone from `pg_roles`.

## 5. Open decisions (need your answer)
- **D1 – Vault config location:** new `terraform/k8s/vault/` state applied after `argocd` *(recommended)*, or an in-cluster `vault-config` Job reconciled by ArgoCD, like `litellm-keys`.
- **D2 – Root token and recovery key custody:** SSM SecureString under `/powerlifting/vault/*`, readable only by the operator role *(recommended)*, or stored offline by the operator and revoked after bootstrap.
- **D3 – Caller identity over A2A:** LiteLLM forwards A2A to `pl-assistant` with its own mesh identity, so `pl-assistant` can't see *which* domain service or Person is asking. Options:
  - (a) The domain service signs a short ES256 caller assertion with a per-service key. `pl-assistant` verifies it, then re-resolves through Profile `access_context` *(recommended; same pattern as ADR 0008)*.
  - (b) Trust the forwarded LiteLLM key alias plus an athlete id in metadata. That is weaker: a compromised domain service could name any athlete.
- **D4 – Discord path:** keep Discord on `pl-assistant /turns` with `channel=discord` *(recommended: proposals and approval commands already work there)*, or move it to LiteLLM A2A as your plan says. Either way it's a small `assistant_client.py` change.
- **D5 – TTLs:** `1h/24h` means one restart per consumer per day, and if Vault is down for more than 1h, new DB connections fail. On a single node, consider `24h/7d`.

## 6. Risks
- **Vault is a single point of failure on one node:** KMS auto-unseal fixes restarts. Raft data sits on one PVC, so add a `vault operator raft snapshot` CronJob to S3 (new bucket in `terraform/`).
- **Shared fate between Authentik and Vault:** if Vault is down at Authentik's restart, nobody can log in. Switch Authentik last.
- **ADK v2 API churn:** pin the exact version and keep ADK types inside `internal/adk/`.
- **Memory:** each `pl-assistant` replica has a 2Gi cap. ADK runners plus a session cache must fit; check with `kubectl top` after the imports switchover.

---

## 7. Phase A review fixes (2026-12-12)

Review of the Part A branch turned up eight deploy blockers plus one plaintext-secret leak. All are fixed here; the deviations from the plan text above are recorded so the plan isn't re-litigated.

| Blocker | Resolution |
|---|---|
| VSO Application pointed at a missing values file | `deploy/argocd/platform/vault-secrets-operator/values.yaml` (was `platform/openbao/vso-values.yaml`); `values_file` in `platform.tf` now says `values.yaml`, matching the `$values/deploy/argocd/platform/<key>/<file>` template. |
| `{{ .username }}` templates | VSO renders templates against `SecretInput`, so keys live under `.Secrets`. All four templates use `{{ get .Secrets "username" }}`. `get` is in VSO's `allowedSprigFuncs`. `excludeRaw: true` on `litellm-db` and `authentik-db`; `assistant-db` keeps raw `username`/`password` because `/secrets/db/username` and the Dapr `secretKeyRef` read them. |
| NetworkPolicy blocked OpenBao → Postgres | `assistant-postgres-isolation` and `litellm-postgres-isolation` now allow ingress TCP 5432 from `namespaceSelector: kubernetes.io/metadata.name=openbao`. `openbao`, `keda` and `vault-secrets-operator-system` carry no NetworkPolicy at all (every policy lives in `powerlifting`), so KEDA→OpenBao:8200 and VSO→OpenBao egress need no rule. |
| PostgreSQL 18 `CREATEROLE` | Since PG16 `CREATEROLE` no longer implies `ADMIN OPTION` on member roles, so CNPG's plain `GRANT assistant TO vault_admin` leaves `vault_admin` unable to run `IN ROLE assistant`. `vault_admin` is now `superuser: true` on all three clusters. |
| Dapr lost RBAC | `Role`/`RoleBinding pl-assistant-secret-reader` restored in `assistant.yaml`, scoped to `resourceNames: [assistant-db-dynamic]`. |
| OpenBao `initialize` bugs | `sys/auth/oidc` now only mounts the engine; the OIDC fields moved to `auth/oidc/config`. Added `auth/kubernetes/config` with `kubernetes_host`, without which every Kubernetes login (VSO, KEDA) fails. All three `database/config/*` set `verify_connection = false`, so first-boot init no longer races CNPG. |
| Authentik deadlock + CRD ordering | The `VaultDynamicSecret/authentik-db` moved from `terraform/k8s/core/` to `deploy/argocd/app/openbao-auth.yaml`, so ArgoCD applies it after VSO's CRDs exist — this also removes the `helm_release` ↔ `kubectl_manifest` cycle, since nothing in Terraform now waits on the Helm release. The chart's `existingSecret` `envFrom` is emitted with **no `optional` flag** and `helm_release` waits for pods, so the pipeline's fixed order (`core perms network mesh app coach`, *then* `argocd`) means `core` cannot reference a VSO-owned Secret: `authentik-db-dynamic` does not exist yet. So `core` keeps Authentik on the static `authentik-env` pair (`AUTHENTIK_POSTGRESQL__USER`/`__PASSWORD` restored from `random_password.postgres`) and the `global.envFrom` stanza is dropped. Terraform never adopts `authentik-db-dynamic`; ArgoCD/VSO creates it, and the `rolloutRestartTargets` on `authentik-server`/`authentik-worker` move the pods onto the dynamic credentials. Authentik therefore keeps a static DB password until the first VSO rotation — acceptable because it is the last consumer switched (ADR 0025 §A4), and the `rolloutRestartTargets` make the switch automatic. |
| `FileCredentials` never rotated | `store.FileCredentials` now exposes one atomic `Get() (user, password string, err error)` that re-`stat`s both files (resolving the Kubernetes `..data` symlink) and re-reads only when the pair changed. `BeforeConnect` calls it once, so a new username can never pair with an old password. |
| Plaintext `vault_admin` passwords | Dropped `data.aws_ssm_parameter.vault_admin` from `terraform/k8s/argocd/mutations.tf`. The `*-postgres-vault-admin` Secrets are mirrored into the `openbao` namespace (`kubernetes_secret_v1.openbao_vault_admin`), mounted through `extraVolumes` at `/openbao/userconfig/vault-admin/<cluster>-postgres-vault-admin`, and read with `eval_source = "file"` — the same mechanism already used for `oidc_client_secret`. No admin password appears in the Application CRD or the OpenBao Helm ConfigMap. |

Verification run: `terraform fmt -check` + `validate` clean for `core`, `argocd` and `app`; `go build ./...`, `go vet` and `go test ./...` clean in `src/services/assistant` (credential tests also pass under `-race`); `kustomize build deploy/argocd/app` renders all three `VaultDynamicSecret`s; `npm run build` passes.

Still outstanding, and deliberately not done here: rotating the OpenBao root credential and the `vault_admin` passwords after the mirrored Secrets land, and the operator-side apply order above.
