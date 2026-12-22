#!/usr/bin/env bash
set -euo pipefail

STACK_DIR="/DATA/stacks/tousteo"
cd "$STACK_DIR"

# shellcheck source=/dev/null
source "$STACK_DIR/scripts/lib_gotify.sh"

on_exit() {
  local rc=$?
  if [[ "$rc" -ne 0 ]]; then
    gotify_notify "GladOS / Toustéo" "Échec deploy.sh (code ${rc}) sur $(hostname)." 10 "$STACK_DIR/.env"
  fi
}
trap on_exit EXIT

# Empêche deux déploiements simultanés
mkdir -p "$STACK_DIR/.sync_state"
exec 8>"$STACK_DIR/.sync_state/deploy.lock"
if ! flock -w 120 8; then
  echo "[deploy][ERROR] Un autre deploy.sh est déjà verrouillé." >&2
  exit 1
fi

DOCKER_CMD=(docker)
if ! docker info >/dev/null 2>&1; then
  DOCKER_CMD=(sudo docker)
fi

VER="v$(date +%s)"
echo "[deploy] Version cible : ${VER}"

# 1. Vérification intégrité & auto-réparation éventuelle des 11 modules Python
"$STACK_DIR/scripts/integrity_guard.sh" --verify-or-heal

# 2. Bump cohérent des assets (?v=...) et du Service Worker
python3 -B - "$VER" <<'PY'
import re, sys
from pathlib import Path

ver = sys.argv[1]
assets = ("logo.webp", "home-logo.webp", "manifest.json", "style.css", "script.js")

def bump_query_versions(text: str) -> str:
    for name in assets:
        text = re.sub(rf'(/{re.escape(name)})\?v=[^"\'&\s)>`]+', rf'\1?v={ver}', text)
        text = re.sub(rf'(/{re.escape(name)})(?=["\'])', rf'\1?v={ver}', text)
    return text

for hp in sorted(Path("templates").glob("*.html")):
    hp.write_text(bump_query_versions(hp.read_text(encoding="utf-8")), encoding="utf-8")

mp = Path("manifest.json")
if mp.exists():
    mtxt = bump_query_versions(mp.read_text(encoding="utf-8"))
    mtxt = re.sub(r'("type"\s*:\s*)"image/png"(\s*,\s*"purpose")', r'\1"image/webp"\2', mtxt)
    mp.write_text(mtxt, encoding="utf-8")

swp = Path("sw.js")
if swp.exists():
    stxt = swp.read_text(encoding="utf-8")
    stxt = re.sub(r"(const\s+SW_VER\s*=\s*['\"])[^'\"]+(['\"])", rf"\g<1>{ver}\2", stxt, count=1)
    stxt = re.sub(r"(const\s+CACHE_NAME\s*=\s*['\"])[^'\"]+(['\"])", rf"\g<1>tousteo-{ver}\2", stxt, count=1)
    new_assets = (
        "const ASSETS = [\n"
        "    '/',\n"
        "    `/style.css?v=${SW_VER}`,\n"
        "    `/script.js?v=${SW_VER}`,\n"
        "    `/logo.webp?v=${SW_VER}`,\n"
        "    `/manifest.json?v=${SW_VER}`,\n"
        "    `/home-logo.webp?v=${SW_VER}`\n"
        "];"
    )
    stxt = re.sub(r"const\s+ASSETS\s*=\s*\[[^\]]*\];", new_assets, stxt, count=1, flags=re.S)
    swp.write_text(stxt, encoding="utf-8")

print(f"[deploy] Versions synchronisées sur {ver}")
PY

# 3. Rebuild & recréation du conteneur applicatif
"${DOCKER_CMD[@]}" compose up -d --build --force-recreate tousteo

# 4. Attente active de la disponibilité HTTP (préchauffage Gunicorn --preload)
echo "[deploy] Attente préchauffage HTTP..."
OK_HTTP=0
for _ in $(seq 1 40); do
  if curl -fsS --max-time 3 "http://127.0.0.1:2016/api/alerts" >/dev/null 2>&1; then
    OK_HTTP=1
    break
  fi
  sleep 1
done

if [[ "$OK_HTTP" -ne 1 ]]; then
  echo "[deploy][ERROR] Timeout HTTP après 40s — consultation des derniers logs :" >&2
  "${DOCKER_CMD[@]}" compose logs --tail=30 tousteo >&2 || true
  exit 1
fi

echo "[deploy] OK : tousteo opérationnel en ${VER}"
