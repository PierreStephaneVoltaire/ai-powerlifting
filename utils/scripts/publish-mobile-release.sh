#!/usr/bin/env bash
set -euo pipefail

require_env() {
  local name="$1"
  if [ -z "${!name:-}" ]; then
    echo "::error::missing required environment variable: ${name}" >&2
    exit 1
  fi
}

require_env GITHUB_REPOSITORY
require_env ARTIFACT_DIR
require_env ASSET_GLOB
require_env RELEASE_ASSET_PREFIX
require_env RELEASE_ASSET_EXT

if [[ ! "$RELEASE_ASSET_PREFIX" =~ ^[a-zA-Z0-9._-]+$ ]]; then
  echo "::error::invalid RELEASE_ASSET_PREFIX: ${RELEASE_ASSET_PREFIX}" >&2
  exit 1
fi

if [[ ! "$RELEASE_ASSET_EXT" =~ ^[a-zA-Z0-9]+$ ]]; then
  echo "::error::invalid RELEASE_ASSET_EXT: ${RELEASE_ASSET_EXT}" >&2
  exit 1
fi

MAX_ATTEMPTS="${MAX_ATTEMPTS:-3}"
if [[ ! "$MAX_ATTEMPTS" =~ ^[1-9][0-9]*$ ]]; then
  echo "::error::invalid MAX_ATTEMPTS: ${MAX_ATTEMPTS}" >&2
  exit 1
fi

if [ ! -d "$ARTIFACT_DIR" ]; then
  echo "::error::missing ARTIFACT_DIR directory: ${ARTIFACT_DIR}" >&2
  exit 1
fi

REV_FILE="${ARTIFACT_DIR}/SOURCE_REVISION"
if [ ! -f "$REV_FILE" ]; then
  echo "::error::missing SOURCE_REVISION in ${ARTIFACT_DIR}" >&2
  exit 1
fi

FULL_SHA="$(tr -d '[:space:]' < "$REV_FILE")"
if [[ ! "$FULL_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::invalid commit SHA in SOURCE_REVISION: ${FULL_SHA}" >&2
  exit 1
fi

SHORT_SHA="${FULL_SHA:0:7}"
TAG="mobile-${FULL_SHA}"
RELEASE_TITLE="${SHORT_SHA}"

mapfile -t MATCHES < <(find "$ARTIFACT_DIR" -maxdepth 1 -type f -name "$ASSET_GLOB" | sort)
if [ "${#MATCHES[@]}" -ne 1 ]; then
  echo "::error::expected exactly 1 file matching '${ASSET_GLOB}' in ${ARTIFACT_DIR}, found ${#MATCHES[@]}" >&2
  exit 1
fi

SOURCE_ASSET="${MATCHES[0]}"
STAGE_DIR="${STAGE_DIR:-${RUNNER_TEMP:-/tmp}/mobile-release-stage-${RELEASE_ASSET_EXT}}"
rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR"

ERR_FILE="$(mktemp)"
OUT_FILE="$(mktemp)"
cleanup() {
  rm -f "$ERR_FILE" "$OUT_FILE"
}
trap cleanup EXIT

ASSET_NAME="${RELEASE_ASSET_PREFIX}-${SHORT_SHA}.${RELEASE_ASSET_EXT}"
STAGED_ASSET="${STAGE_DIR}/${ASSET_NAME}"
STAGED_SHA256="${STAGE_DIR}/${ASSET_NAME}.sha256"

cp "$SOURCE_ASSET" "$STAGED_ASSET"
(cd "$STAGE_DIR" && sha256sum "$ASSET_NAME" > "${ASSET_NAME}.sha256")

verify_release_target() {
  local target
  target="$(jq -r '.targetCommitish // ""' < "$OUT_FILE")"
  if [[ "$target" =~ ^[0-9a-f]{40}$ ]] && [ "$target" != "$FULL_SHA" ]; then
    echo "::error::release ${TAG} targets ${target}, expected ${FULL_SHA}" >&2
    exit 1
  fi
}

ensure_release() {
  local attempt
  for ((attempt = 1; attempt <= MAX_ATTEMPTS; attempt++)); do
    if gh release view "$TAG" --repo "$GITHUB_REPOSITORY" --json tagName,targetCommitish >"$OUT_FILE" 2>"$ERR_FILE"; then
      verify_release_target
      return 0
    fi

    if ! grep -qiE 'release not found|not found' "$ERR_FILE"; then
      cat "$ERR_FILE" >&2
      echo "::error::failed to query release ${TAG}" >&2
      exit 1
    fi

    if gh release create "$TAG" \
      --repo "$GITHUB_REPOSITORY" \
      --target "$FULL_SHA" \
      --title "$RELEASE_TITLE" \
      --notes "Mobile build artifacts for commit ${SHORT_SHA} (${FULL_SHA})." \
      --prerelease \
      --latest=false \
      >"$OUT_FILE" 2>"$ERR_FILE"; then
      return 0
    fi

    if grep -qiE 'already[_ ]exists|HTTP 422' "$ERR_FILE"; then
      if [ "$attempt" -lt "$MAX_ATTEMPTS" ]; then
        sleep 1
        continue
      fi
      if gh release view "$TAG" --repo "$GITHUB_REPOSITORY" --json tagName,targetCommitish >"$OUT_FILE" 2>"$ERR_FILE"; then
        verify_release_target
        return 0
      fi
    fi

    cat "$ERR_FILE" >&2
    echo "::error::failed to create release ${TAG}" >&2
    exit 1
  done

  echo "::error::exhausted attempts ensuring release ${TAG}" >&2
  exit 1
}

ensure_release

gh release upload "$TAG" "$STAGED_ASSET" "$STAGED_SHA256" \
  --repo "$GITHUB_REPOSITORY" \
  --clobber

echo "published ${ASSET_NAME} and ${ASSET_NAME}.sha256 to release ${TAG} (${RELEASE_TITLE})"
