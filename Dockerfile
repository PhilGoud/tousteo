FROM python:3.11-slim

WORKDIR /app

ENV TZ="Europe/Paris"
RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

RUN python3 -c "import urllib.request; urllib.request.urlretrieve('https://geo.api.gouv.fr/departements/31/communes?format=geojson&geometry=contour', '/app/communes_31.geojson')" || \
    python3 -c "import urllib.request; urllib.request.urlretrieve('https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/departements/31-haute-garonne/communes-31-haute-garonne.geojson', '/app/communes_31.geojson')" || true

COPY . .

RUN chmod +x /app/sync_gtfs.sh /app/sync_ban_31.sh /app/scripts/container_entrypoint.sh 2>/dev/null || true

ENV GUNICORN_PRELOAD="1"
ENTRYPOINT ["/app/scripts/container_entrypoint.sh"]
CMD ["gunicorn", "--preload", "--worker-class", "gthread", "--bind", "0.0.0.0:8000", "--workers", "4", "--threads", "6", "--max-requests", "4000", "--max-requests-jitter", "400", "--timeout", "60", "--graceful-timeout", "25", "--keep-alive", "5", "--access-logfile", "/dev/null", "--log-level", "error", "app:app"]
