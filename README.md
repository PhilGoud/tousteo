<img src="https://i.imgur.com/RXmeCK3.png" alt="Icône Toustéo" width="250" /> 
# Toustéo

Application web et PWA légère permettant de consulter en temps réel les prochains passages, calculer un itinéraire, suivre les véhicules en direct et consulter l'info-trafic du réseau **Toustéo** (Toulouse et sa région), avec prise en charge multimodale **TER Pastel+ / liO** (filtrage strict SNCF TER) et **cars régionaux liO**.

## Aperçu

| Accueil (Favoris & Récents) | Vue arrêt (Jean Jaurès) |
| :---: | :---: |
| ![Home avec favoris et récents](https://i.imgur.com/rH7L4i6.png) | ![Vue arrêt Jean Jaurès](https://i.imgur.com/SUKCUBy.png) |

| Suivi de véhicule en direct | Mode panneau (`/display`) |
| :---: | :---: |
| ![Vue tracking de véhicule](https://i.imgur.com/XSmjXwb.png) | ![Vue panneau](https://i.imgur.com/Ne4miKu.png) |

## Fonctionnalités

- **Prochains passages en temps réel** : recherche d'arrêt par nom ou géolocalisation (avec regroupement des arrêts/quais à proximité et insertion directe dans l'itinéraire), filtrage interactif par ligne, indicateur d'arrivée imminente et affichage des retards avec tri réel.
- **Calcul d'itinéraire multimodal** : recherche de trajets entre deux arrêts (Tisséo, TER Pastel+, gares régionales liO et cars liO) avec sélection rapide de l'arrêt de départ via la géolocalisation / modale des arrêts à proximité, horaires de départ/arrivée et détail des correspondances.
- **Filtrage strict TER** : exclusion des trains grandes lignes non-TER (TGV INOUI, OUIGO, Intercités) afin de ne conserver que les dessertes régionales TER et le périmètre Pastel+ / liO.
- **Suivi des véhicules en direct** : timeline dynamique de la course pour les bus, trams (Citadis), métros (via `metro_schedule`), trains TER et cars liO, avec position estimée, tolérance adaptée par mode et recentrage automatique.
- **Info-Trafic & Alertes communautaires** : filtrage par badges de lignes (automatique selon l'arrêt sélectionné), bandeau défilant en mode panneau, signalements/confirmations communautaires (`crowd_alerts`) et **indicateur point rouge quasi temps réel** (sondage 30 s, anti-cache, `focus`/`visibilitychange` et hooks modale) sur le bouton `#btn-home-crowd-alert`.
- **Mode Panneau (`/display/<stop_id>`)** : affichage plein écran pensé pour les écrans dédiés, avec indication du quai et conservation des lignes filtrées dans l'URL.
- **Partage & Retours (Gotify)** : partage rapide d'un arrêt ou d'une vue et envoi de retours/suggestions vers un serveur **Gotify** lorsqu'il est configuré.
- **PWA** : installable sur mobile et desktop avec mise en cache des ressources statiques (Gzip + ETag/304), gestion de version (`?v=...`) et rechargement propre lors des mises à jour du Service Worker.

## Architecture (v41)

- `app.py` : point d'entrée Flask et orchestration des services.
- `webserver.py` : couche HTTP, cache mémoire des assets, minification, ETag/304, Gzip, tag de version et intégration Gotify.
- `data/sync.py` : orchestration globale des synchronisations, verrous/threads RT, préchauffages et endpoints asynchrones (`?async=1`, dont `/api/ter/sync`, `/api/tisseo/sync_rt`, `/api/lio/sync`, `/api/admin/refresh_static`).
- `data/itinerary.py` : moteur d'itinéraires multimodal et pontage des pôles UIC/Tisséo.
- `data/render_stop.py` : rendu des routes, horaires, tableaux de bord (`/api/stop_board`), en-têtes théoriques, `/display` et cache géo (`/api/stops_geo`).
- `data/search.py` : indexation RAM et recherche unifiée (arrêts, rues BAN 31, gares SNCF/liO, cars liO).
- `data/alerts.py` : alertes Tisséo GTFS-RT et alertes communautaires.
- `data/debug.py` : diagnostic `/debug` et rapports Gotify anti-spam.
- `data/tisseo.py`, `data/lio_ter.py`, `data/lio_cars.py` : connecteurs et traitements dédiés par source.

### Résilience, sauvegardes & non-régression

- `scripts/lib_gotify.sh` : helper d'alerte Gotify non bloquant partagé (sans fuite de secret).
- `scripts/integrity_guard.sh` : validation AST, contrats de symboles et SHA-256 des 11 modules Python (`--seal`, `--check`, `--verify-or-heal` avec snapshots dans `.security/clean_snapshots/`).
- `scripts/container_entrypoint.sh` : garde-fou de pré-boot avant `gunicorn --preload`.
- `scripts/db_backup.sh` : dumps compressés vérifiés (`pg_dump -Fc`, rétention 7 jours dans `/DATA/backups/tousteo`, `--restore`).
- `deploy.sh` : déploiement verrouillé (`flock`), bump `?v=...`, rebuild et attente active du préchauffage HTTP.
- `crash-test.sh` : batterie de non-régression (syntaxe, AST/SHA-256, auto-guérison en sandbox, état conteneurs/PostgreSQL, smoke-tests HTTP, et `--full` avec `benchmark.sh --no-debug`).
- `/usr/local/bin/tousteo-watchdog.sh` : watchdog hôte (sans montage `docker.sock` dans Compose) avec sonde HTTP + seuil d'échecs, anti-spam Gotify et contrôle disque.

## API, sources de données & exploitation

Toustéo repose sur des flux open data publics (synchronisés en arrière-plan vers PostgreSQL + index RAM) et expose une API HTTP interne consommée par la PWA et les écrans `/display`.

### Sources externes & adresses

| Source / Domaine | Adresse / Flux type | Mode d'ingestion | Exploitation dans Toustéo |
| :--- | :--- | :--- | :--- |
| **Tisséo GTFS-RT** | `https://api.tisseo.fr/opendata/gtfsrt/GtfsRt.json` (`GTFS_RT_URL`) | Polling périodique (`sync_all.sh --rt-only`) | Retards, suppressions, positions/alertes temps réel fusionnées avec les horaires théoriques. |
| **Tisséo GTFS statique** | Jeux GTFS open data Tisséo (arrêts, lignes, `calendar.txt`, `calendar_dates.txt`) | Batch quotidien (`sync_all.sh --all`) | Référentiel métro, tram, bus, correspondances et calcul d'itinéraire. |
| **SNCF TER / liO Rail** | Flux GTFS / GTFS-RT régionaux TER Occitanie (`data/lio_ter.py`) | Batch + RT (`--ter` / `--rt-only`) | Dessertes régionales avec filtrage strict (exclusion TGV INOUI, OUIGO, Intercités) et pontage UIC. |
| **liO Cars régionaux** | Jeux open data cars interurbains Occitanie (`data/lio_cars.py`) | Batch (`--lio-cars` / `--all`) | Recherche d'arrêts, horaires et suivi multimodal hors périmètre urbain. |
| **BAN 31 (Adresses)** | Base Adresse Nationale — Haute-Garonne (`data/search.py`) | Batch (`--ban` / `--all`) | Recherche unifiée (arrêts, pôles, rues/adresses) et aide à la géolocalisation. |
| **Contours communes 31** | `https://geo.api.gouv.fr/departements/31/communes?format=geojson&geometry=contour` | Build Docker (`Dockerfile`) | Filtrage géographique et repères territoriaux côté serveur/carte. |
| **Gotify (optionnel)** | `${GOTIFY_URL}` + `GOTIFY_TOKEN` (`scripts/lib_gotify.sh`) | Sortie asynchrone non bloquante | Retours utilisateurs depuis l'UI, rapports `/debug` et alertes watchdog anti-spam. |

### Endpoints API internes (application)

- `GET /api/alerts` : alertes réseau (Tisséo GTFS-RT / info-trafic) ; utilisé par la sonde HTTP du watchdog et les vues info-trafic.
- `GET /api/crowd_alerts` : signalements et confirmations communautaires ; interrogé en anti-cache toutes les 30 s (et sur `focus`/`visibilitychange`/hooks modale) pour piloter le point rouge de `#btn-home-crowd-alert`.
- `GET /api/stop_board` : tableau de bord d'un arrêt (prochains passages, retards, filtres lignes) avec agrégation SQL, single-flight et SWR.
- `GET /api/stops_geo` : cache géographique des arrêts pour la proximité et l'insertion rapide dans l'itinéraire.
- `GET /api/tisseo/status`, `GET /api/lio/status` : états de fraîcheur et de synchronisation des connecteurs.
- `POST /api/ter/sync`, `POST /api/tisseo/sync_rt`, `POST /api/lio/sync`, `POST /api/admin/refresh_static` : déclencheurs asynchrones (`?async=1`) protégés par verrous pour éviter les chevauchements.

### Exploitation, verrous & garde-fous

- **Anti-purge** : les synchronisations rejettent ou isolent les extractions vides afin de ne pas vider les tables PostgreSQL en cas d'indisponibilité amont.
- **Concurrence** : verrous consultatifs PostgreSQL (`pg_advisory_lock`) par domaine + `flock` non empilables sur les jobs.
- **Performance** : SWR / single-flight côté rendu, cache mémoire + Gzip/ETag côté `webserver.py`, et recyclage doux des workers Gunicorn (`--max-requests 4000 --max-requests-jitter 400`).

## Démarrage rapide

### Via Docker Compose (image Docker Hub + PostgreSQL — recommandé)

Crée un fichier `docker-compose.yml` (et un fichier `.env` si tu souhaites externaliser tes identifiants et tokens) :

```yaml
services:
  tousteo-db:
    image: postgres:16-alpine
    container_name: tousteo-db
    restart: unless-stopped
    environment:
      - POSTGRES_DB=tousteo
      - POSTGRES_USER=tousteo
      - POSTGRES_PASSWORD=change_me_db_password
      - TZ=Europe/Paris
    volumes:
      - ./pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 10s
      timeout: 5s
      retries: 5

  tousteo:
    image: philgoud/tousteo:v41
    container_name: tousteo
    restart: unless-stopped
    depends_on:
      tousteo-db:
        condition: service_healthy
    ports:
      - "2016:8000"
    environment:
      - TZ=Europe/Paris
      - LOG_LEVEL=INFO
      - PG_POOL_MAX=16
      - DATA_DIR=/app/data
      - TMP_DIR=/app/tmp
      - DATABASE_URL=postgresql://tousteo:change_me_db_password@tousteo-db:5432/tousteo
      - GTFS_RT_URL=https://api.tisseo.fr/opendata/gtfsrt/GtfsRt.json
      - CACHE_DURATION=60
      - HTTP_TIMEOUT=15
      - NEARBY_STOPS_LIMIT=5
      - SEARCH_LIMIT=20
      - SCHEDULES_LIMIT=150
      # Optionnel : retours utilisateurs via Gotify
      - GOTIFY_URL=https://gotify.exemple.fr
      - GOTIFY_TOKEN=votre_token_application_gotify
    volumes:
      - ./data:/app/data
    tmpfs:
      - /app/tmp
```

Puis démarre la stack :

```bash
docker compose up -d
```

> **Note sur la géolocalisation** : l'API de géolocalisation du navigateur requiert un contexte sécurisé (**HTTPS** ou `localhost`). En accès HTTP non sécurisé sur une IP locale, la localisation navigateur peut être bloquée par le client.

### Configuration Gotify (optionnelle)

Pour activer l'envoi de retours/suggestions depuis l'application vers un serveur **Gotify** :

1. Crée une application dédiée dans ton interface Gotify et récupère son token.
2. Renseigne les deux variables d'environnement dans `docker-compose.yml` (ou via `docker run`) :
   - `GOTIFY_URL` : l'URL de base de ton instance Gotify (ex. `https://gotify.exemple.fr`).
   - `GOTIFY_TOKEN` : le token de l'application Gotify.

Au démarrage, l'application vérifie la configuration Gotify : si les variables sont absentes ou que le serveur est inaccessible, le bouton de retour reste masqué/désactivé sans bloquer le démarrage de l'application.

### Via Docker CLI (`docker run`)

Si tu disposes déjà d'une instance PostgreSQL accessible :

```bash
docker run -d \
  --name tousteo \
  --restart unless-stopped \
  -p 2016:8000 \
  -e TZ=Europe/Paris \
  -e DATABASE_URL=postgresql://tousteo:change_me_db_password@127.0.0.1:5432/tousteo \
  -e GOTIFY_URL=https://gotify.exemple.fr \
  -e GOTIFY_TOKEN=votre_token_application_gotify \
  -v ./data:/app/data \
  philgoud/tousteo:v41
```

### Depuis les sources (build local)

```bash
git clone https://github.com/PhilGoud/tousteo.git
cd tousteo
docker compose up -d --build
```

L'application est accessible par défaut sur le port `2016` (`http://localhost:2016`).

## Synchronisation unifiée et non bloquante (`sync_all.sh`)

Le script unique `sync_all.sh` remplace les anciens scripts `sync_gtfs.sh`, `sync_ban_31.sh` et `sync_ter_pastel.sh`. Il est protégé par verrou non bloquant (`flock -n`), fonctionne en mémoire/PostgreSQL sans redémarrer le conteneur à chaque passe et supporte les options suivantes :

- `--rt-only` : rafraîchit uniquement les flux Temps Réel (Tisséo RT + liO TER RT).
- `--all` : synchronise GTFS Tisséo (avec `calendar.txt` et `calendar_dates.txt`), rues BAN 31, liO TER et liO Cars.
- `--lio` / `--ter` / `--lio-cars` / `--gtfs` / `--ban` : exécution ciblée.
- `--bg` : détache immédiatement l'exécution en arrière-plan.
- `--force` : force la réingestion même si les empreintes SHA-256 sont inchangées.

### Automatisation avec `cron`

Configuration centralisée dans `/etc/cron.d/tousteo` (journalisation dans `sync_all.log`, état dans `.sync_state/`), complétée par `/etc/cron.d/tousteo-watchdog` et `/etc/logrotate.d/tousteo` :

```cron
40 3 * * * root /DATA/stacks/tousteo/scripts/db_backup.sh --backup >> /var/log/tousteo-backup.log 2>&1
*/5 * * * * root /DATA/stacks/tousteo/sync_all.sh --rt-only --bg
15 4 * * * root /DATA/stacks/tousteo/sync_all.sh --all --bg
```

```cron
*/2 * * * * root /usr/local/bin/tousteo-watchdog.sh
```

Assure-toi que le script est exécutable (`chmod +x sync_all.sh`).

### Workflow de maintenance & reprise

```bash
./scripts/integrity_guard.sh --seal
./deploy.sh
./crash-test.sh --full
```

En cas d'incident base : `./scripts/db_backup.sh --list` puis `./scripts/db_backup.sh --restore /DATA/backups/tousteo/latest.dump`.

## Mentions & Confidentialité

- Réalisé par **Phil_Goud** — Contact : [goud.so](https://goud.so)
- Projet personnel et indépendant basé sur les API publiques open data.
- **Toustéo** est la marque commerciale du réseau de transports en commun de Toulouse et sa région ; ce projet n'est pas lié à cette entreprise.
- Aucune donnée personnelle n'est collectée ni conservée lors de la visite.