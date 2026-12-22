#!/usr/bin/env bash
# Helper Gotify non bloquant partagé par deploy.sh, integrity_guard.sh, db_backup.sh, watchdog et crash-test.sh

gotify_load_env() {
  local env_file="${1:-/DATA/stacks/tousteo/.env}"
  if [[ -z "${GOTIFY_URL:-}" || -z "${GOTIFY_TOKEN:-}" ]] && [[ -f "$env_file" ]]; then
    GOTIFY_URL="$(grep -E '^GOTIFY_URL=' "$env_file" | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d '\r')"
    GOTIFY_TOKEN="$(grep -E '^GOTIFY_TOKEN=' "$env_file" | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d '\r')"
  fi
}

gotify_notify() {
  local title="$1" msg="$2" prio="${3:-8}"
  local env_file="${4:-/DATA/stacks/tousteo/.env}"
  [[ "${GOTIFY_DISABLE:-0}" == "1" ]] && return 0
  gotify_load_env "$env_file"
  [[ -n "${GOTIFY_URL:-}" && -n "${GOTIFY_TOKEN:-}" ]] || return 0
  local clean_url
  clean_url="$(printf '%s' "$GOTIFY_URL" | sed 's:/*$::')"
  curl -fsS --max-time 5 -X POST "${clean_url}/message?token=${GOTIFY_TOKEN}" \
    -F "title=${title}" \
    -F "message=${msg}" \
    -F "priority=${prio}" >/dev/null 2>&1 || true
}
