#!/usr/bin/env bash
set -euo pipefail

python3 -B - <<'PY'
import ast
import sys
from pathlib import Path

critical = [
    ("app.py", {"app"}),
    ("webserver.py", {"WebServer"}),
    ("data/render_stop.py", {"StopRenderer", "StopsGeoCache"}),
    ("data/lio_cars.py", {"ensure_lio_schema"}),
    ("data/tisseo.py", {"ensure_tisseo_schema"}),
]
for rel, req in critical:
    p = Path("/app") / rel
    if not p.is_file():
        print(f"[entrypoint][FATAL] Fichier absent : {p}", file=sys.stderr)
        sys.exit(1)
    src = p.read_text(encoding="utf-8")
    tree = ast.parse(src, filename=str(p))
    names = {n.name for n in tree.body if hasattr(n, "name")} | {
        t.id for n in tree.body if isinstance(n, ast.Assign) for t in n.targets if isinstance(t, ast.Name)
    }
    miss = req - names
    if miss:
        print(f"[entrypoint][FATAL] {rel} tronqué — symboles manquants : {sorted(miss)}", file=sys.stderr)
        sys.exit(1)
PY

exec "$@"
