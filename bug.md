
## LiteLLM A2A Agents show "Needs setup" (ADR 0023 / 0025)
- **Live cluster state (`powerlifting/litellm-config`):** All 5 agents (`pl-analytics`, `pl-glossary`, `pl-imports`, `pl-lift_profiles`, `pl-templates`) are registered in `config.yaml` with `agent_card_params.url = http://pl-assistant.powerlifting.svc.cluster.local:8000/a2a/<domain>`.
- **Likely cause of "Needs setup" in LiteLLM UI:** `litellm_params` only sets `agent_access_groups` (no `make_a2a_request` / `custom_llm_provider` / model binding) and/or LiteLLM UI expects DB-persisted or `litellm_params`-backed agent config; needs live verification of `pl-assistant` `/a2a/*` reachability and LiteLLM `/v1/agents` response in a dedicated follow-up.
