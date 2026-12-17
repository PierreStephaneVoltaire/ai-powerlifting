# Cross-Provider Model Tiers & Installed Agents / Skills

Canonical tier mapping used across `.claude/agents/`, `.gemini/agents/`, `.codex/agents/`, and LiteLLM/Cline (`synthetic` & `opencode` Go subscriptions).

## Model Tier Matrix

| Tier | Upstream Alias | Anthropic (Claude Code) | Google Gemini | OpenAI GPT / Codex | Synthetic (`synthetic.new`) | OpenCode Go (`opencode.ai`) |
| --- | --- | --- | --- | --- | --- | --- |
| **Tier 1: Heavy / Flagship** | `opus` / `inherit` | `opus` (`claude-opus-5-5`, $4/$20; ultra: `claude-fable-5-2`, $8/$40) | `gemini-4-carbon` ($4/$20) / `gemini-4-neon` ($3/$15) | `gpt-6.3-astra` ($8/$40, `reasoning: high`) | None | None |
| **Tier 2: Balanced / Specialist** | `sonnet` | `sonnet` (`claude-sonnet-5-5`, $2/$10) | `gemini-4-hydrogen` ($1.50/$7.50) / `gemini-4-neon` ($3/$15) | `gpt-6.2-sol` ($2/$10, `reasoning: medium`) | None | None |
| **Tier 2: Visual / UI Testing** | `sonnet` (visual) | `sonnet` (`claude-sonnet-5-5`, $2/$10) | `gemini-4-hydrogen` ($1.50/$7.50) / `gemini-4-neon` ($3/$15) | `gpt-6.1-terra` ($1/$5, `reasoning: medium`) | None | None |
| **Tier 3: Fast / Economy** | `haiku` | `haiku` (`claude-haiku-5-5`, $0.10/$0.50) | `gemini-3.5-flash-lite` ($0.30/$2.50) | `gpt-6-luna` ($0.10/$0.50, `reasoning: low`) | `synthetic/kimi-k3.1-pro`, `synthetic/glm-5.3`, `synthetic/glm-5.3-flash`, `synthetic/deepseek-v4.1-flash-1017`, `synthetic/glm-4.7-flash` | `opencode/claude-haiku-5.5`, `opencode/gpt-6-luna`, `opencode/glm-5.4`, `opencode/glm-5.3`, `opencode/kimi-k3.1-pro`, `opencode/deepseek-v4-pro`, `opencode/deepseek-v4.1-flash` |

## Cross-Tool Layout

- **Claude Code:** `.claude/agents/*.md` + `.claude/skills` (symlinked to `../.agents/skills`)
- **Gemini CLI / Antigravity:** `.gemini/agents/*.md` + `.agents/skills/*/SKILL.md`
- **Codex CLI:** `.codex/agents/*.toml` + `.agents/skills/*/SKILL.md`

## Installed Subagents (32 from `VoltAgent/awesome-claude-code-subagents`)

- **Tier 1 (Heavy / Flagship):** `architect-reviewer`, `cloud-architect`, `fitness-app-architect`, `microservices-architect`, `production-debugger`, `security-auditor`, `surgeon-reviewer`
- **Tier 2 (Balanced / Specialist):** `agent-organizer`, `auth-integration-engineer`, `backend-developer`, `data-scientist`, `devops-engineer`, `docker-expert`, `docs-drift-editor`, `golang-pro`, `kubernetes-specialist`, `mcp-developer`, `mobile-developer`, `performance-engineer`, `postgres-pro`, `prompt-engineer`, `python-pro`, `qa-expert`, `react-specialist`, `research-analyst`, `rust-engineer`, `terraform-engineer`, `typescript-pro`, `ui-designer`
- **Tier 2 (Visual / UI Testing):** `ui-ux-tester`
- **Tier 3 (Fast / Economy):** `accessibility-tester`, `build-engineer`

## Installed Skills (6 from `anthropics/skills`)

- `doc-coauthoring`
- `frontend-design`
- `mcp-builder`
- `pdf`
- `webapp-testing`
- `xlsx`
