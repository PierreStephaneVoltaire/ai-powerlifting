# HANDOFF — PR #126 `fix/lobechat-s3` live rollout

Branch `fix/lobechat-s3`, tip `e5766cfe` (pushed to `origin`). Base `b2d67765`.

## Commits on the branch

- `9f89fc4c` — the requested diff: `lobechat.yaml` (`INTERNAL_APP_URL`, `DATABASE_DRIVER=node`), `network-policy.yaml` (lobechat/lobehub-gateway → rustfs 9000, ipBlock `169.254.7.127/32`), `routes.yaml` (drop websocket headers from `gateway-websocket-headers`), `k8s/app/argocd.tf` (non-`pl-` model list), `k8s/argocd/external_egress.tf` (drop rustfs exclusion), `setup-lobehub-host-device.sh` (`LOBEHUB_SERVER`, env-sourced verify). Patch text needed two fixes to apply: markdown-wrapped `INTERNAL_APP_URL` value and two hunk line counts.
- `6c1165e7` — `deploy/argocd/app/mesh.yaml`: new `lobehub-gateway-edge-only` AuthorizationPolicy (pod selector, allows `edge-powerlifting` + `lobechat` on 8787/8788). Without it ztunnel rejected edge → lobehub-gateway (`allow policies exist, but none allowed`), which produced nginx 502.
- `e5766cfe` — `deploy/argocd/app/lobechat.yaml`: `AUTH_TRUSTED_SSO_PROVIDERS=authentik` (attempt to fix `account_not_linked`; **did not fix it**, see below).

## Terraform applied (live)

All with `TF_VAR` values matching CI: `-var-file` from SSM `/powerlifting/terraform/k8s-tfvars` and `/powerlifting/terraform/litellm-tfvars`, `TF_VAR_argocd_domain=argocd.nolift.training`, `TF_VAR_llm_domain=llm.nolift.training`, backend `pierre-tf-state`, `KUBE_CONFIG_PATH=~/.kube/config`.

- `deploy/terraform/k8s/core` — `5 added, 3 changed, 0 destroyed`.
  Created SSM `/powerlifting/lobechat/{jwks_key,jwks_public_key,gateway_service_token}`, `tls_private_key.lobechat_jwks`, `random_password.lobechat_gateway_service_token`. In-place drift: `authentik_application.argocd` + `authentik_provider_oauth2.argocd` `argo.nolift.training` → `argocd.nolift.training`; `keda` namespace.
- `deploy/terraform/k8s/app` — `1 added, 1 changed, 0 destroyed`.
  Created secret `lobehub-gateway-secrets` (`GATEWAY_SERVICE_TOKEN`, `JWKS_PUBLIC_KEY`), updated `lobechat-secrets` (now includes `JWKS_KEY`, `JWKS_PUBLIC_KEY`, `AGENT_GATEWAY_SERVICE_TOKEN`, `DEVICE_GATEWAY_SERVICE_TOKEN`).
- `deploy/terraform/k8s/argocd` — `0 added, 14 changed, 0 destroyed`, applied with `TF_VAR_argocd_target_revision=fix/lobechat-s3` and `TF_VAR_workers_enabled=true` (so `kubectl_manifest.nodes_application[0]` was not destroyed). All ArgoCD Applications now track `fix/lobechat-s3`.
  First apply failed on `helm_release.argocd` (`no cached repo found`); fixed with `helm repo update argo`, then re-planned and applied.

## NOT applied — blocked

- `deploy/terraform` (root, Cloudflare DNS + tunnel): needs `TF_VAR_cloudflare_api_token` (GitHub secret, not on this host), plus `workload_identity_jwks` and `litellm_provider_keys`. This creates `cloudflare_record.gateway` / `cloudflare_record.device_gateway`, the tunnel ingress rules for `gateway.nolift.training` / `device-gateway.nolift.training`, and (with `argocd_domain=argocd.nolift.training`) the `argocd` DNS record.

## Live state (verified)

- ArgoCD: `nolift-app`, `nolift-network` Synced at `fix/lobechat-s3` (needed `argocd.argoproj.io/refresh: hard` after repo-server restart). `helm_release.argocd` upgrade restarted argocd pods.
- `lobechat` Deployment: `lobehub/lobehub:2.3.10@sha256:9748a076…`, env `INTERNAL_APP_URL`, `DATABASE_DRIVER=node`, `AUTH_SSO_PROVIDERS=authentik`, `AUTH_TRUSTED_SSO_PROVIDERS=authentik`, `AUTH_DISABLE_EMAIL_PASSWORD=1`, new `OPENAI_MODEL_LIST`. KEDA (`scaledobject/lobechat`) scales it 0/1. Pod log: `✅ database migration pass.` against the old 68-table 1.x schema; `✅ Gateway: Started successfully.`
- `lobehub-gateway` Deployment 1/1 (`agent gateway :8787`, `device gateway :8788`); `/health` = 200 directly.
- HTTPRoutes: `chat` (`chat.nolift.training`), `gateway` (`gateway.nolift.training`), `device-gateway` (`device-gateway.nolift.training`) all `Accepted=True`, `ResolvedRefs=True`. Via in-cluster port-forward of `svc/edge-powerlifting` with `Host:` headers both `/health` return **200 OK**.
- `lobechat → rustfs:9000` connects from the pod (HTTP 403 without creds = expected).
- Public DNS: `gateway.nolift.training` and `device-gateway.nolift.training` do **not** resolve (root stack not applied).
- **Regression to fix:** `argocd` HTTPRoute hostname is now `argocd.nolift.training` (from `TF_VAR_argocd_domain`), Cloudflare only has `argo.nolift.training` → `https://argo.nolift.training` returns 404, `argocd.nolift.training` does not resolve. Applying the root stack with `argocd_domain=argocd.nolift.training` fixes it (adds `argocd` record + tunnel ingress, drops `argo`). kubectl still works.

## Authentik SSO / `account_not_linked` (open)

- Env verified: `AUTH_DISABLE_EMAIL_PASSWORD=1`, `AUTH_SSO_PROVIDERS=authentik`, `AUTH_TRUSTED_SSO_PROVIDERS=authentik`; `https://chat.nolift.training` → 302 `/signin`; `/signin` HTML lists only the `authentik` provider (no email/password inputs).
- Login still fails: pod logs `ERROR [Better Auth]: account_not_linked` (latest 2026-12-19T05:07:45Z, 05:08:11Z) even after `AUTH_TRUSTED_SSO_PROVIDERS=authentik` on the running pod.
- DB facts: `users` = 1 row `5214ad99-3cb6-417f-a422-296f1843d06f` / `psvoltaire96@gmail.com`; `accounts` table **empty**; legacy `nextauth_accounts` = `authentik` / `9d7653847662e7309ca14ec5682f469b12d5078a49040b65e6971ea0a2f8d1f5` / `5214ad99-…`. Authentik: `sir_simpalot` = `psvoltaire96@gmail.com`, uuid `f013f0e8-75c4-4a1a-a7d0-6614611d12a2`.
- 2.3.10 bundle: authentik is a generic OAuth provider (`providerId: "authentik"`), Better Auth config `account.accountLinking = { enabled: true, allowDifferentEmails: true, trustedProviders: <AUTH_TRUSTED_SSO_PROVIDERS ∩ AUTH_SSO_PROVIDERS> }`.
- Hypotheses to check: the device flow (`/oidc/device`) may not use the Better Auth link path; OIDC userinfo may lack email; or the missing `accounts` row must be backfilled (`insert into accounts (id, account_id, provider_id, user_id, created_at, updated_at)` with `account_id` = Authentik OIDC `sub`).

## Host device (`nolift-k3s-server`)

- This machine **is** the `nolift-k3s-server` tailnet device.
- `utils/scripts/setup-lobehub-host-device.sh` ran: wrote `~/.config/nolift/coding-harness.env` (SSM `/powerlifting/litellm/coding_harness_api_key`), `~/.config/opencode/opencode.json` (41 models), `~/.config/systemd/user/lh-connect.service` (with `LOBEHUB_SERVER=https://chat.nolift.training`, provider keys unset), enabled the unit. Installed `@lobehub/cli` 0.0.572.
- `(set -a; source ~/.config/nolift/coding-harness.env; set +a; opencode models)` → only `litellm/*` ids (41, incl. `pl-*`).
- `lh login --server https://chat.nolift.training` starts device-code flow (`https://chat.nolift.training/oidc/device?user_code=…`) and is blocked by `account_not_linked`.
- `lh-connect.service` exits with `No authentication found. Run 'lh login' first` until login completes; it also targets `https://device-gateway.nolift.training`, which needs the root stack applied first.

