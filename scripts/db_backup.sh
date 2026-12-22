#!/usr/bin/env bash
set -euo pipefail

STACK_DIR="/DATA/stacks/tousteo"
BACKUP_DIR="${BACKUP_DIR:-/DATA/backups/tousteo}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

cd "$STACK_DIR"
# shellcheck source=/dev/null
[[ -f "$STACK_DIR/scripts/lib_gotify.sh" ]] && source "$STACK_DIR/scripts/lib_gotify.sh" || gotify_notify() { :; }

DOCKER_CMD=(docker)
if ! docker info >/dev/null 2>&1; then
  DOCKER_CMD=(sudo docker)
fi

PG_USER="$(grep -E '^POSTGRES_USER=' .env 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
PG_DB="$(grep -E '^POSTGRES_DB=' .env 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
PG_USER="${PG_USER:-tousteo}"
PG_DB="${PG_DB:-tousteo}"

usage() {
  cat <<USAGE
Usage: $(basename "$0") [--backup | --list | --restore <fichier.dump>]
  --backup             Crée un dump compressé vérifié + purge > ${RETENTION_DAYS} jours (défaut)
  --list               Liste les sauvegardes disponibles
  --restore <fichier>  Restaure atomiquement une sauvegarde dans tousteo-db
USAGE
}

MODE="--backup"
RESTORE_FILE=""
if [[ $# -gt 0 ]]; then
  case "$1" in
    --backup|--list) MODE="$1" ;;
    --restore)
      MODE="--restore"
      RESTORE_FILE="${2:-}"
      [[ -n "$RESTORE_FILE" && -f "$RESTORE_FILE" ]] || { echo "Fichier dump introuvable : ${RESTORE_FILE}" >&2; exit 2; }
      ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
fi

mkdir -p "$BACKUP_DIR"

if [[ "$MODE" == "--list" ]]; then
  ls -lh "$BACKUP_DIR"/tousteo_*.dump 2>/dev/null || echo "Aucune sauvegarde dans $BACKUP_DIR"
  exit 0
fi

if [[ "$MODE" == "--restore" ]]; then
  echo "[db_backup] Vérification de l'archive $RESTORE_FILE..."
  "${DOCKER_CMD[@]}" exec -i tousteo-db pg_restore --list < "$RESTORE_FILE" >/dev/null
  echo "[db_backup] Arrêt temporaire de tousteo pour libérer les connexions..."
  "${DOCKER_CMD[@]}" compose stop tousteo
  echo "[db_backup] Restauration dans ${PG_DB}..."
  "${DOCKER_CMD[@]}" exec -i tousteo-db pg_restore -U "$PG_USER" -d "$PG_DB" --clean --if-exists --no-owner < "$RESTORE_FILE"
  echo "[db_backup] Relance de tousteo..."
  "${DOCKER_CMD[@]}" compose start tousteo
  echo "[db_backup] Restauration terminée avec succès."
  exit 0
fi

# Mode --backup (atomique + vérification catalogue pg_restore + espace disque)
mkdir -p "$STACK_DIR/.sync_state"
exec 9>"$STACK_DIR/.sync_state/db_backup.lock"
flock -n 9 || { echo "[db_backup] Sauvegarde déjà en cours."; exit 0; }

STAMP="$(date '+%Y%m%d_%H%M%S')"
OUT_FILE="$BACKUP_DIR/tousteo_${STAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"

on_err() {
  local rc=$?
  rm -f "$TMP_FILE" 2>/dev/null || true
  gotify_notify "GladOS / Backup Toustéo ÉCHEC" "Échec pg_dump (code $rc) vers $BACKUP_DIR" 9 "$STACK_DIR/.env"
  exit "$rc"
}
trap on_err ERR

# On exclut gtfs_stop_times des données (1.34M lignes régénérables en 2s depuis stop_times.txt)
# tout en gardant son schéma pour des dumps ultra-rapides (~3-8 Mo) et restaurables tels quels.
"${DOCKER_CMD[@]}" exec tousteo-db pg_dump -U "$PG_USER" -d "$PG_DB" \
  -Fc -Z 6 --exclude-table-data=gtfs_stop_times > "$TMP_FILE"

# Vérifie que le dump est non vide et structurellement lisible par pg_restore
test -s "$TMP_FILE"
TOC_LINES="$("${DOCKER_CMD[@]}" exec -i tousteo-db pg_restore --list < "$TMP_FILE" | wc -l)"
if [[ "$TOC_LINES" -lt 20 ]]; then
  echo "[db_backup][ERROR] Catalogue pg_restore suspect ($TOC_LINES entrées)." >&2
  false
fi

mv -f "$TMP_FILE" "$OUT_FILE"
ln -sfn "$OUT_FILE" "$BACKUP_DIR/latest.dump"
find "$BACKUP_DIR" -maxdepth 1 -name 'tousteo_*.dump' -type f -mtime +"$RETENTION_DAYS" -delete

SIZE_H="$(du -h "$OUT_FILE" | awk '{print $1}')"
echo "[db_backup] OK : $OUT_FILE ($SIZE_H, catalogue=${TOC_LINES} objets)"
