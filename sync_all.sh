#!/usr/bin/env bash
# Synchronisation unifiée et non bloquante Toustéo :
# Tisséo (GTFS + RT) | BAN 31 (rues) | liO TER (SNCF théo + gares + RT) | liO Cars (NeTEx)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${DATA_DIR:-$SCRIPT_DIR/data}"
STATE_DIR="${STATE_DIR:-$SCRIPT_DIR/.sync_state}"
LOG_FILE="${LOG_FILE:-$SCRIPT_DIR/sync_all.log}"
LOCK_FILE="${LOCK_FILE:-$STATE_DIR/sync_all.lock}"
APP_URL="${APP_URL:-http://127.0.0.1:2016}"
CONTAINER_NAME="${CONTAINER_NAME:-tousteo}"

mkdir -p "$DATA_DIR" "$STATE_DIR"

# Migration douce des anciens hashes si présents
[[ -f "$SCRIPT_DIR/.gtfs_state/last_sha256" && ! -f "$STATE_DIR/tisseo_gtfs.sha256" ]] && cp -a "$SCRIPT_DIR/.gtfs_state/last_sha256" "$STATE_DIR/tisseo_gtfs.sha256" || true
[[ -f "$SCRIPT_DIR/.ban_state/last_sha256"  && ! -f "$STATE_DIR/ban_31.sha256" ]]      && cp -a "$SCRIPT_DIR/.ban_state/last_sha256"  "$STATE_DIR/ban_31.sha256"      || true

# Chargement sécurisé de .env
ENV_FILE="$SCRIPT_DIR/.env"
if [[ -f "$ENV_FILE" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
        line="${line%$'\r'}"
        [[ -z "${line// }" || "$line" =~ ^[[:space:]]*# ]] && continue
        line="${line#export }"
        [[ "$line" != *=* ]] && continue
        key="${line%%=*}"
        val="${line#*=}"
        key="${key#"${key%%[![:space:]]*}"}"; key="${key%"${key##*[![:space:]]}"}"
        if [[ "$val" =~ ^\"(.*)\"$ ]]; then val="${BASH_REMATCH[1]}"
        elif [[ "$val" =~ ^\'(.*)\'$ ]]; then val="${BASH_REMATCH[1]}"; fi
        export "$key=$val"
    done < "$ENV_FILE"
fi

DO_GTFS=0
DO_BAN=0
DO_TER=0
DO_LIO_CARS=0
RT_ONLY=0
FORCE=0
DETACH_BG=0
ASYNC_API=1

usage() {
    cat <<USAGE
Usage: $(basename "$0") [options]
  --all          Synchronise tout : Tisséo GTFS, BAN 31, liO TER, liO Cars (défaut si aucune cible)
  --rt-only      Rafraîchit uniquement les flux Temps Réel (Tisséo RT + liO TER RT) en quelques ms
  --gtfs         Synchronise uniquement le GTFS statique Tisséo
  --ban          Synchronise uniquement les rues BAN 31
  --ter          Synchronise uniquement liO TER (théorique + gares + RT en PostgreSQL)
  --lio-cars     Synchronise uniquement les cars régionaux liO (NeTEx -> PostgreSQL)
  --lio          Synchronise tout le périmètre liO (--ter + --lio-cars)
  --force        Force la réingestion même si les empreintes/TTL sont à jour
  --wait         Attend la fin du traitement côté API Flask (au lieu de ?async=1)
  --bg           Détache immédiatement tout le script en arrière-plan (retour instantané)
USAGE
}

for arg in "$@"; do
    case "$arg" in
        --all)      DO_GTFS=1; DO_BAN=1; DO_TER=1; DO_LIO_CARS=1 ;;
        --rt-only)  RT_ONLY=1 ;;
        --gtfs)     DO_GTFS=1 ;;
        --ban)      DO_BAN=1 ;;
        --ter)      DO_TER=1 ;;
        --lio-cars) DO_LIO_CARS=1 ;;
        --lio)      DO_TER=1; DO_LIO_CARS=1 ;;
        --force)    FORCE=1 ;;
        --wait)     ASYNC_API=0 ;;
        --bg)       DETACH_BG=1 ;;
        -h|--help)  usage; exit 0 ;;
        *)          echo "Option inconnue: $arg" >&2; usage; exit 2 ;;
    esac
done

if [[ "$RT_ONLY" -eq 0 && "$DO_GTFS" -eq 0 && "$DO_BAN" -eq 0 && "$DO_TER" -eq 0 && "$DO_LIO_CARS" -eq 0 ]]; then
    DO_GTFS=1; DO_BAN=1; DO_TER=1; DO_LIO_CARS=1
fi

# Mode détaché immédiat (--bg)
if [[ "$DETACH_BG" -eq 1 && "${_TOUSTEO_BG_CHILD:-0}" != "1" ]]; then
    ARGS_CLEAN=()
    for a in "$@"; do [[ "$a" != "--bg" ]] && ARGS_CLEAN+=("$a"); done
    _TOUSTEO_BG_CHILD=1 nohup "$0" "${ARGS_CLEAN[@]}" >>"$LOG_FILE" 2>&1 </dev/null &
    printf '[%s] Synchro lancée en arrière-plan (PID=%s, log=%s)\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$!" "$LOG_FILE"
    exit 0
fi

# Verrou non bloquant : si une synchro est déjà en cours, on ne s'empile pas
exec 9>>"$LOCK_FILE"
if ! flock -n 9; then
    printf '[%s] Synchro déjà en cours (%s verrouillé) — sortie immédiate sans blocage.\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$LOCK_FILE" | tee -a "$LOG_FILE"
    exit 0
fi

TMP_WORK="$(mktemp -d /tmp/tousteo_sync.XXXXXX)"
trap 'rm -rf "$TMP_WORK"' EXIT

log() {
    printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" | tee -a "$LOG_FILE"
}

notify_gotify() {
    local title="$1" msg="$2" prio="${3:-3}"
    if [[ -n "${GOTIFY_URL:-}" && -n "${GOTIFY_TOKEN:-}" ]]; then
        python3 - "$GOTIFY_URL" "$GOTIFY_TOKEN" "$title" "$msg" "$prio" <<'PY' >/dev/null 2>&1 || true
import json, sys, urllib.parse, urllib.request
url, tok, title, msg, prio = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5])
req = urllib.request.Request(
    f"{url}/message?token={urllib.parse.quote(tok)}",
    data=json.dumps({"title": title, "message": msg, "priority": prio}).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="POST",
)
urllib.request.urlopen(req, timeout=8).read()
PY
    fi
}

api_post() {
    local path="$1" payload="${2:-{}}" timeout="${3:-30}"
    local qs=""
    [[ "$ASYNC_API" -eq 1 ]] && qs="?async=1"
    curl -fsS --max-time "$timeout" -X POST "${APP_URL%/}${path}${qs}" \
        -H "Content-Type: application/json" \
        -d "$payload"
}

copy_into_container_if_needed() {
    local fname="$1"
    # Si data/ n'est pas bind-mounté en direct, on pousse le fichier dans le conteneur sans le redémarrer
    if command -v docker >/dev/null 2>&1; then
        if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER_NAME"; then
            docker cp "$DATA_DIR/$fname" "$CONTAINER_NAME:/app/data/$fname" >/dev/null 2>&1 || true
        elif sudo -n docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER_NAME"; then
            sudo -n docker cp "$DATA_DIR/$fname" "$CONTAINER_NAME:/app/data/$fname" >/dev/null 2>&1 || true
        fi
    fi
}

# --- MODE RAPIDE : TEMPS RÉEL UNIQUEMENT ---
if [[ "$RT_ONLY" -eq 1 ]]; then
    log "Rafraîchissement Temps Réel (Tisséo RT + liO TER RT)..."
    api_post "/api/tisseo/sync_rt" "{}" 15 >/dev/null || log "Avertissement : /api/tisseo/sync_rt indisponible"
    api_post "/api/ter/sync" '{"force_static":false,"force_rt":true}' 25 >/dev/null || log "Avertissement : /api/ter/sync indisponible"
    log "Flux Temps Réel déclenchés avec succès."
    exit 0
fi

STATIC_CHANGED=0
UPDATED_COMPONENTS=()

# --- 1) TISSÉO GTFS STATIQUE ---
if [[ "$DO_GTFS" -eq 1 ]]; then
    log "[1/4] Vérification GTFS Tisséo..."
    TMP_ZIP="$TMP_WORK/tisseo_gtfs.zip"
    if python3 - "$TMP_ZIP" <<'PY'
import json, sys, urllib.request, zipfile
out_zip = sys.argv[1]
api_url = "https://data.toulouse-metropole.fr/api/explore/v2.1/catalog/datasets/tisseo-gtfs/records?limit=20"
headers = {"User-Agent": "tousteo-unified-sync/1.0"}
with urllib.request.urlopen(urllib.request.Request(api_url, headers=headers), timeout=25) as resp:
    payload = json.loads(resp.read().decode("utf-8"))
cands = []
for rec in payload.get("results", []):
    fi = rec.get("file") or {}
    if isinstance(fi, dict):
        fn, fmt, url = (fi.get("filename") or "").strip(), (fi.get("format") or "").strip().lower(), fi.get("url")
        if url and (fmt == "zip" or fn.lower().endswith(".zip")):
            cands.append((fn, url))
cands.sort(key=lambda it: (0 if "gtfs" in it[0].lower() else (1 if "netex" not in it[0].lower() else 2), it[0].lower()))
if not cands:
    raise SystemExit("Aucune URL ZIP GTFS Tisséo trouvée.")
with urllib.request.urlopen(urllib.request.Request(cands[0][1], headers=headers), timeout=90) as r, open(out_zip, "wb") as f:
    while chunk := r.read(65536):
        f.write(chunk)
if not zipfile.is_zipfile(out_zip):
    raise SystemExit("Archive GTFS Tisséo invalide.")
PY
    then
        NEW_SHA="$(sha256sum "$TMP_ZIP" | awk '{print $1}')"
        OLD_SHA="$(cat "$STATE_DIR/tisseo_gtfs.sha256" 2>/dev/null || true)"
        if [[ "$FORCE" -eq 1 || "$NEW_SHA" != "$OLD_SHA" ]]; then
            log "[1/4] Nouvelle archive GTFS Tisséo (${NEW_SHA:0:12}) -> extraction atomique..."
            python3 - "$TMP_ZIP" "$DATA_DIR" <<'PY'
import os, shutil, sys, tempfile, zipfile
zip_path, dest_dir = sys.argv[1], sys.argv[2]
wanted = ["trips.txt", "stop_times.txt", "routes.txt", "stops.txt", "calendar.txt", "calendar_dates.txt"]
required = {"trips.txt", "stop_times.txt", "routes.txt", "stops.txt"}
with tempfile.TemporaryDirectory(dir=dest_dir) as tmpdir:
    with zipfile.ZipFile(zip_path, "r") as zf:
        by_base = {}
        for info in zf.infolist():
            if not info.is_dir():
                b = os.path.basename(info.filename)
                if b in wanted and b not in by_base:
                    by_base[b] = info.filename
        for req in required:
            if req not in by_base:
                raise SystemExit(f"Fichier GTFS requis manquant : {req}")
        extracted = []
        for fn, member in by_base.items():
            t_out = os.path.join(tmpdir, fn)
            with zf.open(member) as sf, open(t_out, "wb") as df:
                shutil.copyfileobj(sf, df)
            if os.path.getsize(t_out) == 0 and fn in required:
                raise SystemExit(f"Fichier GTFS vide : {fn}")
            extracted.append(fn)
    for fn in extracted:
        os.replace(os.path.join(tmpdir, fn), os.path.join(dest_dir, fn))
PY
            for f in stops.txt routes.txt trips.txt stop_times.txt calendar.txt calendar_dates.txt; do
                [[ -f "$DATA_DIR/$f" ]] && copy_into_container_if_needed "$f"
            done
            printf '%s\n' "$NEW_SHA" > "$STATE_DIR/tisseo_gtfs.sha256"
            STATIC_CHANGED=1
            UPDATED_COMPONENTS+=("GTFS Tisséo (${NEW_SHA:0:8})")
        else
            log "[1/4] GTFS Tisséo inchangé (${NEW_SHA:0:12})."
        fi
    else
        log "[1/4] Avertissement : échec téléchargement GTFS Tisséo (données existantes conservées)."
    fi
fi

# --- 2) RUES BAN 31 ---
if [[ "$DO_BAN" -eq 1 ]]; then
    log "[2/4] Vérification BAN 31..."
    TMP_GZ="$TMP_WORK/adresses-31.csv.gz"
    BAN_URL="https://adresse.data.gouv.fr/data/ban/adresses/latest/csv/adresses-31.csv.gz"
    if python3 - "$BAN_URL" "$TMP_GZ" <<'PY'
import sys, urllib.request
url, out_gz = sys.argv[1], sys.argv[2]
req = urllib.request.Request(url, headers={"User-Agent": "tousteo-unified-sync/1.0"})
with urllib.request.urlopen(req, timeout=120) as resp, open(out_gz, "wb") as f:
    while chunk := resp.read(65536):
        f.write(chunk)
PY
    then
        NEW_BAN_SHA="$(sha256sum "$TMP_GZ" | awk '{print $1}')"
        OLD_BAN_SHA="$(cat "$STATE_DIR/ban_31.sha256" 2>/dev/null || true)"
        if [[ "$FORCE" -eq 1 || "$NEW_BAN_SHA" != "$OLD_BAN_SHA" ]]; then
            log "[2/4] Nouvelle archive BAN 31 (${NEW_BAN_SHA:0:12}) -> agrégation des rues..."
            python3 - "$TMP_GZ" "$DATA_DIR/streets_31.csv" <<'PY'
import csv, gzip, os, sys, tempfile
gz_path, out_csv = sys.argv[1], sys.argv[2]
streets = {}
with gzip.open(gz_path, mode="rt", encoding="utf-8", errors="replace", newline="") as f:
    sample = f.read(4096); f.seek(0)
    delim = ";" if sample.count(";") >= sample.count(",") else ","
    for row in csv.DictReader(f, delimiter=delim):
        voie = " ".join((row.get("nom_voie") or "").split()).strip()
        if not voie or voie.upper() in ("VOIE INCONNUE", "SANS NOM DE VOIE"):
            continue
        commune = " ".join((row.get("nom_commune") or "").split()).strip()
        postcode = (row.get("code_postal") or "").strip()
        try:
            lat, lon = float(row.get("lat") or ""), float(row.get("lon") or "")
        except ValueError:
            continue
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            continue
        acc = streets.get((voie, postcode, commune))
        if acc is None: streets[(voie, postcode, commune)] = [lat, lon, 1]
        else: acc[0] += lat; acc[1] += lon; acc[2] += 1
if not streets:
    raise SystemExit("Aucune rue extraite de BAN 31.")
out_dir = os.path.dirname(os.path.abspath(out_csv))
fd, tmp_out = tempfile.mkstemp(prefix=".streets_31_", suffix=".csv", dir=out_dir)
os.close(fd)
with open(tmp_out, mode="w", encoding="utf-8", newline="") as out_f:
    w = csv.writer(out_f)
    w.writerow(["street_name", "postcode", "commune", "lat", "lon", "points_count"])
    for (v, pc, cm), (slat, slon, cnt) in sorted(streets.items(), key=lambda kv: (kv[0][2].lower(), kv[0][0].lower(), kv[0][1])):
        w.writerow([v, pc, cm, f"{slat / cnt:.6f}", f"{slon / cnt:.6f}", cnt])
os.replace(tmp_out, out_csv)
PY
            copy_into_container_if_needed "streets_31.csv"
            printf '%s\n' "$NEW_BAN_SHA" > "$STATE_DIR/ban_31.sha256"
            STATIC_CHANGED=1
            UPDATED_COMPONENTS+=("BAN 31 (${NEW_BAN_SHA:0:8})")
        else
            log "[2/4] BAN 31 inchangée (${NEW_BAN_SHA:0:12})."
        fi
    else
        log "[2/4] Avertissement : échec téléchargement BAN 31."
    fi
fi

# Rafraîchissement à chaud en base & RAM (0 redémarrage conteneur) si Tisséo ou BAN a bougé
if [[ "$STATIC_CHANGED" -eq 1 ]]; then
    log "Déclenchement du rechargement statique à chaud (/api/admin/refresh_static)..."
    if api_post "/api/admin/refresh_static" "{}" 180 >/dev/null; then
        log "Rechargement statique Tisséo/BAN accepté par l'application."
    else
        log "Avertissement : /api/admin/refresh_static n'a pas répondu."
    fi
fi

# --- 3) LIO TER (SNCF THÉORIQUE + GARES + RT PASTEL+ EN POSTGRESQL) ---
if [[ "$DO_TER" -eq 1 ]]; then
    log "[3/4] Synchronisation liO TER (100% RAM -> PostgreSQL)..."
    TER_PAYLOAD="{\"force_static\":$([[ "$FORCE" -eq 1 ]] && echo true || echo false),\"force_rt\":true}"
    if RESP_TER="$(api_post "/api/ter/sync" "$TER_PAYLOAD" 180 2>/dev/null)"; then
        log "[3/4] liO TER synchronisé : $RESP_TER"
        [[ "$FORCE" -eq 1 ]] && UPDATED_COMPONENTS+=("liO TER")
    else
        log "[3/4] Avertissement : échec appel /api/ter/sync."
    fi
fi

# --- 4) LIO CARS RÉGIONAUX (NETEX -> POSTGRESQL) ---
if [[ "$DO_LIO_CARS" -eq 1 ]]; then
    log "[4/4] Synchronisation liO Cars (NeTEx -> PostgreSQL)..."
    LIO_PAYLOAD="{\"force\":$([[ "$FORCE" -eq 1 ]] && echo true || echo false)}"
    if RESP_LIO="$(api_post "/api/lio/sync" "$LIO_PAYLOAD" 240 2>/dev/null)"; then
        log "[4/4] liO Cars synchronisé : $RESP_LIO"
        UPDATED_COMPONENTS+=("liO Cars")
    else
        log "[4/4] Avertissement : échec appel /api/lio/sync."
    fi
fi

if [[ "${#UPDATED_COMPONENTS[@]}" -gt 0 ]]; then
    SUMMARY="$(IFS=', '; echo "${UPDATED_COMPONENTS[*]}")"
    notify_gotify "Toustéo — Synchro effectuée" "Mis à jour sans coupure : $SUMMARY" 3
fi

log "Synchronisation unifiée terminée avec succès."
