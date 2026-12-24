#!/usr/bin/env bash
set -euo pipefail

LITELLM_DOMAIN="${LITELLM_DOMAIN:-llm.nolift.training}"
CHAT_DOMAIN="${CHAT_DOMAIN:-chat.nolift.training}"
DEVICE_GATEWAY_DOMAIN="${DEVICE_GATEWAY_DOMAIN:-device-gateway.nolift.training}"
LOBEHUB_CLI_PACKAGE="${LOBEHUB_CLI_PACKAGE:-https://github.com/PierreStephaneVoltaire/lobehub/releases/download/cli-latest/lobehub-cli.tgz}"
AWS_REGION="${AWS_REGION:-ca-central-1}"
SSM_PARAMETER="${SSM_PARAMETER:-/powerlifting/litellm/coding_harness_api_key}"
OPENCODE_MODEL_ALIAS="${OPENCODE_MODEL_ALIAS:-synthetic/glm-5.3-flash}"
OPENCODE_SMALL_MODEL_ALIAS="${OPENCODE_SMALL_MODEL_ALIAS:-$OPENCODE_MODEL_ALIAS}"
WORK_DIR="${WORK_DIR:-$HOME/Documents}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
NOLIFT_DIR="$CONFIG_HOME/nolift"
OPENCODE_DIR="$CONFIG_HOME/opencode"
ENV_FILE="$NOLIFT_DIR/coding-harness.env"
OPENCODE_CONFIG="$OPENCODE_DIR/opencode.json"
OPENCODE_LEGACY_CONFIG="$OPENCODE_DIR/opencode.jsonc"
UNIT_DIR="$CONFIG_HOME/systemd/user"
UNIT_FILE="$UNIT_DIR/lh-connect.service"

log() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
require_cmd() { command -v "$1" >/dev/null 2>&1 || die "missing required command: $1"; }

require_cmd node
require_cmd npm
require_cmd curl
require_cmd aws

command -v opencode >/dev/null 2>&1 || die "opencode is not on PATH"

if ! command -v lh >/dev/null 2>&1; then
  log "Installing patched LobeHub CLI from $LOBEHUB_CLI_PACKAGE ..."
  npm install -g "$LOBEHUB_CLI_PACKAGE"
fi

LH_BIN="$(command -v lh)"
NODE_BIN="$(command -v node)"
OPENCODE_BIN="$(command -v opencode)"
LH_DIR="$(dirname "$LH_BIN")"
NODE_DIR="$(dirname "$NODE_BIN")"
OPENCODE_BIN_DIR="$(dirname "$OPENCODE_BIN")"

mkdir -p "$NOLIFT_DIR"
chmod 700 "$NOLIFT_DIR"

KEY="$(aws ssm get-parameter --region "$AWS_REGION" --name "$SSM_PARAMETER" --with-decryption --query 'Parameter.Value' --output text)"
if [ -z "$KEY" ] || [ "$KEY" = 'None' ]; then
  die "could not read $SSM_PARAMETER from SSM"
fi

ENV_CONTENT="LITELLM_CODING_HARNESS_API_KEY=$KEY"
if [ -f "$ENV_FILE" ] && [ "$(cat "$ENV_FILE")" = "$ENV_CONTENT" ]; then
  chmod 600 "$ENV_FILE"
  log "Unchanged $ENV_FILE"
else
  tmp="$(mktemp "$NOLIFT_DIR/.coding-harness.env.XXXXXX")"
  (umask 077 && printf '%s\n' "$ENV_CONTENT" > "$tmp")
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
  log "Wrote LiteLLM coding-harness key to $ENV_FILE"
fi

MODELS_TMP="$(mktemp)"
trap 'rm -f "$MODELS_TMP"' EXIT
curl -fsS "https://${LITELLM_DOMAIN}/v1/models" -H "Authorization: Bearer $KEY" -o "$MODELS_TMP" ||
  die "failed to read LiteLLM models from https://${LITELLM_DOMAIN}/v1/models"

mkdir -p "$OPENCODE_DIR"

if [ -f "$OPENCODE_LEGACY_CONFIG" ]; then
  legacy_backup="$OPENCODE_LEGACY_CONFIG.disabled"
  if [ -e "$legacy_backup" ]; then
    legacy_backup="$OPENCODE_LEGACY_CONFIG.disabled.$(date +%Y%m%d%H%M%S)"
  fi
  mv "$OPENCODE_LEGACY_CONFIG" "$legacy_backup"
  log "Disabled legacy OpenCode config ($legacy_backup)"
fi

if [ -e "$OPENCODE_DIR/config.json" ]; then
  log "WARNING: $OPENCODE_DIR/config.json exists and may override provider settings; remove it if it configures non-LiteLLM providers"
fi

if [ -e "$OPENCODE_DIR/litellm-master-key" ]; then
  log "WARNING: $OPENCODE_DIR/litellm-master-key exists; OpenCode no longer uses it and the file should be removed"
fi

for name in ANTHROPIC_API_KEY OPENAI_API_KEY GOOGLE_API_KEY GOOGLE_GENERATIVE_AI_API_KEY OPENROUTER_API_KEY AZURE_API_KEY GROQ_API_KEY MISTRAL_API_KEY DEEPSEEK_API_KEY XAI_API_KEY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN; do
  if [ -n "${!name:-}" ]; then
    log "WARNING: $name is set in this shell; the lh-connect service unsets it so OpenCode cannot bypass LiteLLM"
  fi
done

OPENCODE_MODEL_ALIAS="$OPENCODE_MODEL_ALIAS" \
OPENCODE_SMALL_MODEL_ALIAS="$OPENCODE_SMALL_MODEL_ALIAS" \
LITELLM_DOMAIN="$LITELLM_DOMAIN" \
node - "$MODELS_TMP" "$OPENCODE_CONFIG" <<'NODE'
const fs = require('node:fs');

const [modelsPath, configPath] = process.argv.slice(2);
const payload = JSON.parse(fs.readFileSync(modelsPath, 'utf8'));
const chatModes = new Set(['chat', 'responses']);
const models = new Map();
for (const model of payload.data || []) {
  if (model.mode && !chatModes.has(model.mode)) continue;
  if (!model.id || models.has(model.id)) continue;
  models.set(model.id, model);
}

const ids = [...models.keys()].sort();
if (ids.length === 0) {
  console.error('No chat/responses models returned by LiteLLM');
  process.exit(1);
}

const modelEntries = {};
for (const id of ids) {
  const model = models.get(id);
  const entry = { name: id, tool_call: true };
  const context = model.max_input_tokens ?? model.context_length ?? model.context_window;
  const output = model.max_output_tokens ?? model.max_completion_tokens;
  if (Number.isFinite(context) || Number.isFinite(output)) {
    entry.limit = {};
    if (Number.isFinite(context)) entry.limit.context = context;
    if (Number.isFinite(output)) entry.limit.output = output;
  }
  modelEntries[id] = entry;
}

const pick = (preferred, fallback) => {
  if (preferred && ids.includes(preferred)) return preferred;
  if (fallback && ids.includes(fallback)) return fallback;
  return ids[0];
};

const modelId = pick(process.env.OPENCODE_MODEL_ALIAS, 'opencode/gpt-6-luna');
const smallModelId = pick(process.env.OPENCODE_SMALL_MODEL_ALIAS, modelId);

const config = {
  $schema: 'https://opencode.ai/config.json',
  share: 'disabled',
  enabled_providers: ['litellm'],
  model: `litellm/${modelId}`,
  small_model: `litellm/${smallModelId}`,
  provider: {
    litellm: {
      npm: '@ai-sdk/openai-compatible',
      name: 'NoLift LiteLLM',
      options: {
        baseURL: `https://${process.env.LITELLM_DOMAIN}/v1`,
        apiKey: '{env:LITELLM_CODING_HARNESS_API_KEY}',
      },
      models: modelEntries,
    },
  },
};

const next = `${JSON.stringify(config, null, 2)}\n`;
let current = '';
try {
  current = fs.readFileSync(configPath, 'utf8');
} catch {}
if (current === next) {
  console.log(`Unchanged ${configPath}`);
} else {
  fs.writeFileSync(configPath, next);
  console.log(`Wrote ${configPath} (${ids.length} LiteLLM models)`);
}
NODE


mkdir -p "$UNIT_DIR" "$WORK_DIR"
PATH_VALUE="$LH_DIR:$OPENCODE_BIN_DIR:$NODE_DIR:/usr/local/bin:/usr/bin:/bin"
UNIT_CONTENT="$(cat <<UNIT
[Unit]
Description=LobeHub Execution Device connector (OpenCode via LiteLLM)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$WORK_DIR
EnvironmentFile=$ENV_FILE
Environment=LOBEHUB_SERVER=https://$CHAT_DOMAIN
Environment=PATH=$PATH_VALUE
UnsetEnvironment=ANTHROPIC_API_KEY OPENAI_API_KEY GOOGLE_API_KEY GOOGLE_GENERATIVE_AI_API_KEY OPENROUTER_API_KEY AZURE_API_KEY GROQ_API_KEY MISTRAL_API_KEY DEEPSEEK_API_KEY XAI_API_KEY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
ExecStart=$LH_BIN connect --gateway https://$DEVICE_GATEWAY_DOMAIN
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
UNIT
)"

if [ -f "$UNIT_FILE" ] && [ "$(cat "$UNIT_FILE")" = "$UNIT_CONTENT" ]; then
  log "Unchanged $UNIT_FILE"
else
  printf '%s\n' "$UNIT_CONTENT" > "$UNIT_FILE"
  log "Wrote $UNIT_FILE"
fi

if command -v loginctl >/dev/null 2>&1; then
  loginctl enable-linger "$(id -un)" || log "WARNING: could not enable user lingering; run: sudo loginctl enable-linger $(id -un)"
fi

if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload || log 'WARNING: systemctl --user daemon-reload failed'
  systemctl --user enable lh-connect.service || log 'WARNING: systemctl --user enable lh-connect.service failed'
fi

cat <<EOF

Next steps:
  1. lh login --server https://$CHAT_DOMAIN
  2. systemctl --user restart lh-connect.service

Verify:
  (set -a; source "$ENV_FILE"; set +a; opencode models)
  curl -sf https://$DEVICE_GATEWAY_DOMAIN/health
  systemctl --user status lh-connect.service

Note: For interactive 'opencode' sessions outside lh-connect.service, source $ENV_FILE in your shell.
EOF
