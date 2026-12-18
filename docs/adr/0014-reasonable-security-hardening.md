# ADR 0014 — Reasonable, cost-disciplined security hardening

**Status** Accepted (Pass 2 — Finalized for implementation) · **Date** 2026-11-28

**Target feature branch:** `feature/adr-0014-security-hardening`

## Context

`docs/SECURITY-REVIEW.md` produced an automated security audit across the Express backend, React frontend, Go/Rust/Python services, AWS Lambdas, Terraform stacks, Argo CD manifests, and GitHub Actions workflows. Direct verification against the codebase, live Kubernetes cluster, AWS IAM credential history, and ADRs `0006`, `0008`, `0010`, `0011`, `0012`, and `0013` showed that roughly half the report's P0/P1 proposals were hallucinations, stale findings (already remediated in PR #50 / `docs/dependency-alerts.md`), AWS IAM impossibilities, or changes that would break core app functionality.

Meanwhile, live inspection uncovered a genuine high-severity leak missed by the review (`deploy/terraform/k8s/core/authentik.tf:30` prints the Authentik superuser bootstrap API token to pod logs in plaintext) and confirmed that the legacy `powerlifting-pods` static IAM user has had zero AWS API activity since ADR 0010 Workload Identity took over.

This ADR locks the exact **$0/month**, low-regression hardening scope complementing ADR 0012 (cluster upgrade, mesh scrape monitoring, Restricted PSS canary, Falco pilot, Dependabot alerts) and preserving ADR 0013 (public HTML rendering through `oauth2-proxy`).

---

## 1. Rejected / invalidated items from `docs/SECURITY-REVIEW.md` (explicitly out of scope)

| Review item | Why it is rejected |
|---|---|
| Strip `Authorization` in `llm-headers` (P0 #13/#24) | **App-breaking.** LiteLLM is an OpenAI-compatible API gateway authenticated via `Authorization: Bearer <virtual-key>`. |
| Remove `GET=^/api/` from `oauth2-proxy` `--skip-auth-route` (P0 #2) | **App-breaking.** Breaks public profiles, published training/analysis reads (`X-Selected-Athlete-Pk`), `/api/auth/me`, and ADR 0013. External `Authorization` spoofing is already blocked by NGINX `edge-headers` (`proxy_set_header Authorization ""`), `oauth2-proxy` default `--skip-auth-strip-headers=true`, and Istio STRICT mTLS (`powerlifting-app-backend-oauth2-proxy-only`). |
| Restrict `--email-domain` to portal domain (P0 #3) | **App-breaking.** Multi-athlete portal using Authentik + Discord OAuth; athletes use personal email domains. |
| `requireSameOrigin` missing-`Origin` bypass (M-3) | **Hallucination.** `meshAuth.ts:10` already rejects `undefined !== origin` with `403 INVALID_ORIGIN`. |
| Missing HSTS / `X-Frame-Options` / `Referrer-Policy` / `nosniff` (M-1) | **Hallucination.** `deploy/argocd/network/routes.yaml:146-149` already sets all four headers at the NGINX Gateway edge. |
| `xlsx`, `multer`, `axios` vulnerabilities (C-4/C-5/C-6) | **Stale.** Already remediated in PR #50 (`docs/dependency-alerts.md`). |
| `AuthCallbackPage.tsx` open redirect & Vite `devApiProxy` in prod | **Hallucinations.** Callback only routes to hardcoded `'/onboarding'`/`'/'`; Vite `server.proxy` is dev-server only. |
| Scope `autoscaling:Describe*` & `ecr:GetAuthorizationToken` away from `"*"` | **AWS IAM hallucination.** AWS mandates `Resource = "*"` for both actions. |
| `glossary_catalog_lambda.tf` unbounded role deletion | **Inaccurate.** Already scoped to one role with `PermissionsBoundary` + explicit `Deny` on boundary removal. |
| `fck-nat` AMI publisher unrecorded | **Already done** in `deploy/terraform/modules/k3s_workers/nat.tf:2,9`. |
| Ban `feature/*` live deploys / require `open_prs == 0` | **Workflow-breaking.** `build-images.yml` already restricts `live_release` and `powerlifting-k8s` to `github.actor == github.repository_owner && github.triggering_actor == github.repository_owner`; `feature/*` deploys are required by `AGENTS.md` Rule 4. |
| Grafana behind `oauth2-proxy` / SSO | **Unneeded.** Live cluster confirms Grafana is `ClusterIP` only with no external `HTTPRoute`. |
| `vite.config.ts` `build.minify` | **Excluded by operator choice** to preserve production browser debugging ergonomics (also removes any file overlap with ADR 0013). |
| CI `timeout-minutes` on deploy jobs | **Excluded by operator choice** to avoid aborting legitimate long multi-stack Terraform/Packer runs. |
| Paid Snyk, CloudWatch VPC Flow Logs, Kyverno runtime admission, waypoint NetworkPolicy blind narrowing | **Excluded (cost/stability).** Free GitHub/ECR tooling replaces Snyk; CloudWatch Flow Logs risk runaway ingestion charges; waypoint HBONE narrowing stays under ADR 0010 canary governance after ADR 0012 finishes mesh observability. |

---

## 2. Accepted decisions (`$0/month` total incremental cost)

### 2.1 Auth, edge, and backend/service hygiene

1. **Express token expiry & proxy header stripping (`src/backend/src/auth/oidcIdentity.ts`, `deploy/argocd/app/oauth2-proxy.yaml`)**:
   - Preserve ADR 0006 proxy trust (`oauth2-proxy` validates OIDC tokens and manages sessions) without adding external JWKS round-trips to Express.
   - Enforce `exp` in `identityFromToken`: require a finite numeric `claims.exp` and reject tokens where `claims.exp * 1000 <= Date.now()` with `401 AUTH_REQUIRED`.
   - Explicitly set `--skip-auth-strip-headers=true` on `oauth2-proxy` while keeping `--skip-auth-route=GET=^/api/` and `--email-domain=*`.
2. **Edge CSP & rate limiting (`deploy/argocd/network/routes.yaml`)**:
   - Add a scoped `Content-Security-Policy-Report-Only` header in `edge-headers` (covering `'self'`, CloudFront media domain, Authentik login redirects, and Mantine inline styles) so violations can be audited in browser telemetry before enforcing.
   - Rely on Cloudflare's free-tier WAF rate-limiting rules at the tunnel edge rather than adding in-app Express rate limiting.
3. **Backend error sanitization & fetch timeouts (`src/backend/src/middleware/errorHandler.ts`, `src/backend/src/utils/operations.ts`)**:
   - Only return `err.message` in JSON responses when `err instanceof AppError`; for all unexpected errors log the full `err` via Pino and return `'Internal Server Error'` with status `500`.
   - Add `AbortSignal.timeout(...)` to `callOperationAs`, `pollJob`, and `readGeneration` (default 30s per HTTP request; poll loops keep overall deadline).
4. **Internal service hardening (`src/services/analytics/src/grpc.rs`, `src/services/prompt-cache/`, `src/services/videos/_video_store.py`)**:
   - Gate `tonic_reflection` in `pl-analytics` behind opt-in env `ENABLE_GRPC_REFLECTION=true` (default `false`).
   - Replace raw `err.Error()` HTTP response on `prompt-cache` `/store` with a generic error string while logging the internal error via `slog`; set a defensive fallback `Timeout` on `http.Client`.
   - Strictly whitelist `video_extension()` in `src/services/videos/_video_store.py` to `{"mp4", "mov", "webm", "m4v", "mkv"}` (default `"mp4"`).

### 2.2 Secrets at rest (`$0/mo` via AWS SSM Parameter Store Standard SecureString)

1. **Discord bot tokens moved out of plaintext DynamoDB (`src/services/coach_discord/store.py`, `deploy/terraform/workload_identity.tf`, `deploy/terraform/k8s/app/external_egress.tf`)**:
   - Replace plaintext `bot_token` inside `if-webhooks` `config_json` with a pointer attribute `bot_token_ssm_param` (`/nolift/discord/webhooks/<webhook_id>`).
   - Store the actual Discord bot token as an **AWS SSM Parameter Store Standard `SecureString`** (encrypted with AWS-managed `aws/ssm` KMS key — **$0.00/month**, zero cluster RAM, zero unseal outage on single home-node reboots).
   - Grant `nolift-pl-coach-discord` least-privilege `ssm:GetParameter`, `ssm:PutParameter`, and `ssm:DeleteParameter` scoped strictly to `arn:aws:ssm:<region>:<account>:parameter/nolift/discord/webhooks/*` and add `ssm.<region>.amazonaws.com` to `pl-coach-discord`'s external egress list.
   - Maintain a read-fallback path during rollout: if a legacy DynamoDB row still contains plaintext `bot_token` without `bot_token_ssm_param`, read it cleanly and lazily migrate it to SSM + strip plaintext from DynamoDB on next update/startup.
   - *(Future platform option)*: If central multi-app secret management with Authentik OIDC SSO is later desired, self-hosted **OpenBao / HashiCorp Vault** can replace SSM pointers using the exact same DynamoDB-reference schema; note that single home-node restarts require either manual unseal or a `$1/mo` KMS auto-unseal key.
2. **Authentik bootstrap token leak & default password (`deploy/terraform/k8s/core/authentik.tf`)**:
   - Remove `print("TOKEN:" + token.key)` so the Authentik superuser API token is never written to container logs or Loki.
   - Remove the `"authentik"` default fallback password (`os.environ["AUTHENTIK_BOOTSTRAP_PASSWORD"]`, failing closed if unset or empty).
3. **Grafana admin password via Terraform-managed SSM Parameter Store → K8s Secret (`deploy/terraform/k8s/core/grafana.tf`)**:
   - Generate Grafana's admin password via `random_password`, store it as an SSM Parameter Store `SecureString` (`/powerlifting/grafana/admin_password`, matching `assistant_postgres.tf` and `litellm_postgres.tf`), and pass it into the pod via `kubernetes_secret_v1` `value_from.secret_key_ref` instead of a plaintext Deployment `env.value`. Keep Grafana `ClusterIP`-only.

### 2.3 IAM, RBAC, and CI supply-chain hardening

1. **Retire legacy `powerlifting-pods` static IAM user (`deploy/terraform/iam_pods.tf`, `deploy/terraform/ci-access/pods.tf`, `deploy/terraform/reference_bucket.tf`)**:
   - Live AWS IAM audit verified `powerlifting-pods`'s static access key has not been used since `2026-11-20` (immediately following ADR 0010 STS workload identity rollout).
   - Remove `deploy/terraform/iam_pods.tf`, `deploy/terraform/ci-access/pods.tf`, and `aws_iam_user_policy_attachment.reference_read` from Terraform.
   - Per `AGENTS.md` Rule 3, the PR will include the exact operator-run AWS CLI command to deactivate/delete the unmanaged static access key before Terraform removes the IAM user.
2. **CI `workload_identity.tf` `PermissionsBoundary` (`deploy/terraform/ci-access/workload_identity.tf`)**:
   - Mirror the existing `glossary_catalog_lambda.tf` pattern: create a `nolift-workload-boundary` IAM policy capping `nolift-*` roles to NoLift's DynamoDB tables, S3 buckets, SSM prefixes (`/nolift/*`, `/powerlifting/*`), ECR pulls, and STS actions; require `iam:PermissionsBoundary` on `CreateRole`/`PutRolePolicy` and explicitly `Deny` boundary deletion/mutation.
3. **Lambda & Spot-worker IAM scoping (`deploy/terraform/modules/powerlifting_master_sync/main.tf`, `deploy/terraform/modules/video_thumbnail_lambda/main.tf`, `deploy/terraform/ci-access/k3s_workers.tf`)**:
   - Replace wildcard account `*` and `arn:aws:logs:*:*:*` in both Lambda modules with `data.aws_caller_identity.current.account_id` and exact `/aws/lambda/<function_name>:*` log-group ARNs.
   - Constrain `ec2:RunInstances` in `deploy/terraform/ci-access/k3s_workers.tf` with region/tag/launch-template conditions while keeping `Resource = "*"` where AWS IAM mandates it (`Describe*`, `CreateVpc`, `autoscaling:Describe*`).
4. **Kubernetes RBAC (`deploy/terraform/k8s/core/metrics.tf`, `deploy/terraform/k8s/perms/runner.tf`)**:
   - Replace `kube-state-metrics` `api_groups: ["*"]`, `resources: ["*"]` with the official upstream read-only resource allowlist (explicitly excluding `secrets`).
   - Retain `powerlifting-deployer` as `cluster-admin` for now (`D1`, owner-gated CI) and revisit splitting `core` vs `app` deployers after ADR 0012 completes.
5. **CI & repo hygiene (`.github/workflows/*`, `deploy/terraform/modules/k3s_workers/worker.yml`, `utils/scripts/purge_test_athlete_items.py`, `.gitignore`)**:
   - Pin all third-party GitHub Actions in `.github/workflows/build-images.yml` and `pull-requests.yml` to full 40-char commit SHAs (keeping tag comments for readability, **without** adding risky `timeout-minutes` and **preserving** owner `feature/*` deploys).
   - Add `.github/workflows/security-scan.yml` running **Trivy** (filesystem/IaC/Dockerfile scan) and **CodeQL** on PRs and `master` (`$0/mo` on public repo).
   - Add SHA-256 checksum verification for `awscliv2.zip` and pinned k3s release downloads in `deploy/terraform/modules/k3s_workers/worker.yml`.
   - Require explicit `--pk` and `--confirm-delete` flags (default dry-run) in `utils/scripts/purge_test_athlete_items.py`, and add explicit `!*ffmpeg-layer.zip` exceptions in `.gitignore`.

---

## 3. File-ownership boundary (parallel branch isolation)

Owns exclusively:
- `src/backend/src/{auth/oidcIdentity.ts,middleware/errorHandler.ts,utils/operations.ts}`
- `src/services/coach_discord/store.py`, `src/services/videos/_video_store.py`, `src/services/analytics/src/grpc.rs`, `src/services/prompt-cache/`
- `deploy/terraform/{iam_pods.tf,reference_bucket.tf,workload_identity.tf}`, `deploy/terraform/ci-access/{pods.tf,workload_identity.tf,k3s_workers.tf}`, `deploy/terraform/k8s/core/{authentik.tf,grafana.tf,metrics.tf}`, `deploy/terraform/k8s/app/external_egress.tf`, `deploy/terraform/modules/{powerlifting_master_sync,video_thumbnail_lambda,k3s_workers}/*`
- `deploy/argocd/{app/oauth2-proxy.yaml,network/routes.yaml}`
- `.github/workflows/{build-images.yml,pull-requests.yml,security-scan.yml}`, `utils/scripts/purge_test_athlete_items.py`, `.gitignore`

**Zero file overlap** with ADR 0013 (frontend SSR), ADR 0015 (Rust `calc/*`, `model.rs`, `sections/*`, `calculation_constants.json`, `AnalysisPage.tsx`, `Dashboard.tsx`, `FORMULAS.md`), ADR 0016 (new `pipeline/` & `deploy/terraform/modules/data_pipeline/`), or ADR 0017 (custom analytics frames Lambda & UI).

## Consequences

- Closes every real high/medium security gap at **$0/month** with zero breaking changes to public profiles, LiteLLM, Authentik/Discord login, or owner `feature/*` workflows.
- Preserves ADR 0006 and ADR 0013 trust boundaries while preventing log-based token leaks, plaintext bot-token exposure in DynamoDB, Secrets reads from `kube-state-metrics`, and unbounded CI IAM role escalation.
- Removing `powerlifting-pods` requires one operator AWS CLI step to delete the unused static access key before Terraform destroys the user.
