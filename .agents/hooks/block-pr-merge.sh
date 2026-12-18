#!/usr/bin/env bash
set -u

INPUT=$(cat)

json_get() {
  printf '%s' "$INPUT" | jq -r "$1 // empty" 2>/dev/null || true
}

AGY_COMMAND=$(json_get '.toolCall.args.CommandLine')

HARNESS=""
COMMAND=""

if [ -n "${AGY_COMMAND:-}" ]; then
  HARNESS="agy"
  COMMAND="$AGY_COMMAND"
elif printf '%s' "$INPUT" | jq -e 'has("tool_call") or has("preToolUse")' >/dev/null 2>&1; then
  HARNESS="cline"
  TOOL_NAME=$(json_get '.tool_call.name // .preToolUse.toolName')
  case "$TOOL_NAME" in
    execute_command|run_command|bash|shell) ;;
    *) printf '{"cancel":false}\n'; exit 0 ;;
  esac
  COMMAND=$(json_get '.tool_call.input.command // .preToolUse.parameters.command')
elif [ "$(json_get '.hook_event_name')" = "BeforeTool" ]; then
  HARNESS="gemini"
  COMMAND=$(json_get '.tool_input.command')
elif printf '%s' "$INPUT" | jq -e 'has("tool_name") and has("model") and has("turn_id")' >/dev/null 2>&1; then
  HARNESS="codex"
  COMMAND=$(json_get '.tool_input.command')
elif [ "$(json_get '.hook_event_name')" = "PreToolUse" ]; then
  HARNESS="claude"
  COMMAND=$(json_get '.tool_input.command')
else
  exit 0
fi

NORMALIZED=$(printf '%s' "$COMMAND" | tr '\n\r\t' '   ' | tr -s ' ')

BLOCK_MESSAGE='BLOCKED: this agent may not merge GitHub pull requests. Allowed: creating PRs (gh pr create), commenting (gh pr comment, gh pr review), and reading (gh pr view, gh pr list, gh pr diff, gh pr checks). Hand the merge to the operator.'

allow() {
  case "$HARNESS" in
    agy) printf '{"decision":"ask"}\n' ;;
    cline) printf '{"cancel":false}\n' ;;
    gemini) printf '{}\n' ;;
  esac
  exit 0
}

block() {
  case "$HARNESS" in
    agy) jq -nc --arg reason "$BLOCK_MESSAGE" '{decision: "deny", reason: $reason}' ;;
    cline) jq -nc --arg message "$BLOCK_MESSAGE" '{cancel: true, errorMessage: $message}' ;;
    gemini) jq -nc --arg reason "$BLOCK_MESSAGE" '{decision: "deny", reason: $reason}' ;;
    codex) jq -nc --arg reason "$BLOCK_MESSAGE" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $reason}}' ;;
    *) printf '%s\n' "$BLOCK_MESSAGE" >&2; exit 2 ;;
  esac
  exit 0
}

if printf '%s' "$NORMALIZED" | grep -qE '(^|[[:space:];|&"'\''([{])pr[[:space:]]+["'\'']?merge([^[:alnum:]_]|$)'; then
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

allow
