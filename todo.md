# Todo

## ADR 0023 — LiteLLM Rollout & Live Exit-Bar Verification

- Merge `feat/litellm-platform-completion` to unblock `kubernetes-apply` (`litellm-chatgpt-token` in `removed.tf`), fix `ecr-token-refresher` (`HOME=/tmp`), and roll out LiteLLM Skills (`powerlifting-stats`, `powerlifting-math`), `vector_store_registry`, Unified Access Groups, and OSS Advanced Logging / Prometheus metrics.
- Update SSM parameter `/powerlifting/terraform/k8s-tfvars` to add the ZDR `pl-reference` and `pl-reference-embed` model aliases (see `terraform/k8s/k8s.tfvars.example`).
- Verify live cluster exit bar after rollout:
  - `ecr-token-refresher` succeeds and all `powerlifting` pods leave `ImagePullBackOff`.
  - `litellm` runs `replicas: 2` without `litellm-chatgpt-token`, and LiteLLM UI shows Prompts (22), Skills (`powerlifting-stats`, `powerlifting-math`), Vector Store (`powerlifting-reference`), Access Groups (7 `nolift-*` groups), Guardrails (`pl-content-filter`, `pl-risk-judge`), Semantic Cache, and Spend Logs with prompts.
  - Run `reference-ingest` Job and confirm ZDR isolation (`pl-reference*` redacted in Spend Logs).
