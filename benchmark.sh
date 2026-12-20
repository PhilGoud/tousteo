#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:2015}"
SKIP_DEBUG=0
CONCURRENCY=8
LOAD_ROUNDS=8

for arg in "$@"; do
  case "$arg" in
    --no-debug|--fast) SKIP_DEBUG=1 ;;
    --url=*) BASE_URL="${arg#*=}" ;;
    --concurrency=*) CONCURRENCY="${arg#*=}" ;;
    --rounds=*) LOAD_ROUNDS="${arg#*=}" ;;
    -h|--help)
      echo "Usage: $0 [--url=http://127.0.0.1:2015] [--no-debug|--fast] [--concurrency=8] [--rounds=8]"
      exit 0
      ;;
    http://*|https://*) BASE_URL="$arg" ;;
    *) echo "Option inconnue : $arg" >&2; exit 2 ;;
  esac
done

export BASE_URL SKIP_DEBUG CONCURRENCY LOAD_ROUNDS

python3 - << 'PYEOF'
import concurrent.futures
import datetime
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = os.environ["BASE_URL"].rstrip("/")
SKIP_DEBUG = os.environ.get("SKIP_DEBUG", "0") == "1"
CONCURRENCY = max(1, int(os.environ.get("CONCURRENCY", "8")))
LOAD_ROUNDS = max(1, int(os.environ.get("LOAD_ROUNDS", "8")))

errors_total = 0

def call(path, headers=None, timeout=30):
    req = urllib.request.Request(BASE + path, headers=headers or {})
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read()
            dt = (time.perf_counter() - t0) * 1000.0
            return r.status, dt, {k.lower(): v for k, v in r.headers.items()}, body
    except urllib.error.HTTPError as e:
        dt = (time.perf_counter() - t0) * 1000.0
        return e.code, dt, {k.lower(): v for k, v in e.headers.items()}, e.read()
    except Exception as e:
        dt = (time.perf_counter() - t0) * 1000.0
        return 0, dt, {}, str(e).encode("utf-8")

def check_ok(status, allowed=(200,)):
    global errors_total
    if status not in allowed:
        errors_total += 1
        return False
    return True

def percentile(values, p):
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int(round((p / 100.0) * (len(s) - 1)))))
    return s[idx]

def resolve_stop(query, fallback_id, fallback_name):
    st, _, _, body = call("/api/search?q=" + urllib.parse.quote(query))
    if st == 200:
        try:
            for it in json.loads(body.decode("utf-8")):
                if it.get("kind") != "street" and it.get("stop_id"):
                    return it["stop_id"], it.get("stop_name") or fallback_name
        except Exception:
            pass
    return fallback_id, fallback_name

print(f"Benchmark Toustéo -> {BASE} ({datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')})")

jj_id, jj_name = resolve_stop("Jean Jaurès", "stop_area:SA_1707", "Jean Jaurès")
ar_id, ar_name = resolve_stop("Arènes", "stop_area:SA_364", "Arènes")
mo_id, mo_name = resolve_stop("Morbihan", "stop_area:SA_1556", "Morbihan")
ma_id, ma_name = resolve_stop("Marengo-SNCF", "stop_area:SA_1136", "Marengo-SNCF")
print(f"Arrêts cibles : {jj_name} ({jj_id}) | {ar_name} ({ar_id}) | {mo_name} ({mo_id})\n")

print("=== 1. ASSETS STATIQUES (Gzip + ETag / 304) ===")
for path in ("/", "/style.css", "/script.js", "/manifest.json", "/sw.js"):
    st, dt, hdrs, body = call(path, {"Accept-Encoding": "gzip"})
    check_ok(st, (200,))
    enc = hdrs.get("content-encoding", "-")
    etag = hdrs.get("etag", "-")
    line = f"{path:16} -> {st:3d} | {dt:6.1f} ms | enc={enc:4} | size={len(body):7d} B"
    if etag != "-":
        st2, dt2, _, _ = call(path, {"Accept-Encoding": "gzip", "If-None-Match": etag})
        check_ok(st2, (304,))
        line += f" | 304={st2} ({dt2:4.1f} ms)"
    print(line)

print("\n=== 2. RECHERCHE MÉMOIRE (/api/search, /api/search_stops, /api/search_streets) ===")
for path in (
    "/api/search?q=jean+jaures",
    "/api/search?q=avenue+de+toulouse",
    "/api/search_stops?q=arenes",
    "/api/search_streets?q=alsace",
    "/api/search_pastel?q=colomiers+lycee",
    "/api/itinerary/destinations?q=castres&mode=lio",
    "/api/search_pastel?q=saint+agne",
    "/api/search_pastel?q=gare+routiere",
):
    res_parts = []
    for p in (1, 2):
        st, dt, _, body = call(path)
        check_ok(st, (200,))
        n = len(json.loads(body.decode("utf-8"))) if st == 200 else -1
        res_parts.append(f"p{p}={st} ({dt:5.1f} ms, n={n})")
    print(f"{path:36} -> " + " | ".join(res_parts))

print("\n=== 3. ARRÊTS, LIGNES, HORAIRES & ALERTES ===")
for path in (
    f"/api/stop_routes/{urllib.parse.quote(jj_id)}",
    f"/api/stop_schedules/{urllib.parse.quote(jj_id)}",
    "/api/alerts",
    "/api/crowd_alerts",
):
    st1, dt1, _, _ = call(path, {"Accept-Encoding": "gzip"})
    st2, dt2, _, _ = call(path, {"Accept-Encoding": "gzip"})
    check_ok(st1, (200,))
    check_ok(st2, (200,))
    print(f"{path:42} -> p1={st1} ({dt1:6.1f} ms) | p2={st2} ({dt2:5.1f} ms)")

st1, dt1, hdrs1, body1 = call("/api/stops_geo", {"Accept-Encoding": "gzip"})
check_ok(st1, (200,))
etag_geo = hdrs1.get("etag", "")
enc_geo = hdrs1.get("content-encoding", "-")
st2, dt2, _, _ = call("/api/stops_geo", {"Accept-Encoding": "gzip", "If-None-Match": etag_geo})
check_ok(st2, (304, 200))
print(f"{'/api/stops_geo':42} -> p1={st1} ({dt1:6.1f} ms, enc={enc_geo}, {len(body1)} B) | ETag={st2} ({dt2:5.1f} ms)")

print("\n=== 4. ITINÉRAIRES (/api/route) ===")
now_ts = int(time.time())
today_9h = int(datetime.datetime.now().replace(hour=9, minute=0, second=0, microsecond=0).timestamp())
route_tests = [
    (f"{jj_name} -> {ar_name} (09:00)", jj_id, ar_id, today_9h, 2),
    (f"{jj_name} -> {mo_name} (09:00)", jj_id, mo_id, today_9h, 3),
    (f"{jj_name} -> {mo_name} (now)",   jj_id, mo_id, now_ts,   1),
]
for label, f_id, t_id, dep_ts, passes in route_tests:
    qs = urllib.parse.urlencode({"from_stop_id": f_id, "to_stop_id": t_id, "depart_ts": dep_ts})
    for p in range(1, passes + 1):
        st, dt, hdrs, body = call(f"/api/route?{qs}")
        check_ok(st, (200,))
        data = json.loads(body.decode("utf-8")) if st == 200 else {}
        routes = data.get("routes") or []
        legs = [" -> ".join(l.get("route_name", "?") for l in (rt.get("legs") or [])) for rt in routes]
        cache_hdr = hdrs.get("x-route-cache", "MISS")
        print(f"[p{p}] {label:32} -> {st} | {dt:6.1f} ms | cache={cache_hdr:4} | routes={len(routes)} | {legs}")

print("\n=== 4bis. SOURCES & MODES (TISSÉO / TER / LIO CARS) ===")
def _count_rt_theo(items):
    rt = theo = 0
    for it in (items or []):
        if not isinstance(it, dict):
            continue
        if it.get("is_realtime") is True or it.get("source") in ("gtfs_rt", "sncf_ter"):
            rt += 1
        else:
            theo += 1
    return rt, theo

# Tisséo board
st_b, dt_b, _, body_b = call(f"/api/stop_board/{urllib.parse.quote(jj_id)}?limit=30")
check_ok(st_b, (200,))
db_b = json.loads(body_b.decode("utf-8")) if st_b == 200 else {}
rt_b, theo_b = _count_rt_theo(db_b.get("schedules"))
print(f"Tisséo board ({jj_id})          -> {st_b} | {dt_b:6.1f} ms | n={len(db_b.get('schedules') or [])} (rt={rt_b}, theo={theo_b})")

# TER / Pastel+
st_ts, dt_ts, _, body_ts = call("/api/ter_pastel/stations")
check_ok(st_ts, (200, 404, 503))
d_ts = json.loads(body_ts.decode("utf-8")) if st_ts == 200 else {}
print(f"TER stations (/api/ter_pastel)    -> {st_ts} | {dt_ts:6.1f} ms | count={d_ts.get('count', '-')}")

st_tb, dt_tb, _, body_tb = call("/api/stop_board/StopArea:OCE87611004?limit=30")
check_ok(st_tb, (200,))
d_tb = json.loads(body_tb.decode("utf-8")) if st_tb == 200 else {}
ter_scheds = [x for x in (d_tb.get("schedules") or []) if x.get("source") == "sncf_ter"]
zones = {}
for x in ter_scheds:
    z = x.get("fare_zone") or "unknown"
    zones[z] = zones.get(z, 0) + 1
print(f"TER board (Matabiau)              -> {st_tb} | {dt_tb:6.1f} ms | ter={len(ter_scheds)} zones={zones}")

qs_p = urllib.parse.urlencode({"from_stop_id": jj_id, "to_stop_id": ar_id, "depart_ts": now_ts})
st_rp, dt_rp, _, body_rp = call(f"/api/route_pastel?{qs_p}")
check_ok(st_rp, (200, 404))
d_rp = json.loads(body_rp.decode("utf-8")) if st_rp == 200 else {}
print(f"Itinéraire Pastel+ (/api/route_p) -> {st_rp} | {dt_rp:6.1f} ms | routes={len(d_rp.get('routes') or [])}")

# liO cars
st_ls, dt_ls, _, body_ls = call("/api/lio/status")
check_ok(st_ls, (200, 404))
d_ls = json.loads(body_ls.decode("utf-8")) if st_ls == 200 else {}
print(f"liO status (/api/lio/status)      -> {st_ls} | {dt_ls:6.1f} ms | status={d_ls.get('status', '-')} deps={d_ls.get('departures_count', '-')}")

st_ld, dt_ld, _, body_ld = call("/api/lio/departures?stop_ids=stop_area:SA_975&limit=10&horizon_sec=86400")
check_ok(st_ld, (200, 404))
d_ld = json.loads(body_ld.decode("utf-8")) if st_ld == 200 else {}
ld_items = d_ld.get("items") or []
print(f"liO départs (SA_975, dim. théo)  -> {st_ld} | {dt_ld:6.1f} ms | count={d_ld.get('count', len(ld_items))}")


# Itinéraires théoriques J+1 (demain 08:30) : Pastel+ (Colomiers) & liO régional (Castres)
tmr_830 = int((datetime.datetime.now() + datetime.timedelta(days=1)).replace(hour=8, minute=30, second=0, microsecond=0).timestamp())
qs_j1_pp = urllib.parse.urlencode({"from_stop_id": jj_id, "to_stop_id": "StopArea:OCE87611467", "depart_ts": tmr_830})
st_j1p, dt_j1p, _, body_j1p = call(f"/api/route_pastel?{qs_j1_pp}")
check_ok(st_j1p, (200,))
d_j1p = json.loads(body_j1p.decode("utf-8")) if st_j1p == 200 else {}
legs_j1p = [" -> ".join(l.get("route_name", "?") for l in (rt.get("legs") or [])) for rt in (d_j1p.get("routes") or [])]
print(f"Itinéraire J+1 Pastel+ (Colomiers)-> {st_j1p} | {dt_j1p:6.1f} ms | routes={len(d_j1p.get('routes') or [])} | {legs_j1p}")

qs_j1_lio = urllib.parse.urlencode({"from_stop_id": jj_id, "to_stop_id": "StopArea:OCE87615468", "depart_ts": tmr_830})
st_j1l, dt_j1l, _, body_j1l = call(f"/api/route_lio?{qs_j1_lio}")
check_ok(st_j1l, (200,))
d_j1l = json.loads(body_j1l.decode("utf-8")) if st_j1l == 200 else {}
legs_j1l = [" -> ".join(l.get("route_name", "?") for l in (rt.get("legs") or [])) for rt in (d_j1l.get("routes") or [])]
print(f"Itinéraire J+1 liO (Castres)      -> {st_j1l} | {dt_j1l:6.1f} ms | routes={len(d_j1l.get('routes') or [])} | {legs_j1l}")


# Séparation stricte Tisséo / SNCF : Marengo-SNCF ne doit contenir aucun TER
st_mb, dt_mb, _, body_mb = call(f"/api/stop_board/{urllib.parse.quote(ma_id)}?limit=30")
check_ok(st_mb, (200,))
d_mb = json.loads(body_mb.decode("utf-8")) if st_mb == 200 else {}
ter_in_tisseo = sum(1 for x in (d_mb.get("schedules") or []) if x.get("source") == "sncf_ter")
if ter_in_tisseo != 0:
    errors_total += 1
print(f"Séparation board ({ma_name})   -> {st_mb} | {dt_mb:6.1f} ms | ter_dans_tisseo={ter_in_tisseo} (attendu=0)")

# Trajet rapide à pied entre deux arrêts d'un même pôle (Marengo Tisséo -> Matabiau SNCF)
qs_walk = urllib.parse.urlencode({"from_stop_id": ma_id, "to_stop_id": "StopArea:OCE87611004", "depart_ts": now_ts})
st_wk, dt_wk, _, body_wk = call(f"/api/route_pastel?{qs_walk}")
check_ok(st_wk, (200,))
d_wk = json.loads(body_wk.decode("utf-8")) if st_wk == 200 else {}
wk_legs = [" -> ".join(l.get("route_name", "?") for l in (rt.get("legs") or [])) for rt in (d_wk.get("routes") or [])]
print(f"Trajet à pied (Marengo->Matabiau) -> {st_wk} | {dt_wk:6.1f} ms | routes={len(wk_legs)} | {wk_legs}")

# Itinéraire J+1 liO multi-correspondances : Morbihan -> Castres (demain 13:54)
tmr_1354 = int((datetime.datetime.now() + datetime.timedelta(days=1)).replace(hour=13, minute=54, second=0, microsecond=0).timestamp())
qs_mc = urllib.parse.urlencode({"from_stop_id": mo_id, "to_stop_id": "StopArea:OCE87615468", "depart_ts": tmr_1354})
st_mc, dt_mc, _, body_mc = call(f"/api/route_lio?{qs_mc}")
check_ok(st_mc, (200,))
d_mc = json.loads(body_mc.decode("utf-8")) if st_mc == 200 else {}
legs_mc = [" -> ".join(l.get("route_name", "?") for l in (rt.get("legs") or [])) for rt in (d_mc.get("routes") or [])]
if not legs_mc:
    errors_total += 1
print(f"Itinéraire J+1 liO (Morb->Castres)-> {st_mc} | {dt_mc:6.1f} ms | routes={len(legs_mc)} | {legs_mc}")

# Timelines (/api/trip/<trip_id>) : Tisséo + TER (100% DB)
tisseo_tid = next((x.get("trip_id") for x in (db_b.get("schedules") or []) if x.get("trip_id")), "")
if tisseo_tid:
    st_t1, dt_t1, _, body_t1 = call("/api/trip/" + urllib.parse.quote(tisseo_tid, safe=""))
    check_ok(st_t1, (200,))
    n_t1 = len(json.loads(body_t1.decode("utf-8"))) if st_t1 == 200 else 0
    if n_t1 < 2:
        errors_total += 1
    print(f"Timeline Tisséo (/api/trip)       -> {st_t1} | {dt_t1:6.1f} ms | stops={n_t1}")

ter_tid = next((x.get("trip_id") for x in ter_scheds if x.get("trip_id")), "")
if ter_tid:
    st_t2, dt_t2, _, body_t2 = call("/api/trip/" + urllib.parse.quote(ter_tid, safe=""))
    check_ok(st_t2, (200,))
    n_t2 = len(json.loads(body_t2.decode("utf-8"))) if st_t2 == 200 else 0
    if n_t2 < 2:
        errors_total += 1
    print(f"Timeline TER (/api/trip)          -> {st_t2} | {dt_t2:6.1f} ms | stops={n_t2}")


# Contrôles recherche : Saint-Agne (Pastel+ présent, hors-périmètre absent) & Gare Routière liO
st_sa, dt_sa, _, body_sa = call("/api/search_pastel?q=saint+agne")
check_ok(st_sa, (200,))
sa_items = json.loads(body_sa.decode("utf-8")) if st_sa == 200 else []
has_sa_station = any(x.get("kind") == "station" and x.get("uic") == "87611301" for x in sa_items)
has_marmagne = any("marmagne" in (x.get("stop_name") or "").lower() for x in sa_items)
if not has_sa_station or has_marmagne:
    errors_total += 1
print(f"Recherche Saint-Agne (scope)      -> {st_sa} | {dt_sa:6.1f} ms | gare_pastel={has_sa_station} hors_zone={has_marmagne}")

st_gr, dt_gr, _, body_gr = call("/api/search_pastel?q=gare+routiere")
check_ok(st_gr, (200,))
gr_items = json.loads(body_gr.decode("utf-8")) if st_gr == 200 else []
has_gr_lio = any(x.get("kind") == "lio_stop" and "3102001" in (x.get("stop_id") or "") for x in gr_items)
if not has_gr_lio:
    errors_total += 1
print(f"Recherche Gare Routière (liO)     -> {st_gr} | {dt_gr:6.1f} ms | lio_stop={has_gr_lio}")

# Board + Timeline + Display Gare Routière liO (aucun faux départ vers Toulouse)
lio_gr_id = "lio_stop:LIO:ScheduledStopPoint:3102001"
st_lb, dt_lb, _, body_lb = call("/api/stop_board/" + urllib.parse.quote(lio_gr_id, safe="") + "?limit=20")
check_ok(st_lb, (200,))
d_lb = json.loads(body_lb.decode("utf-8")) if st_lb == 200 else {}
lb_scheds = d_lb.get("schedules") or []
bad_toulouse_dir = [x for x in lb_scheds if "toulouse" in (x.get("last_stop_name") or "").lower()]
if bad_toulouse_dir:
    errors_total += 1
print(f"liO board (Gare Routière)         -> {st_lb} | {dt_lb:6.1f} ms | n={len(lb_scheds)} faux_toulouse={len(bad_toulouse_dir)}")

lio_tid = next((x.get("trip_id") for x in lb_scheds if x.get("trip_id")), "")
if lio_tid:
    st_t3, dt_t3, _, body_t3 = call("/api/trip/" + urllib.parse.quote(lio_tid, safe=""))
    check_ok(st_t3, (200,))
    t3_stops = json.loads(body_t3.decode("utf-8")) if st_t3 == 200 else []
    dup_adj = sum(1 for i in range(1, len(t3_stops)) if t3_stops[i].get("stop_name") == t3_stops[i - 1].get("stop_name"))
    if len(t3_stops) < 2 or dup_adj > 0:
        errors_total += 1
    print(f"Timeline Car liO (/api/trip)      -> {st_t3} | {dt_t3:6.1f} ms | stops={len(t3_stops)} dup_adj={dup_adj}")

# Prévisualisations favoris (/api/stop_schedules) + titres /display pour SNCF & liO
st_fm, dt_fm, hdr_fm, body_fm = call("/api/stop_schedules/" + urllib.parse.quote("StopArea:OCE87611004", safe=""))
check_ok(st_fm, (200,))
fm_cnt = len(json.loads(body_fm.decode("utf-8"))) if st_fm == 200 else 0
if fm_cnt == 0 and not hdr_fm.get("x-next-theoretical"):
    errors_total += 1
print(f"Aperçu favori TER (Matabiau)      -> {st_fm} | {dt_fm:6.1f} ms | n={fm_cnt} theo={bool(hdr_fm.get('x-next-theoretical'))}")

import re as _re_bm
for disp_sid, exp_h1, lbl_d in (
    ("StopArea:OCE87615468", "Castres", "Castres"),
    (lio_gr_id, "TOULOUSE - Gare Routière", "Gare Routière liO"),
):
    st_dp, dt_dp, _, body_dp = call("/display/" + urllib.parse.quote(disp_sid, safe=""))
    check_ok(st_dp, (200,))
    m_h1 = _re_bm.search(r"<h1>(.*?)</h1>", body_dp.decode("utf-8", errors="ignore")) if st_dp == 200 else None
    got_h1 = m_h1.group(1) if m_h1 else ""
    if got_h1 != exp_h1:
        errors_total += 1
    print(f"Display H1 ({lbl_d:17})    -> {st_dp} | {dt_dp:6.1f} ms | h1={got_h1!r}")

print("\n=== 5. DIAGNOSTIC POSTGRESQL (/api/debug/*) ===")
st_ds, dt_ds, _, body_ds = call("/api/debug/stops?q=jaures")
check_ok(st_ds, (200,))
d_ds = json.loads(body_ds.decode("utf-8")) if st_ds == 200 else {}
print(f"/api/debug/stops -> {st_ds} | {dt_ds:6.1f} ms | ok={d_ds.get('ok')} | n={len(d_ds.get('results') or [])}")

if SKIP_DEBUG:
    print("/api/debug/check -> ignoré (--no-debug)")
else:
    st_dc, dt_dc, _, body_dc = call(f"/api/debug/check?stop_id={urllib.parse.quote(jj_id)}&line=A", timeout=45)
    check_ok(st_dc, (200,))
    d_dc = json.loads(body_dc.decode("utf-8")) if st_dc == 200 else {}
    print(f"/api/debug/check -> {st_dc} | {dt_dc:6.1f} ms | ok={d_dc.get('ok')} | verdict={(d_dc.get('verdict') or {}).get('status')}")

print(f"\n=== 6. CHARGE PARALLÈLE ({5 * LOAD_ROUNDS} requêtes / {CONCURRENCY} threads) ===")
mix = [
    "/api/search?q=purpan",
    f"/api/stop_routes/{urllib.parse.quote(jj_id)}",
    f"/api/stop_schedules/{urllib.parse.quote(jj_id)}",
    "/api/crowd_alerts",
    "/api/stops_geo",
] * LOAD_ROUNDS

t_all = time.perf_counter()
with concurrent.futures.ThreadPoolExecutor(max_workers=CONCURRENCY) as ex:
    results = list(ex.map(lambda u: call(u, {"Accept-Encoding": "gzip"}), mix))
total_ms = (time.perf_counter() - t_all) * 1000.0
load_errs = [r for r in results if r[0] != 200]
errors_total += len(load_errs)
dts = [r[1] for r in results]
rps = (len(results) / (total_ms / 1000.0)) if total_ms > 0 else 0.0
print(
    f"{len(results)} req en {total_ms:.1f} ms ({rps:.1f} req/s) | "
    f"erreurs={len(load_errs)} | min={min(dts):.1f} ms | moy={sum(dts)/len(dts):.1f} ms | "
    f"p95={percentile(dts, 95):.1f} ms | max={max(dts):.1f} ms"
)

print(f"\n=== RÉSUMÉ ===\nErreurs totales : {errors_total}")
sys.exit(1 if errors_total > 0 else 0)
PYEOF
