#!/usr/bin/env bash
set -euo pipefail

GRADLEW="${GRADLEW:-./gradlew}"
INIT_SCRIPT="${INIT_SCRIPT:-../scripts/ci-gradle-plugins.init.gradle}"
MAX_ATTEMPTS="${MAX_ATTEMPTS:-3}"
RETRY_DELAYS_RAW="${RETRY_DELAYS:-5 15}"
read -r -a RETRY_DELAYS <<< "$RETRY_DELAYS_RAW"

TRANSIENT_PATTERN='was not found in any of the following sources|Could not resolve plugin artifact|Could not GET|Could not HEAD|Could not get resource|Received status code (403|408|429|500|502|503|504)|Connection reset|Read timed out|Connect timed out|UnknownHostException|NoHttpResponseException'

LOG_FILE="$(mktemp)"
trap 'rm -f "$LOG_FILE"' EXIT

attempt=1
while [ "$attempt" -le "$MAX_ATTEMPTS" ]; do
  set +e
  "$GRADLEW" help --no-daemon \
    --init-script "$INIT_SCRIPT" \
    -Dorg.gradle.internal.repository.max.tentatives=6 \
    -Dorg.gradle.internal.repository.initial.backoff=1000 \
    2>&1 | tee "$LOG_FILE"
  status="${PIPESTATUS[0]}"
  set -e

  if [ "$status" -eq 0 ]; then
    exit 0
  fi

  if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
    exit "$status"
  fi

  if ! grep -Eq "$TRANSIENT_PATTERN" "$LOG_FILE"; then
    exit "$status"
  fi

  delay_index=$((attempt - 1))
  delay="${RETRY_DELAYS[$delay_index]:-15}"
  echo "Transient Gradle plugin/repository resolution failure on attempt ${attempt}/${MAX_ATTEMPTS}; retrying in ${delay}s" >&2
  if [ "$delay" -gt 0 ]; then
    sleep "$delay"
  fi
  attempt=$((attempt + 1))
done
