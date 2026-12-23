import csv
import fcntl
import json
import logging
import math
import os
import pathlib
import re
import sqlite3
import threading
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime
from urllib.parse import quote as _url_quote

import requests
from flask import Flask, jsonify, render_template, request, send_file, send_from_directory
from data import tisseo as _tisseo

remove_accents = _tisseo.remove_accents

# --- CONFIGURATION VIA VARIABLES D'ENVIRONNEMENT ---
DATA_DIR = os.environ.get("DATA_DIR", "/app/data")
TMP_DIR = os.environ.get("TMP_DIR", "/app/tmp")

GTFS_RT_URL = os.environ.get("GTFS_RT_URL", "https://api.tisseo.fr/opendata/gtfsrt/GtfsRt.json")
CACHE_DURATION = int(os.environ.get("CACHE_DURATION", 300))
HTTP_TIMEOUT = int(os.environ.get("HTTP_TIMEOUT", 15))

LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO").upper()
FLASK_DEBUG = os.environ.get("FLASK_DEBUG", "False").lower() in ("true", "1", "t")

NEARBY_STOPS_LIMIT = int(os.environ.get("NEARBY_STOPS_LIMIT", 5))
SEARCH_LIMIT = int(os.environ.get("SEARCH_LIMIT", 20))
SCHEDULES_LIMIT = int(os.environ.get("SCHEDULES_LIMIT", 25))
# ---------------------------------------------------

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)

CACHE_FILE = os.path.join(TMP_DIR, "gtfs_cache.json")
DB_FILE = os.path.join(TMP_DIR, "tousteo.db")
DATABASE_URL = (os.environ.get("DATABASE_URL") or "").strip()
USE_POSTGRES = DATABASE_URL.startswith(("postgres://", "postgresql://"))

if USE_POSTGRES:
    import psycopg2
    from psycopg2.extras import RealDictCursor, execute_batch
    from psycopg2.pool import ThreadedConnectionPool

_PG_POOL = None
_PG_POOL_PID = None
_PG_POOL_LOCK = threading.Lock()

def _get_pg_pool(timeout=10.0):
    global _PG_POOL, _PG_POOL_PID
    pid = os.getpid()
    if _PG_POOL is not None and _PG_POOL_PID == pid:
        return _PG_POOL
    with _PG_POOL_LOCK:
        if _PG_POOL is not None and _PG_POOL_PID == pid:
            return _PG_POOL
        _PG_POOL = ThreadedConnectionPool(
            minconn=1,
            maxconn=int(os.environ.get("PG_POOL_MAX", 12)),
            dsn=DATABASE_URL,
            connect_timeout=max(5, int(timeout)),
        )
        _PG_POOL_PID = pid
        return _PG_POOL

class _DBCursor:
    def __init__(self, cur):
        self._cur = cur
    def execute(self, sql, args=()):
        if USE_POSTGRES:
            # Échapper les % littéraux avant de remplacer ? par %s pour psycopg2
            sql_pg = sql.replace("%", "%%").replace("?", "%s")
            sql_pg = sql_pg.replace("INSERT OR REPLACE INTO ", "INSERT INTO ")
            sql_pg = sql_pg.replace("INSERT OR IGNORE INTO ", "INSERT INTO ")
            sql_pg = sql_pg.replace("GLOB ", "ILIKE ")
            self._cur.execute(sql_pg, args)
        else:
            self._cur.execute(sql, args)
        return self
    def executemany(self, sql, seq_of_params):
        rows = list(seq_of_params)
        if not rows:
            return self
        if USE_POSTGRES:
            sql_pg = sql.replace("?", "%s")
            sql_pg = sql_pg.replace("INSERT OR REPLACE INTO ", "INSERT INTO ")
            sql_pg = sql_pg.replace("INSERT OR IGNORE INTO ", "INSERT INTO ")
            execute_batch(self._cur, sql_pg, rows, page_size=2000)
        else:
            self._cur.executemany(sql, rows)
        return self
    def fetchone(self):
        return self._cur.fetchone()
    def fetchall(self):
        return self._cur.fetchall()
    def __iter__(self):
        return iter(self._cur)

class _DBConn:
    def __init__(self, raw_conn, pool=None):
        self._conn = raw_conn
        self._pool = pool
        self._released = False
    def cursor(self):
        if USE_POSTGRES:
            return _DBCursor(self._conn.cursor(cursor_factory=RealDictCursor))
        self._conn.row_factory = sqlite3.Row
        return _DBCursor(self._conn.cursor())
    def execute(self, sql, args=()):
        return self.cursor().execute(sql, args)
    def commit(self):
        self._conn.commit()
    def rollback(self):
        self._conn.rollback()
    def close(self):
        if self._released:
            return
        self._released = True
        if self._pool is not None:
            try:
                is_closed = bool(getattr(self._conn, "closed", 0))
                if not is_closed:
                    try:
                        self._conn.rollback()
                    except Exception:
                        is_closed = True
                self._pool.putconn(self._conn, close=is_closed)
            except Exception:
                try:
                    self._conn.close()
                except Exception:
                    pass
        else:
            self._conn.close()
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            if exc_type:
                self._conn.rollback()
            else:
                self._conn.commit()
        finally:
            self.close()
        return False


def _row_first(row, default=0):
    if row is None:
        return default
    if isinstance(row, dict):
        return next(iter(row.values()), default)
    try:
        return row[0]
    except Exception:
        return default

def _open_db_conn(timeout=10.0):
    if USE_POSTGRES:
        pool = _get_pg_pool(timeout=timeout)
        conn = pool.getconn()
        conn.autocommit = False
        return _DBConn(conn, pool=pool)
    conn = sqlite3.connect(DB_FILE, timeout=timeout)
    conn.row_factory = sqlite3.Row
    return _DBConn(conn)

STOPS_FILE = os.path.join(DATA_DIR, "stops.txt")
ROUTES_FILE = os.path.join(DATA_DIR, "routes.txt")
TRIPS_FILE = os.path.join(DATA_DIR, "trips.txt")
STOP_TIMES_FILE = os.path.join(DATA_DIR, "stop_times.txt")
COMMUNES_GEOJSON_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "communes_31.geojson")

# Configuration No-Log : aucun journal d'accès HTTP, aucune IP ni donnée utilisateur
class _NoClientDataFilter(logging.Filter):
    _BLOCKED_TOKENS = ('"GET ', '"POST ', '"HEAD ', 'lat=', 'lon=', 'stop_schedules', 'search_stops')
    def filter(self, record):
        msg = record.getMessage()
        return not any(tok in msg for tok in self._BLOCKED_TOKENS)

numeric_log_level = getattr(logging, LOG_LEVEL, logging.ERROR)
logging.basicConfig(level=numeric_log_level, format='%(asctime)s - %(message)s')
for _handler in logging.root.handlers:
    _handler.addFilter(_NoClientDataFilter())

_werkzeug_logger = logging.getLogger('werkzeug')
_werkzeug_logger.disabled = True
_werkzeug_logger.propagate = False

logger = logging.getLogger(__name__)
logger.addFilter(_NoClientDataFilter())

app = Flask(__name__)

def _safe_track(metric_key, dimension=""):
    try:
        from data.stats import track_metric
        track_metric(metric_key, dimension=dimension, delta=1)
    except Exception:
        pass

app.config['TEMPLATES_AUTO_RELOAD'] = True

_rt_update_lock = threading.Lock()
_static_loaded = False

def init_db():
    with _open_db_conn(timeout=15.0) as _t_conn:
        _tisseo.ensure_tisseo_schema(_t_conn, use_postgres=USE_POSTGRES)
    ddl_statements = [
        """CREATE TABLE IF NOT EXISTS ter_pastel_departures (
            uic TEXT NOT NULL,
            stop_id TEXT NOT NULL,
            stop_name TEXT,
            trip_id TEXT NOT NULL,
            route_id TEXT,
            route_name TEXT DEFAULT 'TER',
            fare_zone TEXT DEFAULT 'pastel_plus',
            requires_subscription TEXT DEFAULT 'Pastel +',
            arrival_time BIGINT NOT NULL,
            delay_sec INTEGER NOT NULL DEFAULT 0,
            real_time BIGINT NOT NULL,
            schedule_relationship TEXT,
            stop_sequence INTEGER NOT NULL DEFAULT 0,
            destination_uic TEXT,
            destination_name TEXT,
            updated_at BIGINT NOT NULL,
            PRIMARY KEY (trip_id, uic, stop_sequence)
        )""",
        "CREATE INDEX IF NOT EXISTS idx_ter_dep_uic_rt ON ter_pastel_departures(uic, real_time)",
        "CREATE INDEX IF NOT EXISTS idx_ter_dep_trip ON ter_pastel_departures(trip_id)",
        """CREATE TABLE IF NOT EXISTS ter_station_names (
            uic TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            updated_at BIGINT NOT NULL
        )""",
        """CREATE TABLE IF NOT EXISTS ban_streets_31 (
            id SERIAL PRIMARY KEY,
            street_name TEXT NOT NULL,
            postcode TEXT,
            commune TEXT,
            lat DOUBLE PRECISION NOT NULL,
            lon DOUBLE PRECISION NOT NULL,
            points_count INTEGER DEFAULT 1
        )""" if USE_POSTGRES else """CREATE TABLE IF NOT EXISTS ban_streets_31 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            street_name TEXT NOT NULL,
            postcode TEXT,
            commune TEXT,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            points_count INTEGER DEFAULT 1
        )""",
        "CREATE INDEX IF NOT EXISTS idx_ban_streets_31_name ON ban_streets_31(street_name)",
        "CREATE INDEX IF NOT EXISTS idx_ban_streets_31_commune ON ban_streets_31(commune)",
    ]
    with _open_db_conn(timeout=15.0) as conn:
        c = conn.cursor()
        for stmt in ddl_statements:
            try:
                c.execute(stmt)
            except Exception as ddl_err:
                err_txt = str(ddl_err)
                if "pg_type_typname_nsp_index" not in err_txt and "already exists" not in err_txt:
                    logger.warning(f"[init_db] DDL ignoré ({stmt[:40]}...): {ddl_err}")
                if USE_POSTGRES:
                    conn.rollback()
                    c = conn.cursor()
        if not USE_POSTGRES:
            try:
                c.execute("PRAGMA journal_mode=WAL;")
                c.execute("PRAGMA synchronous=NORMAL;")
                c.execute("PRAGMA temp_store=MEMORY;")
                c.execute("PRAGMA busy_timeout=5000;")
            except Exception:
                pass
        conn.commit()

_clean_spaces = _tisseo.clean_spaces
_clean_headsign = _tisseo.clean_headsign
_stop_merge_key = _tisseo.stop_merge_key
_haversine_km = _tisseo.haversine_km
_pick_better_name = _tisseo.pick_better_name
_pick_canonical_id = _tisseo.pick_canonical_id
_hms_to_sec_of_day = _tisseo.hms_to_sec_of_day
_point_in_ring = _tisseo.point_in_ring
_build_commune_resolver = _tisseo.build_commune_resolver

def merge_similar_stops(conn, max_distance_km=0.5):
    return _tisseo.merge_similar_stops(conn, use_postgres=USE_POSTGRES, max_distance_km=max_distance_km)

def sync_gtfs_files_to_db(conn):
    return _tisseo.sync_gtfs_files_to_db(conn, use_postgres=USE_POSTGRES)

def load_stop_routes(conn):
    return _tisseo.load_stop_routes(conn, use_postgres=USE_POSTGRES)

STREETS_31_FILE = os.path.join(DATA_DIR, "streets_31.csv")

TER_RT_URL = os.environ.get(
    "TER_GTFS_RT_URL",
    "https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates",
)
TER_CACHE_DURATION = int(os.environ.get("TER_CACHE_DURATION", os.environ.get("CACHE_DURATION", 300)))
TER_NAMES_TTL_SEC = int(os.environ.get("TER_NAMES_TTL_SEC", 7 * 86400))

def _rewrite_pg_no_accent(sql: str) -> str:
    if "NO_ACCENT(" not in sql:
        return sql
    out = []
    pos = 0
    for m in re.finditer(r"NO_ACCENT\(", sql):
        if m.start() < pos:
            continue
        out.append(sql[pos:m.start()])
        idx = m.end()
        depth = 1
        cur = idx
        while cur < len(sql) and depth > 0:
            ch = sql[cur]
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    break
            cur += 1
        inner = sql[idx:cur]
        out.append(f"REGEXP_REPLACE(LOWER(TRANSLATE({inner}, 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ-–—', 'aaaeeeeiioouucAAAEEEEIIOOUUC   ')), '\\s+', ' ', 'g')")
        pos = cur + 1 if depth == 0 else cur
    out.append(sql[pos:])
    return "".join(out)

def query_db(query, args=(), one=False):
    with _open_db_conn(timeout=10.0) as conn:
        if not USE_POSTGRES:
            conn.execute("PRAGMA busy_timeout=5000;")
            conn._conn.create_function("NO_ACCENT", 1, remove_accents)
        else:
            query = _rewrite_pg_no_accent(query)
        cur = conn.cursor().execute(query, args)
        rv = cur.fetchall()
        return (rv[0] if rv else None) if one else rv

def _parse_stop_coords(lat_raw, lon_raw):
    try:
        if lat_raw not in (None, '') and lon_raw not in (None, ''):
            return float(lat_raw), float(lon_raw)
    except (ValueError, TypeError):
        pass
    return None

_GROUP_IDS_CACHE = {}
_STOP_GROUP_INDEX = {"loaded_at": 0.0, "by_id": {}, "by_raw": {}, "by_parent": {}, "by_name": {}, "coords": {}, "merges": []}

def _invalidate_stop_group_index():
    _GROUP_IDS_CACHE.clear()
    _STOP_GROUP_INDEX["loaded_at"] = 0.0
    _invalidate_stops_mem_index()

def _ensure_stop_group_index():
    now_m = time.monotonic()
    if _STOP_GROUP_INDEX["by_id"] and (now_m - _STOP_GROUP_INDEX["loaded_at"]) < 300.0:
        return
    by_id = {}
    by_raw = {}
    by_parent = {}
    by_name = {}
    coords = {}

    for r in query_db("SELECT stop_id, stop_name, stop_lat, stop_lon, location_type, parent_station FROM stops_info"):
        sid = (r['stop_id'] or '').strip()
        if not sid:
            continue
        sname = (r['stop_name'] or '').strip()
        parent = (r['parent_station'] or '').strip()
        ltype = str(r['location_type'] or '').strip()
        c = _parse_stop_coords(r['stop_lat'], r['stop_lon'])
        info = {
            'stop_id': sid,
            'stop_name': sname,
            'parent_station': parent,
            'location_type': ltype,
            'coords': c,
        }
        by_id[sid] = info
        if c is not None:
            coords[sid] = c
        raw_id = sid.replace('stop_point:', '').replace('stop_area:', '')
        if raw_id:
            by_raw.setdefault(raw_id, []).append(sid)
        if parent:
            by_parent.setdefault(parent, []).append(sid)
        if sname:
            by_name.setdefault(sname.lower(), []).append(sid)

    merges_adj = {}
    try:
        has_merges = query_db("SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='stop_merges'" if USE_POSTGRES else "SELECT 1 FROM sqlite_master WHERE type='table' AND name='stop_merges'", one=True)
        if has_merges:
            for m in query_db("SELECT raw_stop_id, canonical_stop_id FROM stop_merges"):
                a = (m['raw_stop_id'] or '').strip()
                b = (m['canonical_stop_id'] or '').strip()
                if a and b:
                    merges_adj.setdefault(a, set()).add(b)
                    merges_adj.setdefault(b, set()).add(a)
    except Exception as e:
        logger.warning(f"Lecture stop_merges ignoree dans _ensure_stop_group_index: {e}")

    _STOP_GROUP_INDEX["by_id"] = by_id
    _STOP_GROUP_INDEX["by_raw"] = by_raw
    _STOP_GROUP_INDEX["by_parent"] = by_parent
    _STOP_GROUP_INDEX["by_name"] = by_name
    _STOP_GROUP_INDEX["coords"] = coords
    _STOP_GROUP_INDEX["merges"] = merges_adj
    _STOP_GROUP_INDEX["loaded_at"] = now_m
    _GROUP_IDS_CACHE.clear()

def _resolve_stop_group_ids(stop_id):
    if not stop_id:
        return []
    if stop_id in _GROUP_IDS_CACHE:
        return list(_GROUP_IDS_CACHE[stop_id])

    _ensure_stop_group_index()
    by_id = _STOP_GROUP_INDEX["by_id"]
    by_raw = _STOP_GROUP_INDEX["by_raw"]
    by_parent = _STOP_GROUP_INDEX["by_parent"]
    by_name = _STOP_GROUP_INDEX["by_name"]
    coords_map = _STOP_GROUP_INDEX["coords"]
    merges_adj = _STOP_GROUP_INDEX["merges"]

    full_stop_id = f"stop_point:{stop_id}" if not stop_id.startswith('stop_point:') else stop_id
    area_stop_id = f"stop_area:{stop_id}" if not stop_id.startswith('stop_area:') else stop_id
    raw_key = stop_id.replace('stop_point:', '').replace('stop_area:', '')

    stop_info = by_id.get(stop_id) or by_id.get(full_stop_id) or by_id.get(area_stop_id)
    if not stop_info and raw_key in by_raw and by_raw[raw_key]:
        stop_info = by_id.get(by_raw[raw_key][0])

    candidate_ids = []
    if stop_info:
        target_id = stop_info['stop_id']
        sname = stop_info['stop_name']
        parent_id = stop_info['parent_station']
        group_parent = target_id if stop_info['location_type'] == '1' else parent_id
        ref_coords = stop_info['coords']
        if ref_coords is None and group_parent:
            ref_coords = coords_map.get(group_parent)

        matched_sids = {target_id}
        if group_parent:
            matched_sids.add(group_parent)
            matched_sids.update(by_parent.get(group_parent, ()))
        if sname:
            name_matches = by_name.get(sname.lower(), ())
            matched_sids.update(name_matches)
            for ns in name_matches:
                matched_sids.update(by_parent.get(ns, ()))

        for sid in matched_sids:
            info_c = by_id.get(sid)
            if not info_c:
                continue
            r_parent = info_c['parent_station']
            same_station = (
                sid == target_id
                or (group_parent != '' and (sid == group_parent or r_parent == group_parent))
            )
            if same_station:
                candidate_ids.append(sid)
            elif ref_coords is not None:
                cand_coords = info_c['coords']
                if cand_coords is not None and _haversine_km(ref_coords[0], ref_coords[1], cand_coords[0], cand_coords[1]) <= 0.5:
                    candidate_ids.append(sid)

        if target_id and target_id not in candidate_ids:
            candidate_ids.insert(0, target_id)
    else:
        for cand in (full_stop_id, area_stop_id, stop_id):
            if cand in by_id and cand not in candidate_ids:
                candidate_ids.append(cand)
        for sid in by_raw.get(raw_key, ()):
            if sid not in candidate_ids:
                candidate_ids.append(sid)
        for fallback_id in (full_stop_id, area_stop_id, stop_id):
            if fallback_id and fallback_id not in candidate_ids:
                candidate_ids.append(fallback_id)

    merged_set = set(candidate_ids)
    if merges_adj and merged_set:
        frontier = set(merged_set)
        while frontier:
            next_frontier = set()
            for nid in frontier:
                for peer in merges_adj.get(nid, ()):
                    if peer not in merged_set:
                        merged_set.add(peer)
                        next_frontier.add(peer)
            frontier = next_frontier

    ordered = list(dict.fromkeys(candidate_ids + sorted(merged_set)))
    _GROUP_IDS_CACHE[stop_id] = tuple(ordered)
    return list(ordered)

_THEO_SCHEDULE_CACHE = _tisseo._THEO_SCHEDULE_CACHE

_LIO_EXT_DEST_STATIONS = {
    "87615468": ("Castres", "Tarn • liO"),
    "87615211": ("Albi Ville", "Tarn • liO"),
    "87615344": ("Carcassonne", "Aude • liO"),
    "87613000": ("Montauban Ville Bourbon", "Tarn-et-Garonne • liO"),
    "87613422": ("Rodez", "Aveyron • liO"),
    "87611764": ("Auch", "Gers • liO"),
    "87611319": ("Foix", "Ariège • liO"),
    "87781005": ("Narbonne", "Aude • liO"),
}

class _PooledRawPGConn:
    def __init__(self, raw_conn, pool):
        self._conn = raw_conn
        self._pool = pool
        self._released = False
    def cursor(self, *args, **kwargs):
        return self._conn.cursor(*args, **kwargs)
    def commit(self):
        return self._conn.commit()
    def rollback(self):
        return self._conn.rollback()
    def close(self):
        if self._released:
            return
        self._released = True
        try:
            is_closed = bool(getattr(self._conn, "closed", 0))
            if not is_closed:
                try:
                    self._conn.rollback()
                except Exception:
                    is_closed = True
            self._pool.putconn(self._conn, close=is_closed)
        except Exception:
            try:
                self._conn.close()
            except Exception:
                pass
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            if exc_type:
                self.rollback()
            else:
                self.commit()
        finally:
            self.close()
        return False

def _open_lio_db_conn():
    if globals().get("USE_POSTGRES"):
        pool = _get_pg_pool(timeout=10.0)
        raw_conn = pool.getconn()
        raw_conn.autocommit = False
        return _PooledRawPGConn(raw_conn, pool)
    import sqlite3
    db_file = globals().get("DB_FILE") or os.environ.get("DB_FILE", "/app/data/tousteo.db")
    conn = sqlite3.connect(db_file, timeout=30)
    conn.row_factory = sqlite3.Row
    return conn



from webserver import WebServer as _WebServer
from data.sync import SyncService as _SyncService

_WEB_SVC = _WebServer(app, base_dir=pathlib.Path(__file__).resolve().parent)
GOTIFY_VALID = _WEB_SVC.check_gotify_config()
BOOT_ASSET_TAG = _WEB_SVC.boot_asset_tag
MINIFIED_ASSET_CACHE = _WEB_SVC.minified_asset_cache
_WEB_SVC.optimize_startup_assets()
_WEB_SVC.register_routes()

_SYNC_SVC = _SyncService(
    app=app,
    use_postgres=USE_POSTGRES,
    tmp_dir=TMP_DIR,
    cache_file=CACHE_FILE,
    cache_duration=CACHE_DURATION,
    ter_rt_url=TER_RT_URL,
    ter_cache_duration=TER_CACHE_DURATION,
    ter_names_ttl_sec=TER_NAMES_TTL_SEC,
    http_timeout=HTTP_TIMEOUT,
    init_db=init_db,
    query_db=query_db,
    open_db_conn=_open_db_conn,
    open_lio_db_conn=_open_lio_db_conn,
    ensure_stop_group_index=_ensure_stop_group_index,
    resolve_stop_group_ids=_resolve_stop_group_ids,
    invalidate_stop_group_index=_invalidate_stop_group_index,
    clear_group_ids_cache=_GROUP_IDS_CACHE.clear,
)
app.before_request(_SYNC_SVC.before_request_hook)

load_static_data = _SYNC_SVC.load_static_data
check_and_update_data = _SYNC_SVC.check_and_update_data
sync_metro_schedule_to_db = _SYNC_SVC.sync_metro_schedule
_load_metro_schedule_rows = _SYNC_SVC.load_metro_schedule_rows
_load_theoretical_schedule_rows = _SYNC_SVC.load_theoretical_schedule_rows
_get_theoretical_route_index = _SYNC_SVC.get_theoretical_route_index
_fetch_gtfs_rt_with_retry = _tisseo.fetch_gtfs_rt_with_retry
_get_ter_db_updated_at = _SYNC_SVC.get_ter_db_updated_at
_load_ter_all_names = _SYNC_SVC.load_ter_all_names
_load_ter_reachable_names = _SYNC_SVC.load_ter_reachable_names
_load_ter_pastel_data_db_first = _SYNC_SVC.load_ter_pastel_data_db_first
_get_ter_departures_by_uic = _SYNC_SVC.get_ter_departures_by_uic
ensure_ter_station_names_in_db = _SYNC_SVC.ensure_ter_station_names_in_db
check_and_update_ter_pastel = _SYNC_SVC.check_and_update_ter_pastel
_TER_DEPS_MEM = _SYNC_SVC.ter_deps_mem

from data.itinerary import EXTRA_TER_ROUTE_DEST_UICS as _EXTRA_TER_ROUTE_DEST_UICS
from data.itinerary import PASTEL_UIC_TISSEO_ALIASES as _PASTEL_UIC_TISSEO_ALIASES
from data.itinerary import ItineraryService as _ItineraryService
from data.lio_ter import FARE_SUBSCRIPTION_LABEL as _TER_FARE_LABEL
from data.lio_ter import FARE_SUBSCRIPTION_NOTICE as _TER_FARE_NOTICE
from data.lio_ter import PASTEL_PLUS_UICS as _TER_PASTEL_UICS
from data.render_stop import StopRenderer as _StopRenderer
from data.search import SearchService as _SearchService

_ITINERARY_SVC = _ItineraryService(
    use_postgres=USE_POSTGRES, query_db=query_db, open_db_conn=_open_db_conn,
    open_lio_db_conn=_open_lio_db_conn, remove_accents=remove_accents, haversine_km=_haversine_km,
    ensure_stop_group_index=_ensure_stop_group_index, resolve_stop_group_ids=_resolve_stop_group_ids,
    get_stop_group_index=lambda: _STOP_GROUP_INDEX, get_ter_db_updated_at=_get_ter_db_updated_at,
    load_ter_all_names=_load_ter_all_names, load_ter_pastel_data=_load_ter_pastel_data_db_first,
    load_metro_schedule_rows=_load_metro_schedule_rows, get_theoretical_route_index=_get_theoretical_route_index,
    server_updated_at_getter=lambda: int(time.time()),
)
_get_ter_pastel_station_bridges = _ITINERARY_SVC.get_station_bridges
_compute_route_response = _ITINERARY_SVC.compute_route_response

def _resolve_ter_uic_for_stop(stop_id, grp_ids=None):
    from data.lio_ter import extract_uic
    raw_cands = [str(x).strip() for x in ([stop_id] + list(grp_ids or [])) if x]
    cand_ids = set(raw_cands)
    for c in raw_cands:
        if c.lower().startswith("stop_area:"):
            cand_ids.add("StopArea:" + c.split(":", 1)[1])
    for c in cand_ids:
        if "OCE" in c.upper() or c.isdigit() or c.lower().startswith("uic:"):
            u = extract_uic(c)
            if u and u in _TER_PASTEL_UICS:
                return u
    _, sid_to_uics, _ = _get_ter_pastel_station_bridges()
    sid_u_lower = {str(k).lower(): v for k, v in (sid_to_uics or {}).items()}
    for c in cand_ids:
        for u in (sid_to_uics.get(c) or sid_u_lower.get(c.lower()) or ()):
            if u in _TER_PASTEL_UICS:
                return u
    return None

_STOP_RENDERER = _StopRenderer(
    use_postgres=USE_POSTGRES, query_db=query_db, open_db_conn=_open_db_conn,
    open_lio_db_conn=_open_lio_db_conn, remove_accents=remove_accents, clean_headsign=_clean_headsign,
    resolve_stop_group_ids=_resolve_stop_group_ids, get_tisseo_departures=_tisseo.get_tisseo_departures_for_stops,
    resolve_ter_uic=_resolve_ter_uic_for_stop, get_ter_departures_by_uic=_get_ter_departures_by_uic,
    get_ter_deps_mem=lambda: _TER_DEPS_MEM, load_ter_all_names=_load_ter_all_names,
    load_ter_pastel_data=_load_ter_pastel_data_db_first, extra_ter_dest_uics=_EXTRA_TER_ROUTE_DEST_UICS,
    lio_ext_dest_stations=_LIO_EXT_DEST_STATIONS, pastel_plus_uics=_TER_PASTEL_UICS,
    fare_subscription_label=_TER_FARE_LABEL, fare_subscription_notice=_TER_FARE_NOTICE,
)

_SEARCH_SVC = _SearchService(
    use_postgres=USE_POSTGRES, streets_file=STREETS_31_FILE, stops_file=STOPS_FILE,
    query_db=query_db, open_db_conn=_open_db_conn, remove_accents=remove_accents,
    clean_spaces=_clean_spaces, build_commune_resolver=_build_commune_resolver,
    resolve_stop_group_ids=_resolve_stop_group_ids, load_ter_all_names=_load_ter_all_names,
    load_ter_reachable_names=_load_ter_reachable_names, load_ter_pastel_data=_load_ter_pastel_data_db_first,
    get_station_bridges=_get_ter_pastel_station_bridges, lio_ext_dest_stations=_LIO_EXT_DEST_STATIONS,
)
_invalidate_stops_mem_index = lambda: _SEARCH_SVC._stops_mem.__setitem__("dirty", True)
_get_stops_mem_index = _SEARCH_SVC.get_stops_index
sync_streets_31_to_db = _SEARCH_SVC.sync_streets_to_db
rebuild_commune_stops = _SEARCH_SVC.rebuild_commune_stops

@app.route('/api/route')
def api_route():
    _safe_track("itinerary_request")
    return _compute_route_response(include_ter_pastel=False)


@app.route('/api/route_pastel')
@app.route('/api/ter_pastel/route')
def api_route_pastel():
    _safe_track("itinerary_request")
    return _compute_route_response(include_ter_pastel=True, include_lio_ext=False)


@app.route('/api/route_lio')
def api_route_lio():
    _safe_track("itinerary_request")
    return _compute_route_response(include_ter_pastel=True, include_lio_ext=True)



@app.route("/")
def index():
    return render_template("index.html", gotify_enabled=_WEB_SVC.gotify_valid)

from data.alerts import AlertsService as _AlertsService

_ALERTS_SVC = _AlertsService(
    use_postgres=USE_POSTGRES,
    query_db=query_db,
    open_db_conn=_open_db_conn,
    ensure_stop_group_index=_ensure_stop_group_index,
    resolve_stop_group_ids=_resolve_stop_group_ids,
    get_stop_group_index=lambda: _STOP_GROUP_INDEX,
)
_ALERTS_CACHE = _ALERTS_SVC._alerts_cache
_ROUTE_COLORS_CACHE = _ALERTS_SVC._colors_cache

@app.route("/api/alerts")
def api_alerts():
    if request.args.get("open") == "1":
        _safe_track("alert_view")
    return _ALERTS_SVC.tisseo_alerts_response()

@app.route("/api/crowd_alerts", methods=["GET"])
def api_crowd_alerts_list():
    return _ALERTS_SVC.crowd_list_response()

@app.route("/api/crowd_alerts", methods=["POST"])
def api_crowd_alerts_create():
    _resp = _ALERTS_SVC.crowd_create_response()
    try:
        _sc = _resp[1] if isinstance(_resp, tuple) and len(_resp) > 1 else getattr(_resp, 'status_code', 200)
        if int(_sc) < 300:
            _safe_track('alert_created')
    except Exception:
        pass
    return _resp

@app.route("/api/crowd_alerts/<alert_id>/confirm", methods=["POST"])
def api_crowd_alerts_confirm(alert_id):
    return _ALERTS_SVC.crowd_confirm_response(alert_id)

@app.route("/api/crowd_alerts/<alert_id>/resolve", methods=["POST"])
def api_crowd_alerts_resolve(alert_id):
    return _ALERTS_SVC.crowd_resolve_response(alert_id)

@app.route("/api/crowd_alerts/<alert_id>/unconfirm", methods=["POST"])
def api_crowd_alerts_unconfirm(alert_id):
    return _ALERTS_SVC.crowd_unconfirm_response(alert_id)

@app.route("/api/crowd_alerts/<alert_id>/unresolve", methods=["POST"])
def api_crowd_alerts_unresolve(alert_id):
    return _ALERTS_SVC.crowd_unresolve_response(alert_id)

from data.debug import DebugService as _DebugService

_DEBUG_SVC = _DebugService(
    use_postgres=USE_POSTGRES,
    cache_file=CACHE_FILE,
    cache_duration_sec=CACHE_DURATION,
    query_db=query_db,
    open_db_conn=_open_db_conn,
    resolve_stop_group_ids=_resolve_stop_group_ids,
    get_stops_index=_get_stops_mem_index,
    fetch_rt_with_retry=_fetch_gtfs_rt_with_retry,
    row_first=_row_first,
)
_DBG_CHECK_CACHE = _DEBUG_SVC._check_cache
_DBG_STOPS_CACHE = _DEBUG_SVC._stops_cache

@app.route("/debug")
def debug_page():
    return render_template("debug.html", gotify_enabled=_WEB_SVC.gotify_valid)

@app.route("/api/debug/check")
def api_debug_check():
    return _DEBUG_SVC.check_response()

@app.route("/api/debug/stops")
def api_debug_stops():
    return _DEBUG_SVC.stops_response()

@app.route("/api/debug/report", methods=["POST"])
def api_debug_report():
    return _DEBUG_SVC.report_response()

from data.render_stop import StopsGeoCache as _StopsGeoCache
_STOPS_GEO_SVC = _StopsGeoCache(query_db)
_STOPS_GEO_CACHE = _STOPS_GEO_SVC._state

@app.route("/api/stops_geo")
def api_stops_geo():
    return _STOPS_GEO_SVC.render_response()

@app.route("/api/trip/<path:trip_id>")
def api_trip_timeline(trip_id):
    if request.args.get("track") == "1":
        _safe_track("live_vehicle_view")
    tid_str = str(trip_id or "").strip()
    out = []

    # 1) TER théorique (ter_theo:YYYYMMDD:<raw_trip_id>) -> DOIT passer avant le test ':TER:'
    if tid_str.startswith("ter_theo:"):
        try:
            import datetime as _dt_tl
            from zoneinfo import ZoneInfo as _ZI_tl
            from data.lio_ter import PASTEL_PLUS_UICS, _TER_THEO_RAM, _ensure_ter_theo_ram
            parts_tt = tid_str.split(":", 2)
            if len(parts_tt) == 3:
                _, ymd_s, raw_tid = parts_tt
                _c_tt = _open_lio_db_conn()
                try:
                    _ensure_ter_theo_ram(_c_tt, use_postgres=bool(USE_POSTGRES))
                finally:
                    _c_tt.close()
                d_obj = _dt_tl.datetime.strptime(ymd_s, "%Y%m%d")
                mid_ts = int(_dt_tl.datetime(d_obj.year, d_obj.month, d_obj.day, 0, 0, 0, tzinfo=_ZI_tl("Europe/Paris")).timestamp())
                tinfo = (_TER_THEO_RAM.get("trips") or {}).get(raw_tid) or {}
                t_is_pp = bool(tinfo.get("is_pastel_plus"))
                for seq_i, u, sname, arr_s, dep_s in ((_TER_THEO_RAM.get("stops_by_trip") or {}).get(raw_tid) or ()):
                    is_p = bool(t_is_pp and (u in PASTEL_PLUS_UICS))
                    out.append({
                        "trip_id": tid_str,
                        "stop_sequence": seq_i,
                        "stop_id": f"StopArea:OCE{u}",
                        "stop_name": sname,
                        "arrival_time": mid_ts + int(arr_s),
                        "delay": 0,
                        "parent_station": f"StopArea:OCE{u}",
                        "is_pastel_plus": is_p,
                        "fare_zone": "pastel_plus" if is_p else "ter_ext",
                        "requires_subscription": "Pastel +" if is_p else "",
                    })
        except Exception as _e_tt:
            logger.warning(f"[timeline/ter_theo] {_e_tt}")

    # 2) Car régional liO (lio_car:YYYY-MM-DD:<journey_id>) -> XML NeTEx complet
    elif tid_str.startswith("lio_car:"):
        try:
            from data.lio_cars import get_lio_journey_timeline
            parts_lc = tid_str.split(":", 2)
            if len(parts_lc) == 3:
                _, sdate, jid = parts_lc
                _c_lc = _open_lio_db_conn()
                try:
                    raw_stops = get_lio_journey_timeline(_c_lc, sdate, jid, use_postgres=bool(USE_POSTGRES))
                finally:
                    _c_lc.close()
                _ensure_stop_group_index()
                by_id_lc = _STOP_GROUP_INDEX.get("by_id") or {}
                for item_c in raw_stops:
                    sid_c = item_c["stop_id"]
                    cur_name_c = str(item_c.get("stop_name") or "").strip()
                    if (not cur_name_c or cur_name_c.startswith(("Arrêt ", "LIO:", "stop_"))) and sid_c in by_id_lc and by_id_lc[sid_c].get("stop_name"):
                        item_c["stop_name"] = by_id_lc[sid_c]["stop_name"]
                    item_c["trip_id"] = tid_str
                    out.append(item_c)
        except Exception as _e_lc:
            logger.warning(f"[timeline/lio_car] {_e_lc}")

    # 3) Tisséo Temps Réel / Métro théorique / Tisséo théorique
    if not out:
        with _open_db_conn() as _t_conn:
            out = _tisseo.get_tisseo_trip_timeline(_t_conn, tid_str, use_postgres=USE_POSTGRES)

    # 4) TER SNCF Temps Réel (et repli sur la table théorique si le flux RT a expiré)
    if not out and (":TER:" in tid_str.upper() or tid_str.upper().startswith("OCESN")):
        try:
            from data.lio_ter import PASTEL_PLUS_UICS, _TER_THEO_RAM, _ensure_ter_theo_ram
            _tcache = _load_ter_pastel_data_db_first(trip_id_filter=tid_str)
            _tstations = _tcache.get("stations") or {}
            _tdeps = _tcache.get("departures") or []
            if _tdeps:
                _tdeps.sort(key=lambda d: int(d.get("real_time") or d.get("arrival_time") or 0))
                _pastel_uics_in_trip = {
                    str(dep.get("uic") or "")
                    for dep in _tdeps
                    if str(dep.get("uic") or "") in PASTEL_PLUS_UICS
                }
                _trip_eligible_pastel_plus = len(_pastel_uics_in_trip) > 1
                for idx_t, dep in enumerate(_tdeps):
                    u = str(dep.get("uic") or "")
                    sname = dep.get("stop_name") or (_tstations.get(u) or {}).get("name") or PASTEL_PLUS_UICS.get(u) or f"Gare {u}"
                    is_pastel = _trip_eligible_pastel_plus and (u in PASTEL_PLUS_UICS)
                    out.append({
                        "trip_id": tid_str,
                        "stop_sequence": idx_t + 1,
                        "stop_id": f"StopArea:OCE{u}" if u else "",
                        "stop_name": sname,
                        "arrival_time": int(dep.get("arrival_time") or 0),
                        "delay": int(dep.get("delay_sec") or 0),
                        "parent_station": f"StopArea:OCE{u}" if u else None,
                        "is_pastel_plus": is_pastel,
                        "fare_zone": "pastel_plus" if is_pastel else "ter_ext",
                        "requires_subscription": "Pastel +" if is_pastel else "",
                    })
            else:
                # Repli si l'ID exact existe dans ter_theo_stop_times
                _c_fb = _open_lio_db_conn()
                try:
                    _ensure_ter_theo_ram(_c_fb, use_postgres=bool(USE_POSTGRES))
                finally:
                    _c_fb.close()
                if tid_str in (_TER_THEO_RAM.get("stops_by_trip") or {}):
                    lt_n = time.localtime()
                    mid_ts = int(time.mktime((lt_n.tm_year, lt_n.tm_mon, lt_n.tm_mday, 0, 0, 0, lt_n.tm_wday, lt_n.tm_yday, lt_n.tm_isdst)))
                    tinfo = (_TER_THEO_RAM.get("trips") or {}).get(tid_str) or {}
                    t_is_pp = bool(tinfo.get("is_pastel_plus"))
                    for seq_i, u, sname, arr_s, _ in _TER_THEO_RAM["stops_by_trip"][tid_str]:
                        is_p = bool(t_is_pp and (u in PASTEL_PLUS_UICS))
                        out.append({
                            "trip_id": tid_str,
                            "stop_sequence": seq_i,
                            "stop_id": f"StopArea:OCE{u}",
                            "stop_name": sname,
                            "arrival_time": mid_ts + int(arr_s),
                            "delay": 0,
                            "parent_station": f"StopArea:OCE{u}",
                            "is_pastel_plus": is_p,
                            "fare_zone": "pastel_plus" if is_p else "ter_ext",
                            "requires_subscription": "Pastel +" if is_p else "",
                        })
        except Exception as _e_rt_ter:
            logger.warning(f"[timeline/ter_rt] {_e_rt_ter}")

    resp = jsonify(out)
    resp.headers["X-Data-Updated-At"] = str(int(time.time()))
    return resp


# --- TER Pastel + (périmètre isolé, abonnement Pastel + requis) ---
@app.route("/api/ter_pastel/stations")
def api_ter_pastel_stations():
    try:
        from data.lio_ter import DEFAULT_CACHE_PATH, load_cached_ter_data
    except Exception as exc:
        return jsonify({"error": f"ter_pastel unavailable: {exc}"}), 503
    data = _load_ter_pastel_data_db_first()
    stations = data.get("stations", {})
    return jsonify({
        "source": "sncf_ter",
        "fare_zone": "pastel_plus",
        "requires_subscription": data.get("requires_subscription", "Pastel +"),
        "notice": data.get("notice", "Périmètre Pastel + : abonnement requis."),
        "updated_at": data.get("updated_at", 0),
        "count": len(stations),
        "stations": stations,
    })


@app.route("/api/ter_pastel/<uic>")
def api_ter_pastel_station(uic):
    try:
        from data.lio_ter import (
            DEFAULT_CACHE_PATH,
            PASTEL_PLUS_UICS,
            extract_uic,
            get_ter_departures_for_uic,
            load_cached_ter_data,
        )
    except Exception as exc:
        return jsonify({"error": f"ter_pastel unavailable: {exc}"}), 503

    code = extract_uic(uic)
    if code not in PASTEL_PLUS_UICS:
        return jsonify({"error": "UIC hors périmètre Pastel +", "uic": code}), 404

    data = _load_ter_pastel_data_db_first()
    station = (data.get("stations") or {}).get(code) or {
        "uic": code,
        "stop_area_id": f"StopArea:OCE{code}",
        "name": PASTEL_PLUS_UICS[code],
    }
    departures = _load_ter_pastel_data_db_first(uic_filter=code, min_rt=int(time.time()) - 3600).get("departures") or []
    return jsonify({
        "source": "sncf_ter",
        "fare_zone": "pastel_plus",
        "requires_subscription": data.get("requires_subscription", "Pastel +"),
        "notice": data.get("notice", "Périmètre Pastel + : abonnement requis."),
        "updated_at": data.get("updated_at", 0),
        "station": station,
        "count": len(departures),
        "departures": departures,
    })


@app.route("/api/lio/status")
def api_lio_status():
    try:
        from data.lio_cars import get_lio_status
        conn = _open_lio_db_conn()
        try:
            data = get_lio_status(conn, use_postgres=bool(globals().get("USE_POSTGRES")))
        finally:
            conn.close()
        return jsonify(data)
    except Exception as e:
        return jsonify({"status": "error", "error": str(e)}), 500


@app.route("/api/ter/sync", methods=["POST"])
def api_ter_sync():
    return _SYNC_SVC.ter_sync_response()


@app.route("/api/tisseo/sync_rt", methods=["POST"])
def api_tisseo_sync_rt():
    _SYNC_SVC.trigger_bg_gtfs_rt()
    return jsonify({"ok": True, "status": "scheduled", "scheduled_at": int(time.time())}), 202


@app.route("/api/lio/sync", methods=["POST"])
def api_lio_sync():
    return _SYNC_SVC.lio_sync_response()


@app.route("/api/lio/departures")
def api_lio_departures():
    try:
        from data.lio_cars import get_lio_departures_for_stops
        raw_ids = (request.args.get("stop_ids") or "").strip()
        stop_ids = [s.strip() for s in raw_ids.split(",") if s.strip()]
        limit = int(request.args.get("limit") or 20)
        horizon_sec = int(request.args.get("horizon_sec") or 14400)
        conn = _open_lio_db_conn()
        try:
            items = get_lio_departures_for_stops(
                conn,
                stop_ids,
                use_postgres=bool(globals().get("USE_POSTGRES")),
                horizon_sec=horizon_sec,
                limit=limit,
            )
        finally:
            conn.close()
        return jsonify({"count": len(items), "items": items})
    except Exception as e:
        return jsonify({"status": "error", "error": str(e)}), 500





@app.route("/api/itinerary/destinations")
def api_itinerary_destinations():
    return _SEARCH_SVC.itinerary_destinations_response()


@app.route("/api/tisseo/status")
def api_tisseo_status():
    try:
        with _open_db_conn() as conn:
            return jsonify(_tisseo.get_tisseo_status(conn, use_postgres=USE_POSTGRES))
    except Exception as e:
        return jsonify({"status": "error", "error": str(e)}), 500

def _infer_search_stop_dimension(resp_obj=None) -> str:
    raw_mode = " ".join(
        str(request.args.get(k) or "").strip().lower()
        for k in ("mode", "network", "kind", "scope", "source", "type")
    )
    if any(tok in raw_mode for tok in ("lio", "car", "cars")):
        return "lio"
    if any(tok in raw_mode for tok in ("ter", "station", "gare", "sncf", "rail")):
        return "station"
    if any(tok in raw_mode for tok in ("tisseo", "pastel", "metro", "tram", "bus")):
        return "tisseo"

    data = None
    if isinstance(resp_obj, dict):
        data = resp_obj
    elif hasattr(resp_obj, "get_json"):
        try:
            data = resp_obj.get_json(silent=True)
        except Exception:
            data = None

    if isinstance(data, dict):
        lio_items = data.get("lio") or data.get("lio_stops") or []
        ter_items = data.get("stations") or data.get("ter_stations") or []
        tisseo_items = data.get("stops") or data.get("tisseo_stops") or []
        if lio_items and not tisseo_items and not ter_items:
            return "lio"
        if ter_items and not tisseo_items and not lio_items:
            return "station"
        if isinstance(data.get("results"), list) and data["results"]:
            kinds = {str((it or {}).get("kind") or (it or {}).get("network") or "").lower() for it in data["results"]}
            if kinds == {"lio"}:
                return "lio"
            if kinds <= {"station", "ter", "sncf"}:
                return "station"
            if kinds <= {"tisseo", "pastel"}:
                return "tisseo"
    return "tisseo"


@app.route("/api/search")
def api_search():
    _safe_track("stop_search", _infer_search_stop_dimension(resp if "resp" in locals() else None))
    return _SEARCH_SVC.search_response()

@app.route("/api/search_stops")
def api_search_stops():
    _safe_track("stop_search")
    return _SEARCH_SVC.search_stops_response()

@app.route("/api/search_streets")
def api_search_streets():
    _safe_track("street_search")
    return _SEARCH_SVC.search_streets_response()

@app.route("/api/search_pastel")
@app.route("/api/ter_pastel/search")
def api_search_pastel():
    _safe_track("stop_search")
    return _SEARCH_SVC.search_pastel_response()

@app.route("/api/stop_routes/<path:stop_id>")
def api_stop_routes(stop_id):
    resp = jsonify(_STOP_RENDERER.render_routes(stop_id))
    resp.headers["X-Data-Updated-At"] = str(int(time.time()))
    return resp

@app.route("/api/stop_schedules/<path:stop_id>")
def api_stop_schedules(stop_id):
    return _STOP_RENDERER.render_schedules_response(stop_id)

@app.route("/api/stop_board/<path:stop_id>")
def api_stop_board(stop_id):
    if request.args.get("track") == "1":
        _sid_low = str(stop_id or '').lower()
        _stop_dim = 'lio' if ('lio' in _sid_low or 'car' in _sid_low) else ('station' if ('stop_area' in _sid_low or 'gare' in _sid_low or 'ter' in _sid_low or 'uic' in _sid_low) else 'tisseo')
        _safe_track('stop_view', _stop_dim)
    return _STOP_RENDERER.render_board_response(stop_id, ter_mtime=_get_ter_db_updated_at())

@app.route("/api/home_previews", methods=["POST"])
def api_home_previews():
    return _STOP_RENDERER.render_home_previews_response(ter_mtime=_get_ter_db_updated_at())

@app.route("/display")
@app.route("/display/<path:stop_id>")
def display_page(stop_id=None):
    _safe_track("display_view")
    from data.render_stop import resolve_display_stop_name
    sid = (stop_id or request.args.get("stop_id") or "").strip()
    stop_name = resolve_display_stop_name(
        sid, request.args.get("stop_name") or "", query_db, _LIO_EXT_DEST_STATIONS, _load_ter_all_names
    )
    return render_template("display.html", gotify_enabled=_WEB_SVC.gotify_valid, stop_id=sid, stop_name=stop_name)

@app.route("/api/admin/refresh_static", methods=["POST"])
def api_admin_refresh_static():
    return _SYNC_SVC.refresh_static_response()


_SYNC_SVC.attach_services(
    itinerary_svc=_ITINERARY_SVC,
    stop_renderer=_STOP_RENDERER,
    search_svc=_SEARCH_SVC,
    alerts_svc=_ALERTS_SVC,
    debug_svc=_DEBUG_SVC,
    stops_geo_svc=_STOPS_GEO_SVC,
    asset_tag_getter=_WEB_SVC.current_asset_tag,
)
_SYNC_SVC.start_background_boot()


@app.route("/api/nearby_stations_coaches")
def api_nearby_stations_coaches():
    try:
        lat = float(request.args.get("lat", ""))
        lon = float(request.args.get("lon", ""))
    except ValueError:
        return jsonify({"error": "lat/lon invalides"}), 400

    raw_mode = (request.args.get("mode") or "lio").strip().lower()
    mode = "pastel" if raw_mode == "pastel" else ("pastel_plus" if raw_mode in ("pastel_plus", "pastel+") else "lio")
    if mode == "pastel":
        return jsonify({"results": []})

    radius_km = min(max(float(request.args.get("radius_km", "15")), 0.5), 80.0)
    limit = min(max(int(request.args.get("limit", "25")), 1), 60)

    dlat = radius_km / 111.0
    dlon = radius_km / max(111.0 * math.cos(math.radians(lat)), 10.0)
    ter_badge = {"route_short_name": "TER", "route_color": "ffffff", "route_text_color": "034ea2"}

    def lio_badge(code):
        c = str(code or "").strip()
        lbl = c if c.lower().startswith("lio") else f"liO {c}"
        return {"route_short_name": lbl, "route_color": "0b4fa8", "route_text_color": "ffffff"}

    results = []
    seen_uics = set()
    pastel_uic_list = sorted(_TER_PASTEL_UICS.keys())

    with _open_lio_db_conn() as conn:
        cur = conn.cursor()

        if mode == "pastel_plus":
            if pastel_uic_list:
                cur.execute("""
                    SELECT DISTINCT ON (regexp_replace(lower(trim(name)), '[^a-z0-9]+', ' ', 'g'))
                        uic, name, stop_lat, stop_lon
                    FROM ter_station_names
                    WHERE stop_lat IS NOT NULL AND stop_lon IS NOT NULL
                      AND stop_lat BETWEEN %s AND %s
                      AND stop_lon BETWEEN %s AND %s
                      AND regexp_replace(uic, '[^0-9]', '', 'g') = ANY(%s)
                    ORDER BY regexp_replace(lower(trim(name)), '[^a-z0-9]+', ' ', 'g'), uic
                """, (lat - dlat, lat + dlat, lon - dlon, lon + dlon, pastel_uic_list))
                station_rows = cur.fetchall()
            else:
                station_rows = []
        else:
            cur.execute("""
                SELECT DISTINCT ON (regexp_replace(lower(trim(name)), '[^a-z0-9]+', ' ', 'g'))
                    uic, name, stop_lat, stop_lon
                FROM ter_station_names
                WHERE stop_lat IS NOT NULL AND stop_lon IS NOT NULL
                  AND stop_lat BETWEEN %s AND %s
                  AND stop_lon BETWEEN %s AND %s
                ORDER BY regexp_replace(lower(trim(name)), '[^a-z0-9]+', ' ', 'g'), uic
            """, (lat - dlat, lat + dlat, lon - dlon, lon + dlon))
            station_rows = cur.fetchall()

        for uic, name, slat, slon in station_rows:
            clean_uic = re.sub(r"\D", "", str(uic or ""))
            if not clean_uic or (mode == "pastel_plus" and clean_uic not in _TER_PASTEL_UICS):
                continue
            dist = _haversine_km(lat, lon, float(slat), float(slon))
            if dist <= radius_km:
                seen_uics.add(clean_uic)
                is_pp = clean_uic in _TER_PASTEL_UICS
                results.append({
                    "stop_id": f"StopArea:OCE{clean_uic}",
                    "uic": clean_uic,
                    "stop_name": name,
                    "kind": "station",
                    "is_pastel_plus": is_pp,
                    "fare_zone": "pastel_plus" if is_pp else "ter_ext",
                    "source_label": "Gare TER",
                    "routes": [dict(ter_badge)],
                    "distance": dist,
                })

        if mode == "lio":
            cur.execute("""
                SELECT
                    COALESCE(NULLIF(TRIM(b.lio_stop_name), ''), NULLIF(TRIM(n.stop_name), ''), b.lio_stop_ref) AS stop_name,
                    COALESCE(b.stop_lat, n.stop_lat) AS slat,
                    COALESCE(b.stop_lon, n.stop_lon) AS slon,
                    COALESCE(b.tisseo_stop_id, 'lio_stop:' || b.lio_stop_ref) AS stop_id,
                    ARRAY_REMOVE(ARRAY_AGG(DISTINCT b.line_code), NULL) AS lines
                FROM lio_stops_bridge b
                LEFT JOIN lio_stop_names n ON n.lio_stop_ref = b.lio_stop_ref
                WHERE COALESCE(b.stop_lat, n.stop_lat) IS NOT NULL
                  AND COALESCE(b.stop_lon, n.stop_lon) IS NOT NULL
                  AND COALESCE(b.stop_lat, n.stop_lat) BETWEEN %s AND %s
                  AND COALESCE(b.stop_lon, n.stop_lon) BETWEEN %s AND %s
                GROUP BY 1, 2, 3, 4
            """, (lat - dlat, lat + dlat, lon - dlon, lon + dlon))
            for name, slat, slon, sid, lines in cur.fetchall():
                dist = _haversine_km(lat, lon, float(slat), float(slon))
                if dist <= radius_km:
                    routes = [lio_badge(c) for c in sorted(set(lines or [])) if c][:6]
                    results.append({
                        "stop_id": sid,
                        "stop_name": name,
                        "kind": "lio_stop",
                        "source_label": "Car liO",
                        "routes": routes,
                        "distance": dist,
                    })

            cur.execute("""
                SELECT DISTINCT ON (regexp_replace(lower(trim(stop_name)), '[^a-z0-9]+', ' ', 'g'))
                    lio_stop_ref, stop_name, stop_lat, stop_lon, line_code
                FROM lio_stop_names
                WHERE stop_lat IS NOT NULL AND stop_lon IS NOT NULL
                  AND stop_lat BETWEEN %s AND %s
                  AND stop_lon BETWEEN %s AND %s
                ORDER BY regexp_replace(lower(trim(stop_name)), '[^a-z0-9]+', ' ', 'g'), lio_stop_ref
            """, (lat - dlat, lat + dlat, lon - dlon, lon + dlon))
            for ref, name, slat, slon, line_code in cur.fetchall():
                dist = _haversine_km(lat, lon, float(slat), float(slon))
                if dist <= radius_km:
                    results.append({
                        "stop_id": f"lio_stop:{ref}",
                        "stop_name": name,
                        "kind": "lio_stop",
                        "source_label": "Car liO",
                        "routes": [lio_badge(line_code)] if line_code else [],
                        "distance": dist,
                    })

    try:
        _, _, uic_coords = _get_ter_pastel_station_bridges()
        for uic, default_name in _TER_PASTEL_UICS.items():
            if uic in seen_uics or uic not in (uic_coords or {}):
                continue
            slat, slon = uic_coords[uic]
            dist = _haversine_km(lat, lon, float(slat), float(slon))
            if dist <= radius_km:
                seen_uics.add(uic)
                results.append({
                    "stop_id": f"StopArea:OCE{uic}",
                    "uic": uic,
                    "stop_name": default_name,
                    "kind": "station",
                    "is_pastel_plus": True,
                    "fare_zone": "pastel_plus",
                    "source_label": "Gare TER",
                    "routes": [dict(ter_badge)],
                    "distance": dist,
                })
    except Exception:
        pass
    dedup = {}
    for item in sorted(results, key=lambda x: (x["distance"], 1 if str(x.get("stop_id") or "").startswith("lio_stop:") else 0)):
        key = " ".join("".join(ch if ch.isalnum() else " " for ch in (item["stop_name"] or "").lower()).split())
        if not key:
            continue
        prev = dedup.get(key)
        if not prev:
            dedup[key] = item
        elif str(prev.get("stop_id") or "").startswith("lio_stop:") and not str(item.get("stop_id") or "").startswith("lio_stop:"):
            prev["stop_id"] = item["stop_id"]
        else:
            seen_r = {r["route_short_name"] for r in prev.get("routes") or []}
            for r in item.get("routes") or []:
                if r["route_short_name"] not in seen_r and len(prev["routes"]) < 6:
                    prev["routes"].append(r)
                    seen_r.add(r["route_short_name"])

    out = sorted(dedup.values(), key=lambda x: x["distance"])[:limit]
    return jsonify({"results": out})



@app.route("/api/stop_coords/<path:stop_id>")
def api_stop_coords(stop_id):
    sid = str(stop_id or "").strip()
    if not sid:
        return jsonify({"ok": False, "error": "stop_id manquant"}), 400

    # 1) Gare TER / SNCF (StopArea:OCE..., SNCF:..., uic:..., ou 8 chiffres)
    m_uic = re.search(r"(\d{8})", sid) if (
        sid.startswith(("StopArea:OCE", "SNCF:", "uic:", "UIC:")) or (sid.isdigit() and len(sid) == 8)
    ) else None
    if m_uic:
        uic = m_uic.group(1)
        with _open_lio_db_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT name, stop_lat, stop_lon
                FROM ter_station_names
                WHERE regexp_replace(uic, '[^0-9]', '', 'g') = %s
                  AND stop_lat IS NOT NULL AND stop_lon IS NOT NULL
                LIMIT 1
            """, (uic,))
            row = cur.fetchone()
            if not row:
                cur.execute("""
                    SELECT name, stop_lat, stop_lon
                    FROM sncf_gares_ref
                    WHERE uic = %s
                      AND stop_lat IS NOT NULL AND stop_lon IS NOT NULL
                    LIMIT 1
                """, (uic,))
                row = cur.fetchone()
            if row:
                return jsonify({
                    "ok": True,
                    "stop_id": sid,
                    "stop_name": row[0] or sid,
                    "lat": float(row[1]),
                    "lon": float(row[2]),
                    "source": "sncf_ter",
                })

    # 2) Arrêt de car liO (lio_stop:<ref>)
    if sid.startswith("lio_stop:"):
        ref = sid.split("lio_stop:", 1)[1].strip()
        with _open_lio_db_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT
                    COALESCE(NULLIF(TRIM(b.lio_stop_name), ''), NULLIF(TRIM(n.stop_name), ''), b.lio_stop_ref) AS sname,
                    COALESCE(b.stop_lat, n.stop_lat) AS slat,
                    COALESCE(b.stop_lon, n.stop_lon) AS slon
                FROM lio_stops_bridge b
                LEFT JOIN lio_stop_names n ON n.lio_stop_ref = b.lio_stop_ref
                WHERE b.lio_stop_ref = %s
                  AND COALESCE(b.stop_lat, n.stop_lat) IS NOT NULL
                  AND COALESCE(b.stop_lon, n.stop_lon) IS NOT NULL
                LIMIT 1
            """, (ref,))
            row = cur.fetchone()
            if not row:
                cur.execute("""
                    SELECT stop_name, stop_lat, stop_lon
                    FROM lio_stop_names
                    WHERE lio_stop_ref = %s
                      AND stop_lat IS NOT NULL AND stop_lon IS NOT NULL
                    LIMIT 1
                """, (ref,))
                row = cur.fetchone()
            if row:
                return jsonify({
                    "ok": True,
                    "stop_id": sid,
                    "stop_name": row[0] or sid,
                    "lat": float(row[1]),
                    "lon": float(row[2]),
                    "source": "lio_car",
                })

    # 3) Arrêt Tisséo (index mémoire + groupe d'arrêts)
    _ensure_stop_group_index()
    by_id = _STOP_GROUP_INDEX.get("by_id") or {}
    cand_ids = [sid] + [c for c in (_resolve_stop_group_ids(sid) or []) if c != sid]
    for cid in cand_ids:
        info = by_id.get(cid)
        if info and info.get("coords"):
            lat, lon = info["coords"]
            return jsonify({
                "ok": True,
                "stop_id": sid,
                "stop_name": info.get("stop_name") or sid,
                "lat": float(lat),
                "lon": float(lon),
                "source": "tisseo",
            })

    return jsonify({"ok": False, "error": "Coordonnées introuvables"}), 404


# tousteo-stats-routes
from data.stats import start_metrics_flusher, get_stats_payload, track_metric

def _stats_db_conn():
    if "_open_db_conn" in globals() and callable(globals()["_open_db_conn"]):
        return globals()["_open_db_conn"]()
    import os, psycopg2
    dsn = os.environ.get("DATABASE_URL", "")
    if not dsn:
        raise RuntimeError("DATABASE_URL missing")
    return psycopg2.connect(dsn)

try:
    start_metrics_flusher(_stats_db_conn, interval_sec=5)
except Exception as _stats_err:
    app.logger.warning("metrics flusher disabled: %s", _stats_err)

@app.route("/stats")
def stats_page():
    return render_template("stats.html", version=(_WEB_SVC.current_asset_tag() if "_WEB_SVC" in globals() else BOOT_ASSET_TAG))

@app.route("/api/stats/event", methods=["POST"])
def api_stats_event():
    data = request.get_json(silent=True) or {}
    ev = str(data.get("event") or "").strip().lower()
    dim = str(data.get("dimension") or "").strip().lower()
    if ev == "favorite_add":
        if dim not in ("tisseo", "station", "lio", "street"):
            dim = "tisseo"
        _safe_track("favorite_add", dim)
    elif ev in ("alert_view", "location_search"):
        _safe_track(ev)
    else:
        return jsonify({"ok": False, "error": "unsupported_event"}), 400
    resp = jsonify({"ok": True})
    resp.headers["Cache-Control"] = "no-store"
    return resp

@app.route("/api/stats")
def api_stats():
    gran = request.args.get("granularity", "day")
    try:
        with _stats_db_conn() as conn:
            payload = get_stats_payload(conn, granularity=gran, flush_first=True)
    except Exception as exc:
        app.logger.exception("api_stats failed")
        return jsonify({"error": "stats_unavailable", "detail": str(exc)}), 503
    resp = jsonify(payload)
    resp.headers["Cache-Control"] = "no-store"
    return resp


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=8000, debug=FLASK_DEBUG)
