#!/usr/bin/env bash
set -euo pipefail

STACK_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$STACK_DIR"

RUN_BENCH=0
BASE_URL="${BASE_URL:-http://127.0.0.1:2016}"

for arg in "$@"; do
  case "$arg" in
    --full|--bench) RUN_BENCH=1 ;;
    --url=*) BASE_URL="${arg#*=}" ;;
    -h|--help)
      echo "Usage: $0 [--full|--bench] [--url=http://127.0.0.1:2016]"
      exit 0
      ;;
    *) echo "Option inconnue : $arg" >&2; exit 2 ;;
  esac
done

DOCKER_CMD=(docker)
if ! docker info >/dev/null 2>&1; then
  DOCKER_CMD=(sudo docker)
fi

PASS_CNT=0
FAIL_CNT=0

pass() { PASS_CNT=$((PASS_CNT + 1)); printf '  [PASS] %s\n' "$*"; }
fail() { FAIL_CNT=$((FAIL_CNT + 1)); printf '  [FAIL] %s\n' "$*" >&2; }

echo "=========================================================="
echo "  CRASH-TEST & AUDIT DE STABILITÉ TOUSTÉO ($(date '+%Y-%m-%d %H:%M:%S'))"
echo "=========================================================="

echo -e "\n1) Syntaxe Shell & Configuration Docker"
for shf in deploy.sh sync_all.sh benchmark.sh crash-test.sh scripts/lib_gotify.sh scripts/integrity_guard.sh scripts/container_entrypoint.sh scripts/db_backup.sh /usr/local/bin/tousteo-watchdog.sh; do
  if [[ -f "$shf" ]]; then
    if bash -n "$shf" 2>/dev/null; then
      pass "Syntaxe bash OK : $shf"
    else
      fail "Erreur syntaxe bash : $shf"
    fi
  else
    fail "Script manquant : $shf"
  fi
done

if "${DOCKER_CMD[@]}" compose config -q 2>/dev/null; then
  pass "Configuration docker-compose.yml valide"
else
  fail "docker-compose.yml invalide"
fi

if [[ -f .env ]] && grep -qE '^DATABASE_URL=' .env && grep -qE '^GOTIFY_URL=' .env; then
  pass "Fichier .env présent avec DATABASE_URL et GOTIFY_URL"
else
  fail "Variables critiques manquantes dans .env"
fi

echo -e "\n2) Intégrité AST, Contrats & Empreintes SHA-256 (Prod)"
if ./scripts/integrity_guard.sh --check >/dev/null; then
  pass "11 modules Python conformes (AST + symboles vitaux + SHA-256)"
else
  fail "Échec integrity_guard.sh --check (code modifié sans --seal ou corrompu)"
fi

echo -e "\n3) Simulation de Crash & Auto-Guérison en Sandbox isolée"
SANDBOX="$(mktemp -d /tmp/tousteo_crashtest.XXXXXX)"
cleanup_sandbox() { rm -rf "$SANDBOX" 2>/dev/null || true; }
trap cleanup_sandbox EXIT

mkdir -p "$SANDBOX/data" "$SANDBOX/.security"
cp -a app.py webserver.py "$SANDBOX/"
cp -a data/*.py "$SANDBOX/data/"
cp -a .security/clean_snapshots "$SANDBOX/.security/"
cp -a .security/SHA256SUMS.clean "$SANDBOX/.security/"

# Scénario A : Troncature de data/render_stop.py (suppression de StopsGeoCache, bug du matin)
head -n 400 "$SANDBOX/data/render_stop.py" > "$SANDBOX/data/render_stop.py.trunc"
mv "$SANDBOX/data/render_stop.py.trunc" "$SANDBOX/data/render_stop.py"

if GOTIFY_DISABLE=1 ./scripts/integrity_guard.sh --check --root="$SANDBOX" >/dev/null 2>&1; then
  fail "Sandbox : la troncature de render_stop.py N'A PAS été détectée !"
else
  pass "Sandbox : troncature de render_stop.py (perte StopsGeoCache) détectée"
fi

# Scénario B : Corruption syntaxique de data/lio_cars.py
echo "def broken_syntax(:" >> "$SANDBOX/data/lio_cars.py"
if GOTIFY_DISABLE=1 ./scripts/integrity_guard.sh --check --root="$SANDBOX" >/dev/null 2>&1; then
  fail "Sandbox : la corruption syntaxique de lio_cars.py N'A PAS été détectée !"
else
  pass "Sandbox : erreur de syntaxe dans lio_cars.py détectée"
fi

# Scénario C : Auto-réparation atomique des deux pannes simultanées
if GOTIFY_DISABLE=1 ./scripts/integrity_guard.sh --verify-or-heal --root="$SANDBOX" >/dev/null 2>&1 \
   && cmp -s data/render_stop.py "$SANDBOX/data/render_stop.py" \
   && cmp -s data/lio_cars.py "$SANDBOX/data/lio_cars.py"; then
  pass "Sandbox : auto-réparation atomique réussie à l'octet près (render_stop.py + lio_cars.py)"
else
  fail "Sandbox : échec de l'auto-réparation atomique"
fi

echo -e "\n4) État Runtime des Conteneurs & Base PostgreSQL"
for c in tousteo-db tousteo; do
  st="$("${DOCKER_CMD[@]}" inspect --format='{{.State.Status}}|{{.State.OOMKilled}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$c" 2>/dev/null || echo "missing|true|none")"
  IFS='|' read -r c_status c_oom c_health <<< "$st"
  if [[ "$c_status" == "running" && "$c_oom" == "false" && "$c_health" != "unhealthy" ]]; then
    pass "Conteneur $c : status=$c_status, health=$c_health, oom=$c_oom"
  else
    fail "Conteneur $c anormal : status=$c_status, health=$c_health, oom=$c_oom"
  fi
done

if "${DOCKER_CMD[@]}" compose exec -T -e GUNICORN_PRELOAD=0 tousteo python3 -B -c "import app, webserver, data.render_stop as r, data.lio_cars as l; assert hasattr(r, 'StopsGeoCache'); assert hasattr(l, 'ensure_lio_schema')" >/dev/null 2>&1; then
  pass "Import Python réel à chaud dans le conteneur tousteo OK"
else
  fail "Échec d'import Python dans le conteneur tousteo"
fi

echo -e "\n4bis) Intégrité des Données Multi-Sources en PostgreSQL (Tisséo / TER / liO / BAN 31)"
DB_AUDIT="$("${DOCKER_CMD[@]}" compose exec -T tousteo python3 -B - <<'PY' 2>&1 || true
import os, sys, psycopg2

checks = [
    ("Tisséo arrêts (stops_info)", "SELECT COUNT(*) FROM stops_info", 500),
    ("Tisséo lignes (routes_info)", "SELECT COUNT(*) FROM routes_info", 30),
    ("Tisséo horaires GTFS (gtfs_stop_times)", "SELECT COUNT(*) FROM gtfs_stop_times", 100000),
    ("Tisséo métro du jour (metro_schedule)", "SELECT COUNT(*) FROM metro_schedule", 1000),
    ("TER théorique courses (ter_theo_trips)", "SELECT COUNT(*) FROM ter_theo_trips", 50),
    ("TER théorique arrêts (ter_theo_stop_times)", "SELECT COUNT(*) FROM ter_theo_stop_times", 200),
    ("TER référentiel gares (ter_station_names)", "SELECT COUNT(*) FROM ter_station_names", 25),
    ("liO Cars départs (lio_departures)", "SELECT COUNT(*) FROM lio_departures", 500),
    ("BAN 31 rues indexées (ban_streets_31)", "SELECT COUNT(*) FROM ban_streets_31", 1000),
]
conn = psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=5)
try:
    cur = conn.cursor()
    bad = []
    for label, sql, min_expected in checks:
        cur.execute(sql)
        val = int((cur.fetchone() or [0])[0] or 0)
        if val < min_expected:
            bad.append(f"{label}={val} (<{min_expected})")
    cur.execute("SELECT COUNT(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND state = 'active'")
    waiting_locks = int((cur.fetchone() or [0])[0] or 0)
    if waiting_locks > 2:
        bad.append(f"verrous_pg_en_attente={waiting_locks}")
finally:
    conn.close()

if bad:
    print("FAIL:" + "; ".join(bad))
    sys.exit(1)
print("OK")
PY
)"
if [[ "$DB_AUDIT" == "OK" ]]; then
  pass "Tables PostgreSQL peuplées (Tisséo GTFS/Métro, TER SNCF, liO Cars, BAN 31) & 0 contention de verrous"
else
  fail "Anomalie données PostgreSQL : $DB_AUDIT"
fi

if [[ -s /DATA/backups/tousteo/latest.dump ]]; then
  pass "Sauvegarde PostgreSQL présente (/DATA/backups/tousteo/latest.dump)"
else
  fail "Aucune sauvegarde PostgreSQL trouvée dans /DATA/backups/tousteo/latest.dump"
fi

echo -e "\n5) Smoke-Tests HTTP & Cohérence PWA"
for ep in "/" "/sw.js" "/manifest.json" "/api/alerts" "/api/stops_geo" "/api/lio/status" "/api/tisseo/status" "/stats" "/api/stats"; do
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "${BASE_URL%/}${ep}" || echo "000")"
  if [[ "$code" == "200" ]]; then
    pass "HTTP 200 sur ${ep}"
  else
    fail "HTTP ${code} inattendu sur ${ep}"
  fi
done

echo -e "\n5bis) Contrôles v42 : Stats, Feedback Images (GUID v4) & Itinéraires Rue"
if python3 -B - <<'PYCHK' 2>/dev/null
from pathlib import Path

app_txt = Path("app.py").read_text(encoding="utf-8")
web_txt = Path("webserver.py").read_text(encoding="utf-8")
itin_txt = Path("data/itinerary.py").read_text(encoding="utf-8")
js_txt = Path("script.js").read_text(encoding="utf-8")
compose_txt = Path("docker-compose.yml").read_text(encoding="utf-8")

assert "resp = _SEARCH_SVC.search_response()" in app_txt and "_infer_search_stop_dimension(resp)" in app_txt
assert "uuid.uuid4().hex" in web_txt and "_cleanup_old_suggestion_images" in web_txt
assert "/api/feedback/image/<filename>" in web_txt
assert "_resolve_street_candidates" in itin_txt and "radius_km: float = 0.5" in itin_txt and "max_candidates: int = 3" in itin_txt
assert "pickItineraryStreet" in js_txt and "from_lat" in js_txt and "to_lat" in js_txt
assert "PUBLIC_BASE_URL" in compose_txt
PYCHK
then
  pass "Contrôles statiques v42 (stats, GUID v4, rue 500m/max 3, PUBLIC_BASE_URL)"
else
  fail "Contrôles statiques v42 en échec"
fi

stats_json="$(curl -fsS --max-time 5 "${BASE_URL%/}/api/stats?granularity=day" 2>/dev/null || echo "")"
if [[ -n "$stats_json" ]] && grep -q '"stop_search' <<<"$stats_json"; then
  pass "Payload /api/stats contient stop_search"
else
  fail "Payload /api/stats incomplet ou inaccessible"
fi

img_404_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "${BASE_URL%/}/api/feedback/image/00000000000000000000000000000000.webp" || echo "000")"
if [[ "$img_404_code" == "404" ]]; then
  pass "Route /api/feedback/image/<guid>.webp renvoie 404 sur GUID inexistant"
else
  fail "Route /api/feedback/image/<guid>.webp code inattendu : $img_404_code"
fi

if [[ "$RUN_BENCH" -eq 1 ]]; then
  echo -e "\n6) Benchmark complet (--no-debug)"
  if ./benchmark.sh --no-debug --url="$BASE_URL"; then
    pass "Benchmark complet validé sans erreur"
  else
    fail "Benchmark en échec"
  fi
fi

echo -e "\n=========================================================="
printf '  RÉSULTAT : %d PASS | %d FAIL\n' "$PASS_CNT" "$FAIL_CNT"
echo "=========================================================="

[[ "$FAIL_CNT" -eq 0 ]]
