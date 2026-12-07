#!/usr/bin/env bash
set -u

INPUT=$(cat)

AGY_COMMAND=$(printf '%s' "$INPUT" | jq -r '.toolCall.args.CommandLine // empty' 2>/dev/null || true)
CLAUDE_COMMAND=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty' 2>/dev/null || true)

if [ -n "${AGY_COMMAND:-}" ]; then
  HARNESS="agy"
  COMMAND="$AGY_COMMAND"
elif [ -n "${CLAUDE_COMMAND:-}" ]; then
  HARNESS="claude"
  COMMAND="$CLAUDE_COMMAND"
else
  exit 0
fi

NORMALIZED=$(printf '%s' "$COMMAND" | tr '\n\r\t' '   ' | tr -s ' ')

BLOCK_MESSAGE='BLOCKED: this agent may not merge GitHub pull requests. Allowed: creating PRs (gh pr create), commenting (gh pr comment, gh pr review), and reading (gh pr view, gh pr list, gh pr diff, gh pr checks). Hand the merge to the operator.'

block() {
  if [ "$HARNESS" = "agy" ]; then
    jq -nc --arg reason "$BLOCK_MESSAGE" '{decision: "deny", reason: $reason}'
    exit 0
  fi
  printf '%s\n' "$BLOCK_MESSAGE" >&2
  exit 2
}

if printf '%s' "$NORMALIZED" | grep -qE '(^|[[:space:];|&])pr[[:space:]]+["'\'']?merge([[:space:]]|$)'; then
  block
fi

if printf '%s' "$NORMALIZED" | grep -qE 'gh[[:space:]]+alias[[:space:]]+set[^;|&]*pr[[:space:]]+merge'; then
  block
fi

if printf '%s' "$NORMALIZED" | grep -q 'mergePullRequest'; then
  block
fi

if printf '%s' "$NORMALIZED" | grep -qE 'pulls/[0-9]+/merge' && printf '%s' "$NORMALIZED" | grep -qE '(-[[:space:]]*X[[:space:]]*["'\'']?(PUT|POST)|--method[=[:space:]]*["'\'']?(PUT|POST))'; then
  block
fi

if [ "$HARNESS" = "agy" ]; then
  printf '{"decision":"ask"}\n'
fi
exit 0
