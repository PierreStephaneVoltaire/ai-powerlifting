# Cross-Provider Model Tiers & Installed Agents / Skills

Canonical tier mapping used across `.claude/agents/`, `.gemini/agents/`, `.codex/agents/`, and LiteLLM/Cline (`synthetic` & `opencode` Go subscriptions).

## Model Tier Matrix

| Tier | Upstream Alias | Anthropic (Claude Code) | Google Gemini | OpenAI GPT / Codex | Synthetic (`synthetic.new`) | OpenCode Go (`opencode.ai`) |
| --- | --- | --- | --- | --- | --- | --- |
| **Tier 1: Heavy / Flagship** | `opus` / `inherit` | `opus` (`claude-opus-5-5`, $4/$20; ultra: `claude-fable-5-2`, $8/$40) | `gemini-4-carbon` ($4/$20) / `gemini-4-neon` ($3/$15) | `gpt-6.3-astra` ($8/$40, `reasoning: high`) | `synthetic/kimi-k3.1-pro` (fallback 2; `openrouter/gpt-6-luna` last) | `opencode/gpt-6-luna` (primary) |
| **Tier 2: Balanced / Specialist** | `sonnet` | `sonnet` (`claude-sonnet-5-5`, $2/$10) | `gemini-4-hydrogen` ($1.50/$7.50) / `gemini-4-neon` ($3/$15) | `gpt-6.2-sol` ($2/$10, `reasoning: medium`) | `synthetic/glm-5.3-flash` (fallback 2; `openrouter/glm-5.4` last) | `opencode/glm-5.4` (primary) |
| **Tier 2: Visual / UI Testing** | `sonnet` (visual) | `sonnet` (`claude-sonnet-5-5`, $2/$10) | `gemini-4-hydrogen` ($1.50/$7.50) / `gemini-4-neon` ($3/$15) | `gpt-6.1-terra` ($1/$5, `reasoning: medium`) | `synthetic/glm-5.3-flash` (fallback 2; `openrouter/glm-5.4` last) | `opencode/glm-5.4` (primary) |
| **Tier 3: Fast / Economy** | `haiku` | `haiku` (`claude-haiku-5-5`, $0.10/$0.50) | `gemini-4-neon` ($3/$15) | `gpt-6-luna` ($0.10/$0.50, `reasoning: low`) | `synthetic/deepseek-v4.1-flash` (fallback 2; `openrouter/deepseek-v4.1-flash` last), `synthetic/kimi-k3.1-pro`, `synthetic/glm-5.3`, `synthetic/glm-5.3-flash`, `synthetic/deepseek-v4.1-flash-1017`, `synthetic/glm-4.7-flash` | `opencode/deepseek-v4.1-flash` (primary haiku), `opencode/gpt-6-luna`, `opencode/glm-5.4`, `opencode/glm-5.3`, `opencode/kimi-k3.1-pro`, `opencode/deepseek-v4-pro`, `opencode/claude-haiku-5.5` |

## Cross-Tool Layout

`.agents/` is the single tracked source of truth. `.agents/agents/*.md` holds the
5 canonical specialist agent definitions (Claude frontmatter format; `IF` is the
orchestrator in LobeHub), and `.agents/sync-harnesses.mjs` generates every
harness directory from them. The generated paths and symlinks below are
gitignored — run `node .agents/sync-harnesses.mjs` to (re)build them, or let Git
do it automatically: the repo ships `.githooks/` (post-checkout + post-merge) and
you enable them once with `git config core.hooksPath .githooks`:

- **Tracked source of truth:** `.agents/agents/*.md`, `.agents/skills/`, `.agents/hooks/block-pr-merge.sh`, `.agents/hooks.json` (Antigravity)
- **Claude Code:** `.claude/agents -> ../.agents/agents`, `.claude/skills -> ../.agents/skills`, `.claude/settings.json` (generated; hook -> `.agents/hooks/block-pr-merge.sh`)
- **Gemini CLI / Antigravity:** `.gemini/agents/` (generated), `.gemini/settings.json` (generated; hook -> `.agents/hooks/`); Antigravity also reads tracked `.agents/hooks.json`
- **Codex CLI:** `.codex/agents/*.toml` (generated), `.codex/hooks.json` (generated; hook -> `.agents/hooks/`)
- **Cline:** `.cline/skills -> ../.agents/skills`, `.cline/hooks/PreToolUse.sh` + `.clinerules/hooks/PreToolUse` -> `.agents/hooks/block-pr-merge.sh`
- **OpenCode:** `.opencode/agents/` (generated)

## Installed Subagents (5 consolidated specialists + `IF` orchestrator in LobeHub)

- **Tier 1 (Heavy / Flagship):** `surgeon-reviewer` (`gpt-6.3-astra`)
- **Tier 2 (Balanced / Specialist):** `backend-engineer`, `fitness-app-architect`, `infra-engineer` (`gpt-6.2-sol`)
- **Tier 2 (Visual / UI Testing):** `ui-harness-runner` (`gpt-6.1-terra`)
- **Subagent / Task default (LobeHub `agencyConfig.subagent`):** `gpt-6-luna` (`reasoningEffort: low`, `preserveThinking: false`)

## Domain Skills Converted from Legacy Agents (25)

- **`backend-engineer`:** `auth-integration-engineer`, `golang-pro`, `mcp-developer`, `microservices-architect`, `performance-engineer`, `postgres-pro`, `production-debugger`, `python-pro`, `rust-engineer`, `typescript-pro`
- **`ui-harness-runner`:** `accessibility-tester`, `mobile-developer`, `react-specialist`, `ui-designer`, `ui-ux-tester`
- **`infra-engineer`:** `build-engineer`, `cloud-architect`, `docker-expert`, `kubernetes-specialist` (merged), `nolift-terraform-executor`, `terraform-engineer`
- **`surgeon-reviewer`:** `architect-reviewer`, `docs-drift-editor`, `qa-expert`, `security-auditor`

## Installed Skills (6 from `anthropics/skills`)

- `doc-coauthoring`
- `frontend-design`
- `mcp-builder`
- `pdf`
- `webapp-testing`
- `xlsx`
