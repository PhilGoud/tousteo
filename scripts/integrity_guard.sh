#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/DATA/stacks/tousteo"
MODE="--verify-or-heal"

for arg in "$@"; do
  case "$arg" in
    --seal|--check|--verify-or-heal) MODE="$arg" ;;
    --root=*) ROOT_DIR="${arg#*=}" ;;
    *) echo "Usage: $0 [--seal|--check|--verify-or-heal] [--root=/path]" >&2; exit 2 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
[[ -f "$SCRIPT_DIR/lib_gotify.sh" ]] && source "$SCRIPT_DIR/lib_gotify.sh" || gotify_notify() { :; }

SEC_DIR="$ROOT_DIR/.security"
SNAP_DIR="$SEC_DIR/clean_snapshots"
SUMS_FILE="$SEC_DIR/SHA256SUMS.clean"

CRITICAL_FILES=(
  "app.py"
  "webserver.py"
  "data/alerts.py"
  "data/debug.py"
  "data/itinerary.py"
  "data/lio_cars.py"
  "data/lio_ter.py"
  "data/render_stop.py"
  "data/search.py"
  "data/sync.py"
  "data/tisseo.py"
)

validate_ast_and_contracts() {
  local target_root="$1"
  python3 -B - "$target_root" <<'PY'
import ast
import sys
from pathlib import Path

root = Path(sys.argv[1])

# Contrats minimaux basés sur les imports vitaux de app.py
contracts = {
    "app.py": {"app", "init_db", "query_db"},
    "webserver.py": {"WebServer"},
    "data/alerts.py": {"AlertsService"},
    "data/debug.py": {"DebugService"},
    "data/itinerary.py": {"ItineraryService", "EXTRA_TER_ROUTE_DEST_UICS", "PASTEL_UIC_TISSEO_ALIASES"},
    "data/lio_cars.py": {"ensure_lio_schema", "sync_lio_to_db", "get_lio_status", "get_lio_departures_for_stops", "get_lio_journey_timeline"},
    "data/lio_ter.py": {"PASTEL_PLUS_UICS", "FARE_SUBSCRIPTION_LABEL", "FARE_SUBSCRIPTION_NOTICE", "extract_uic"},
    "data/render_stop.py": {"StopRenderer", "StopsGeoCache", "resolve_display_stop_name", "app_response_304"},
    "data/search.py": {"SearchService"},
    "data/sync.py": {"SyncService"},
    "data/tisseo.py": {"remove_accents", "ensure_tisseo_schema", "get_tisseo_departures_for_stops", "get_tisseo_trip_timeline"},
}

errors = []
for rel, required_symbols in contracts.items():
    fpath = root / rel
    if not fpath.is_file() or fpath.stat().st_size < 100:
        errors.append(f"{rel}: fichier manquant ou vide")
        continue
    try:
        src = fpath.read_text(encoding="utf-8")
        tree = ast.parse(src, filename=str(fpath))
        compile(src, str(fpath), "exec")
    except Exception as exc:
        errors.append(f"{rel}: erreur syntaxe/AST ({exc})")
        continue

    defined = set()
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            defined.add(node.name)
        elif isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name):
                    defined.add(t.id)
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            defined.add(node.target.id)
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            for alias in node.names:
                defined.add(alias.asname or alias.name.split(".")[0])

    missing = required_symbols - defined
    if missing:
        errors.append(f"{rel}: symboles vitaux manquants {sorted(missing)}")

if errors:
    for e in errors:
        print(f"[integrity][FAIL] {e}", file=sys.stderr)
    sys.exit(1)
PY
}

check_sha256() {
  [[ -f "$SUMS_FILE" ]] || return 1
  (cd "$ROOT_DIR" && sha256sum -c "$SUMS_FILE" >/dev/null 2>&1)
}

if [[ "$MODE" == "--seal" ]]; then
  echo "[integrity] Validation AST + contrats des 11 modules Python avant scellement..."
  validate_ast_and_contracts "$ROOT_DIR"
  mkdir -p "$SNAP_DIR/data"
  for rel in "${CRITICAL_FILES[@]}"; do
    cp -a "$ROOT_DIR/$rel" "$SNAP_DIR/$rel.clean"
  done
  # Garde aussi data/render_stop.py.clean pour rétro-compatibilité
  cp -a "$ROOT_DIR/data/render_stop.py" "$ROOT_DIR/data/render_stop.py.clean"
  [[ -f "$SUMS_FILE" ]] && chmod 644 "$SUMS_FILE" || true
  (cd "$ROOT_DIR" && sha256sum "${CRITICAL_FILES[@]}" > "$SUMS_FILE")
  chmod 444 "$SUMS_FILE"
  echo "[integrity] Scellement terminé : 11 snapshots .clean + SHA256SUMS.clean verrouillé (444)."
  exit 0
fi

if [[ "$MODE" == "--check" ]]; then
  validate_ast_and_contracts "$ROOT_DIR"
  if ! check_sha256; then
    echo "[integrity][FAIL] Empreinte SHA-256 non conforme à $SUMS_FILE (lancez --seal si modif volontaire)." >&2
    exit 1
  fi
  echo "[integrity] OK : AST, contrats et SHA-256 conformes (11 fichiers)."
  exit 0
fi

# Mode --verify-or-heal
NEED_HEAL=0
if ! validate_ast_and_contracts "$ROOT_DIR" || ! check_sha256; then
  NEED_HEAL=1
fi

if [[ "$NEED_HEAL" -eq 0 ]]; then
  exit 0
fi

echo "[integrity][WARN] Anomalie détectée sur les fichiers Python -> restauration atomique depuis clean_snapshots..." >&2
HEALED_LIST=()
for rel in "${CRITICAL_FILES[@]}"; do
  snap="$SNAP_DIR/$rel.clean"
  dest="$ROOT_DIR/$rel"
  if [[ -s "$snap" ]]; then
    if [[ ! -f "$dest" ]] || ! cmp -s "$snap" "$dest"; then
      tmp_dest="${dest}.heal.$$"
      cp -a "$snap" "$tmp_dest"
      mv -f "$tmp_dest" "$dest"
      HEALED_LIST+=("$rel")
    fi
  fi
done

validate_ast_and_contracts "$ROOT_DIR"
check_sha256

MSG_HEALED="${HEALED_LIST[*]:-fichiers vérifiés}"
echo "[integrity][HEALED] Restauration réussie : ${MSG_HEALED}"
gotify_notify "GladOS / Toustéo Auto-Heal" "Fichier(s) corrompu(s) restauré(s) automatiquement : ${MSG_HEALED}" 10 "$ROOT_DIR/.env"
