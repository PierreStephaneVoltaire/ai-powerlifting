# Todo

## ADR 0023 — Move prompts, knowledge base, and agents to LiteLLM

**Status:** Phase 1 in progress on branch `feat/adr-0023-phase1-litellm-prompts`

**Goal:** Write a detailed architecture & migration ADR (`docs/adr/0023-*.md`) for moving prompts, knowledge base / RAG, and agent orchestration onto LiteLLM and removing the hand-rolled prompt/KB/agent plumbing.

**Scope to cover in design:**
- Inventory current hand-rolled prompts, knowledge base / retrieval, specialist agents, and Dapr/MCP tool wiring across `src/backend/`, `src/services/`, and `deploy/argocd/app/litellm*`.
- Evaluate current live LiteLLM version & enabled features in the cluster (Prompt Management, Vector Stores / Knowledge Base, MCP Gateway / Agents / A2A, guardrails, observability).
- Define target contracts, auth/identity propagation (preserving ADR 0008 signed job identity & per-athlete RBAC scoping), migration order, and exact hand-rolled code to remove.

### Phase 1 progress

Done:

- `prompts/*.prompt` (23 Dotprompt files) generated from the existing Go/Rust prompt sources by
  `scripts/litellm_prompts.py`, with golden coverage in `scripts/test_litellm_prompts.py`.
- `litellm-prompts` ConfigMap and the `prompts:` / `global_prompt_directory` block in the generated
  `config.yaml`; `chatgpt` provider type and the `litellm-chatgpt-token` PVC removed.
- `litellm` at `replicas: 2` with `RollingUpdate`, a 2Gi limit, the prompts mount and a prompts
  checksum so ArgoCD rolls on prompt edits.
- Five scoped model-only virtual keys (zero MCP servers) for `analytics-ai`, `glossary`, `imports`,
  `lift-profile` and `templates`.
- `src/services/prompts`, a shared Go client for `prompt_id` calls, and `analytics-ai` moved onto it,
  retiring its `needs_inference` challenge for report generation.

Next in Phase 1:

- Move `glossary`, `lift_profiles`, `templates` and `imports` onto `prompt_id` like `analytics-ai`.
- Switch `pl-assistant` to `prompt_id` for the coach, orchestrator, security, intent and reference
  reader prompts, then delete the rule constants in `assistant/internal/agent/prompt.go`.
- Delete the retired `.tmpl`, `_prompt.txt`, `system.txt` and `import_parse_system.j2` sources once the
  direct calls are golden-tested.
- Remove `PL_DOMAIN_OPERATION_AI` and the `DomainJob` / `domain_resume` plumbing only after all five
  domain services stop enqueuing it.
