# Todo

## ADR 0023 — Move prompts, knowledge base, and agents to LiteLLM

**Status:** Queued (next step after mobile portal)

**Goal:** Write a detailed architecture & migration ADR (`docs/adr/0023-*.md`) for moving prompts, knowledge base / RAG, and agent orchestration onto LiteLLM and removing the hand-rolled prompt/KB/agent plumbing.

**Scope to cover in design:**
- Inventory current hand-rolled prompts, knowledge base / retrieval, specialist agents, and Dapr/MCP tool wiring across `src/backend/`, `src/services/`, and `deploy/argocd/app/litellm*`.
- Evaluate current live LiteLLM version & enabled features in the cluster (Prompt Management, Vector Stores / Knowledge Base, MCP Gateway / Agents / A2A, guardrails, observability).
- Define target contracts, auth/identity propagation (preserving ADR 0008 signed job identity & per-athlete RBAC scoping), migration order, and exact hand-rolled code to remove.
