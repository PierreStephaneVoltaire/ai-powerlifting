# Harness-agnostic PR-merge guard (PreToolUse contract: stdin = tool-input JSON; exit 2 + stderr => blocked).
# Agents may create pull requests, comment on them, and read them — never merge.
set -u

INPUT=$(cat)
COMMAND=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty' 2>/dev/null || true)

if [ -z "${COMMAND:-}" ]; then
  exit 0
fi

NORMALIZED=$(printf '%s' "$COMMAND" | tr '\n\r\t' '   ' | tr -s ' ')

BLOCK_MESSAGE='BLOCKED: this agent may not merge GitHub pull requests. Allowed: creating PRs (gh pr create), commenting (gh pr comment, gh pr review), and reading (gh pr view, gh pr list, gh pr diff, gh pr checks). Hand the merge to the operator.'

block() {
  printf '%s\n' "$BLOCK_MESSAGE" >&2
  exit 2
}

# --- gh CLI merge paths: `gh pr merge`, optionally with leading gh flags, quoting, or env prefixes ---
if printf '%s' "$NORMALIZED" | grep -qE '(^|[[:space:];|&])pr[[:space:]]+["'"'"']?merge([[:space:]]|$)'; then
  block
fi

# --- alias smuggling: `gh alias set x "gh pr merge"` ---
if printf '%s' "$NORMALIZED" | grep -qE 'gh[[:space:]]+alias[[:space:]]+set[^;|&]*pr[[:space:]]+merge'; then
  block
fi

# --- GraphQL merge mutation ---
if printf '%s' "$NORMALIZED" | grep -q 'mergePullRequest'; then
  block
fi

# --- REST merge endpoint with a write method: pulls/N/merge via -X PUT/POST or --method ---
if printf '%s' "$NORMALIZED" | grep -qE 'pulls/[0-9]+/merge' && printf '%s' "$NORMALIZED" | grep -qE '(-[[:space:]]*X[[:space:]]*["'"'"']?(PUT|POST)|--method[=[:space:]]*["'"'"']?(PUT|POST))'; then
  block
fi

exit 0