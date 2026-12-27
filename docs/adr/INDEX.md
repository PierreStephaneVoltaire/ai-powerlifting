# ADR Index

Historical decision log in order. Older ADRs are kept intact for context; when two ADRs conflict, the newest wins. Read only the ADRs relevant to your task.

| ADR | Status | Touched areas | Summary |
| --- | --- | --- | --- |
| [0001](0001-every-feature-is-a-nano-function.md) | Superseded (by `src/services/` + `0005`) | `src/services/` | Original Fission scale-to-zero nano-function design; replaced by HTTP/MCP domain services. |
| [0002](0002-authentik-as-identity-provider.md) | Partially superseded (media by `0004`, login/auth by `0006`) | `src/backend/`, `src/frontend/` | Authentik OIDC identity and application permission evaluator alongside Discord login. |
| [0003](0003-identity-and-application-access.md) | Partially superseded (login/auth by `0006`) | `src/backend/`, `src/services/` | Verified provider-subject identity model and application access rules. |
| [0004](0004-media-delivery-through-cdn.md) | Accepted (supersedes `0002` media clause) | `deploy/terraform/`, `src/backend/` | Media delivery through CloudFront CDN. |
| [0005](0005-domain-code-lives-in-services.md) | Accepted | `src/services/`, `src/lambda/` | Retires Fission; domain code lives in `src/services/` and `src/lambda/` keeps only `master-sync` and `video-thumbnail`. |
| [0006](0006-ambient-mesh-and-authentik-only-login.md) | Accepted (supersedes `0002`/`0003` login & service auth) | `deploy/terraform/k8s/`, `src/backend/`, `src/frontend/` | Istio ambient mesh service auth and Authentik-only browser login. |
| [0007](0007-assistant-on-dapr-durable-workflows.md) | Accepted | `src/services/assistant/` | Moves conversational/agentic AI to Go `pl-assistant` on Dapr durable workflows. |
| [0008](0008-signed-job-identity-for-ai-tool-calls.md) | Accepted | `src/services/assistant/`, `src/services/runtime/` | Short-lived asymmetric JWT job identity for AI tool calls via LiteLLM MCP gateway. |
| [0009](0009-supplements-own-store.md) | Accepted | `src/services/`, `deploy/terraform/` | Stores `supplements` and `supplement_phases` in dedicated `if-supplements` DynamoDB table. |
| [0010](0010-aws-workload-identity-and-network-hardening.md) | Accepted | `deploy/terraform/` | AWS workload identity (`sts.amazonaws.com` scoped IAM) and network hardening. |
| [0011](0011-argocd-mutation-injection-and-spot-workers.md) | Accepted (amended 2026-11-27) | `deploy/argocd/`, `deploy/terraform/` | Argo CD with Terraform mutation injection and EC2 Spot workers over Tailscale + Ansible. |
| [0012](0012-cluster-upgrade-and-security-hardening.md) | Proposed | `deploy/terraform/k8s/` | k3s cluster upgrade (`v1.36.6+k3s1`) and kubeconfig/cluster security hardening. |
| [0013](0013-public-page-html-rendering.md) | Proposed | `src/backend/`, `src/frontend/` | Server-rendered HTML for public pages (`/profiles/:nickname`) and dynamic sitemap. |
| [0014](0014-reasonable-security-hardening.md) | Accepted | `src/backend/`, `deploy/` | $0/month low-regression security hardening complementing ADR `0012`. |
| [0015](0015-analytics-formula-tuning-and-calibration.md) | Accepted | `src/services/analytics/` | Sourced analytics formula tuning and per-set `sets_data` bug remediation. |
| [0016](0016-data-pipeline-custom-analytics-and-batch-processing.md) | Partially superseded (§2.2 by `0024`) | `src/services/`, `deploy/terraform/` | MLOps data pipeline, Spark batch validation, and RAG ingestion. |
| [0017](0017-custom-formulas-and-analytics-frames.md) | Implemented | `src/services/analytics/`, `deploy/terraform/` | Hybrid custom formulas and analytics frames (Rust Lambda + Spark). |
| [0018](0018-analytics-pdf-export.md) | Accepted | `src/services/analytics-export/` | Analytics PDF export pipeline. |
| `0019` | Withdrawn (superseded by `0027`) | — | Custom structured export designer (removed; replaced by `0027`). |
| [0020](0020-public-landing-page-and-self-service-signup.md) | Accepted | `src/frontend/` | Public landing page redesign and self-service sign-up using `CONTEXT.md` terminology. |
| [0021](0021-istio-ingress-gateway-for-cloudflare-tunnel-edge.md) | Proposed | `deploy/terraform/k8s/`, `deploy/argocd/` | Consolidates Cloudflare Tunnel edge routing onto Istio Ingress Gateway (replaces NGINX Gateway Fabric). |
| [0022](0022-native-mobile-portal.md) | Proposed | `src/mobile/` | Native Expo React Native app for iPhone and Android reusing Express API and domain services. |
| [0023](0023-litellm-prompts-knowledge-base-and-agents.md) | Implemented (partially superseded §2 by `0025`) | `src/services/`, `deploy/` | Consolidates prompts, guardrails, semantic caching, and reference KB onto LiteLLM. |
| [0024](0024-sagemaker-attempt-success-ml.md) | Accepted (supersedes `0016` §2.2) | `deploy/terraform/`, `src/services/` | Calibrated attempt-success probability (`P(make)`) on AWS SageMaker. |
| [0025](0025-llm-flow-fix.md) | Plan (supersedes `0023` §2) | `src/services/assistant/`, `deploy/` | Vault dynamic DB credentials and ADK Go domain agents behind LiteLLM A2A. |
| [0026](0026-ui-verification-screenshots-and-test-personas.md) | Accepted | `utils/scripts/`, `utils/imgs/` | Authentik test personas (`luna`, `new`, `coach`), data cloning, and canonical UI screenshot verification. |
| [0027](0027-custom-export-templates-and-google-drive.md) | Accepted (supersedes `0019`) | `src/services/analytics-export/`, `src/frontend/` | Custom export templates, Decision AI safety check, and native Google Sheets sync. |
| [0028](0028-lobehub-engineering-assistant-and-execution-devices.md) | Accepted (amended by `0029`) | `deploy/`, `src/services/` | Self-hosted LobeHub operator chat, LiteLLM model & MCP access, Authentik SSO, and execution devices. |
| [0029](0029-lobechat-edge-sso-gate.md) | Proposed (amends `0028`) | `deploy/terraform/k8s/`, `deploy/argocd/` | Edge SSO gate for `chat.nolift.training`. |
| [0030](0030-unified-mcp-facade-and-authentik-tokens.md) | Proposed | `src/services/`, `deploy/` | Unified thin MCP facade, LiteLLM proxy, and expiring Authentik token auth for external & LobeHub MCP callers. |
| [0031](0031-lobehub-migration-and-dapr-retirement.md) | Proposed (partially superseded by `0032`) | `deploy/`, `src/services/`, `docs/adr/` | LobeHub migration, Dapr/`pl-assistant` retirement, D1–D7 decisions, fork `v2.3.11` OTEL verification, and Phase 1 telemetry proof. |
| [0032](0032-lobehub-webhook-and-dapr-retirement.md) | Accepted (partially supersedes `0031`) | `deploy/`, `src/backend/`, `src/services/`, `docs/adr/` | Locks the portal-to-LobeHub Custom Webhook flow, per-user Authentik OAuth, same-topic sync, single-agent domain jobs, native Discord, and full Dapr/`pl-assistant` retirement. |
