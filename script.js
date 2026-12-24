
// --- FONCTIONS COMMUNES ---
const _UI_ICONS_SVG = {
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    warn: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    install: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
    back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    feedback: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    zen: '<path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>',
    ban: '<circle cx="12" cy="12" r="9"/><line x1="6" y1="18" x2="18" y2="6"/>',
    pmr: '<circle cx="11" cy="5" r="2"/><path d="M11 7l1.5 6h4.5l2 5"/><path d="M12.5 13H9.5"/><path d="M7.5 11.5a5.5 5.5 0 1 0 7.2 5.2"/>',
    map: '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>'
};

function renderUiIconSvg(name, size = 18, extraClass = '') {
    const inner = _UI_ICONS_SVG[name];
    if (!inner) return '';
    const clsAttr = extraClass ? ` class="${extraClass}"` : '';
    const sw = name === 'pmr' ? '2.1' : (name === 'close' ? '2.5' : '2.25');
    return `<svg${clsAttr} viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;">${inner}</svg>`;
}

function hydrateTemplateSvgSlots() {
    document.querySelectorAll('[data-ui-icon]').forEach((el) => {
        const name = el.getAttribute('data-ui-icon');
        const sz = parseInt(el.getAttribute('data-icon-size') || '18', 10) || 18;
        const cls = el.getAttribute('data-icon-class') || '';
        const svgHtml = renderUiIconSvg(name, sz, cls);
        if (!svgHtml) return;
        const tpl = document.createElement('template');
        tpl.innerHTML = svgHtml.trim();
        const svgEl = tpl.content.firstElementChild;
        if (svgEl) {
            svgEl.setAttribute('data-ui-icon', name);
            svgEl.setAttribute('data-icon-size', String(sz));
            if (cls) svgEl.setAttribute('data-icon-class', cls);
            el.replaceWith(svgEl);
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', hydrateTemplateSvgSlots, { once: true });
} else {
    hydrateTemplateSvgSlots();
}


let selectedRouteFilters = new Map(); // routeName -> 'all' | dirKey ('0' | '1' | ...)
let routeDirectionsMap = new Map();   // routeName -> [{ dir_key, label }, ...]
let currentFilteredStopId = null;
let currentFilteredStopName = '';
const INITIAL_SCHEDULES_LIMIT = 8;
const MAX_VISIBLE_SCHEDULES = 25;
const MAX_FAVORITES = 6;
let visibleSchedulesLimit = INITIAL_SCHEDULES_LIMIT;
const STORAGE_KEY = 'tousteo_nano_state_v1';

function prefersReducedMotion() {
    return typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

let _memSavedState = null;
window.addEventListener('storage', (ev) => {
    if (!ev || ev.key === STORAGE_KEY) _memSavedState = null;
    if (ev && ev.key && _jsonStorageMem.has(ev.key)) _jsonStorageMem.delete(ev.key);
});
function getSavedState() {
    if (_memSavedState !== null) return _memSavedState;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        _memSavedState = (parsed && typeof parsed === 'object') ? parsed : {};
        return _memSavedState;
    } catch (e) { _memSavedState = {}; return _memSavedState; }
}
function updateSavedState(patch) {
    try {
        const next = { ...getSavedState(), ...patch };
        _memSavedState = next;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {}
}

function getLastStopFromState() {
    const saved = getSavedState();
    if (saved.last_stop && saved.last_stop.stop_id) {
        return saved.last_stop;
    }
    if (saved.stop_id) {
        return {
            stop_id: saved.stop_id,
            stop_name: saved.stop_name || `Arrêt ${saved.stop_id}`,
            lines: saved.lines || null
        };
    }
    return null;
}

function getFavoritesFromState() {
    const saved = getSavedState();
    return Array.isArray(saved.favorites) ? saved.favorites : [];
}

function getRecentsFromState() {
    const saved = getSavedState();
    const list = Array.isArray(saved.recent_stops) ? saved.recent_stops.slice() : [];
    const last = getLastStopFromState();
    const clearedAt = saved.recents_cleared_at || 0;
    const lastTs = (last && last.updated_at) || 0;
    const allowLegacyLast = !clearedAt || (lastTs > clearedAt);
    if (last && last.stop_id && (list.length > 0 || allowLegacyLast)) {
        const prevMatching = list.find(item => item && item.stop_id === last.stop_id);
        const lastQuai = (last.quai === 'q0' || last.quai === 'q1')
            ? last.quai
            : ((prevMatching && (prevMatching.quai === 'q0' || prevMatching.quai === 'q1')) ? prevMatching.quai : null);
        const lastLines = last.lines || (prevMatching ? prevMatching.lines : null) || null;
        const lastId = makePresetId(last.stop_id, lastLines, lastQuai);
        const lastEntry = {
            id: lastId,
            stop_id: last.stop_id,
            stop_name: last.stop_name || (prevMatching ? prevMatching.stop_name : '') || `Arrêt ${last.stop_id}`,
            commune: last.commune || (prevMatching ? prevMatching.commune : '') || ((saved.stop_commune_cache && saved.stop_commune_cache[last.stop_id]) || ''),
            lines: lastLines,
            quai: lastQuai,
            updated_at: last.updated_at || Date.now()
        };
        const rest = list.filter(item => item && item.stop_id && item.stop_id !== last.stop_id);
        return [lastEntry, ...rest].slice(0, 2);
    }
    return list.slice(0, 2);
}

function recordRecentStopConfig(stopId, stopName, linesParam = null, quaiParam = null) {
    if (!stopId) return;
    const saved = getSavedState();
    const effQuai = (quaiParam === 'q0' || quaiParam === 'q1') ? quaiParam : null;
    const effLines = linesParam || null;
    const id = makePresetId(stopId, effLines, effQuai);
    const cachedCommune = (saved.stop_commune_cache && saved.stop_commune_cache[stopId]) || '';
    const subText = (stopId === currentFilteredStopId)
        ? (document.getElementById('selected-stop-subtitle')?.textContent || '').trim()
        : '';
    const communeVal = subText || cachedCommune || (saved.last_stop && saved.last_stop.stop_id === stopId ? (saved.last_stop.commune || '') : '');
    const titleVal = stopName || (saved.last_stop && saved.last_stop.stop_id === stopId ? saved.last_stop.stop_name : '') || `Arrêt ${stopId}`;

    const entry = {
        id,
        stop_id: stopId,
        stop_name: titleVal,
        commune: communeVal,
        lines: effLines,
        quai: effQuai,
        updated_at: Date.now()
    };

    const existing = Array.isArray(saved.recent_stops) ? saved.recent_stops : [];
    const filtered = existing.filter(item => item && item.stop_id && item.stop_id !== stopId);
    const nextRecents = [entry, ...filtered].slice(0, 2);
    updateSavedState({ recent_stops: nextRecents });
}

function makePresetId(stopId, linesParam, quaiParam = null) {
    const qPart = (quaiParam && quaiParam !== 'all') ? `::${quaiParam}` : '';
    return `${stopId}::${linesParam || ''}${qPart}`;
}

function isExactFavoriteConfig(stopId, linesParam, quaiParam = null) {
    const effQuai = (quaiParam === 'q0' || quaiParam === 'q1') ? quaiParam : null;
    const effLines = linesParam || '';
    return getFavoritesFromState().some(f => {
        if (!f || !f.stop_id) return false;
        const fQuai = (f.quai === 'q0' || f.quai === 'q1') ? f.quai : null;
        return f.stop_id === stopId && (f.lines || '') === effLines && fQuai === effQuai;
    });
}

function isPresetFavorite(stopId, linesParam, quaiParam = null) {
    const effQuai = (quaiParam === 'q0' || quaiParam === 'q1') ? quaiParam : null;
    const targetId = makePresetId(stopId, linesParam, effQuai);
    return getFavoritesFromState().some(f => {
        if (!f || !f.stop_id) return false;
        const fQuai = (f.quai === 'q0' || f.quai === 'q1') ? f.quai : null;
        if (f.id === targetId) return true;
        return f.stop_id === stopId && (f.lines || '') === (linesParam || '') && fQuai === effQuai;
    });
}

function cacheRoutesMetadata(routes) {
    if (!Array.isArray(routes) || routes.length === 0) return;
    const saved = getSavedState();
    const meta = { ...(saved.routes_meta || {}) };
    routes.forEach(r => {
        const name = r.route_short_name || '';
        if (!name) return;
        const dirs = {};
        if (Array.isArray(r.directions)) {
            r.directions.forEach(d => {
                if (d && d.dir_key !== undefined && d.label) {
                    dirs[String(d.dir_key)] = d.label;
                }
            });
        }
        meta[name] = {
            color: r.route_color || 'e36c0a',
            text_color: r.route_text_color || 'ffffff',
            dirs
        };
    });
    updateSavedState({ routes_meta: meta });
}

function syncRouteDirections(routes) {
    if (!Array.isArray(routes)) return;
    routes.forEach(r => {
        const label = r.route_short_name || '';
        if (!label) return;
        const dirs = Array.isArray(r.directions)
            ? r.directions.filter(d => d && d.dir_key !== undefined && d.label)
            : [];
        routeDirectionsMap.set(label, dirs.slice(0, 2));
    });
    cacheRoutesMetadata(routes);
}

function serializeRouteFilters() {
    if (selectedRouteFilters.size === 0) return null;
    const parts = [];
    selectedRouteFilters.forEach((mode, route) => {
        if (!route) return;
        parts.push(mode && mode !== 'all' ? `${route}:${mode}` : route);
    });
    return parts.length > 0 ? parts.join(',') : null;
}

function parseLinesToMap(linesParam) {
    const map = new Map();
    if (!linesParam) return map;
    linesParam.split(',').forEach(raw => {
        const token = raw.trim();
        if (!token) return;
        const sepIdx = token.indexOf(':');
        if (sepIdx > 0) {
            const route = token.slice(0, sepIdx).trim();
            const dir = token.slice(sepIdx + 1).trim();
            if (route) map.set(route, dir || 'all');
        } else {
            map.set(token, 'all');
        }
    });
    return map;
}

function parseRouteFiltersParam(linesParam) {
    selectedRouteFilters = parseLinesToMap(linesParam);
}

function renderStopBadges(routes, interactive = false) {
    if (!Array.isArray(routes) || routes.length === 0) return '';
    return `<span class="stop-badges">` +
        routes.map((r, i) => {
            const label = r.route_short_name || '';
            const bg = r.route_color ? `#${r.route_color}` : '#e36c0a';
            const fg = r.route_text_color ? `#${r.route_text_color}` : '#ffffff';
            if (interactive) {
                const safeLabel = label.replace(/'/g, "\\'");
                return `<span class="badge filter-badge${terBadgeExtraClass(label)}" style="--stagger-idx:${i}; background-color: ${bg}; color: ${fg};" data-route="${label}" onclick="toggleRouteFilter('${safeLabel}')" title="Filtrer la ligne ${label}">${formatRouteBadgeContent(label, true)}</span>`;
            }
            return `<span class="badge${terBadgeExtraClass(label)}" style="--stagger-idx:${i}; background-color: ${bg}; color: ${fg};">${formatRouteBadgeContent(label, true)}</span>`;
        }).join('') +
        `</span>`;
}

function renderPresetFilterPills(stopId, linesParam) {
    const saved = getSavedState();
    const meta = saved.routes_meta || {};
    const filterMap = parseLinesToMap(linesParam);

    if (filterMap.size > 0) {
        const pills = [];
        filterMap.forEach((mode, route) => {
            const info = meta[route] || { color: 'e36c0a', text_color: 'ffffff', dirs: {} };
            const bg = `#${info.color}`;
            const fg = `#${info.text_color}`;
            if (mode && mode !== 'all') {
                const dirLabel = (info.dirs && info.dirs[mode]) ? info.dirs[mode] : mode;
                pills.push(`<span class="badge${terBadgeExtraClass(route)}" style="background-color: ${bg}; color: ${fg};">${formatRouteBadgeContent(route, true)}<span class="badge-dir">${dirLabel}</span></span>`);
            } else {
                pills.push(`<span class="badge${terBadgeExtraClass(route)}" style="background-color: ${bg}; color: ${fg};">${formatRouteBadgeContent(route, true)}</span>`);
            }
        });
        return pills.join('');
    }

    const stopRoutesCache = (saved.stop_routes_cache && saved.stop_routes_cache[stopId]) || [];
    if (stopRoutesCache.length > 0) {
        return stopRoutesCache.map(r => {
            const bg = `#${r.route_color || 'e36c0a'}`;
            const fg = `#${r.route_text_color || 'ffffff'}`;
            return `<span class="badge${terBadgeExtraClass(r.route_short_name)}" style="background-color: ${bg}; color: ${fg};">${formatRouteBadgeContent(r.route_short_name, true)}</span>`;
        }).join('');
    }

    return '<span class="badge" style="background-color: rgba(255,255,255,0.12); color: #d6d3ec;">Toutes les lignes</span>';
}

function updateFavoriteHeaderButton() {
    const favBtn = document.getElementById('btn-header-fav');
    if (!favBtn || !currentFilteredStopId) return;
    const linesParam = serializeRouteFilters();
    const quaiParam = getCurrentActiveQuaiParam();
    const active = isPresetFavorite(currentFilteredStopId, linesParam, quaiParam);
    favBtn.classList.toggle('is-favorite', active);
    favBtn.title = active ? 'Retirer ce réglage des favoris' : 'Ajouter ce réglage aux favoris';
    favBtn.setAttribute('aria-label', favBtn.title);
}

function getCurrentActiveQuaiParam() {
    if (Array.isArray(currentStopQuais) && currentStopQuais.length === 2 && (selectedQuaiMode === 'q0' || selectedQuaiMode === 'q1')) {
        return selectedQuaiMode;
    }
    return null;
}

window.toggleCurrentStopFavorite = function() {
    if (!currentFilteredStopId) return;
    const linesParam = serializeRouteFilters();
    const quaiParam = getCurrentActiveQuaiParam();
    window.toggleFavoritePreset(currentFilteredStopId, currentFilteredStopName, linesParam, null, quaiParam);
    updateFavoriteHeaderButton();
};

window.toggleFavoritePreset = function(stopId, stopName, linesParam, event, quaiParam = null) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    const effectiveQuai = (quaiParam === 'q0' || quaiParam === 'q1') ? quaiParam : null;
    const id = makePresetId(stopId, linesParam, effectiveQuai);
    let favs = getFavoritesFromState();
    const idx = favs.findIndex(f => {
        if (!f || !f.stop_id) return false;
        const fQuai = (f.quai === 'q0' || f.quai === 'q1') ? f.quai : null;
        if (f.id === id) return true;
        return f.stop_id === stopId && (f.lines || '') === (linesParam || '') && fQuai === effectiveQuai;
    });
    const isRemoving = idx !== -1;

    if (isRemoving) {
        favs.splice(idx, 1);
    } else {
        const subText = (document.getElementById('selected-stop-subtitle')?.textContent || '').trim();
        const saved = getSavedState();
        const cachedCommune = (saved.stop_commune_cache && saved.stop_commune_cache[stopId]) || '';
        const communeVal = (stopId === currentFilteredStopId && subText) ? subText : cachedCommune;
        favs.unshift({
            id,
            stop_id: stopId,
            stop_name: stopName || `Arrêt ${stopId}`,
            commune: communeVal || '',
            lines: linesParam || null,
            quai: effectiveQuai
        });
        if (favs.length > MAX_FAVORITES) {
            favs = favs.slice(0, MAX_FAVORITES);
        }
        if (typeof window._tousteoTrackEvent === 'function') {
            window._tousteoTrackEvent('favorite_add', window._tousteoInferFavType(stopId));
        }
    }

    updateSavedState({ favorites: favs });

    if (currentFilteredStopId) {
        updateFavoriteHeaderButton();
        return;
    }

    const clickedCard = event && event.currentTarget ? event.currentTarget.closest('.home-stop-card') : null;
    if (clickedCard) {
        const sectionBlock = clickedCard.closest('.home-section-block');
        animateRemoveElement(clickedCard, () => {
            clickedCard.remove();
            if (sectionBlock && sectionBlock.querySelectorAll('.home-stop-card').length === 0) {
                animateRemoveElement(sectionBlock, () => {
                    sectionBlock.remove();
                    renderHomeScreen();
                });
            } else {
                renderHomeScreen();
            }
        });
        return;
    }

    renderHomeScreen();
};

function triggerActiveStopBoardRefresh() {
    const isDisplay = document.body && document.body.dataset && document.body.dataset.page === 'display';
    if (isDisplay && typeof fetchSchedulesDisplay === 'function') {
        fetchSchedulesDisplay();
    } else if (currentFilteredStopId && typeof refreshActiveIndexSchedules === 'function') {
        refreshActiveIndexSchedules({ fromFilterToggle: true });
    }
}

window.toggleRouteFilter = function(routeName) {
    const dirs = routeDirectionsMap.get(routeName) || [];
    const current = selectedRouteFilters.get(routeName);

    if (dirs.length < 2) {
        if (!current) {
            const singleDirKey = (dirs[0] && dirs[0].dir_key !== undefined && String(dirs[0].dir_key).trim() !== '')
                ? String(dirs[0].dir_key).trim()
                : 'all';
            selectedRouteFilters.set(routeName, singleDirKey);
        } else {
            selectedRouteFilters.delete(routeName);
        }
    } else {
        if (!current) {
            selectedRouteFilters.set(routeName, 'all');
        } else if (current === 'all') {
            selectedRouteFilters.set(routeName, dirs[0].dir_key);
        } else if (current === dirs[0].dir_key) {
            selectedRouteFilters.set(routeName, dirs[1].dir_key);
        } else {
            selectedRouteFilters.delete(routeName);
        }
    }

    visibleSchedulesLimit = INITIAL_SCHEDULES_LIMIT;
    window._allowFilterStagger = false;
    applyRouteFilter();
    triggerActiveStopBoardRefresh();
};

window.showMoreSchedules = function() {
    visibleSchedulesLimit = Math.min(MAX_VISIBLE_SCHEDULES, visibleSchedulesLimit + 10);
    triggerActiveStopBoardRefresh();
};

let currentStopQuais = []; // liste de 2 stop_id si l'arrêt a exactement 2 quais
let selectedQuaiMode = 'all'; // 'all' (<->), 'q0' (->), 'q1' (<-)

function getQuaiSymbol(mode = selectedQuaiMode) {
    if (mode === 'q0') return '->';
    if (mode === 'q1') return '<-';
    return '<->';
}

function getActiveQuaiStopId() {
    if (!Array.isArray(currentStopQuais) || currentStopQuais.length !== 2) return null;
    if (selectedQuaiMode === 'q0') return currentStopQuais[0];
    if (selectedQuaiMode === 'q1') return currentStopQuais[1];
    return null;
}

function syncStopQuaisFromHeader(res) {
    const rawQuais = res && res.headers ? res.headers.get('X-Stop-Quais') : null;
    if (rawQuais) {
        try {
            const parsed = JSON.parse(decodeURIComponent(rawQuais));
            if (Array.isArray(parsed) && parsed.length === 2) {
                currentStopQuais = parsed;
                const sid = (typeof currentFilteredStopId !== 'undefined' && currentFilteredStopId) || '';
                if (sid && typeof getSavedState === 'function' && typeof updateSavedState === 'function') {
                    const saved = getSavedState();
                    const cache = { ...(saved.stop_quais_cache || {}) };
                    if (JSON.stringify(cache[sid]) !== JSON.stringify(parsed)) {
                        cache[sid] = parsed;
                        updateSavedState({ stop_quais_cache: cache });
                    }
                }
                return;
            }
        } catch (e) {
            // Ignore malformed header
        }
    }
    currentStopQuais = [];
    if (selectedQuaiMode !== 'all') {
        selectedQuaiMode = 'all';
    }
}

function cycleQuaiFilter() {
    if (!Array.isArray(currentStopQuais) || currentStopQuais.length !== 2) return;
    if (selectedQuaiMode === 'all') {
        selectedQuaiMode = 'q0';
    } else if (selectedQuaiMode === 'q0') {
        selectedQuaiMode = 'q1';
    } else {
        selectedQuaiMode = 'all';
    }

    const qParam = selectedQuaiMode === 'all' ? null : selectedQuaiMode;
    updateURLParam('quai', qParam);

    const saved = getSavedState();
    if (saved.last_stop) {
        updateSavedState({
            last_stop: {
                ...saved.last_stop,
                quai: qParam
            }
        });
    }
    if (typeof updateFavoriteHeaderButton === 'function') {
        updateFavoriteHeaderButton();
    }

    updateQuaiButtonsUI();
    applyRouteFilter();
    updateDisplayLinksWithQuai();
    triggerActiveStopBoardRefresh();
}

function updateQuaiButtonsUI() {
    const hasTwo = Array.isArray(currentStopQuais) && currentStopQuais.length === 2;
    const sym = getQuaiSymbol(selectedQuaiMode);
    const titleText = selectedQuaiMode === 'all'
        ? 'Tous les quais (<->) — cliquer pour filtrer un sens'
        : (selectedQuaiMode === 'q0'
            ? 'Quai 1 (->) — cliquer pour passer à l\'autre quai'
            : 'Quai 2 (<-) — cliquer pour revenir à tous les quais');

    document.querySelectorAll('.btn-quai-cycle').forEach(btn => {
        if (!hasTwo) {
            btn.style.display = 'none';
            return;
        }
        btn.style.display = '';
        btn.innerHTML = renderQuaiIconSvg(selectedQuaiMode);
        btn.title = titleText;
        btn.setAttribute('aria-label', titleText);
        btn.dataset.quaiMode = selectedQuaiMode;
        btn.classList.toggle('is-active', selectedQuaiMode !== 'all');
        const svg = btn.querySelector('svg');
        if (svg && !prefersReducedMotion()) {
            svg.style.transform = selectedQuaiMode === 'q0'
                ? 'translateX(1px)'
                : (selectedQuaiMode === 'q1' ? 'translateX(-1px)' : 'scale(1)');
        }
    });
}

function updateDisplayLinksWithQuai() {
    const qParam = selectedQuaiMode === 'all' ? null : selectedQuaiMode;
    document.querySelectorAll('a.btn-display-icon').forEach(a => {
        try {
            const url = new URL(a.href, window.location.origin);
            if (qParam) {
                url.searchParams.set('quai', qParam);
            } else {
                url.searchParams.delete('quai');
            }
            a.href = url.pathname + url.search;
        } catch (e) {
            // Ignore URL parse error
        }
    });
}

function renderQuaiIconSvg(mode = selectedQuaiMode) {
    if (mode === 'q0') {
        return `<svg viewBox="0 0 20 14" width="20" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7h15"/><path d="M12 2.5 17 7l-5 4.5"/></svg>`;
    }
    if (mode === 'q1') {
        return `<svg viewBox="0 0 20 14" width="20" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 7H3"/><path d="M8 2.5 3 7l5 4.5"/></svg>`;
    }
    return `<svg viewBox="0 0 20 14" width="20" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h14"/><path d="M13.5 1.5 17 4.5l-3.5 3"/><path d="M17 9.5H3"/><path d="M6.5 6.5 3 9.5l3.5 3"/></svg>`;
}

function renderQuaiCycleButtonHtml() {
    const hasTwo = Array.isArray(currentStopQuais) && currentStopQuais.length === 2;
    const sym = getQuaiSymbol(selectedQuaiMode);
    const activeCls = selectedQuaiMode !== 'all' ? ' is-active' : '';
    const displayStyle = hasTwo ? '' : ' style="display: none;"';
    return `<button type="button" class="btn-quai-cycle${activeCls}" data-quai-mode="${selectedQuaiMode}"${displayStyle} onclick="cycleQuaiFilter()" title="Filtrer par quai (${sym})" aria-label="Filtrer par quai">${renderQuaiIconSvg(selectedQuaiMode)}</button>`;
}

function withPreservedScroll(anchorEl, mutateFn) {
    if (typeof mutateFn !== 'function') return;
    const prevWinY = window.scrollY || window.pageYOffset || 0;
    const prevWinX = window.scrollX || window.pageXOffset || 0;
    const scrollParent = (anchorEl && anchorEl.closest)
        ? anchorEl.closest('.fullscreen-modal-body, [data-scroll-container]')
        : null;
    const prevParentTop = scrollParent ? scrollParent.scrollTop : 0;
    const scopeEl = (anchorEl && anchorEl.parentElement) || anchorEl || null;
    const prevMinH = scopeEl ? scopeEl.style.minHeight : '';
    if (scopeEl && scopeEl.offsetHeight > 0) {
        scopeEl.style.minHeight = `${scopeEl.offsetHeight}px`;
    }
    const docEl = document.documentElement;
    const prevScrollBehavior = docEl ? docEl.style.scrollBehavior : '';
    if (docEl) docEl.style.scrollBehavior = 'auto';
    try {
        mutateFn();
    } finally {
        if (scopeEl) scopeEl.style.minHeight = prevMinH;
        if (scrollParent && Math.abs(scrollParent.scrollTop - prevParentTop) > 1) {
            scrollParent.scrollTop = prevParentTop;
        }
        const curWinY = window.scrollY || window.pageYOffset || 0;
        if (Math.abs(curWinY - prevWinY) > 1) {
            window.scrollTo(prevWinX, prevWinY);
        }
        requestAnimationFrame(() => {
            if (scrollParent && Math.abs(scrollParent.scrollTop - prevParentTop) > 1) {
                scrollParent.scrollTop = prevParentTop;
            }
            const afterY = window.scrollY || window.pageYOffset || 0;
            if (Math.abs(afterY - prevWinY) > 1) {
                window.scrollTo(prevWinX, prevWinY);
            }
            if (docEl) docEl.style.scrollBehavior = prevScrollBehavior;
        });
    }
}

function syncTheoreticalFooterInContainer(listContainer, missingTheoList) {
    if (!listContainer) return;
    const parentScope = listContainer.parentElement || listContainer;
    const html = renderTheoreticalBoxHtml(missingTheoList);
    const existingBoxes = Array.from(parentScope.querySelectorAll('.next-theo-lines-box'));

    if (!html) {
        existingBoxes.forEach(el => el.remove());
        return;
    }

    const emptyEl = listContainer.querySelector('.filter-empty-card');
    if (emptyEl) {
        existingBoxes.forEach(el => {
            if (!emptyEl.contains(el)) el.remove();
        });
        const inEmpty = emptyEl.querySelector('.next-theo-lines-box');
        if (inEmpty) {
            const tmp = document.createElement('div');
            tmp.innerHTML = html;
            const freshBox = tmp.firstElementChild;
            if (freshBox && inEmpty.innerHTML !== freshBox.innerHTML) {
                inEmpty.innerHTML = freshBox.innerHTML;
            }
        } else {
            emptyEl.insertAdjacentHTML('beforeend', html);
        }
        return;
    }

    const moreEl = parentScope.querySelector('#schedules-more-container') || document.getElementById('schedules-more-container');
    const anchorAfter = (moreEl && parentScope.contains(moreEl)) ? moreEl : listContainer;
    const directNext = anchorAfter.nextElementSibling;

    if (directNext && directNext.classList.contains('next-theo-lines-box') && existingBoxes.length === 1) {
        const tmp = document.createElement('div');
        tmp.innerHTML = html;
        const freshBox = tmp.firstElementChild;
        if (freshBox && directNext.innerHTML !== freshBox.innerHTML) {
            directNext.innerHTML = freshBox.innerHTML;
        }
        return;
    }

    existingBoxes.forEach(el => el.remove());
    anchorAfter.insertAdjacentHTML('afterend', html);
}

function renderBoardListState(listContainer, schedules, missingTheo, isBoard = false) {
    if (!listContainer) return;
    const hasFilter = selectedRouteFilters.size > 0 || (selectedQuaiMode === 'q0' || selectedQuaiMode === 'q1');
    const cardSelector = isBoard ? '.board-card' : '.departure-card';
    const theoArr = Array.isArray(missingTheo) ? missingTheo : [];
    const hasSchedules = Array.isArray(schedules) && schedules.length > 0;

    if (isBoard) {
        const colsHead = listContainer.closest('.board-body')?.querySelector('.board-columns-head');
        if (colsHead) colsHead.style.display = hasSchedules ? '' : 'none';
    }

    if (!hasSchedules) {
        listContainer.querySelectorAll(cardSelector).forEach(el => el.remove());
        listContainer.querySelectorAll('.skeleton-list').forEach(el => el.remove());
        let emptyMsg = listContainer.querySelector('.filter-empty-card');
        if (!emptyMsg) {
            emptyMsg = document.createElement('div');
            emptyMsg.className = 'filter-empty-card';
            emptyMsg.style.cssText = `text-align: center; color: var(--text-muted); padding: ${isBoard ? '24px 20px' : '24px 16px'}; background: rgba(255,255,255,0.04); border-radius: 16px; animation: fadeIn 0.2s ease-out;`;
            listContainer.appendChild(emptyMsg);
        }
        if (theoArr.length > 0) {
            const lbl = emptyMsg.querySelector('.filter-empty-label');
            if (lbl) lbl.remove();
            emptyMsg.style.paddingTop = '12px';
            syncTheoreticalFooterInContainer(listContainer, theoArr);
        } else {
            syncTheoreticalFooterInContainer(listContainer, []);
            emptyMsg.style.paddingTop = '24px';
            const txt = hasFilter
                ? 'Aucun passage prévu pour cette sélection.'
                : (isBoard ? 'Aucun passage prévu pour le moment.' : 'Aucun passage prévu à cet arrêt dans les prochaines heures.');
            emptyMsg.innerHTML = `<div class="filter-empty-label">${txt}</div>`;
        }
        return;
    }

    const emptyMsg = listContainer.querySelector('.filter-empty-card');
    if (emptyMsg) emptyMsg.remove();

    const synced = smartSyncDepartureCards(listContainer, schedules, isBoard, theoArr);
    if (!synced) {
        withPreservedScroll(listContainer, () => {
            listContainer.innerHTML = schedules.map((s, i) => buildDepartureCardHtml(s, i, isBoard)).join('');
            syncTheoreticalFooterInContainer(listContainer, theoArr);
        });
    }
}

function applyRouteFilter() {
    const hasFilter = selectedRouteFilters.size > 0;
    const isDisplay = document.body.dataset.page === 'display';

    document.querySelectorAll('#stop-schedule-container .badge.filter-badge, #display-stop-badges .badge.filter-badge').forEach(badge => {
        const route = badge.dataset.route;
        const dirs = routeDirectionsMap.get(route) || [];
        const mode = selectedRouteFilters.get(route);

        const routeVisual = formatRouteBadgeContent(route, true);
        badge.classList.toggle('is-ter-route-badge', isTerRouteLabel(route));
        const nextBadgeHtml = (!mode || mode === 'all')
            ? routeVisual
            : `${routeVisual}<span class="badge-dir">${(dirs.find(d => d.dir_key === mode)?.label) || mode}</span>`;
        if (mode && mode !== 'all') {
            if (badge.innerHTML !== nextBadgeHtml) badge.innerHTML = nextBadgeHtml;
        } else if (isTerRouteLabel(route)) {
            if (!badge.querySelector('.ter-route-logo-svg') || badge.querySelector('.badge-dir')) {
                badge.innerHTML = routeVisual;
            }
        } else if (badge.childElementCount > 0 || badge.textContent !== route) {
            badge.textContent = route;
        }

        if (!hasFilter) {
            badge.classList.remove('is-selected', 'is-dimmed');
            badge.title = `Filtrer la ligne ${route}`;
        } else if (mode) {
            badge.classList.add('is-selected');
            badge.classList.remove('is-dimmed');
            if (dirs.length < 2) {
                badge.title = `Filtre actif ${route} — cliquer pour désactiver`;
            } else if (mode === 'all') {
                badge.title = `Ligne ${route} (2 sens) — cliquer pour filtrer vers ${dirs[0].label}`;
            } else if (mode === dirs[0].dir_key) {
                badge.title = `Direction ${dirs[0].label} — cliquer pour filtrer vers ${dirs[1].label}`;
            } else {
                badge.title = `Cliquer pour réinitialiser le filtre ${route}`;
            }
        } else {
            badge.classList.remove('is-selected');
            badge.classList.add('is-dimmed');
            badge.title = `Ajouter la ligne ${route} au filtre`;
        }
    });

    const linesParam = serializeRouteFilters();
    updateURLParam('lines', linesParam);

    if (isDisplay) {
        const stopId = document.body.dataset.stopId;
        if (stopId) {
            const saved = getSavedState();
            const displayLines = { ...(saved.display_lines || {}) };
            if (linesParam) displayLines[stopId] = linesParam;
            else delete displayLines[stopId];
            updateSavedState({ display_lines: displayLines });

            const backLink = document.getElementById('display-back-link');
            if (backLink) {
                const stopName = document.body.dataset.stopName || '';
                const url = new URL('/', window.location.origin);
                url.searchParams.set('stop_id', stopId);
                if (stopName) url.searchParams.set('stop_name', stopName);
                if (linesParam) url.searchParams.set('lines', linesParam);
                backLink.href = url.pathname + url.search;
            }
        }
    } else {
        if (currentFilteredStopId) {
            const prevLast = getLastStopFromState();
            const keepQuai = (prevLast && prevLast.stop_id === currentFilteredStopId && (prevLast.quai === 'q0' || prevLast.quai === 'q1'))
                ? prevLast.quai
                : getCurrentActiveQuaiParam();
            const nextLast = {
                stop_id: currentFilteredStopId,
                stop_name: currentFilteredStopName,
                lines: linesParam || null,
                quai: keepQuai || null,
                updated_at: Date.now()
            };
            updateSavedState({ last_stop: nextLast });
            recordRecentStopConfig(currentFilteredStopId, currentFilteredStopName, linesParam || null, keepQuai || null);
            updateFavoriteHeaderButton();
        }
        const displayBtn = document.querySelector('.btn-display-icon');
        if (displayBtn && currentFilteredStopId) {
            const qParam = getCurrentActiveQuaiParam();
            const url = new URL(`/display/${currentFilteredStopId}`, window.location.origin);
            if (linesParam) url.searchParams.set('lines', linesParam);
            if (qParam) url.searchParams.set('quai', qParam);
            displayBtn.href = url.pathname + url.search;
        }
    }
}

function getRealArrivalTimestamp(s) {
    if (!s || typeof s !== 'object') return 0;
    return (Number(s.arrival_time) || 0) + (Number(s.delay) || 0);
}

function isMetroScheduleItem(s) {
    if (!s || typeof s !== 'object') return false;
    if (s.source === 'metro_schedule') return true;
    const rn = String(s.route_name || '').trim().toUpperCase();
    return ['A', 'B', 'C'].includes(rn) && !s.is_realtime;
}

function filterUpcomingRealSchedules(schedules, graceSec = 5) {
    if (!Array.isArray(schedules)) return [];
    const nowSec = Date.now() / 1000;
    return schedules.filter(s => {
        if (!s || typeof s !== 'object') return false;
        const realTs = getRealArrivalTimestamp(s);
        if (!realTs) return false;
        const itemGrace = isMetroScheduleItem(s) ? 0 : graceSec;
        return realTs >= (nowSec - itemGrace);
    });
}

function dedupeSchedulesList(schedules) {
    if (!Array.isArray(schedules)) return [];
    const seenKeys = new Set();
    const seenExact = new Set();
    const out = [];
    for (const s of schedules) {
        if (!s || typeof s !== 'object') continue;
        const key = _scheduleEntryKey(s);
        if (key) {
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
        }
        const exSig = [
            String(s.route_name || '').trim().toUpperCase(),
            String(s.direction_id || '').trim(),
            String(s.last_stop_name || '').trim().toUpperCase(),
            Number(s.arrival_time) || 0,
            Number(s.delay) || 0
        ].join('|');
        if (seenExact.has(exSig)) continue;
        seenExact.add(exSig);
        out.push(s);
    }
    return out;
}

function sortSchedulesByRealArrival(schedules) {
    if (!Array.isArray(schedules)) return [];
    const sorted = filterUpcomingRealSchedules(schedules, 5)
        .slice()
        .sort((a, b) => getRealArrivalTimestamp(a) - getRealArrivalTimestamp(b));
    return dedupeSchedulesList(sorted);
}

function isImminent(realTimestamp) {
    const diffSec = realTimestamp - (Date.now() / 1000);
    return diffSec >= -5 && diffSec < 60;
}

function computeWaitSubtitleFromTs(realTs, delaySec = 0, nowSec = (Date.now() / 1000)) {
    const diffSec = realTs - nowSec;
    if (diffSec < -5) {
        return { text: 'Arrivée imminente', imminent: false, expired: true };
    }
    if (diffSec < 60) {
        return { text: 'Arrivée imminente', imminent: true, expired: false };
    }
    const mins = Math.max(1, Math.round(diffSec / 60));
    if (mins <= 59) {
        return { text: `Dans ${mins} min`, imminent: false, expired: false };
    }
    return {
        text: (Number(delaySec) || 0) >= 60 ? 'Retard estimé' : "À l'heure",
        imminent: false,
        expired: false
    };
}

function formatWaitSubtitle(s) {
    const realTs = getRealArrivalTimestamp(s);
    const delaySec = Number(s && s.delay) || 0;
    const info = computeWaitSubtitleFromTs(realTs, delaySec, Date.now() / 1000);
    const tn = String((s && s.train_number) || '').trim();
    if (tn) info.text = `${info.text} • ${tn}`;
    return info;
}

function formatTime(timestamp) {
    const date = new Date(timestamp * 1000);
    return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function formatCardDisplayTime(s) {
    const baseTs = Number(s && s.arrival_time) || 0;
    const delaySec = Number(s && s.delay) || 0;
    if (delaySec <= -60) {
        return formatTime(baseTs + delaySec);
    }
    return formatTime(baseTs);
}

function renderDelayBadge(delaySeconds) {
    const mins = Math.round((delaySeconds || 0) / 60);
    if (mins <= 0) return '';
    let level = 'delay-low';
    if (mins >= 6) level = 'delay-high';
    else if (mins >= 3) level = 'delay-medium';
    const clockIcon = `<svg class="delay-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;
    return `<span class="delay-pill ${level}" title="${mins} min de retard">${clockIcon}<span>+${mins} min</span></span>`;
}

function renderSkeleton(lines = 4) {
    return `<div class="skeleton-list">${'<div class="skeleton-line"></div>'.repeat(lines)}</div>`;
}


function _buildStopBoardUrl(stopId, limit = 120) {
    const params = new URLSearchParams();
    const linesParam = (typeof serializeRouteFilters === 'function') ? serializeRouteFilters() : null;
    if (linesParam) params.set('lines', linesParam);
    const quaiParam = (selectedQuaiMode === 'q0' || selectedQuaiMode === 'q1') ? selectedQuaiMode : null;
    if (quaiParam) params.set('quai', quaiParam);
    params.set('limit', String(limit));
    return `/api/stop_board/${encodeURIComponent(stopId)}?${params.toString()}`;
}

let _STOP_BOARD_ABORT = null;
let _STOP_BOARD_SEQ = 0;

async function fetchStopBoardData(stopId, limit = 120, opts = {}) {
    const seq = ++_STOP_BOARD_SEQ;
    if (_STOP_BOARD_ABORT) {
        try { _STOP_BOARD_ABORT.abort(); } catch (_) {}
    }
    const ctrl = new AbortController();
    _STOP_BOARD_ABORT = ctrl;
    const _sbUrl = _buildStopBoardUrl(stopId, limit) + (opts && opts.trackView ? '&track=1' : '');
    const res = await fetch(_sbUrl, { signal: ctrl.signal });
    if (seq !== _STOP_BOARD_SEQ) return null;
    if (typeof syncServerUpdatedAt === 'function') syncServerUpdatedAt(res);
    if (typeof syncStopQuaisFromHeader === 'function') syncStopQuaisFromHeader(res);
    if (!res.ok) {
        return { ok: false, status: res.status, schedules: [], routes: [], missing_theoretical: [], commune: '' };
    }
    const data = await res.json();
    if (seq !== _STOP_BOARD_SEQ) return null;
    if (Array.isArray(data && data.quais) && data.quais.length === 2) {
        currentStopQuais = data.quais;
    }
    return data;
}

const TOUSTEO_BOARD_ICON_SVG = `<svg class="tousteo-board-svg" viewBox="0 0 32 24" width="32" height="24" aria-hidden="true">
    <rect x="1.5" y="1.5" width="29" height="21" fill="#f7c815" stroke="#1b264f" stroke-width="1.3"></rect>
    <line x1="3.8" y1="6.8" x2="14.2" y2="6.8" stroke="#1b264f" stroke-width="1.75" stroke-linecap="square"></line>
    <path d="M23.0 1.5 A4.2 4.2 0 1 0 30.2 6.8" fill="none" stroke="#1b264f" stroke-width="1.0" stroke-linecap="square"></path>
    <text x="26.4" y="5.5" transform="translate(26.4, 5.5) scale(0.85, 1.25) translate(-26.4, -5.5)" text-anchor="middle" font-size="2.7" font-weight="800" font-family="system-ui, -apple-system, sans-serif" fill="#1b264f">BUS</text>
    <rect x="3.2" y="11.6" width="25.6" height="7.8" fill="#14131c"></rect>
    <g opacity="0.62">
        <line x1="5.2" y1="13.6" x2="7.4" y2="13.6" stroke="#d97706" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="9.2" y1="13.6" x2="19.2" y2="13.6" stroke="#eab308" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="23.8" y1="13.6" x2="26.8" y2="13.6" stroke="#d97706" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="5.2" y1="15.6" x2="7.4" y2="15.6" stroke="#d97706" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="9.2" y1="15.6" x2="17.6" y2="15.6" stroke="#eab308" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="24.4" y1="15.6" x2="26.8" y2="15.6" stroke="#d97706" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="5.2" y1="17.6" x2="7.4" y2="17.6" stroke="#d97706" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="9.2" y1="17.6" x2="16.2" y2="17.6" stroke="#eab308" stroke-width="1.5" stroke-linecap="square"></line>
        <line x1="23.2" y1="17.6" x2="26.8" y2="17.6" stroke="#d97706" stroke-width="1.5" stroke-linecap="square"></line>
    </g>
</svg>`;

function getCachedStopRoutes(stopId) {
    if (!stopId || typeof getSavedState !== 'function') return [];
    const saved = getSavedState();
    const cache = saved && saved.stop_routes_cache;
    if (!cache || typeof cache !== 'object') return [];
    if (Array.isArray(cache[stopId]) && cache[stopId].length) return cache[stopId];
    const meta = saved.routes_meta;
    if (meta && typeof meta === 'object') {
        return Object.entries(meta).map(([route_short_name, info]) => ({
            route_short_name,
            route_color: (info && info.color) || 'e36c0a',
            route_text_color: (info && info.text_color) || 'ffffff'
        }));
    }
    return [];
}

function saveStopRoutesCache(stopId, routes) {
    if (!stopId || !Array.isArray(routes) || !routes.length || typeof getSavedState !== 'function') return;
    const saved = getSavedState();
    const cache = { ...(saved.stop_routes_cache || {}) };
    cache[stopId] = routes.map(r => ({
        route_short_name: r.route_short_name,
        route_color: r.route_color,
        route_text_color: r.route_text_color
    }));
    updateSavedState({ stop_routes_cache: cache });
}

async function fetchStopRoutes(stopId) {
    if (!stopId) return [];
    try {
        const res = await fetch(`/api/stop_routes/${encodeURIComponent(stopId)}`);
        syncServerUpdatedAt(res);
        if (!res.ok) return [];
        const data = await res.json();
        if (Array.isArray(data)) {
            const saved = getSavedState();
            const cache = { ...(saved.stop_routes_cache || {}) };
            cache[stopId] = data.map(r => ({
                route_short_name: r.route_short_name,
                route_color: r.route_color,
                route_text_color: r.route_text_color
            }));
            updateSavedState({ stop_routes_cache: cache });
            return data;
        }
        return [];
    } catch (e) {
        console.error("Erreur de chargement des lignes de l'arrêt", e);
        return [];
    }
}

function initPWA() {
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js')
                .then(reg => console.log('PWA Service Worker enregistré !'))
                .catch(err => console.error('Erreur PWA :', err));
        });
        let swReloaded = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (swReloaded) return;
            swReloaded = true;
            window.location.reload();
        });
    }
}

let serverUpdatedAt = parseInt((document.body && document.body.dataset && document.body.dataset.serverUpdatedAt) || '0', 10) || 0;

function syncServerUpdatedAt(res) {
    if (!res || !res.headers) return;
    const raw = res.headers.get('X-Data-Updated-At');
    const ts = parseInt(raw || '0', 10);
    if (ts > 0) {
        serverUpdatedAt = ts;
    }
}

function formatServerUpdatedLabel() {
    if (!serverUpdatedAt) {
        return 'Données temps réel Toustéo';
    }
    const d = new Date(serverUpdatedAt * 1000);
    const dateStr = d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeStr = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    return `Mis à jour le ${dateStr} à ${timeStr}`;
}

const _FUTURE_SCHED_CACHE_KEY = 'tousteo_nano_future_schedules_v2';
const _TRIP_CACHE_KEY = 'tousteo_nano_trip_cache_v1';
try { localStorage.removeItem('tousteo_nano_future_schedules_v1'); } catch (_) {}

const _jsonStorageMem = new Map();
function _readJsonStorage(key, fallback) {
    if (_jsonStorageMem.has(key)) return _jsonStorageMem.get(key);
    try {
        const raw = localStorage.getItem(key);
        if (!raw) { _jsonStorageMem.set(key, fallback); return fallback; }
        const parsed = JSON.parse(raw);
        const val = (parsed && typeof parsed === 'object') ? parsed : fallback;
        _jsonStorageMem.set(key, val);
        return val;
    } catch (_) { return fallback; }
}
function _writeJsonStorage(key, obj) {
    _jsonStorageMem.set(key, obj);
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (_) {}
}

function _scheduleEntryKey(s) {
    if (!s || typeof s !== 'object') return '';
    const tid = String(s.trip_id || '').trim();
    if (tid) {
        return `trip:${tid}`;
    }
    const rName = String(s.route_name || '').trim().toUpperCase();
    const dir = String(s.direction_id || '').trim();
    const dest = String(s.last_stop_name || '').trim().toUpperCase();
    const realMin = Math.floor(getRealArrivalTimestamp(s) / 60);
    return `anon:${rName}|${dir}|${dest}|${realMin}`;
}

function mergeAndSaveFutureSchedules(stopId, incomingSchedules) {
    if (!stopId) return [];
    const freshList = Array.isArray(incomingSchedules) ? incomingSchedules : [];
    const cleaned = sortSchedulesByRealArrival(freshList).slice(0, 60);

    const store = _readJsonStorage(_FUTURE_SCHED_CACHE_KEY, {});
    store[stopId] = cleaned;
    const stopIds = Object.keys(store);
    if (stopIds.length > 30) {
        for (const oldId of stopIds.slice(0, stopIds.length - 30)) {
            delete store[oldId];
        }
    }
    _writeJsonStorage(_FUTURE_SCHED_CACHE_KEY, store);
    return cleaned;
}

function getCachedFutureSchedules(stopId) {
    if (!stopId) return [];
    const store = _readJsonStorage(_FUTURE_SCHED_CACHE_KEY, {});
    const list = Array.isArray(store[stopId]) ? store[stopId] : [];
    const valid = sortSchedulesByRealArrival(list);
    if (valid.length !== list.length) {
        store[stopId] = valid;
        _writeJsonStorage(_FUTURE_SCHED_CACHE_KEY, store);
    }
    return valid;
}

const _PREFETCHED_TRIP_AT = new Map();

function isTripCacheFresh(tripId, maxAgeSec = 90) {
    if (!tripId) return false;
    const store = _readJsonStorage(_TRIP_CACHE_KEY, {});
    const entry = store[tripId];
    if (!entry || !Array.isArray(entry.stops) || !entry.stops.length) return false;
    const savedAt = Number(entry.saved_at || 0);
    return savedAt > 0 && ((Math.floor(Date.now() / 1000) - savedAt) < maxAgeSec);
}

function prefetchVehicleTimelinesFromSchedules(schedules, limit = 10) {
    if (!Array.isArray(schedules) || !schedules.length) return;
    const nowSec = Math.floor(Date.now() / 1000);
    const seen = new Set();
    const targets = [];

    for (const s of schedules) {
        const tid = s && s.trip_id ? String(s.trip_id).trim() : '';
        if (!tid || seen.has(tid)) continue;
        seen.add(tid);
        if (isTripCacheFresh(tid, 90)) continue;
        const lastSeen = _PREFETCHED_TRIP_AT.get(tid) || 0;
        if ((nowSec - lastSeen) < 60) continue;
        _PREFETCHED_TRIP_AT.set(tid, nowSec);
        targets.push(tid);
        if (targets.length >= limit) break;
    }

    for (const tid of targets) {
        fetch(`/api/trip/${encodeURIComponent(tid)}`)
            .then(r => (r && r.ok) ? r.json() : null)
            .then(stops => {
                if (Array.isArray(stops) && stops.length) {
                    saveTripStopsCache(tid, stops);
                }
            })
            .catch(() => {});
    }
}

function saveTripStopsCache(tripId, stops) {
    if (!tripId || !Array.isArray(stops) || !stops.length) return;
    const store = _readJsonStorage(_TRIP_CACHE_KEY, {});
    store[tripId] = { saved_at: Math.floor(Date.now() / 1000), stops };
    const keys = Object.keys(store);
    if (keys.length > 25) {
        for (const k of keys.slice(0, keys.length - 25)) delete store[k];
    }
    _writeJsonStorage(_TRIP_CACHE_KEY, store);
}

function escapeHtml(val) {
    return String(val == null ? '' : val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderTheoreticalBoxHtml(items) {
    if (!Array.isArray(items) || items.length === 0) return '';
    const rowsHtml = items.map(m => {
        if (!m || !m.time_hm) return '';
        const bg = String(m.route_color || 'e36c0a').replace(/[^0-9a-fA-F]/g, '') || 'e36c0a';
        const fg = String(m.route_text_color || 'ffffff').replace(/[^0-9a-fA-F]/g, '') || 'ffffff';
        const delayedCls = m.delayed ? ' is-delayed' : '';
        const dirTxt = String(m.dir || '').trim();
        const dirHtml = dirTxt ? ` <span class="next-theo-dir">- ${escapeHtml(dirTxt)}</span>` : '';
        return `<tr><td class="next-theo-cell-badge"><span class="badge next-theo-badge${terBadgeExtraClass(m.route_name)}" style="background-color:#${bg};color:#${fg};">${formatRouteBadgeContent(m.route_name, true)}</span>${renderTerPastelBadgeForItem(m)}</td><td class="next-theo-cell-time${delayedCls}" title="${escapeHtml(m.time_hm + (dirTxt ? ' - ' + dirTxt : ''))}">${escapeHtml(m.time_hm)}${dirHtml}</td></tr>`;
    }).join('');
    if (!rowsHtml) return '';
    return `<div class="next-theo-lines-box" aria-label="Prochains passages théoriques"><div class="next-theo-header">Prochains passages théoriques</div><table class="next-theo-table" role="presentation"><tbody>${rowsHtml}</tbody></table></div>`;
}

function getCachedTripStops(tripId) {
    if (!tripId) return [];
    const store = _readJsonStorage(_TRIP_CACHE_KEY, {});
    const entry = store[tripId];
    return (entry && Array.isArray(entry.stops)) ? entry.stops : [];
}

// ==========================================
// --- MOTEUR DE DIFF INTELLIGENT & ANIMATIONS ---
// ==========================================

const lastRenderedHashes = {
    indexSchedules: null,
    displaySchedules: null,
    alerts: null,
    timeline: null
};

function computeScheduleItemKey(s) {
    return _scheduleEntryKey(s);
}

function computeScheduleItemPayload(s) {
    const delaySec = Number(s && s.delay) || 0;
    const mins = Math.round(delaySec / 60);
    const waitInfo = formatWaitSubtitle(s);
    return JSON.stringify({
        t: s.arrival_time || 0,
        r: getRealArrivalTimestamp(s),
        d: mins > 0 ? mins : 0,
        dest: s.last_stop_name || '',
        sub: waitInfo.text,
        imm: !!waitInfo.imminent,
        pp: s.is_pastel_plus === true ? 1 : (s.is_pastel_plus === false ? 0 : (s.fare_zone || ''))
    });
}

function computeSchedulesListSignature(schedules) {
    if (!Array.isArray(schedules) || schedules.length === 0) return 'empty';
    return schedules.map(s => `${computeScheduleItemKey(s)}::${computeScheduleItemPayload(s)}`).join('||');
}

function triggerElementAnimation(el, animName, durationMs = 340) {
    if (!el || prefersReducedMotion()) return;
    el.style.animation = 'none';
    void el.offsetHeight;
    el.style.animation = `${animName} ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    setTimeout(() => {
        if (el && el.isConnected && el.style.animation && el.style.animation.includes(animName)) {
            el.style.animation = '';
        }
    }, durationMs + 60);
}

function buildDepartureCardHtml(s, idx, isBoard = false) {
    const delayHtml = renderDelayBadge(s.delay);
    const waitInfo = formatWaitSubtitle(s);
    const cardKey = computeScheduleItemKey(s).replace(/"/g, '&quot;');
    const realTs = getRealArrivalTimestamp(s);
    const delaySec = Number(s.delay) || 0;
    const delayMinsAttr = Math.round(delaySec / 60) > 0 ? Math.round(delaySec / 60) : 0;
    const safeDest = String(s.last_stop_name || '').replace(/'/g, "\\'");
    const safeDir = String(s.direction_id || '').replace(/"/g, '&quot;');
    const safeAttrDest = String(s.last_stop_name || '').replace(/"/g, '&quot;');
    const safeStopId = String(s.stop_id || '').replace(/"/g, '&quot;');
    const safeSource = String(s.source || '').replace(/"/g, '&quot;');
    const timeStr = formatCardDisplayTime(s);

    if (isBoard) {
        const statusHtml = delayHtml || `<span class="status-ontime-pill">À l'heure</span>`;
        return `
            <div class="board-card${waitInfo.imminent ? ' is-imminent' : ''}" data-card-key="${cardKey}" data-real-ts="${realTs}" data-train-number="${escapeHtml(String((s && s.train_number) || ''))}" data-delay-sec="${delaySec}" data-source="${safeSource}" data-prev-time="${s.arrival_time || 0}" data-prev-delay="${delayMinsAttr}" data-prev-imminent="${!!waitInfo.imminent}" style="--stagger-idx:${Math.min(idx, 12)};" data-route="${s.route_name}" data-dir="${safeDir}" data-dest="${safeAttrDest}" data-stop-id="${safeStopId}" onclick="openTimeline('${s.trip_id}', '${s.route_name}', '${s.route_color}', '${s.route_text_color}', '${safeDest}')" title="Suivre le véhicule">
                <div class="board-card-left">
                    <span class="badge board-card-badge${terBadgeExtraClass(s.route_name)}${waitInfo.imminent ? ' badge-imminent' : ''}" style="background-color: #${s.route_color}; color: #${s.route_text_color};">${formatRouteBadgeContent(s.route_name, true)}</span>
                    <div class="board-card-info">
                        <div class="board-card-dest"><span>${escapeHtml(s.last_stop_name)}</span>${renderTerPastelBadgeForItem(s)}</div>
                        <div class="board-card-sub${waitInfo.imminent ? ' is-imminent' : ''}">${waitInfo.text}</div>
                    </div>
                </div>
                <div class="board-card-right">
                    <span class="board-card-time">${timeStr}</span>
                    <div class="board-status-slot">${statusHtml}</div>
                </div>
            </div>
        `;
    }

    return `
        <div class="departure-card${waitInfo.imminent ? ' is-imminent' : ''}" data-card-key="${cardKey}" data-real-ts="${realTs}" data-train-number="${escapeHtml(String((s && s.train_number) || ''))}" data-delay-sec="${delaySec}" data-source="${safeSource}" data-prev-time="${s.arrival_time || 0}" data-prev-delay="${delayMinsAttr}" data-prev-imminent="${!!waitInfo.imminent}" style="--stagger-idx:${Math.min(idx, 10)};" data-route="${s.route_name}" data-dir="${safeDir}" data-dest="${safeAttrDest}" data-stop-id="${safeStopId}" onclick="openTimeline('${s.trip_id}', '${s.route_name}', '${s.route_color}', '${s.route_text_color}', '${safeDest}')" title="Suivre le véhicule">
            <span class="badge dep-card-badge${terBadgeExtraClass(s.route_name)}${waitInfo.imminent ? ' badge-imminent' : ''}" style="background-color: #${s.route_color}; color: #${s.route_text_color};">${formatRouteBadgeContent(s.route_name, true)}</span>
            <div class="dep-card-main">
                <div class="dep-card-dest"><span>${escapeHtml(s.last_stop_name)}</span>${renderTerPastelBadgeForItem(s)}</div>
                <div class="dep-card-sub${waitInfo.imminent ? ' is-imminent' : ''}">${waitInfo.text}</div>
            </div>
            <div class="dep-card-right">
                <span class="dep-card-time">${timeStr}</span>
                ${delayHtml}
            </div>
        </div>
    `;
}

function patchDepartureCardElement(cardEl, s, isBoard = false) {
    if (!cardEl || !s) return;
    const delayHtml = renderDelayBadge(s.delay);
    const waitInfo = formatWaitSubtitle(s);
    const timeStr = formatCardDisplayTime(s);
    const realTs = getRealArrivalTimestamp(s);
    const delaySec = Number(s.delay) || 0;

    const prevTime = cardEl.dataset.prevTime;
    const prevDelay = cardEl.dataset.prevDelay;
    const nextDelayMins = String(Math.round(delaySec / 60) > 0 ? Math.round(delaySec / 60) : 0);
    const nextTimeStr = String(s.arrival_time || 0);
    const nextImmStr = String(!!waitInfo.imminent);

    cardEl.classList.toggle('is-imminent', !!waitInfo.imminent);
    cardEl.dataset.realTs = String(realTs);
    cardEl.dataset.delaySec = String(delaySec);
    cardEl.dataset.source = String(s.source || '');
    cardEl.dataset.dir = s.direction_id || '';
    cardEl.dataset.dest = s.last_stop_name || '';
    cardEl.dataset.stopId = s.stop_id || '';

    const badgeEl = cardEl.querySelector(isBoard ? '.board-card-badge' : '.dep-card-badge');
    if (badgeEl) {
        badgeEl.classList.toggle('badge-imminent', !!waitInfo.imminent);
    }

    const destEl = cardEl.querySelector(isBoard ? '.board-card-dest' : '.dep-card-dest');
    if (destEl) {
        const nextDestHtml = `<span>${escapeHtml(s.last_stop_name)}</span>${renderTerPastelBadgeForItem(s)}`;
        if (destEl.innerHTML !== nextDestHtml) {
            destEl.innerHTML = nextDestHtml;
        }
    }

    const subEl = cardEl.querySelector(isBoard ? '.board-card-sub' : '.dep-card-sub');
    if (subEl && subEl.textContent !== waitInfo.text) {
        subEl.textContent = waitInfo.text;
    }
    if (subEl) {
        subEl.classList.toggle('is-imminent', !!waitInfo.imminent);
    }

    const timeEl = cardEl.querySelector(isBoard ? '.board-card-time' : '.dep-card-time');
    if (timeEl && timeEl.textContent !== timeStr) {
        timeEl.textContent = timeStr;
        if (prevTime !== undefined && prevTime !== nextTimeStr) {
            triggerElementAnimation(timeEl, 'valueUpdatePop', 260);
        }
    }

    if (isBoard) {
        const slotEl = cardEl.querySelector('.board-status-slot');
        const statusHtml = delayHtml || `<span class="status-ontime-pill">À l'heure</span>`;
        if (slotEl) {
            const oldPill = slotEl.querySelector('.delay-pill');
            const oldHtml = slotEl.innerHTML;
            if (oldHtml !== statusHtml) {
                slotEl.innerHTML = statusHtml;
                const newPill = slotEl.querySelector('.delay-pill');
                if (newPill && (!oldPill || prevDelay !== nextDelayMins)) {
                    triggerElementAnimation(newPill, 'delayPopIn', 320);
                }
            }
        }
    } else {
        const rightEl = cardEl.querySelector('.dep-card-right');
        if (rightEl) {
            const existingPill = rightEl.querySelector('.delay-pill');
            if (!delayHtml) {
                if (existingPill) existingPill.remove();
            } else if (!existingPill) {
                rightEl.insertAdjacentHTML('beforeend', delayHtml);
                const addedPill = rightEl.querySelector('.delay-pill');
                triggerElementAnimation(addedPill, 'delayPopIn', 320);
            } else if (prevDelay !== nextDelayMins) {
                existingPill.outerHTML = delayHtml;
                const updatedPill = rightEl.querySelector('.delay-pill');
                triggerElementAnimation(updatedPill, 'delayPopIn', 320);
            }
        }
    }

    cardEl.dataset.prevTime = nextTimeStr;
    cardEl.dataset.prevDelay = nextDelayMins;
    cardEl.dataset.prevImminent = nextImmStr;
}

function smartSyncDepartureCards(listEl, schedules, isBoard = false, missingTheo = []) {
    if (!listEl || !Array.isArray(schedules) || schedules.length === 0) return false;
    const cardSelector = isBoard ? '.board-card' : '.departure-card';
    const existingCards = Array.from(listEl.querySelectorAll(cardSelector));
    if (existingCards.length === 0) return false;

    const existingByKey = new Map();
    existingCards.forEach(el => {
        el.style.display = '';
        const k = el.dataset.cardKey;
        if (k && !existingByKey.has(k)) {
            existingByKey.set(k, el);
        } else if (k && existingByKey.has(k)) {
            el.remove();
        }
    });

    const nextKeys = schedules.map(computeScheduleItemKey);
    const currentCards = Array.from(listEl.querySelectorAll(cardSelector));
    const prevKeys = currentCards.map(el => el.dataset.cardKey || '');
    const sameOrder = prevKeys.length === nextKeys.length && prevKeys.every((k, idx) => k === nextKeys[idx]);

    if (sameOrder) {
        withPreservedScroll(listEl, () => {
            schedules.forEach(s => {
                const k = computeScheduleItemKey(s);
                const el = existingByKey.get(k);
                if (el) patchDepartureCardElement(el, s, isBoard);
            });
            syncTheoreticalFooterInContainer(listEl, missingTheo);
        });
        return true;
    }

    withPreservedScroll(listEl, () => {
        const nextKeySet = new Set(nextKeys);
        existingByKey.forEach((el, k) => {
            if (!nextKeySet.has(k)) {
                el.remove();
                existingByKey.delete(k);
            }
        });

        schedules.forEach((s, idx) => {
            const k = computeScheduleItemKey(s);
            let cardEl = existingByKey.get(k);
            if (cardEl) {
                cardEl.style.display = '';
                cardEl.classList.remove('is-departing', 'is-entering');
                cardEl.style.setProperty('--stagger-idx', String(Math.min(idx, isBoard ? 12 : 10)));
                patchDepartureCardElement(cardEl, s, isBoard);
            } else {
                const temp = document.createElement('div');
                temp.innerHTML = buildDepartureCardHtml(s, idx, isBoard).trim();
                cardEl = temp.firstElementChild;
                if (!prefersReducedMotion()) {
                    cardEl.classList.add('is-entering');
                    setTimeout(() => {
                        if (cardEl && cardEl.isConnected) cardEl.classList.remove('is-entering');
                    }, 280);
                }
                existingByKey.set(k, cardEl);
            }
            const refNode = listEl.children[idx] || null;
            if (refNode !== cardEl) {
                listEl.insertBefore(cardEl, refNode);
            }
        });

        syncTheoreticalFooterInContainer(listEl, missingTheo);
    });
    return true;
}

function updateAllServerFooters() {
    const label = formatServerUpdatedLabel();
    const stopFooter = document.querySelector('#stop-schedule-container .stop-panel-footer');
    if (stopFooter) {
        stopFooter.textContent = label;
    }
    const timelineFooter = document.getElementById('timeline-footer');
    if (timelineFooter) {
        timelineFooter.textContent = label;
    }
    const boardFooter = document.getElementById('board-footer');
    if (boardFooter) {
        const stopName = document.body.dataset.stopName || '';
        boardFooter.textContent = stopName ? `${label} • Prochains départs à ${stopName}` : label;
    }
}

document.addEventListener("DOMContentLoaded", () => {
    initPWA();
    injectTimelineModal();
    
    const page = document.body.dataset.page;
    if (page === "index") {
        initIndex();
    } else if (page === "display") {
        initDisplay();
    }
});

// ==========================================
// --- LOGIQUE SPECIFIQUE : INDEX & ACCUEIL ---
// ==========================================

let allAlerts = [];
let selectedAlertFilters = new Set();
let currentStopRouteNames = new Set();

function updateURLParam(key, value) {
    const url = new URL(window.location);
    const cur = url.searchParams.get(key);
    const next = value ? String(value) : null;
    if (cur === next) return;
    if (next) url.searchParams.set(key, next);
    else url.searchParams.delete(key);
    window.history.replaceState({}, '', url);
}

let traficSelectedMode = 'all';

function _traficDetectLineMode(code) {
    const upper = String(code || '').trim().toUpperCase();
    if (!upper || upper === 'GLOBAL' || upper === 'VILLE') return 'global';
    if (upper === 'TELEO' || upper.includes('TELEO')) return 'cable_car';
    if (upper === 'TER') return 'train';
    if (/^T\d+$/.test(upper)) return 'tram';
    if (['A', 'B', 'C'].includes(upper)) return 'metro';
    if (typeof _crowdLineMode === 'function') {
        const m = _crowdLineMode(upper);
        if (m && m !== 'global') return m;
    }
    return 'bus';
}

window.setTraficMode = function(mode) {
    traficSelectedMode = mode || 'all';
    renderAlertFilterBadges();
    window.filterAlerts();
};

function _hasSelectedAlertRoute(name) {
    const target = String(name || '').trim().toUpperCase();
    for (const item of selectedAlertFilters) {
        if (String(item || '').trim().toUpperCase() === target) return true;
    }
    return false;
}

function getFilteredCrowdAlertsForTraffic() {
    const list = typeof window._getCrowdActiveAlerts === 'function' ? window._getCrowdActiveAlerts() : [];
    return list.filter(a => {
        const lines = typeof _crowdAlertLinesList === 'function' ? _crowdAlertLinesList(a) : [];
        if (traficSelectedMode !== 'all') {
            const nonGlobal = lines.filter(l => _traficDetectLineMode(l) !== 'global');
            if (!nonGlobal.some(l => _traficDetectLineMode(l) === traficSelectedMode)) return false;
        }
        if (selectedAlertFilters.size > 0) {
            return lines.some(l => _hasSelectedAlertRoute(l));
        }
        return true;
    });
}

function renderAlertFilterBadges() {
    const modeContainer = document.getElementById('trafic-mode-pills');
    const badgesContainer = document.getElementById('alert-filter-badges');
    if (!badgesContainer) return;

    const crowdList = typeof window._getCrowdActiveAlerts === 'function' ? window._getCrowdActiveAlerts() : [];
    if ((!Array.isArray(allAlerts) || allAlerts.length === 0) && crowdList.length === 0) {
        if (modeContainer) { modeContainer.style.display = 'none'; modeContainer.innerHTML = ''; }
        badgesContainer.innerHTML = '';
        return;
    }

    const allRoutesRaw = [];
    (allAlerts || []).forEach(alert => {
        allRoutesRaw.push({
            name: String(alert.route_name || 'Global').trim() || 'Global',
            bg: String(alert.route_color || 'e36c0a').replace(/^#/, ''),
            fg: String(alert.route_text_color || 'ffffff').replace(/^#/, '')
        });
    });
    crowdList.forEach(a => {
        const seen = new Set();
        const lines = typeof _crowdAlertLinesList === 'function' ? _crowdAlertLinesList(a) : [];
        lines.forEach(l => {
            const k = l.toUpperCase();
            if (seen.has(k)) return;
            seen.add(k);
            const cols = typeof _crowdResolveLineColors === 'function' ? _crowdResolveLineColors(l) : { bg: 'e36c0a', fg: 'ffffff' };
            allRoutesRaw.push({ name: l, bg: cols.bg, fg: cols.fg });
        });
    });

    const hasActiveStop = Boolean(
        typeof currentFilteredStopId !== 'undefined' &&
        currentFilteredStopId &&
        typeof currentStopRouteNames !== 'undefined' &&
        currentStopRouteNames.size > 0
    );

    const stopRoutesUpper = hasActiveStop
        ? new Set(Array.from(currentStopRouteNames).map(x => String(x || '').trim().toUpperCase()).filter(Boolean))
        : null;

    const scopedRoutesRaw = hasActiveStop
        ? allRoutesRaw.filter(r => {
            const u = String(r.name || '').trim().toUpperCase();
            return u === 'GLOBAL' || u === 'VILLE' || stopRoutesUpper.has(u);
        })
        : allRoutesRaw;

    const modesPresent = new Set(
        scopedRoutesRaw
            .map(r => _traficDetectLineMode(r.name))
            .filter(m => ['metro', 'tram', 'cable_car', 'bus'].includes(m))
    );
    if (traficSelectedMode !== 'all' && !modesPresent.has(traficSelectedMode)) {
        traficSelectedMode = 'all';
    }

    if (modeContainer) {
        const order = ['metro', 'tram', 'cable_car', 'bus'];
        const present = order.filter(m => modesPresent.has(m));
        if (present.length >= 1) {
            modeContainer.style.display = 'grid';
            const labels = { all: 'Tous', metro: 'Métro', tram: 'Tram', cable_car: 'Téléphérique', bus: 'Bus' };
            const opts = ['all', ...present];
            modeContainer.style.gridTemplateColumns = `repeat(${opts.length}, minmax(0, 1fr))`;
            modeContainer.innerHTML = opts.map(val => {
                const ico = (typeof _CROWD_MODE_ICONS !== 'undefined' && _CROWD_MODE_ICONS[val]) ? _CROWD_MODE_ICONS[val] : '';
                return `<button type="button" class="crowd-mode-btn${traficSelectedMode === val ? ' is-active' : ''}" data-mode="${val}" onclick="setTraficMode('${val}')">${ico}<span>${labels[val]}</span></button>`;
            }).join('');
        } else {
            modeContainer.style.display = 'none';
            modeContainer.innerHTML = '';
        }
    }

    const routeMap = new Map();
    scopedRoutesRaw.forEach(r => {
        const m = _traficDetectLineMode(r.name);
        if (traficSelectedMode !== 'all') {
            if (m === 'global') {
                if (!_hasSelectedAlertRoute(r.name)) return;
            } else if (m !== traficSelectedMode) {
                return;
            }
        }
        const key = r.name.toUpperCase();
        if (!routeMap.has(key)) {
            routeMap.set(key, { route_name: r.name, route_color: r.bg, route_text_color: r.fg, count: 0 });
        }
        routeMap.get(key).count += 1;
    });

    const routes = Array.from(routeMap.values()).sort((a, b) => {
        if (a.route_name === 'Global') return -1;
        if (b.route_name === 'Global') return 1;
        return a.route_name.localeCompare(b.route_name, 'fr', { numeric: true });
    });

    const hasFilter = selectedAlertFilters.size > 0;
    badgesContainer.innerHTML = `<span class="stop-badges">` +
        routes.map((r, i) => {
            const safeName = r.route_name.replace(/'/g, "\'");
            const countSuffix = r.count > 1 ? `<span class="badge-count">${r.count}</span>` : '';
            const stateClass = hasFilter ? (_hasSelectedAlertRoute(r.route_name) ? ' is-selected' : ' is-dimmed') : '';
            return `<span class="badge filter-badge alert-filter-badge${stateClass}" style="--stagger-idx:${i}; background-color: #${r.route_color}; color: #${r.route_text_color};" data-alert-route="${r.route_name}" onclick="toggleAlertFilter('${safeName}')" title="Filtrer les infos ${r.route_name}">${r.route_name}${countSuffix}</span>`;
        }).join('') +
        `</span>`;
}

window.toggleAlertFilter = function(routeName) {
    const target = String(routeName || '').trim().toUpperCase();
    let removed = false;
    Array.from(selectedAlertFilters).forEach(item => {
        if (String(item || '').trim().toUpperCase() === target) {
            selectedAlertFilters.delete(item);
            removed = true;
        }
    });
    if (!removed) selectedAlertFilters.add(routeName);
    renderAlertFilterBadges();
    window.filterAlerts();
};

function _renderTrafficCrowdCard(a, i) {
    return _crowdCardHtml(a, { extraClass: 'trafic-crowd-card', staggerIdx: i, distPrefix: true });
}

function renderAlerts(alertsToRender) {
    const alertsDiv = document.getElementById('alerts-container');
    if (!alertsDiv) return;
    const crowdFiltered = getFilteredCrowdAlertsForTraffic();
    const filterKey = Array.from(selectedAlertFilters).sort().join(',');
    const contentSig = JSON.stringify({
        m: traficSelectedMode,
        t: (alertsToRender || []).map(a => [a._idx, a.route_name, a.header, a.description]),
        c: crowdFiltered.map(a => [a.id, a.confirmations, Math.floor((a.age_sec || 0) / 60), a.distance_km ?? null])
    });
    const alertsSig = `${filterKey}::${contentSig}`;
    if (lastRenderedHashes.alerts === alertsSig && alertsDiv.children.length > 0) return;
    if (lastRenderedHashes.alertsContentSig === contentSig && alertsDiv.querySelector('.trafic-tousteo-list')) {
        const activeSet = new Set((alertsToRender || []).map((a, i) => String(a._idx !== undefined ? a._idx : i)));
        const existingList = alertsDiv.querySelector('.trafic-tousteo-list');
        const detailsEls = Array.from(existingList.querySelectorAll('details[data-alert-idx]'));
        if (detailsEls.length > 0 && activeSet.size > 0) {
            existingList.setAttribute('data-filter-anim', 'off');
            detailsEls.forEach(el => {
                const idx = String(el.getAttribute('data-alert-idx'));
                el.style.display = activeSet.has(idx) ? '' : 'none';
            });
            lastRenderedHashes.alerts = alertsSig;
            lastRenderedHashes.alertsFilterKey = filterKey;
            clearTimeout(existingList._filterAnimTimer);
            existingList._filterAnimTimer = setTimeout(() => {
                if (existingList.isConnected) existingList.removeAttribute('data-filter-anim');
            }, 200);
            return;
        }
    }
    const prevScroll = alertsDiv.scrollTop;
    const sameFilter = lastRenderedHashes.alertsFilterKey === filterKey;
    lastRenderedHashes.alerts = alertsSig;
    lastRenderedHashes.alertsContentSig = contentSig;
    lastRenderedHashes.alertsFilterKey = filterKey;

    const isFiltering = selectedAlertFilters.size > 0;
    const canReport = Boolean(document.getElementById('crowd-alert-modal'));

    const crowdSectionHtml = crowdFiltered.length > 0
        ? `<div class="trafic-section-block">
                <div class="home-section-label trafic-section-label">
                    <div class="home-section-label-left">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        <span></span>
                    </div>
                    ${canReport ? `<button type="button" class="home-clear-recents-btn" onclick="openCrowdAlertModal('alert')">+ Signaler</button>` : ''}
                </div>
                <div class="departures-cards-list trafic-crowd-list">${crowdFiltered.map(_renderTrafficCrowdCard).join('')}</div>
            </div>`
        : '';

    const openAlertIdxs = new Set(
        Array.from(alertsDiv.querySelectorAll('details[open][data-alert-idx]'))
            .map(el => String(el.getAttribute('data-alert-idx')))
    );
    const tousteoBody = (alertsToRender && alertsToRender.length > 0)
        ? alertsToRender.map((alert, i) => {
            const alertIdx = alert._idx !== undefined ? alert._idx : i;
            const openAttr = openAlertIdxs.has(String(alertIdx)) ? ' open' : '';
            const staggerAttr = sameFilter ? '' : ` style="--stagger-idx:${i};"`;
            return `<details${openAttr}${staggerAttr} data-alert-idx="${alertIdx}"><summary><div><span class="badge" style="background-color:#${alert.route_color};color:#${alert.route_text_color};">${alert.route_name}</span><span>${alert.header}</span></div></summary><div class="details-content" style="font-size:0.9em;">${alert.description}</div></details>`;
        }).join('')
        : `<p class="trafic-empty-note">${isFiltering ? "Aucune info Tisséo pour cette sélection." : "Aucune info Toustéo en cours sur le réseau."}</p>`;

    const existingWrap = alertsDiv.querySelector('.trafic-split-wrap');
    const existingList = alertsDiv.querySelector('.trafic-tousteo-list');
    const existingCrowdBlock = alertsDiv.querySelector('.trafic-split-wrap > .trafic-section-block:not(:has(.trafic-tousteo-list))');
    const nextCrowdHtml = crowdSectionHtml || '';

    if (existingWrap && existingList) {
        const curCrowdHtml = existingCrowdBlock ? existingCrowdBlock.outerHTML : '';
        if (curCrowdHtml !== nextCrowdHtml) {
            if (existingCrowdBlock && nextCrowdHtml) {
                existingCrowdBlock.outerHTML = nextCrowdHtml;
            } else if (existingCrowdBlock && !nextCrowdHtml) {
                existingCrowdBlock.remove();
            } else if (!existingCrowdBlock && nextCrowdHtml) {
                existingWrap.insertAdjacentHTML('afterbegin', nextCrowdHtml);
            }
        }
        if (existingList.innerHTML !== tousteoBody) {
            existingList.setAttribute('data-filter-anim', 'off');
            existingList.innerHTML = tousteoBody;
            setTimeout(() => {
                if (existingList.isConnected) existingList.removeAttribute('data-filter-anim');
            }, 200);
        }
    } else {
        alertsDiv.innerHTML = `
            <div class="trafic-split-wrap">
                ${crowdSectionHtml}
                <div class="trafic-section-block">
                    <div class="home-section-label trafic-section-label">
                        <div class="home-section-label-left">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                            <span>Infos Tisséo</span>
                        </div>
                    </div>
                    <div class="trafic-tousteo-list">${tousteoBody}</div>
                </div>
            </div>
        `;
    }
    alertsDiv.scrollTop = sameFilter ? prevScroll : 0;
}

function getFilteredAlertsList() {
    return (allAlerts || []).filter(alert => {
        const rName = alert.route_name || 'Global';
        if (traficSelectedMode !== 'all') {
            const m = _traficDetectLineMode(rName);
            if (m === 'global') return false;
            if (m !== traficSelectedMode) return false;
        }
        if (selectedAlertFilters.size > 0) {
            return _hasSelectedAlertRoute(rName);
        }
        return true;
    });
}

function setFloatingAlertsVisibility(visible) {
    const floatingBtn = document.getElementById('btn-floating-alerts');
    if (!floatingBtn) return;
    if (visible) {
        floatingBtn.style.display = 'inline-flex';
        if (!prefersReducedMotion()) {
            floatingBtn.style.animation = 'none';
            void floatingBtn.offsetHeight;
            floatingBtn.style.animation = '';
        }
    } else {
        floatingBtn.style.display = 'none';
    }
}

function updateDisplayAlertsUI(filteredAlerts) {
    const tickerEl = document.getElementById('display-alerts-ticker');
    const trackEl = document.getElementById('display-alerts-ticker-track');
    const viewportEl = tickerEl ? tickerEl.querySelector('.alerts-ticker-viewport') : null;
    const floatingBtn = document.getElementById('btn-floating-alerts');
    if (!tickerEl || !trackEl || !floatingBtn) return;

    if (filteredAlerts.length === 0) {
        tickerEl.style.display = 'none';
        tickerEl.classList.remove('is-static');
        trackEl.classList.remove('is-static');
        trackEl.innerHTML = '';
        setFloatingAlertsVisibility(true);
        return;
    }

    setFloatingAlertsVisibility(false);
    const wasHidden = tickerEl.style.display === 'none';
    tickerEl.style.display = 'flex';
    if (wasHidden && !prefersReducedMotion()) {
        tickerEl.style.animation = 'none';
        void tickerEl.offsetHeight;
        tickerEl.style.animation = '';
    }

    const itemsHtml = filteredAlerts.map((alert, i) => {
        const alertIdx = alert._idx !== undefined ? alert._idx : i;
        const bgColor = `#${alert.route_color || 'e36c0a'}`;
        const textColor = `#${alert.route_text_color || 'ffffff'}`;
        return `
            <button type="button" class="alerts-ticker-item" onclick="openDisplayAlertItem(${alertIdx})">
                <span class="badge" style="background-color: ${bgColor}; color: ${textColor};">${alert.route_name}</span>
                <span class="alerts-ticker-text">${alert.header}</span>
            </button>
        `;
    }).join('<span class="alerts-ticker-sep" aria-hidden="true">•</span>');

    tickerEl.classList.remove('is-static');
    trackEl.classList.remove('is-static');
    trackEl.style.animationDuration = '';
    trackEl.innerHTML = `<div class="alerts-ticker-group">${itemsHtml}</div>`;

    requestAnimationFrame(() => {
        if (!tickerEl.isConnected || !trackEl.isConnected) return;
        const firstGroup = trackEl.querySelector('.alerts-ticker-group');
        const availWidth = viewportEl ? viewportEl.clientWidth : tickerEl.clientWidth;
        const fits = !firstGroup || !availWidth || firstGroup.scrollWidth <= availWidth;

        if (fits) {
            tickerEl.classList.add('is-static');
            trackEl.classList.add('is-static');
            trackEl.style.animation = 'none';
            trackEl.style.transform = 'none';
            return;
        }

        trackEl.style.animation = '';
        trackEl.style.transform = '';
        trackEl.innerHTML = `
            <div class="alerts-ticker-group">${itemsHtml}<span class="alerts-ticker-sep" aria-hidden="true">•</span></div>
            <div class="alerts-ticker-group" aria-hidden="true">${itemsHtml}<span class="alerts-ticker-sep">•</span></div>
        `;
        const totalChars = filteredAlerts.reduce((acc, a) => acc + (a.header ? a.header.length : 20) + 8, 0);
        const duration = Math.max(14, Math.round(totalChars * 0.22));
        trackEl.style.animationDuration = `${duration}s`;
    });
}

window.openDisplayAlertItem = function(alertIdx) {
    window.openDisplayAlertsDrawer();

    const target = document.querySelector(`#alerts-container details[data-alert-idx="${alertIdx}"]`);
    if (target) {
        target.open = true;
        target.classList.remove('is-highlighted');
        void target.offsetWidth;
        target.classList.add('is-highlighted');
        setTimeout(() => {
            target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        }, 80);
    }
};

window.filterAlerts = function() {
    const filtered = getFilteredAlertsList();
    renderAlerts(filtered);
    updateDisplayAlertsUI(filtered);
};

window.scrollToTrafficAlert = function(alertIdx) {
    const traficPanel = document.getElementById('panel-trafic');
    if (traficPanel) {
        traficPanel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }
    if (alertIdx !== undefined && alertIdx !== null) {
        const target = document.querySelector(`#alerts-container details[data-alert-idx="${alertIdx}"]`);
        if (target) {
            target.open = true;
            target.classList.remove('is-highlighted');
            void target.offsetWidth;
            target.classList.add('is-highlighted');
            target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        }
    }
};

// --- RENDU DE L'ÉCRAN D'ACCUEIL (DERNIER ARRÊT + FAVORIS) ---

window.openPresetStop = function(stopId, stopName, linesParam, quaiParam = null) {
    parseRouteFiltersParam(linesParam || '');
    selectedQuaiMode = (quaiParam === 'q0' || quaiParam === 'q1') ? quaiParam : 'all';
    updateURLParam('quai', selectedQuaiMode === 'all' ? null : selectedQuaiMode);
    window.selectStop(stopId, stopName, true);
};

function renderHomeQuaiBadgeHtml(kind, idx, quaiVal, hasTwoQuais) {
    const mode = (quaiVal === 'q0' || quaiVal === 'q1') ? quaiVal : 'all';
    if (!hasTwoQuais && mode === 'all') return '';
    const activeCls = mode !== 'all' ? ' is-active' : '';
    const sym = getQuaiSymbol(mode);
    return `<span class="home-quai-pill${activeCls}" title="Sens / Quai (${sym})" aria-hidden="true">${renderQuaiIconSvg(mode)}</span>`;
}

window.clearRecentStops = function(event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    const saved = getSavedState();
    const patch = {
        recent_stops: [],
        recents_cleared_at: Date.now()
    };
    if (saved.last_stop && saved.last_stop.stop_id && !isPresetFavorite(saved.last_stop.stop_id, saved.last_stop.lines, saved.last_stop.quai)) {
        patch.last_stop = null;
    }
    if (saved.stop_id && !isPresetFavorite(saved.stop_id, saved.lines || null, null)) {
        patch.stop_id = null;
        patch.stop_name = null;
        patch.lines = null;
    }
    updateSavedState(patch);

    if (currentFilteredStopId) return;

    const clearBtn = event && event.currentTarget ? event.currentTarget : document.querySelector('.home-clear-recents-btn');
    if (clearBtn) {
        clearBtn.classList.add('is-clearing');
    }

    const sectionBlock = clearBtn ? clearBtn.closest('.home-section-block') : null;
    if (!sectionBlock) {
        renderHomeScreen();
        return;
    }

    const cards = Array.from(sectionBlock.querySelectorAll('.home-stop-card'));
    if (cards.length === 0) {
        animateRemoveElement(sectionBlock, () => sectionBlock.remove());
        return;
    }

    cards.forEach((card, i) => {
        setTimeout(() => {
            animateRemoveElement(card, () => {
                if (!sectionBlock.querySelector('.home-stop-card:not([data-removing="1"])')) {
                    animateRemoveElement(sectionBlock, () => sectionBlock.remove());
                }
            });
        }, i * 55);
    });
};

function animateRemoveElement(el, onDone) {
    if (!el || !el.isConnected) {
        if (typeof onDone === 'function') onDone();
        return;
    }
    if (el.dataset.removing === '1') return;
    el.dataset.removing = '1';

    if (prefersReducedMotion()) {
        if (typeof onDone === 'function') onDone();
        return;
    }

    const startHeight = el.getBoundingClientRect().height;
    el.style.boxSizing = 'border-box';
    el.style.overflow = 'hidden';
    el.style.maxHeight = `${startHeight}px`;
    el.style.opacity = '1';
    el.style.transform = 'translateY(0) scale(1)';
    el.style.transition = 'opacity 200ms ease, transform 220ms ease, max-height 240ms cubic-bezier(0.22, 1, 0.36, 1), margin 240ms cubic-bezier(0.22, 1, 0.36, 1), padding 240ms cubic-bezier(0.22, 1, 0.36, 1)';

    void el.offsetHeight;

    requestAnimationFrame(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(-6px) scale(0.97)';
        el.style.maxHeight = '0px';
        el.style.marginTop = '0px';
        el.style.marginBottom = '0px';
        el.style.paddingTop = '0px';
        el.style.paddingBottom = '0px';
    });

    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        if (typeof onDone === 'function') onDone();
    };

    el.addEventListener('transitionend', (ev) => {
        if (ev.target === el && (ev.propertyName === 'max-height' || ev.propertyName === 'opacity')) {
            finish();
        }
    });
    setTimeout(finish, 280);
}

function animateCloseModal(modalEl, afterHide) {
    if (!modalEl) {
        if (typeof afterHide === 'function') afterHide();
        return;
    }
    if (modalEl.style.display === 'none' || !modalEl.style.display) {
        if (typeof afterHide === 'function') afterHide();
        return;
    }
    if (prefersReducedMotion()) {
        modalEl.style.display = 'none';
        if (typeof afterHide === 'function') afterHide();
        return;
    }
    if (modalEl.dataset.closing === '1') return;
    modalEl.dataset.closing = '1';
    modalEl.classList.add('is-closing');

    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        modalEl.classList.remove('is-closing');
        modalEl.style.display = 'none';
        delete modalEl.dataset.closing;
        if (typeof afterHide === 'function') afterHide();
    };

    modalEl.addEventListener('animationend', (ev) => {
        if (ev.target === modalEl) {
            finish();
        }
    });
    setTimeout(finish, 220);
}

function getFavoriteTransportKind(fav) {
  if (!fav || typeof fav !== "object") return null;
  const sid = String(fav.stop_id || "").trim();
  const kind = String(fav.kind || "").trim().toLowerCase();
  const src = String(fav.source || "").trim().toLowerCase();
  const saved = (typeof getSavedState === "function") ? getSavedState() : {};
  const cachedRoutes = (saved.stop_routes_cache && saved.stop_routes_cache[sid]) || [];
  const filterMap = (typeof parseLinesToMap === "function") ? parseLinesToMap(fav.lines || "") : new Map();
  const routeCodes = [
    ...cachedRoutes.map((r) => String((r && (r.route_short_name || r.route_name)) || "").trim()),
    ...Array.from(filterMap.keys()),
  ];
  const hasTer = routeCodes.some((c) => c.toUpperCase() === "TER");
  const hasLio = routeCodes.some((c) => /^lio(\b|\s|\d)/i.test(c));

  if (hasTer || sid.startsWith("StopArea:OCE") || kind === "station" || src === "sncf_ter" || src === "lio_ter") {
    return "train";
  }
  if (hasLio || sid.startsWith("lio_stop:") || kind === "lio_stop" || src === "lio_car") {
    return "coach";
  }
  return null;
}

function renderFavoriteTransportIconHtml(fav) {
  const tk = getFavoriteTransportKind(fav);
  if (tk === "train") {
    return `<span class="home-card-mode-icon" title="Gare TER" aria-hidden="true">${SEARCH_STATION_SVG}</span>`;
  }
  if (tk === "coach") {
    return `<span class="home-card-mode-icon is-lio-coach" title="Car liO" aria-hidden="true">${SEARCH_COACH_SVG}</span>`;
  }
  return "";
}

function renderHomeScreen() {
    const container = document.getElementById('stop-schedule-container');
    if (!container) return;

    const favorites = getFavoritesFromState();
    const recents = getRecentsFromState();

    let html = `<div class="home-sections-wrap">`;

    if (favorites.length > 0) {
        html += `
            <div class="home-section-block">
                <div class="home-section-label">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="none" aria-hidden="true">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                    </svg>
                    <span>Arrêts favoris</span>
                </div>
                <div class="home-cards-stack">
        `;

        const savedQuaisCache = getSavedState().stop_quais_cache || {};
        favorites.forEach((fav, idx) => {
            const safeId = fav.stop_id.replace(/'/g, "\\'");
            const safeName = (fav.stop_name || '').replace(/'/g, "\\'");
            const safeLines = (fav.lines || '').replace(/'/g, "\\'");
            const safeFavQuai = ((fav.quai === 'q0' || fav.quai === 'q1') ? fav.quai : '').replace(/'/g, "\\'");
            const hasTwoQuais = Array.isArray(savedQuaisCache[fav.stop_id]) && savedQuaisCache[fav.stop_id].length === 2;
            const previewDomId = `preview-fav-${idx}`;
            html += `
                <div class="home-stop-card" style="--stagger-idx:${idx};" onclick="openPresetStop('${safeId}', '${safeName}', '${safeLines}', '${safeFavQuai}')">
                    <div class="home-card-top">
                        <div class="home-card-heading">
                            <span class="home-card-title-wrap">${renderFavoriteTransportIconHtml(fav)}<span class="home-card-title">${fav.stop_name}</span></span>
                            <span class="home-card-commune" data-commune-stop="${fav.stop_id}">${fav.commune || ''}</span>
                        </div>
                        <button type="button" class="home-card-star-btn is-active" onclick="toggleFavoritePreset('${safeId}', '${safeName}', '${safeLines}', event, '${safeFavQuai}')" title="Retirer des favoris" aria-label="Retirer des favoris">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                            </svg>
                        </button>
                    </div>
                    <div class="home-card-badges-row">
                        ${renderHomeQuaiBadgeHtml('fav', idx, fav.quai, hasTwoQuais)}
                        ${renderPresetFilterPills(fav.stop_id, fav.lines)}
                    </div>
                    <div class="home-card-preview" id="${previewDomId}">Chargement des prochains passages…</div>
                </div>
            `;
        });

        html += `</div></div>`;
    }

    const visibleRecents = recents.filter(r => r && r.stop_id && !isExactFavoriteConfig(r.stop_id, r.lines, r.quai));
    const hasSavedStops = visibleRecents.length > 0 || favorites.length > 0;
    const nearbyBtnHtml = hasSavedStops ? '' : `
            <button type="button" onclick="openNearbyModal()" class="btn-display">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                    <circle cx="12" cy="10" r="3"></circle>
                </svg>
                <span>Se localiser</span>
            </button>`;
    if (visibleRecents.length > 0) {
        const savedQuaisRec = getSavedState().stop_quais_cache || {};
        html += `
            <div class="home-section-block">
                <div class="home-section-label">
                    <div class="home-section-label-left">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <polyline points="1 4 1 10 7 10"></polyline>
                            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
                        </svg>
                        <span>Récents</span>
                    </div>
                    <button type="button" class="home-clear-recents-btn" onclick="clearRecentStops(event)" title="Vider les récents" aria-label="Vider les récents">Effacer</button>
                </div>
                <div class="home-cards-stack">
        `;

        visibleRecents.forEach((rec, idx) => {
            const safeId = rec.stop_id.replace(/'/g, "\\'");
            const safeName = (rec.stop_name || '').replace(/'/g, "\\'");
            const safeLines = (rec.lines || '').replace(/'/g, "\\'");
            const safeRecQuai = ((rec.quai === 'q0' || rec.quai === 'q1') ? rec.quai : '').replace(/'/g, "\\'");
            const isFav = isPresetFavorite(rec.stop_id, rec.lines, rec.quai);
            const hasTwoQuais = Array.isArray(savedQuaisRec[rec.stop_id]) && savedQuaisRec[rec.stop_id].length === 2;
            const previewDomId = `preview-rec-${idx}`;
            html += `
                <div class="home-stop-card" style="--stagger-idx:${idx};" onclick="openPresetStop('${safeId}', '${safeName}', '${safeLines}', '${safeRecQuai}')">
                    <div class="home-card-top">
                        <div class="home-card-heading">
                            <span class="home-card-title-wrap">${renderFavoriteTransportIconHtml(rec)}<span class="home-card-title">${rec.stop_name}</span></span>
                            <span class="home-card-commune" data-commune-stop="${rec.stop_id}">${rec.commune || ''}</span>
                        </div>
                        <button type="button" class="home-card-star-btn${isFav ? ' is-active' : ''}" onclick="toggleFavoritePreset('${safeId}', '${safeName}', '${safeLines}', event, '${safeRecQuai}')" title="${isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-label="Favori">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                            </svg>
                        </button>
                    </div>
                    <div class="home-card-badges-row">
                        ${renderHomeQuaiBadgeHtml('rec', idx, rec.quai, hasTwoQuais)}
                        ${renderPresetFilterPills(rec.stop_id, rec.lines)}
                    </div>
                    <div class="home-card-preview" id="${previewDomId}">Chargement des prochains passages…</div>
                </div>
            `;
        });

        html += `</div></div>`;
    }

    html += `
        <div class="home-actions-stack">${nearbyBtnHtml}
            <div class="home-secondary-row">
                <button type="button" class="btn-help-home" onclick="openHelpModal()">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="10"></circle>
                        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                        <line x1="12" y1="17" x2="12.01" y2="17"></line>
                    </svg>
                    <span>À propos</span>
                </button>
                <button type="button" id="pwa-install-btn" class="btn-help-home btn-install-home" hidden onclick="triggerPwaInstall()">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 3v12"></path>
                        <path d="m7 10 5 5 5-5"></path>
                        <path d="M5 21h14"></path>
                    </svg>
                    <span>Installer</span>
                </button>
            </div>
        </div>
    </div>`;

    container.innerHTML = html;
    refreshHomePreviews();
}

function setPreviewTextSmooth(el, htmlStr) {
    if (!el) return;
    if (el.innerHTML === htmlStr) return;
    if (prefersReducedMotion()) {
        el.innerHTML = htmlStr;
        return;
    }
    el.classList.add('is-updating');
    setTimeout(() => {
        if (!el.isConnected) return;
        el.innerHTML = htmlStr;
        el.classList.remove('is-updating');
    }, 110);
}

async function refreshHomePreviews() {
    if (currentFilteredStopId) return;
    const favorites = getFavoritesFromState();
    const recents = getRecentsFromState();
    const visibleRecents = recents.filter(r => r && r.stop_id && !isExactFavoriteConfig(r.stop_id, r.lines, r.quai));

    const reqItems = [];
    visibleRecents.forEach((rec, idx) => {
        if (rec && rec.stop_id) {
            reqItems.push({ key: `preview-rec-${idx}`, stop_id: rec.stop_id, lines: rec.lines || '', quai: rec.quai || 'all' });
        }
    });
    favorites.forEach((fav, idx) => {
        if (fav && fav.stop_id) {
            reqItems.push({ key: `preview-fav-${idx}`, stop_id: fav.stop_id, lines: fav.lines || '', quai: fav.quai || 'all' });
        }
    });
    if (reqItems.length === 0) return;

    try {
        const res = await fetch('/api/home_previews', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: reqItems })
        });
        syncServerUpdatedAt(res);
        if (!res.ok) return;
        const data = await res.json();
        if (currentFilteredStopId || !data || !data.previews) return;

        const curSaved = getSavedState();
        const nextCommCache = { ...(curSaved.stop_commune_cache || {}) };
        const nextQuaiCache = { ...(curSaved.stop_quais_cache || {}) };
        let commMutated = false;
        let quaiMutated = false;

        reqItems.forEach(item => {
            const p = data.previews[item.key];
            if (!p) return;
            const el = document.getElementById(item.key);
            if (el && p.preview_html) {
                setPreviewTextSmooth(el, p.preview_html);
            }
            if (p.commune && nextCommCache[item.stop_id] !== p.commune) {
                nextCommCache[item.stop_id] = p.commune;
                commMutated = true;
            }
            if (p.commune) {
                document.querySelectorAll(`.home-card-commune[data-commune-stop="${CSS.escape(item.stop_id)}"]`).forEach(cEl => {
                    if (cEl.textContent !== p.commune) cEl.textContent = p.commune;
                });
            }
            if (Array.isArray(p.quais) && p.quais.length === 2 && JSON.stringify(nextQuaiCache[item.stop_id]) !== JSON.stringify(p.quais)) {
                nextQuaiCache[item.stop_id] = p.quais;
                quaiMutated = true;
            }
        });

        const patch = {};
        if (commMutated) {
            patch.stop_commune_cache = nextCommCache;
            if (Array.isArray(curSaved.favorites)) {
                patch.favorites = curSaved.favorites.map(f => (f && nextCommCache[f.stop_id] && f.commune !== nextCommCache[f.stop_id])
                    ? { ...f, commune: nextCommCache[f.stop_id] }
                    : f);
            }
            if (curSaved.last_stop && nextCommCache[curSaved.last_stop.stop_id] && curSaved.last_stop.commune !== nextCommCache[curSaved.last_stop.stop_id]) {
                patch.last_stop = { ...curSaved.last_stop, commune: nextCommCache[curSaved.last_stop.stop_id] };
            }
        }
        if (quaiMutated) {
            patch.stop_quais_cache = nextQuaiCache;
        }
        if (Object.keys(patch).length > 0) {
            updateSavedState(patch);
            if (quaiMutated && !currentFilteredStopId && !document.querySelector('.home-stop-card[data-removing="1"], .home-section-block[data-removing="1"]')) {
                renderHomeScreen();
            }
        }
    } catch (_) {}
}

// --- GÉOLOCALISATION 100 % LOCALE & MODALES ---

let stopsGeoCatalogCache = null;
const GEO_CACHE_NAME = 'tousteo-nano-geo-v31';
const NEARBY_RESULTS_LIMIT = 8;

function haversineKm(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const r = 6371.0;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function decodeStopsGeoPayload(raw) {
    if (!raw || !Array.isArray(raw.r) || !Array.isArray(raw.s)) return [];
    const routes = raw.r.map(([route_short_name, route_color, route_text_color]) => ({
        route_short_name,
        route_color,
        route_text_color
    }));
    return raw.s.map(([stop_id, stop_name, lat, lon, rIdx]) => ({
        stop_id,
        stop_name,
        lat,
        lon,
        routes: Array.isArray(rIdx) ? rIdx.map(i => routes[i]).filter(Boolean) : []
    }));
}

async function getStopsGeoCatalog() {
    if (stopsGeoCatalogCache) return stopsGeoCatalogCache;

    if ('caches' in window) {
        try {
            const cache = await caches.open(GEO_CACHE_NAME);
            const cachedResp = await cache.match('/api/stops_geo');
            if (cachedResp) {
                const raw = await cachedResp.json();
                stopsGeoCatalogCache = decodeStopsGeoPayload(raw);
                // Rafraîchissement discret en arrière-plan
                fetch('/api/stops_geo').then(fresh => {
                    if (fresh.ok) cache.put('/api/stops_geo', fresh);
                }).catch(() => {});
                return stopsGeoCatalogCache;
            }
        } catch (e) {}
    }

    const res = await fetch('/api/stops_geo');
    syncServerUpdatedAt(res);
        if (!res.ok) throw new Error('Catalogue des arrêts indisponible');
    const resClone = res.clone();
    const raw = await res.json();
    stopsGeoCatalogCache = decodeStopsGeoPayload(raw);

    if ('caches' in window) {
        caches.open(GEO_CACHE_NAME)
            .then(cache => cache.put('/api/stops_geo', resClone))
            .catch(() => {});
    }
    return stopsGeoCatalogCache;
}

function formatNearbyDistance(distanceKm) {
    const val = parseFloat(distanceKm);
    if (Number.isNaN(val)) return `${distanceKm} km`;
    if (val < 1) {
        return `${Math.max(10, Math.round(val * 1000))} m`;
    }
    return `${val.toFixed(1)} km`;
}

let nearbySelectionTarget = null;

const SEARCH_STREET_PIN_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>';
const SEARCH_STATION_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11V7a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4"></path><rect x="4" y="6" width="16" height="11" rx="2.5"></rect><path d="M7 11h10"></path><circle cx="8.5" cy="14.5" r="1"></circle><circle cx="15.5" cy="14.5" r="1"></circle><path d="M8 17l-2.5 3.5M16 17l2.5 3.5"></path></svg>';

const SEARCH_COACH_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5v3M21.5 7.5v3"></path><rect x="5" y="4" width="14" height="14" rx="2.5"></rect><path d="M5 11.5h14"></path><circle cx="8.5" cy="14.8" r="1"></circle><circle cx="15.5" cy="14.8" r="1"></circle><path d="M7.5 18v2.2M16.5 18v2.2"></path></svg>';

function isStationSearchItem(item) {
    if (!item || typeof item !== "object") return false;
    return item.kind === "station" || Boolean(item.is_station) || String(item.stop_id || "").startsWith("StopArea:OCE");
}

function isLioStopSearchItem(item) {
    if (!item || typeof item !== "object") return false;
    return item.kind === "lio_stop" || Boolean(item.is_lio_stop) || String(item.stop_id || "").startsWith("lio_stop:");
}

(function injectStationSearchStyles() {
    if (typeof document === "undefined" || document.getElementById("station-search-style")) return;
    const st = document.createElement("style");
    st.id = "station-search-style";
    st.textContent = `
        .station-result-badge {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 26px;
            height: 26px;
            border-radius: 8px;
            background: #ffffff;
            color: #034ea2;
            border: 1px solid rgba(3, 78, 162, 0.28);
            flex-shrink: 0;
        }
        .station-result-badge.is-lio-coach {
            background: #ffffff;
            color: #0b4fa8;
            border-color: rgba(11, 79, 168, 0.28);
        }
        .stop-result-item.is-station-result .stop-result-main {
            display: flex;
            flex-direction: column;
        }
    `;
    (document.head || document.documentElement).appendChild(st);
})();

async function fetchUnifiedSearch(query, signal = null, mode = null) {
    const encoded = encodeURIComponent(query);
    const modeParam = mode ? `&mode=${encodeURIComponent(mode)}` : "";
    try {
        const res = await fetch(`/api/search_pastel?q=${encoded}${modeParam}`, signal ? { signal } : undefined);
        if (typeof syncServerUpdatedAt === "function") syncServerUpdatedAt(res);
        if (res.ok) return await res.json();
    } catch (err) {
        if (err && err.name === "AbortError") throw err;
    }
    const fb = await fetch(`/api/search?q=${encoded}`, signal ? { signal } : undefined);
    if (typeof syncServerUpdatedAt === "function") syncServerUpdatedAt(fb);
    if (!fb.ok) return [];
    return await fb.json();
}

function isStreetSearchItem(item) {
    if (!item || typeof item !== 'object') return false;
    return item.kind === 'street' || (!item.stop_id && Boolean(item.street_name || item.label));
}

function computeNearestStopsByName(catalog, lat, lon, limit = NEARBY_RESULTS_LIMIT) {
    const sorted = catalog.map(s => ({ stop_id: s.stop_id, stop_name: s.stop_name, routes: Array.isArray(s.routes) ? s.routes : [], distance: haversineKm(lat, lon, s.lat, s.lon) })).sort((a, b) => a.distance - b.distance);
    const byName = new Map();
    for (const s of sorted) {
        const key = (s.stop_name || '').trim().toLowerCase();
        if (!key) continue;
        const ex = byName.get(key);
        if (!ex) byName.set(key, { stop_id: s.stop_id, stop_name: s.stop_name, routes: [...s.routes], distance: s.distance });
        else {
            const seen = new Set(ex.routes.map(r => (typeof r === 'string' ? r : (r.route_name || r.name || r.route_id || JSON.stringify(r)))));
            for (const r of s.routes) {
                const rk = typeof r === 'string' ? r : (r.route_name || r.name || r.route_id || JSON.stringify(r));
                if (!seen.has(rk)) { seen.add(rk); ex.routes.push(r); }
            }
            if ((!ex.routes.length || String(ex.stop_id).startsWith('stop_area:')) && s.routes.length) ex.stop_id = s.stop_id;
        }
    }
    return Array.from(byName.values()).slice(0, limit);
}
/* Vérification locale légère réservée aux favoris localStorage & au basculement d'onglet */
function isItemAllowedForItinNetwork(item, mode = "pastel") {
    if (!item || typeof item !== "object") return false;
    if (mode === "lio") return true;
    const sid = String(item.stop_id || item.id || "").trim();
    const kind = String(item.kind || "").trim().toLowerCase();
    if (sid.startsWith("lio_stop:") || kind === "lio_stop" || item.source === "lio_car") return false;
    if (sid.startsWith("StopArea:OCE") || kind === "station") {
        if (mode !== "pastel_plus") return false;
        if (typeof item.is_pastel_plus === "boolean") return item.is_pastel_plus;
        if (item.fare_zone) return String(item.fare_zone).toLowerCase() === "pastel_plus";
        const m = sid.match(/OCE(\d{8})/i);
        const uic = item.uic || (m ? m[1] : "");
        return Boolean(uic && window.TER_PASTEL_STATIONS && Object.prototype.hasOwnProperty.call(window.TER_PASTEL_STATIONS, uic));
    }
    return true;
}

function buildStopRowViewModel(item, fallbackCommune = "") {
  const sid = String((item && (item.stop_id || item.id)) || "").trim();
  const name = String((item && (item.stop_name || item.label || item.name)) || sid).trim();
  const isStreet = typeof isStreetSearchItem === "function" && isStreetSearchItem(item);
  const isStation = !isStreet && typeof isStationSearchItem === "function" && isStationSearchItem(item);
  const isCoach = !isStreet && !isStation && (
    (typeof isLioStopSearchItem === "function" && isLioStopSearchItem(item)) ||
    String((item && item.source_label) || "").toLowerCase() === "car lio"
  );
  const kind = isStreet ? "street" : (isStation ? "station" : (isCoach ? "lio_stop" : ((item && item.kind) || "stop")));
  let routes = Array.isArray(item && item.routes) ? item.routes : [];
  if (!routes.length && sid && typeof getSavedState === "function") {
    const cached = (getSavedState().stop_routes_cache || {})[sid];
    if (Array.isArray(cached) && cached.length) routes = cached;
  }
  const commune = String((item && item.commune) || fallbackCommune || "").trim();
  const isPastelPlus = (typeof (item && item.is_pastel_plus) === "boolean")
    ? item.is_pastel_plus
    : ((item && item.fare_zone) ? String(item.fare_zone).toLowerCase() === "pastel_plus" : null);
  return { sid, name, commune, kind, isStreet, isStation, isCoach, routes, isPastelPlus };
}

function renderStopRowContentHtml(vm, opts = {}) {
  const badgesHtml = (opts.showBadges !== false && Array.isArray(vm.routes) && vm.routes.length > 0)
    ? `<div class="${opts.badgesClass || "stop-badges"}">${renderStopBadges(vm.routes)}</div>`
    : "";
  const iconHtml = vm.isStreet
    ? `<span class="street-result-pin" aria-hidden="true">${SEARCH_STREET_PIN_SVG}</span>`
    : (vm.isStation
        ? `<span class="station-result-badge" aria-hidden="true">${SEARCH_STATION_SVG}</span>`
        : (vm.isCoach ? `<span class="station-result-badge is-lio-coach" aria-hidden="true">${SEARCH_COACH_SVG}</span>` : ""));
  const communeHtml = (opts.showCommune !== false && vm.commune)
    ? `<span class="${opts.communeClass || "stop-result-commune"}">${escapeHtml(vm.commune)}</span>`
    : "";
  return `
    <div class="${opts.leadClass || "itin-stop-lead"}">
      ${iconHtml}
      <div class="${opts.mainClass || "stop-result-main"}">
        <span class="${opts.nameClass || "stop-result-name"}">${escapeHtml(vm.name)}</span>
        ${communeHtml}
      </div>
    </div>
    ${badgesHtml}
    ${opts.distanceHtml || ""}
    ${opts.chevronHtml || ""}
  `;
}

function renderNearbyStopsListHtml(nearest) {
    return nearest.map((s, i) => {
        const vm = buildStopRowViewModel(s);
        const safeName = vm.name.replace(/'/g, "\\'");
        const ppArg = typeof vm.isPastelPlus === "boolean" ? String(vm.isPastelPlus) : "null";
        const iconHtml = vm.isStation
            ? `<span class="station-result-badge" style="margin-right:10px;" aria-hidden="true">${SEARCH_STATION_SVG}</span>`
            : (vm.isCoach ? `<span class="station-result-badge is-lio-coach" style="margin-right:10px;" aria-hidden="true">${SEARCH_COACH_SVG}</span>` : '');
        const badgesHtml = Array.isArray(vm.routes) && vm.routes.length > 0
            ? `<div class="nearby-routes">${renderStopBadges(vm.routes)}</div>`
            : '';
        const distLabel = (typeof s.distance === "number" && !Number.isNaN(s.distance))
            ? formatNearbyDistance(s.distance)
            : '';
        return `<div class="nearby-item" style="--stagger-idx:${i};" onclick="selectNearbyStop('${vm.sid}', '${safeName}', '${vm.kind}', ${ppArg})">${iconHtml}<div class="nearby-item-main" style="flex:1;min-width:0;"><span class="nearby-name">${escapeHtml(vm.name)}</span>${badgesHtml}</div><div class="nearby-item-right">${distLabel ? `<span class="nearby-distance">${distLabel}</span>` : ''}<svg class="nearby-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg></div></div>`;
    }).join('');
}

async function fetchNearbyStationsAndCoaches(lat, lon, radiusKm = 15, limit = 12, mode = 'lio') {
    if (mode === 'pastel') return [];
    try {
        const res = await fetch(`/api/nearby_stations_coaches?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radius_km=${encodeURIComponent(radiusKm)}&limit=${encodeURIComponent(limit)}&mode=${encodeURIComponent(mode)}`);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data.results) ? data.results : [];
    } catch (_) {
        return [];
    }
}

function mergeNearbyWithStationsAndCoaches(tisseoNearest, extraList, limit = NEARBY_RESULTS_LIMIT) {
    const merged = [];
    const seen = new Set();
    const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
    for (const item of (tisseoNearest || [])) {
        const k = norm(item.stop_name);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        merged.push(item);
    }
    for (const item of (extraList || [])) {
        const k = norm(item.stop_name);
        if (!k) continue;
        if (seen.has(k)) {
            const existing = merged.find((x) => norm(x.stop_name) === k);
            if (existing && Array.isArray(item.routes) && item.routes.length) {
                existing.routes = Array.from(new Set([...(existing.routes || []), ...item.routes])).slice(0, 6);
                if (!existing.source_label && item.source_label) existing.source_label = item.source_label;
            }
            continue;
        }
        seen.add(k);
        merged.push(item);
    }
    return merged.sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999)).slice(0, Math.max(limit, 12));
}

function _isItinNearbyTarget(target) {
    return target === 'itin-from' || target === 'itin-to';
}

async function _computeNearbyStopsForContext(lat, lon, target = null, catalogPromise = null) {
    const isItin = _isItinNearbyTarget(target);
    const netMode = isItin
        ? ((typeof itinNetworkMode !== 'undefined' && (itinNetworkMode === 'pastel_plus' || itinNetworkMode === 'lio')) ? itinNetworkMode : 'pastel')
        : 'lio';
    const catProm = catalogPromise || getStopsGeoCatalog();
    if (netMode === 'pastel') {
        return computeNearestStopsByName(await catProm, lat, lon, NEARBY_RESULTS_LIMIT);
    }
    const [catalog, extra] = await Promise.all([
        catProm,
        fetchNearbyStationsAndCoaches(lat, lon, 15, 12, netMode),
    ]);
    return mergeNearbyWithStationsAndCoaches(
        computeNearestStopsByName(catalog, lat, lon, NEARBY_RESULTS_LIMIT),
        extra,
        NEARBY_RESULTS_LIMIT
    );
}

async function renderNearbyStopsForCoords(lat, lon, resultsDiv, emptyLabel = 'Aucun arrêt trouvé à proximité.', target = null) {
    try {
        const effTarget = target !== null ? target : nearbySelectionTarget;
        const nearest = await _computeNearbyStopsForContext(lat, lon, effTarget);
        resultsDiv.innerHTML = nearest.length ? renderNearbyStopsListHtml(nearest) : `<div class="nearby-status">${escapeHtml(emptyLabel)}</div>`;
    } catch (e) { resultsDiv.innerHTML = '<div class="nearby-status is-error">Erreur lors de la recherche des arrêts.</div>'; }
}

window.openNearbyModalForCoords = async function(lat, lon, label = '', target = null) {
    const latNum = parseFloat(lat), lonNum = parseFloat(lon);
    if (Number.isNaN(latNum) || Number.isNaN(lonNum)) return;
    const activeTarget = target || null;
    nearbySelectionTarget = activeTarget;
    const modal = document.getElementById('nearby-modal');
    if (!modal) return;
    const titleEl = document.getElementById('nearby-modal-title');
    if (titleEl) titleEl.textContent = label ? `Arrêts proches — ${label}` : 'Arrêts à proximité';
    modal.style.zIndex = activeTarget ? '2400' : ''; modal.classList.remove('is-closing'); delete modal.dataset.closing; modal.style.display = 'block';
    const resultsDiv = document.getElementById('nearby-results');
    if (!resultsDiv) return;
    resultsDiv.innerHTML = `<div class="nearby-status"><p>Recherche des arrêts les plus proches…</p></div>${renderSkeleton(6)}`;
    const emptyMsg = _isItinNearbyTarget(activeTarget) && itinNetworkMode !== 'lio'
        ? 'Aucun arrêt éligible trouvé près de cette rue pour ce réseau.'
        : 'Aucun arrêt trouvé près de cette rue.';
    await renderNearbyStopsForCoords(latNum, lonNum, resultsDiv, emptyMsg, activeTarget);
};

window.openNearbyModal = function(target = null) {
    const activeTarget = target || null;
    nearbySelectionTarget = activeTarget;
    const modal = document.getElementById('nearby-modal');
    if (!modal) return;
    const titleEl = document.getElementById('nearby-modal-title');
    if (titleEl) titleEl.textContent = 'Arrêts à proximité';
    modal.style.zIndex = activeTarget ? '2200' : ''; modal.classList.remove('is-closing'); delete modal.dataset.closing; modal.style.display = 'block';
    const resultsDiv = document.getElementById('nearby-results');
    const renderNearbyLoadingHtml = (alreadyGranted) => {
        const promptHint = alreadyGranted ? '' : '<small>(Veuillez accepter la demande de géolocalisation)</small>';
        return `<div class="nearby-status"><p>Recherche des arrêts à proximité</p>${promptHint}<small class="nearby-privacy-note">Votre position reste 100 % sur votre appareil et n'est jamais envoyée au serveur.</small></div>${renderSkeleton(6)}`;
    };
    let geoAlreadyGranted = Boolean(crowdUserCoords);
    resultsDiv.innerHTML = renderNearbyLoadingHtml(geoAlreadyGranted);
    if (!geoAlreadyGranted && navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' }).then((st) => {
            if (st && st.state === 'granted' && resultsDiv.querySelector('.nearby-status')) {
                resultsDiv.innerHTML = renderNearbyLoadingHtml(true);
            }
        }).catch(() => {});
    }
    if (!navigator.geolocation) { resultsDiv.innerHTML = '<div class="nearby-status is-error">La géolocalisation n\'est pas supportée par votre navigateur.</div>'; return; }
    const catalogPromise = getStopsGeoCatalog();
    navigator.geolocation.getCurrentPosition(async (position) => {
        if (typeof window._tousteoTrackEvent === 'function') window._tousteoTrackEvent('location_search');
        const lat = position.coords.latitude, lon = position.coords.longitude;
        if (typeof crowdUserCoords !== 'undefined') crowdUserCoords = { lat, lon };
        try {
            const nearest = await _computeNearbyStopsForContext(lat, lon, activeTarget, catalogPromise);
            const emptyMsg = _isItinNearbyTarget(activeTarget) && itinNetworkMode !== 'lio'
                ? 'Aucun arrêt éligible trouvé à proximité pour ce réseau.'
                : 'Aucun arrêt trouvé à proximité.';
            resultsDiv.innerHTML = nearest.length ? renderNearbyStopsListHtml(nearest) : `<div class="nearby-status">${escapeHtml(emptyMsg)}</div>`;
        } catch (e) { resultsDiv.innerHTML = '<div class="nearby-status is-error">Erreur lors de la recherche des arrêts.</div>'; }
    }, (error) => { resultsDiv.innerHTML = `<div class="nearby-status is-error">Erreur de géolocalisation : ${error.message}</div>`; }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
};

window.closeNearbyModal = function() {
    nearbySelectionTarget = null;
    const modal = document.getElementById('nearby-modal');
    animateCloseModal(modal, () => {
        const input = document.getElementById('stop-search-input');
        if (input && input.value.trim() === '' && currentFilteredStopId) {
            const searchBox = document.getElementById('stop-search-box');
            if (searchBox) searchBox.style.display = 'none';
        }
    });
};

window.selectNearbyStop = function(stopId, stopName, stopKind = '', isPastelPlus = null) {
    if (nearbySelectionTarget === 'crowd-stop') {
        window.closeNearbyModal();
        window.openCrowdAlertModal('alert');
        if (typeof _crowdSetStop === 'function') _crowdSetStop(stopId, stopName);
        return;
    }
    if (nearbySelectionTarget === 'itin-from' || nearbySelectionTarget === 'itin-to') {
        const kind = nearbySelectionTarget === 'itin-to' ? 'to' : 'from';
        window.closeNearbyModal();
        if (typeof pickItineraryStop === 'function') {
            pickItineraryStop(kind, stopId, stopName, stopKind, isPastelPlus);
        }
        return;
    }
    window.closeNearbyModal();
    window.selectStop(stopId, stopName);
};

window.openHelpModal = function() {
    const modal = document.getElementById('help-modal');
    if (!modal) return;
    modal.classList.remove('is-closing');
    delete modal.dataset.closing;
    modal.style.display = 'block';
    const body = modal.querySelector('.fullscreen-modal-body');
    if (body) body.scrollTop = 0;
};

window.closeHelpModal = function() {
    const modal = document.getElementById('help-modal');
    animateCloseModal(modal);
};

window.onclick = function(event) {
    const nearbyModal = document.getElementById('nearby-modal');
    const helpModal = document.getElementById('help-modal');
    const tlModal = document.getElementById('timeline-modal');
    if (event.target === nearbyModal) window.closeNearbyModal();
    if (event.target === helpModal) window.closeHelpModal();
    if (event.target === tlModal) window.closeTimelineModal();
    const gotifyModal = document.getElementById('gotify-modal');
    if (event.target === gotifyModal && typeof window.closeGotifyModal === 'function') window.closeGotifyModal();
};

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        window.closeDisplayAlertsDrawer();
        const helpModal = document.getElementById('help-modal');
        if (helpModal && helpModal.style.display === 'block') window.closeHelpModal();
        const nearbyModal = document.getElementById('nearby-modal');
        if (nearbyModal && nearbyModal.style.display === 'block') window.closeNearbyModal();
        const tlModal = document.getElementById('timeline-modal');
        if (tlModal && tlModal.style.display === 'block') window.closeTimelineModal();
        const gotifyModal = document.getElementById('gotify-modal');
        if (gotifyModal && gotifyModal.style.display === 'block' && typeof window.closeGotifyModal === 'function') window.closeGotifyModal();
    }
});

window.openDisplayAlertsDrawer = function() {
    if (selectedAlertFilters.size > 0 && getFilteredAlertsList().length === 0) {
        selectedAlertFilters.clear();
        renderAlertFilterBadges();
        window.filterAlerts();
    }

    const drawer = document.getElementById('display-alerts-drawer');
    const backdrop = document.getElementById('display-alerts-backdrop');
    if (!drawer || !backdrop) return;
    drawer.classList.add('is-open');
    backdrop.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
};

window.closeDisplayAlertsDrawer = function() {
    const drawer = document.getElementById('display-alerts-drawer');
    const backdrop = document.getElementById('display-alerts-backdrop');
    if (!drawer || !backdrop) return;
    drawer.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
};

function updateSearchInputActions(hasText) {
    const clearBtn = document.getElementById('clear-stop-input');
    const nearbyBtn = document.getElementById('nearby-search-btn');
    if (clearBtn) clearBtn.style.display = hasText ? 'inline-flex' : 'none';
    if (nearbyBtn) nearbyBtn.style.display = hasText ? 'none' : 'inline-flex';
}

function showStopViewHeader(stopName, commune = '') {
    const searchBox = document.getElementById('stop-search-box');
    const topHeader = document.getElementById('stop-top-header');
    const titleEl = document.getElementById('selected-stop-title');
    const subtitleEl = document.getElementById('selected-stop-subtitle');
    const panelSearch = document.getElementById('panel-search');
    const brandWrap = document.getElementById('empty-state-brand');

    if (brandWrap) brandWrap.style.display = 'none';
    updateHomeUtilityBarVisibility();
    if (searchBox) {
        searchBox.style.display = 'none';
        searchBox.classList.remove('is-reopening');
    }
    if (titleEl) titleEl.textContent = stopName;
    if (subtitleEl) subtitleEl.textContent = commune || '';
    if (topHeader) {
        topHeader.style.display = 'flex';
        if (!prefersReducedMotion()) {
            topHeader.style.animation = 'none';
            void topHeader.offsetHeight;
            topHeader.style.animation = '';
        }
    }
    if (panelSearch) {
        panelSearch.classList.remove('is-empty');
        panelSearch.classList.add('has-selected-stop');
    }
    updateFavoriteHeaderButton();
}

window.reopenStopSearch = function() {
    const searchBox = document.getElementById('stop-search-box');
    const input = document.getElementById('stop-search-input');
    const list = document.getElementById('stop-results');

    if (list) list.style.display = 'none';
    if (searchBox) {
        searchBox.style.display = 'flex';
        searchBox.classList.remove('is-reopening');
        void searchBox.offsetWidth;
        searchBox.classList.add('is-reopening');
    }
    if (input) {
        input.value = '';
        updateSearchInputActions(false);
        input.focus();
    }
};

window.clearSearchInputText = function() {
    const input = document.getElementById('stop-search-input');
    const list = document.getElementById('stop-results');

    if (input) {
        input.value = '';
        input.focus();
    }
    updateSearchInputActions(false);
    if (list) list.style.display = 'none';
};

window.handleStopSearchKeydown = function(event) {
    if (event.key !== 'Escape') return;
    const input = document.getElementById('stop-search-input');
    if (input && input.value !== '') {
        window.clearSearchInputText();
    } else if (currentFilteredStopId) {
        const searchBox = document.getElementById('stop-search-box');
        if (searchBox) searchBox.style.display = 'none';
    }
};

document.addEventListener('click', (event) => {
    const searchBox = document.getElementById('stop-search-box');
    const headerSearchBtn = document.getElementById('btn-header-search');
    const nearbyModal = document.getElementById('nearby-modal');
    const helpModal = document.getElementById('help-modal');
    const input = document.getElementById('stop-search-input');
    const list = document.getElementById('stop-results');

    if (!searchBox || searchBox.style.display === 'none') return;
    if (searchBox.contains(event.target)) return;
    if (headerSearchBtn && headerSearchBtn.contains(event.target)) return;
    if (nearbyModal && nearbyModal.style.display === 'block') return;
    if (helpModal && helpModal.style.display === 'block') return;

    if (list) list.style.display = 'none';
    if (currentFilteredStopId) {
        if (input) input.value = '';
        updateSearchInputActions(false);
        searchBox.style.display = 'none';
    }
});

window.clearStopSelection = function() {
    const searchBox = document.getElementById('stop-search-box');
    const topHeader = document.getElementById('stop-top-header');
    const panelSearch = document.getElementById('panel-search');
    const brandWrap = document.getElementById('empty-state-brand');
    const input = document.getElementById('stop-search-input');
    const list = document.getElementById('stop-results');

    selectedRouteFilters.clear();
    routeDirectionsMap.clear();
    currentFilteredStopId = null;
    currentFilteredStopName = '';
    currentStopRouteNames.clear();

    if (topHeader) topHeader.style.display = 'none';
    if (panelSearch) {
        panelSearch.classList.remove('has-selected-stop');
        panelSearch.classList.add('is-empty');
    }
    if (brandWrap) {
        brandWrap.style.display = 'flex';
        updateHomeUtilityBarVisibility();
        if (!prefersReducedMotion()) {
            brandWrap.style.animation = 'none';
            void brandWrap.offsetHeight;
            brandWrap.style.animation = '';
        }
    }
    if (searchBox) searchBox.style.display = 'flex';
    if (input) input.value = '';
    updateSearchInputActions(false);
    if (list) list.style.display = 'none';

    selectedAlertFilters.clear();
    renderAlertFilterBadges();
    window.filterAlerts();

    updateURLParam('stop_id', null);
    updateURLParam('stop_name', null);
    updateURLParam('lines', null);

    renderHomeScreen();
};

function renderIndexDepartureCards(schedules) {
    let html = `<div class="departures-cards-list">`;
    schedules.forEach((s, i) => {
        html += buildDepartureCardHtml(s, i, false);
    });
    html += `</div><div id="schedules-more-container"></div>`;
    return html;
}

function renderStopAlertPreviewCard() { return ''; }

let _SELECT_STOP_SEQ = 0;
window.selectStop = async function(stopId, stopName, preserveFilters = false, stopCommune = '') {
    const seq = ++_SELECT_STOP_SEQ;
    const isNewStop = currentFilteredStopId !== stopId;
    if (!preserveFilters) {
        selectedRouteFilters.clear();
        selectedQuaiMode = 'all';
        updateURLParam('lines', null);
        updateURLParam('quai', null);
    }
    if (isNewStop) {
        routeDirectionsMap.clear();
    }
    currentFilteredStopId = stopId;
    currentFilteredStopName = stopName;
    visibleSchedulesLimit = INITIAL_SCHEDULES_LIMIT;

    document.getElementById('stop-results').style.display = 'none';
    document.getElementById('stop-search-input').value = '';
    updateSearchInputActions(false);

    let effCommune = stopCommune;
    if (!effCommune && typeof getSavedState === 'function') {
        const saved = getSavedState();
        const cache = saved && saved.stop_commune_cache;
        effCommune = (cache && cache[stopId])
            || (saved && saved.last_stop && saved.last_stop.stop_id === stopId && saved.last_stop.commune)
            || '';
    }
    showStopViewHeader(stopName, effCommune);

    const initialLinesParam = serializeRouteFilters();
    updateURLParam('stop_id', stopId);
    updateURLParam('stop_name', stopName);
    updateSavedState({
        last_stop: {
            stop_id: stopId,
            stop_name: stopName,
            lines: initialLinesParam || null,
            updated_at: Date.now()
        }
    });

    const container = document.getElementById('stop-schedule-container');
    const hasExistingForStop = !isNewStop && Boolean(container && container.querySelector('.departures-cards-list'));
    if (isNewStop && typeof getSavedState === 'function') {
        const cachedQuais = (getSavedState().stop_quais_cache || {})[stopId];
        currentStopQuais = (Array.isArray(cachedQuais) && cachedQuais.length === 2) ? cachedQuais : [];
    }
    const hasInitialFilter = Boolean(initialLinesParam) || (selectedQuaiMode === 'q0' || selectedQuaiMode === 'q1');
    const cachedBootSchedules = (!hasExistingForStop && !hasInitialFilter) ? sortSchedulesByRealArrival(getCachedFutureSchedules(stopId)) : [];
    if (!hasExistingForStop) {
        if (cachedBootSchedules.length > 0) {
            const bootHref = `/display/${stopId}`;
            const cachedRoutes = getCachedStopRoutes(stopId);
            const bootBar = `<div class="selected-stop-bar">${renderQuaiCycleButtonHtml()}<div class="selected-stop-routes">${renderStopBadges(cachedRoutes, true)}</div><a href="${bootHref}" class="btn-display-icon" title="Mode Panneau pour ${stopName}" aria-label="Mode Panneau">${TOUSTEO_BOARD_ICON_SVG}</a></div>`;
            container.innerHTML = bootBar + renderIndexDepartureCards(cachedBootSchedules) + `<div class="stop-panel-footer">${formatServerUpdatedLabel()}</div>`;
            applyRouteFilter();
        } else {
            container.innerHTML = renderSkeleton(4);
        }
    }

    try {
        let schedules = [];
        let missingTheo = [];
        let stopRoutes = [];
        const hasFilterNow = selectedRouteFilters.size > 0 || (selectedQuaiMode === 'q0' || selectedQuaiMode === 'q1');
        try {
            const boardData = await fetchStopBoardData(stopId, 120, { trackView: true });
            if (seq !== _SELECT_STOP_SEQ || currentFilteredStopId !== stopId) return;
            if (!boardData) return;
            stopRoutes = Array.isArray(boardData.routes) && boardData.routes.length
                ? boardData.routes
                : (getCachedStopRoutes(stopId).length ? getCachedStopRoutes(stopId) : await fetchStopRoutes(stopId));
            if (Array.isArray(boardData.routes) && boardData.routes.length) {
                saveStopRoutesCache(stopId, boardData.routes);
            }
            const communeTxt = boardData.commune || '';
            if (communeTxt) {
                const subtitleEl = document.getElementById('selected-stop-subtitle');
                if (subtitleEl && subtitleEl.textContent !== communeTxt) {
                    subtitleEl.textContent = communeTxt;
                }
                const saved = getSavedState();
                const cache = { ...(saved.stop_commune_cache || {}) };
                const patch = {};
                if (cache[stopId] !== communeTxt) {
                    cache[stopId] = communeTxt;
                    patch.stop_commune_cache = cache;
                }
                if (saved.last_stop && saved.last_stop.stop_id === stopId && saved.last_stop.commune !== communeTxt) {
                    patch.last_stop = { ...saved.last_stop, commune: communeTxt };
                }
                if (Object.keys(patch).length) updateSavedState(patch);
            }
            if (boardData.ok) {
                const rawSched = Array.isArray(boardData.schedules) ? boardData.schedules : [];
                schedules = hasFilterNow
                    ? sortSchedulesByRealArrival(rawSched)
                    : sortSchedulesByRealArrival(mergeAndSaveFutureSchedules(stopId, rawSched));
                missingTheo = Array.isArray(boardData.missing_theoretical) ? boardData.missing_theoretical : [];
            } else {
                schedules = sortSchedulesByRealArrival(getCachedFutureSchedules(stopId));
            }
        } catch (netErr) {
            if (netErr && netErr.name === 'AbortError') return;
            schedules = sortSchedulesByRealArrival(getCachedFutureSchedules(stopId));
            if (!schedules.length) throw netErr;
        }
        syncRouteDirections(stopRoutes);

        currentStopRouteNames = new Set(
            stopRoutes
                .map(r => r.route_short_name)
                .filter(name => name && name !== 'Global')
        );
        if (isNewStop) {
            selectedAlertFilters = new Set(currentStopRouteNames);
            renderAlertFilterBadges();
            window.filterAlerts();
        }

        const curLines = serializeRouteFilters();
        const displayHref = curLines
            ? `/display/${stopId}?lines=${encodeURIComponent(curLines)}`
            : `/display/${stopId}`;

        const stopHeaderHtml = `
            <div class="selected-stop-bar">
                ${renderQuaiCycleButtonHtml()}
                <div class="selected-stop-routes">
                    ${renderStopBadges(stopRoutes, true)}
                </div>
                <a href="${displayHref}" class="btn-display-icon" title="Mode Panneau pour ${stopName}" aria-label="Mode Panneau">${TOUSTEO_BOARD_ICON_SVG}</a>
            </div>
        `;
        const footerHtml = `<div class="stop-panel-footer">${formatServerUpdatedLabel()}</div>`;

        let existingList = container.querySelector('.departures-cards-list');
        const existingBar = container.querySelector('.selected-stop-bar');
        if (existingBar && existingList) {
            const routesBox = existingBar.querySelector('.selected-stop-routes');
            const nextRoutesHtml = renderStopBadges(stopRoutes, true);
            if (routesBox && nextRoutesHtml && routesBox.innerHTML !== nextRoutesHtml) {
                routesBox.setAttribute('data-filter-anim', 'off');
                routesBox.innerHTML = nextRoutesHtml;
                routesBox.removeAttribute('data-filter-anim');
            }
            const existingFooter = container.querySelector('.stop-panel-footer');
            if (existingFooter) existingFooter.outerHTML = footerHtml;
            else container.insertAdjacentHTML('beforeend', footerHtml);
        } else {
            container.innerHTML = `${stopHeaderHtml}<div class="departures-cards-list"></div><div id="schedules-more-container"></div>${footerHtml}`;
            existingList = container.querySelector('.departures-cards-list');
        }

        renderBoardListState(existingList, schedules, missingTheo, false);
        lastRenderedHashes.indexSchedules = `${stopId}::${curLines || ''}|${selectedQuaiMode}::${computeSchedulesListSignature(schedules)}::${JSON.stringify(missingTheo)}`;
        prefetchVehicleTimelinesFromSchedules(schedules, 10);
        updateQuaiButtonsUI();
        applyRouteFilter();
        recordRecentStopConfig(stopId, stopName, curLines || null, getCurrentActiveQuaiParam());
    } catch (e) {
        container.innerHTML = '<p style="color: #ff8fa3; text-align: center;">Erreur de chargement des horaires.</p>';
    }
};

async function refreshActiveIndexSchedules() {
    if (!currentFilteredStopId) {
        refreshHomePreviews();
        return;
    }
    try {
        const hasFilterNow = selectedRouteFilters.size > 0 || (selectedQuaiMode === 'q0' || selectedQuaiMode === 'q1');
        let schedules = [];
        let missingTheo = [];
        try {
            const boardData = await fetchStopBoardData(currentFilteredStopId, 120);
            if (!boardData) return;
            if (boardData.ok) {
                const rawSched = Array.isArray(boardData.schedules) ? boardData.schedules : [];
                schedules = hasFilterNow
                    ? sortSchedulesByRealArrival(rawSched)
                    : sortSchedulesByRealArrival(mergeAndSaveFutureSchedules(currentFilteredStopId, rawSched));
                missingTheo = Array.isArray(boardData.missing_theoretical) ? boardData.missing_theoretical : [];
            } else {
                schedules = sortSchedulesByRealArrival(getCachedFutureSchedules(currentFilteredStopId));
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            schedules = sortSchedulesByRealArrival(getCachedFutureSchedules(currentFilteredStopId));
        }

        const listEl = document.querySelector('#stop-schedule-container .departures-cards-list');
        if (!listEl) return;

        const filterKey = `${serializeRouteFilters() || ''}|${selectedQuaiMode}`;
        const sig = `${currentFilteredStopId}::${filterKey}::${computeSchedulesListSignature(schedules)}::${JSON.stringify(missingTheo)}`;
        if (lastRenderedHashes.indexSchedules === sig) {
            updateAllServerFooters();
            return;
        }

        renderBoardListState(listEl, schedules, missingTheo, false);
        lastRenderedHashes.indexSchedules = sig;
        prefetchVehicleTimelinesFromSchedules(schedules, 10);
        updateAllServerFooters();
    } catch (_) {}
}

async function initDashboard() {
    syncEmptySavedStopsLayout();
    setTimeout(syncEmptySavedStopsLayout, 150);
    const params = new URLSearchParams(window.location.search);
    const stopParam = params.get('stop_id');
    const stopNameParam = params.get('stop_name');
    const linesParam = params.get('lines');
    const quaiParam = params.get('quai');
    if (quaiParam === 'q0' || quaiParam === 'q1' || quaiParam === 'all') {
        selectedQuaiMode = quaiParam;
    } else {
        const savedLast = getLastStopFromState();
        if (savedLast && savedLast.stop_id === stopParam && (savedLast.quai === 'q0' || savedLast.quai === 'q1')) {
            selectedQuaiMode = savedLast.quai;
        } else {
            selectedQuaiMode = 'all';
        }
    }

    if (stopParam) {
        parseRouteFiltersParam(linesParam || '');
        if (currentFilteredStopId === stopParam && document.querySelector('#stop-schedule-container .departure-card')) {
            refreshActiveIndexSchedules();
        } else {
            window.selectStop(stopParam, stopNameParam || `Arrêt ${stopParam}`, true);
        }
    } else if (!currentFilteredStopId) {
        renderHomeScreen();
        updateHomeUtilityBarVisibility();
    }

    try {
        const alertsRes = await fetch('/api/alerts');
        allAlerts = await alertsRes.json();
        allAlerts.forEach((a, idx) => { a._idx = idx; });
        renderAlertFilterBadges();
        window.filterAlerts();
    } catch (e) {
        const alertsDiv = document.getElementById('alerts-container');
        if (alertsDiv) alertsDiv.innerHTML = "Erreur de chargement des alertes.";
    }
}

// ==========================================
// --- PARTAGE NATIF & GOTIFY (ACCUEIL UNIQUEMENT) ---
// ==========================================

function isGotifyConfigured() {
    if (!document.body || !document.body.dataset) return false;
    return document.body.dataset.gotifyEnabled === '1';
}

function updateHomeUtilityBarVisibility() {
    const bar = document.getElementById('home-top-utility-bar');
    if (!bar) return;
    const isHome = !currentFilteredStopId && document.body.dataset.page === 'index';
    bar.style.display = isHome ? 'flex' : 'none';

    const gotifyBtn = document.getElementById('btn-home-gotify');
    if (gotifyBtn) {
        gotifyBtn.style.display = (isHome && isGotifyConfigured()) ? 'inline-flex' : 'none';
    }
}

window.shareAppNative = async function() {
    const shareData = {
        title: 'Toustéo — Horaires en Temps Réel',
        text: 'Consulte les horaires et l’info-trafic Toustéo en temps réel.',
        url: window.location.origin + '/'
    };
    if (navigator.share) {
        try {
            await navigator.share(shareData);
            return;
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }
    }
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(shareData.url);
        }
    } catch (e) {}
};

window.openGotifyModal = function() {
    if (!isGotifyConfigured()) return;
    const modal = document.getElementById('gotify-modal');
    if (!modal) return;
    modal.classList.remove('is-closing');
    delete modal.dataset.closing;
    modal.style.display = 'block';
    const statusEl = document.getElementById('gotify-status-msg');
    if (statusEl) {
        statusEl.textContent = '';
        statusEl.className = 'gotify-status-msg';
    }
    const msgEl = document.getElementById('gotify-message-input');
    if (msgEl) msgEl.focus();
};

window.closeGotifyModal = function() {
    const modal = document.getElementById('gotify-modal');
    animateCloseModal(modal);
};

let _gotifyCompressedBlob = null;

window.clearGotifyImageSelection = function() {
    _gotifyCompressedBlob = null;
    const inp = document.getElementById('gotify-image-input');
    const wrap = document.getElementById('gotify-image-preview-wrap');
    const img = document.getElementById('gotify-image-preview');
    const nameEl = document.getElementById('gotify-preview-name');
    const sizeEl = document.getElementById('gotify-preview-size');
    const metaEl = document.getElementById('gotify-upload-meta');
    if (inp) inp.value = '';
    if (img) img.removeAttribute('src');
    if (nameEl) nameEl.textContent = 'capture.webp';
    if (sizeEl) sizeEl.textContent = '';
    if (metaEl) metaEl.textContent = 'PNG, JPG ou WebP';
    if (wrap) wrap.style.display = 'none';
};

async function _compressSuggestionImage(file) {
    if (!file) return null;
    if (file.size > 5 * 1024 * 1024) throw new Error('Image trop lourde (max 5 Mo).');
    const bmp = await createImageBitmap(file);
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(bmp.width || 1, bmp.height || 1));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bmp, 0, 0, w, h);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
}

async function _handleGotifyFileSelection(file) {
    const statusEl = document.getElementById('gotify-status-msg');
    if (!file) { window.clearGotifyImageSelection(); return; }
    try {
        _gotifyCompressedBlob = await _compressSuggestionImage(file);
        const wrap = document.getElementById('gotify-image-preview-wrap');
        const img = document.getElementById('gotify-image-preview');
        const nameEl = document.getElementById('gotify-preview-name');
        const sizeEl = document.getElementById('gotify-preview-size');
        const metaEl = document.getElementById('gotify-upload-meta');
        if (img && _gotifyCompressedBlob) {
            img.src = URL.createObjectURL(_gotifyCompressedBlob);
            const kb = Math.max(1, Math.round(_gotifyCompressedBlob.size / 1024));
            const baseName = String(file.name || 'capture').replace(/\.[^.]+$/, '') + '.webp';
            if (nameEl) nameEl.textContent = baseName;
            if (sizeEl) sizeEl.textContent = `WebP compressé • ${kb} Ko`;
            if (metaEl) metaEl.textContent = 'Prête pour l’envoi';
            if (wrap) wrap.style.display = 'flex';
        }
    } catch (err) {
        window.clearGotifyImageSelection();
        if (statusEl) { statusEl.textContent = err.message || 'Image invalide.'; statusEl.className = 'gotify-status-msg is-error'; }
    }
}

document.addEventListener('change', async (ev) => {
    if (!ev.target || ev.target.id !== 'gotify-image-input') return;
    await _handleGotifyFileSelection(ev.target.files && ev.target.files[0]);
});

['dragenter', 'dragover'].forEach((evName) => {
    document.addEventListener(evName, (ev) => {
        const zone = ev.target && ev.target.closest ? ev.target.closest('#gotify-upload-zone') : null;
        if (!zone) return;
        ev.preventDefault();
        zone.classList.add('is-dragover');
    });
});
['dragleave', 'drop'].forEach((evName) => {
    document.addEventListener(evName, (ev) => {
        const zone = ev.target && ev.target.closest ? ev.target.closest('#gotify-upload-zone') : null;
        if (!zone) return;
        ev.preventDefault();
        zone.classList.remove('is-dragover');
        if (evName === 'drop') {
            const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
            if (f) _handleGotifyFileSelection(f);
        }
    });
});

window.submitGotifyFeedback = async function(event) {
    if (event) event.preventDefault();
    if (!isGotifyConfigured()) return;

    const msgEl = document.getElementById('gotify-message-input');
    const contactEl = document.getElementById('gotify-contact-input');
    const statusEl = document.getElementById('gotify-status-msg');
    const submitBtn = document.getElementById('gotify-submit-btn');

    const message = (msgEl ? msgEl.value : '').trim();
    const contact = (contactEl ? contactEl.value : '').trim();
    if (!message) return;

    if (submitBtn) submitBtn.disabled = true;
    if (statusEl) {
        statusEl.textContent = 'Envoi en cours…';
        statusEl.className = 'gotify-status-msg';
    }

    try {
        let fetchOpts;
        if (_gotifyCompressedBlob && _gotifyCompressedBlob.size > 0) {
            const fd = new FormData();
            fd.append('message', String(message));
            fd.append('contact', String(contact));
            fd.append('image', _gotifyCompressedBlob, 'capture.webp');
            fetchOpts = { method: 'POST', body: fd };
        } else {
            fetchOpts = {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message, contact })
            };
        }
        const res = await fetch('/api/feedback', fetchOpts);
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
            if (typeof window.__tousteoNotifyFeedbackSent === 'function') window.__tousteoNotifyFeedbackSent();
            if (msgEl) msgEl.value = '';
            if (contactEl) contactEl.value = '';
            window.clearGotifyImageSelection();
            if (statusEl) {
                statusEl.textContent = 'Message envoyé (aucune info perso enregistrée).';
                statusEl.className = 'gotify-status-msg is-ok';
            }
            setTimeout(() => { window.closeGotifyModal(); }, 950);
        } else {
            if (statusEl) {
                statusEl.textContent = data.error || "Impossible d'envoyer le message.";
                statusEl.className = 'gotify-status-msg is-error';
            }
        }
    } catch (e) {
        if (statusEl) {
            statusEl.textContent = "Erreur réseau lors de l'envoi.";
            statusEl.className = 'gotify-status-msg is-error';
        }
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
};

function _refreshLocalCountdownTick() {
    try {
        const page = (document.body && document.body.dataset) ? document.body.dataset.page : '';
        const nowSec = Date.now() / 1000;

        if (page === 'index' && currentFilteredStopId) {
            const listEl = document.querySelector('#stop-schedule-container .departures-cards-list');
            if (listEl) {
                let removedAny = false;
                listEl.querySelectorAll('.departure-card').forEach(card => {
                    if (card.classList.contains('crowd-alert-card') || card.classList.contains('itin-card')) return;
                    const realTs = parseFloat(card.dataset.realTs || '0') || 0;
                    const delaySec = parseFloat(card.dataset.delaySec || '0') || 0;
                    if (realTs <= 0) return;
                    const grace = card.dataset.source === 'metro_schedule' ? 0 : 5;
                    const diffSec = realTs - nowSec;
                    if (diffSec < -grace) {
                        card.remove();
                        removedAny = true;
                        return;
                    }
                    const waitInfo = computeWaitSubtitleFromTs(realTs, delaySec, nowSec);
                    const tn = String(card.dataset.trainNumber || '').trim();
                    const subText = tn ? `${waitInfo.text} • ${tn}` : waitInfo.text;
                    const sub = card.querySelector('.dep-card-sub');
                    const badge = card.querySelector('.dep-card-badge');
                    if (sub && sub.textContent !== subText) sub.textContent = subText;
                    if (sub) sub.classList.toggle('is-imminent', !!waitInfo.imminent);
                    if (badge) badge.classList.toggle('badge-imminent', !!waitInfo.imminent);
                    card.classList.toggle('is-imminent', !!waitInfo.imminent);
                    card.dataset.prevImminent = String(!!waitInfo.imminent);
                });
                if (removedAny) {
                    lastRenderedHashes.indexSchedules = null;
                    refreshActiveIndexSchedules();
                }
            }
        } else if (page === 'display') {
            const listEl = document.getElementById('schedules-body');
            if (listEl) {
                let removedAny = false;
                listEl.querySelectorAll('.board-card').forEach(card => {
                    const realTs = parseFloat(card.dataset.realTs || '0') || 0;
                    const delaySec = parseFloat(card.dataset.delaySec || '0') || 0;
                    if (realTs <= 0) return;
                    const grace = card.dataset.source === 'metro_schedule' ? 0 : 5;
                    const diffSec = realTs - nowSec;
                    if (diffSec < -grace) {
                        card.remove();
                        removedAny = true;
                        return;
                    }
                    const waitInfo = computeWaitSubtitleFromTs(realTs, delaySec, nowSec);
                    const tn = String(card.dataset.trainNumber || '').trim();
                    const subText = tn ? `${waitInfo.text} • ${tn}` : waitInfo.text;
                    const sub = card.querySelector('.board-card-sub');
                    const badge = card.querySelector('.board-card-badge');
                    if (sub && sub.textContent !== subText) sub.textContent = subText;
                    if (sub) sub.classList.toggle('is-imminent', !!waitInfo.imminent);
                    if (badge) badge.classList.toggle('badge-imminent', !!waitInfo.imminent);
                    card.classList.toggle('is-imminent', !!waitInfo.imminent);
                    card.dataset.prevImminent = String(!!waitInfo.imminent);
                });
                if (removedAny) {
                    lastRenderedHashes.displaySchedules = null;
                    fetchSchedulesDisplay();
                }
            }
        }
        updateAllServerFooters();
    } catch (_) {}
}

let _lastVisibilitySyncMs = 0;
function _syncOnWindowFocus() {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    const nowMs = Date.now();
    if (nowMs - _lastVisibilitySyncMs < 4000) return;
    _lastVisibilitySyncMs = nowMs;
    const page = document.body && document.body.dataset ? document.body.dataset.page : '';
    if (page === 'index') {
        if (currentFilteredStopId) refreshActiveIndexSchedules();
        else refreshHomePreviews();
    } else if (page === 'display') {
        fetchSchedulesDisplay();
    }
    if (typeof currentTripId !== 'undefined' && currentTripId && typeof renderTimelineData === 'function') {
        const _tlModal = document.getElementById('timeline-modal');
        if (_tlModal && _tlModal.style.display === 'block' && !_tlModal.classList.contains('is-closing')) {
            renderTimelineData();
        }
    }
}

if (!window.__tousteoVisibilitySyncInstalled) {
    window.__tousteoVisibilitySyncInstalled = true;
    document.addEventListener('visibilitychange', _syncOnWindowFocus);
    window.addEventListener('focus', _syncOnWindowFocus);
}

function startScheduleRefreshTimers(refreshFn, fullSyncFn) {
    setInterval(refreshFn, 30000);
    setInterval(_refreshLocalCountdownTick, 2000);
    setInterval(fullSyncFn, 600000);
}
function initIndex() {
    initDashboard();
    startScheduleRefreshTimers(refreshActiveIndexSchedules, initDashboard);
}

// ==========================================
// --- LOGIQUE SPECIFIQUE : DISPLAY ---
// ==========================================

function updateClock() {
    const now = new Date();
    const clockEl = document.getElementById('live-clock');
    if (clockEl) {
        clockEl.textContent = now.toLocaleTimeString('fr-FR');
    }
}

async function fetchSchedulesDisplay() {
    const stopId = document.body.dataset.stopId;
    if (!stopId) return;

    try {
        const hasFilterNow = selectedRouteFilters.size > 0 || (selectedQuaiMode === 'q0' || selectedQuaiMode === 'q1');
        let schedules = [];
        let missingTheo = [];
        try {
            const boardData = await fetchStopBoardData(stopId, 120);
            if (!boardData) return;
            if (Array.isArray(boardData.routes) && boardData.routes.length > 0) {
                syncRouteDirections(boardData.routes);
                const badgesBox = document.getElementById('display-stop-badges');
                if (badgesBox && !badgesBox.querySelector('.badge')) {
                    badgesBox.innerHTML = renderStopBadges(boardData.routes, true);
                }
            }
            if (boardData.ok) {
                const rawSched = Array.isArray(boardData.schedules) ? boardData.schedules : [];
                schedules = hasFilterNow
                    ? sortSchedulesByRealArrival(rawSched)
                    : sortSchedulesByRealArrival(mergeAndSaveFutureSchedules(stopId, rawSched));
                missingTheo = Array.isArray(boardData.missing_theoretical) ? boardData.missing_theoretical : [];
            } else {
                schedules = sortSchedulesByRealArrival(getCachedFutureSchedules(stopId));
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            schedules = sortSchedulesByRealArrival(getCachedFutureSchedules(stopId));
        }

        updateAllServerFooters();
        const container = document.getElementById('schedules-body');
        if (!container) return;

        const headerRight = document.querySelector('.display-header-right');
        if (headerRight && !headerRight.querySelector('.btn-quai-cycle')) {
            headerRight.insertAdjacentHTML('afterbegin', renderQuaiCycleButtonHtml());
        }
        updateQuaiButtonsUI();
        applyRouteFilter();

        const dispSig = `${stopId}::${serializeRouteFilters() || ''}|${selectedQuaiMode}::${computeSchedulesListSignature(schedules)}::${JSON.stringify(missingTheo)}`;
        if (lastRenderedHashes.displaySchedules === dispSig && (container.querySelector('.board-card') || container.querySelector('.filter-empty-card'))) {
            return;
        }

        renderBoardListState(container, schedules, missingTheo, true);
        lastRenderedHashes.displaySchedules = dispSig;
        if (schedules.length > 0) {
            prefetchVehicleTimelinesFromSchedules(schedules, 12);
        }
    } catch (e) { console.error("Erreur de rafraîchissement panneau", e); }
}

let displayAlertsInitialized = false;

async function fetchDisplayAlerts() {
    try {
        const res = await fetch('/api/alerts');
        syncServerUpdatedAt(res);
        allAlerts = await res.json();
        allAlerts.forEach((a, idx) => { a._idx = idx; });
        if (!displayAlertsInitialized && currentStopRouteNames.size > 0) {
            selectedAlertFilters = new Set(currentStopRouteNames);
            displayAlertsInitialized = true;
        }
        renderAlertFilterBadges();
        window.filterAlerts();
    } catch (e) {
        const alertsDiv = document.getElementById('alerts-container');
        if (alertsDiv) alertsDiv.innerHTML = "Erreur de chargement des alertes.";
    }
}

async function loadDisplayStopBadges() {
    const stopId = document.body.dataset.stopId;
    const container = document.getElementById('display-stop-badges');
    if (!stopId || !container) return;
    const routes = await fetchStopRoutes(stopId);
    syncRouteDirections(routes);
    container.innerHTML = renderStopBadges(routes, true);
    applyRouteFilter();

    currentStopRouteNames = new Set(
        routes
            .map(r => r.route_short_name)
            .filter(name => name && name !== 'Global')
    );
    if (!displayAlertsInitialized) {
        selectedAlertFilters = new Set(currentStopRouteNames);
        if (allAlerts.length > 0) {
            displayAlertsInitialized = true;
        }
        renderAlertFilterBadges();
        window.filterAlerts();
    }
}

function initDisplay() {
    const params = new URLSearchParams(window.location.search);
    const stopId = document.body.dataset.stopId;
    let linesParam = params.get('lines');

    if (!linesParam && stopId) {
        const saved = getSavedState();
        const displayLines = saved.display_lines || {};
        if (displayLines[stopId]) {
            linesParam = displayLines[stopId];
        } else {
            const lastStop = getLastStopFromState();
            if (lastStop && lastStop.stop_id === stopId && lastStop.lines) {
                linesParam = lastStop.lines;
            }
        }
    }

    const quaiParam = params.get('quai');
    if (quaiParam === 'q0' || quaiParam === 'q1' || quaiParam === 'all') {
        selectedQuaiMode = quaiParam;
    } else {
        const savedLast = getLastStopFromState();
        if (savedLast && savedLast.stop_id === stopId && (savedLast.quai === 'q0' || savedLast.quai === 'q1')) {
            selectedQuaiMode = savedLast.quai;
        } else {
            selectedQuaiMode = 'all';
        }
    }
    parseRouteFiltersParam(linesParam);

    setInterval(updateClock, 1000);
    updateClock();

    loadDisplayStopBadges();
    fetchSchedulesDisplay();
    fetchDisplayAlerts();
    startScheduleRefreshTimers(fetchSchedulesDisplay, fetchDisplayAlerts);
}

// ==========================================
// --- TIMELINE ---
// ==========================================
let timelineInterval = null;
let timelineSyncInterval = null;
let currentTripId = null;
let currentTimelineVehicleKind = 'bus';
let busIsCentered = true;

// --- ICONE SVG DU BUS HEULIEZ GX 317 GNV TISSÉO (VUE DE DESSUS, ORIENTÉ VERS LE BAS) ---
const BUS_SVG_TOPDOWN = `
<svg viewBox="0 0 56 136" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
        <filter id="tousteo-bus-shadow" x="-30%" y="-15%" width="160%" height="135%">
            <feDropShadow dx="0" dy="4" stdDeviation="3.2" flood-color="#09071a" flood-opacity="0.65"/>
        </filter>
        <linearGradient id="tousteo-roof-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#dcdbe6"/>
            <stop offset="14%" stop-color="#ffffff"/>
            <stop offset="86%" stop-color="#ffffff"/>
            <stop offset="100%" stop-color="#d5d4e0"/>
        </linearGradient>
        <linearGradient id="tousteo-gnv-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#e3e2ec"/>
            <stop offset="25%" stop-color="#ffffff"/>
            <stop offset="75%" stop-color="#ffffff"/>
            <stop offset="100%" stop-color="#d4d3df"/>
        </linearGradient>
        <linearGradient id="tousteo-windshield-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#353b4a"/>
            <stop offset="45%" stop-color="#191d26"/>
            <stop offset="100%" stop-color="#0f1218"/>
        </linearGradient>
    </defs>

    <g filter="url(#tousteo-bus-shadow)">
        <path d="M 6 112 L 1.5 114.5 L 1.5 118.5 L 6 117 Z" fill="#1c202b" stroke="#474d5e" stroke-width="0.5"/>
        <path d="M 50 112 L 54.5 114.5 L 54.5 118.5 L 50 117 Z" fill="#1c202b" stroke="#474d5e" stroke-width="0.5"/>
        <rect x="5" y="3" width="46" height="128" rx="6.5" fill="#1b3275"/>
        <rect x="6.5" y="4.5" width="43" height="124" rx="5.5" fill="url(#tousteo-roof-grad)"/>

        <path d="M 6.5,24 C 9.5,32 9,44 6.5,52 L 6.5,64 C 10,54 10,38 6.5,24 Z" fill="#f1b412"/>
        <path d="M 49.5,26 C 46.5,34 47,46 49.5,54 L 49.5,66 C 46,56 46,40 49.5,26 Z" fill="#f1b412"/>
        <path d="M 6.5,72 C 9.5,80 9,92 6.5,100 L 6.5,107 C 9.5,98 9.5,84 6.5,72 Z" fill="#f1b412"/>
        <path d="M 49.5,74 C 46.5,82 47,94 49.5,102 L 49.5,109 C 46.5,100 46.5,86 49.5,74 Z" fill="#f1b412"/>
        <line x1="7.5" y1="18" x2="7.5" y2="108" stroke="#1b3275" stroke-width="0.7" opacity="0.75"/>
        <line x1="48.5" y1="18" x2="48.5" y2="108" stroke="#1b3275" stroke-width="0.7" opacity="0.75"/>

        <rect x="11" y="7" width="34" height="12" rx="2" fill="#e5e4ee" stroke="#c8c7d4" stroke-width="0.6"/>
        <rect x="14" y="9.5" width="12" height="7" rx="1" fill="#c7c6d4"/>
        <rect x="30" y="9.5" width="12" height="7" rx="1" fill="#c7c6d4"/>
        <line x1="15" y1="11.2" x2="25" y2="11.2" stroke="#5c6070" stroke-width="0.7"/>
        <line x1="15" y1="13" x2="25" y2="13" stroke="#5c6070" stroke-width="0.7"/>
        <line x1="15" y1="14.8" x2="25" y2="14.8" stroke="#5c6070" stroke-width="0.7"/>
        <line x1="31" y1="11.2" x2="41" y2="11.2" stroke="#5c6070" stroke-width="0.7"/>
        <line x1="31" y1="13" x2="41" y2="13" stroke="#5c6070" stroke-width="0.7"/>
        <line x1="31" y1="14.8" x2="41" y2="14.8" stroke="#5c6070" stroke-width="0.7"/>

        <rect x="20" y="22" width="16" height="10" rx="2" fill="#d5d4e0" stroke="#b5b4c2" stroke-width="0.6"/>
        <rect x="22" y="24" width="12" height="6" rx="1.2" fill="#3a3f4d"/>

        <rect x="11" y="36" width="34" height="51" rx="4" fill="url(#tousteo-gnv-grad)" stroke="#c7c6d4" stroke-width="0.8"/>
        <line x1="28" y1="37" x2="28" y2="86" stroke="#d5d4e0" stroke-width="0.8"/>
        <rect x="13" y="39" width="2.4" height="45" rx="1" fill="#1b3275"/>
        <rect x="40.6" y="39" width="2.4" height="45" rx="1" fill="#1b3275"/>
        <rect x="16.2" y="42" width="1.2" height="39" fill="#f1b412"/>
        <rect x="38.6" y="42" width="1.2" height="39" fill="#f1b412"/>
        <text x="19.5" y="46" font-family="sans-serif" font-size="2.3" font-weight="bold" fill="#1b3275" transform="rotate(90 19.5 46)">Ce bus roule au gaz naturel</text>
        <text x="36.5" y="77" font-family="sans-serif" font-size="2.3" font-weight="bold" fill="#1b3275" transform="rotate(-90 36.5 77)">Ce bus roule au gaz naturel</text>

        <rect x="20" y="91" width="16" height="10" rx="2" fill="#d5d4e0" stroke="#b5b4c2" stroke-width="0.6"/>
        <rect x="22" y="93" width="12" height="6" rx="1.2" fill="#3a3f4d"/>

        <path d="M 8 106 Q 28 108.5 48 106 L 49 114 Q 28 116.5 7 114 Z" fill="#ffffff" stroke="#d0cfdc" stroke-width="0.7"/>
        <path d="M 11 108.5 Q 28 110.5 45 108.5" stroke="#1b3275" stroke-width="0.9" fill="none"/>

        <path d="M 7.5 114 Q 28 116.5 48.5 114 L 46.5 124.5 Q 28 126.5 9.5 124.5 Z" fill="url(#tousteo-windshield-grad)"/>
        <path d="M 12 116 L 23 116.8 L 19 123.5 L 10.5 123 Z" fill="#ffffff" opacity="0.12"/>
        <line x1="16" y1="124" x2="26" y2="122" stroke="#111" stroke-width="0.9" stroke-linecap="round"/>
        <line x1="40" y1="124" x2="30" y2="122" stroke="#111" stroke-width="0.9" stroke-linecap="round"/>

        <path d="M 8 124.5 Q 28 126.8 48 124.5 L 47 130.5 Q 28 132.5 9 130.5 Z" fill="#1b3275"/>
        <rect x="10.5" y="128.2" width="4.5" height="1.6" rx="0.6" fill="#fff7d6"/>
        <rect x="41" y="128.2" width="4.5" height="1.6" rx="0.6" fill="#fff7d6"/>
        <rect x="23" y="128.5" width="10" height="1.5" rx="0.5" fill="#ffffff" opacity="0.85"/>
    </g>
</svg>
`;

const TRAM_SVG_TOPDOWN = `
<svg viewBox="0 0 56 136" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
        <linearGradient id="tram-body-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#7c96b2"/>
            <stop offset="22%" stop-color="#c3d6e8"/>
            <stop offset="50%" stop-color="#dce9f5"/>
            <stop offset="78%" stop-color="#b8cee3"/>
            <stop offset="100%" stop-color="#748da8"/>
        </linearGradient>
        <linearGradient id="tram-glass-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0f141f"/>
            <stop offset="60%" stop-color="#1e293d"/>
            <stop offset="100%" stop-color="#0c1018"/>
        </linearGradient>
        <linearGradient id="tram-fade-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="white" stop-opacity="0"/>
            <stop offset="16%" stop-color="white" stop-opacity="0.35"/>
            <stop offset="30%" stop-color="white" stop-opacity="1"/>
            <stop offset="100%" stop-color="white" stop-opacity="1"/>
        </linearGradient>
        <mask id="tram-tail-fade">
            <rect x="0" y="0" width="56" height="136" fill="url(#tram-fade-grad)"/>
        </mask>
    </defs>
    <g mask="url(#tram-tail-fade)" filter="url(#tousteo-bus-shadow)">
        <!-- Début du 2e wagon (fondu vers le haut) -->
        <rect x="8.5" y="2" width="39" height="34" rx="4" fill="url(#tram-body-grad)"/>
        <rect x="13" y="4" width="30" height="28" rx="3" fill="#90a8c0" stroke="#758ea8" stroke-width="0.7"/>
        <rect x="17" y="10" width="22" height="14" rx="2" fill="#6f849c"/>
        <line x1="20" y1="14" x2="36" y2="14" stroke="#48596e" stroke-width="1"/>
        <line x1="20" y1="18" x2="36" y2="18" stroke="#48596e" stroke-width="1"/>

        <!-- Jonction / soufflet d'articulation -->
        <rect x="10" y="34" width="36" height="9" rx="2" fill="#1e2432"/>
        <line x1="11.5" y1="37" x2="44.5" y2="37" stroke="#363f54" stroke-width="1"/>
        <line x1="11.5" y1="40" x2="44.5" y2="40" stroke="#363f54" stroke-width="1"/>

        <!-- 1er wagon : ogive Citadis équilibrée (arrondi doux mais profilé) -->
        <path d="M 8.5 43 L 47.5 43 L 47.5 99 C 47.5 117, 41 131.5, 28 132.5 C 15 131.5, 8.5 117, 8.5 99 Z" fill="url(#tram-body-grad)"/>

        <!-- Bandeaux vitrés latéraux sombres -->
        <path d="M 9 46 L 11.6 46 L 11.6 100 L 9 96 Z" fill="#161d2b"/>
        <path d="M 47 46 L 44.4 46 L 44.4 100 L 47 96 Z" fill="#161d2b"/>

        <!-- Caissons techniques du toit -->
        <rect x="13.5" y="47" width="29" height="36" rx="4" fill="#94acc4" stroke="#768fa8" stroke-width="0.7"/>
        <rect x="17.5" y="51" width="21" height="11" rx="2" fill="#7389a1"/>
        <rect x="17.5" y="66" width="21" height="12" rx="2" fill="#7c93ab"/>
        <line x1="20" y1="70" x2="36" y2="70" stroke="#53667c" stroke-width="1"/>
        <line x1="20" y1="74" x2="36" y2="74" stroke="#53667c" stroke-width="1"/>

        <!-- Ouïes d'aération noires latérales sur les épaules -->
        <g fill="none" stroke="#141926" stroke-width="1.2" stroke-linecap="round">
            <path d="M 11.2 87 Q 14 88 16.8 90"/>
            <path d="M 10.8 90.5 Q 13.6 91.4 16.3 93.2"/>
            <path d="M 10.6 94 Q 13.3 94.8 15.8 96.4"/>
            <path d="M 44.8 87 Q 42 88 39.2 90"/>
            <path d="M 45.2 90.5 Q 42.4 91.4 39.7 93.2"/>
            <path d="M 45.4 94 Q 42.7 94.8 40.2 96.4"/>
        </g>

        <!-- Grand pare-brise panoramique noir brillant épousant l'ogive -->
        <path d="M 14.2 94.5 Q 28 89.5 41.8 94.5 C 43.8 107.5, 40.2 121.5, 28 126.2 C 15.8 121.5, 12.2 107.5, 14.2 94.5 Z" fill="url(#tram-glass-grad)"/>
        <path d="M 18 97.5 Q 28 94 38 97.5 C 39.5 106.5, 36.5 116.5, 28 120.5 C 19.5 116.5, 16.5 106.5, 18 97.5 Z" fill="#2f405c" opacity="0.42"/>

        <!-- Phares avant intégrés dans le nez arrondi -->
        <circle cx="15.8" cy="123.2" r="1.5" fill="#fff7d6"/>
        <circle cx="40.2" cy="123.2" r="1.5" fill="#fff7d6"/>
        <circle cx="28" cy="128.8" r="1.5" fill="none" stroke="#dce8f5" stroke-width="0.9"/>
    </g>
</svg>
`;

const METRO_SVG_TOPDOWN = `
<svg viewBox="0 0 56 136" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <g filter="url(#tousteo-bus-shadow)">
        <rect x="6" y="4" width="44" height="128" rx="8" fill="#e63967"/>
        <rect x="8" y="6" width="40" height="124" rx="6.5" fill="#ffffff"/>
        <rect x="8" y="6" width="40" height="14" rx="5" fill="#191d26"/>
        <rect x="11" y="23" width="34" height="38" rx="3" fill="#ececf4" stroke="#d0cfdc" stroke-width="0.8"/>
        <rect x="11" y="63" width="34" height="6" rx="1.5" fill="#1b3275"/>
        <rect x="11" y="71" width="34" height="40" rx="3" fill="#ececf4" stroke="#d0cfdc" stroke-width="0.8"/>
        <rect x="16" y="34" width="24" height="16" rx="2" fill="#d5d4e0"/>
        <rect x="16" y="83" width="24" height="16" rx="2" fill="#d5d4e0"/>
        <rect x="8" y="116" width="40" height="14" rx="5" fill="#191d26"/>
        <rect x="12" y="127.5" width="6" height="2" rx="0.8" fill="#fff7d6"/>
        <rect x="38" y="127.5" width="6" height="2" rx="0.8" fill="#fff7d6"/>
    </g>
</svg>
`;

const TELEO_SVG_TOPDOWN = `
<svg viewBox="0 0 84 84" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
        <filter id="teleo-cabin-shadow" x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="3" stdDeviation="3.2" flood-color="#070518" flood-opacity="0.65"/>
        </filter>
        <linearGradient id="teleo-shell-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#b8cbe0"/>
            <stop offset="50%" stop-color="#8fa8c6"/>
            <stop offset="100%" stop-color="#6f89ab"/>
        </linearGradient>
        <linearGradient id="teleo-roof-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f7f9fc"/>
            <stop offset="100%" stop-color="#dce4ef"/>
        </linearGradient>
        <linearGradient id="teleo-glass-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#3c495e"/>
            <stop offset="100%" stop-color="#1d2433"/>
        </linearGradient>
    </defs>

    <g filter="url(#teleo-cabin-shadow)">
        <rect x="33" y="13" width="18" height="5" rx="2.5" fill="#7f98b8"/>
        <rect x="33" y="66" width="18" height="5" rx="2.5" fill="#7f98b8"/>
        <rect x="17" y="17" width="50" height="50" rx="14" fill="url(#teleo-shell-grad)" stroke="#c8d8ea" stroke-width="1.2"/>
        <rect x="19.5" y="29" width="5.5" height="26" rx="2.5" fill="url(#teleo-glass-grad)"/>
        <rect x="59" y="29" width="5.5" height="26" rx="2.5" fill="url(#teleo-glass-grad)"/>
        <path d="M 25 20.5 L 59 20.5 Q 61.5 20.5 61.5 23 L 61.5 27.5 L 22.5 27.5 L 22.5 23 Q 22.5 20.5 25 20.5 Z" fill="url(#teleo-glass-grad)"/>
        <path d="M 29 22.2 L 47 22.2 L 41 26.2 L 26 26.2 Z" fill="#ffffff" opacity="0.16"/>
        <path d="M 22.5 56.5 L 61.5 56.5 L 61.5 61 Q 61.5 63.5 59 63.5 L 25 63.5 Q 22.5 63.5 22.5 61 Z" fill="url(#teleo-glass-grad)"/>
        <path d="M 34 58 L 57 58 L 53 62 L 30 62 Z" fill="#ffffff" opacity="0.16"/>
        <rect x="24" y="29.5" width="36" height="25" rx="6.5" fill="url(#teleo-roof-grad)"/>
        <path d="M 31 29.5 L 53 29.5 L 55 32.5 L 29 32.5 Z" fill="#e63967"/>
        <path d="M 29 51.5 L 55 51.5 L 53 54.5 L 31 54.5 Z" fill="#e63967"/>
        <path d="M 28 33 L 52 33 L 36 51 L 26 51 Z" fill="#ffffff" opacity="0.45"/>
    </g>
</svg>
`;

// --- ICONE SVG DU TER OCCITANIE (VUE DE DESSUS, PREMIERS METRES, ORIENTE VERS LE BAS) ---
const TER_SVG_TOPDOWN = `
<svg viewBox="0 0 56 136" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
        <filter id="tousteo-ter-shadow" x="-30%" y="-15%" width="160%" height="135%">
            <feDropShadow dx="0" dy="4" stdDeviation="3.2" flood-color="#09071a" flood-opacity="0.65"/>
        </filter>
        <linearGradient id="tousteo-ter-fade-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#000000"/>
            <stop offset="16%" stop-color="#ffffff"/>
            <stop offset="100%" stop-color="#ffffff"/>
        </linearGradient>
        <mask id="tousteo-ter-top-fade">
            <rect x="0" y="0" width="56" height="136" fill="url(#tousteo-ter-fade-grad)"/>
        </mask>
        <linearGradient id="tousteo-ter-roof-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#eef3f8"/>
            <stop offset="100%" stop-color="#dfe6f0"/>
        </linearGradient>
    </defs>
    <g filter="url(#tousteo-ter-shadow)" mask="url(#tousteo-ter-top-fade)">
        <!-- Silhouette principale / toit gris clair -->
        <path d="M6,0 H50 V110 C50,123 47,131.5 28,132.5 C9,131.5 6,123 6,110 Z" fill="url(#tousteo-ter-roof-grad)"/>

        <!-- Flancs sombres cabine -->
        <path d="M6,70 L9.8,85 V120 C7,116 6,111 6,104 Z" fill="#182235"/>
        <path d="M50,70 L46.2,85 V120 C49,116 50,111 50,104 Z" fill="#182235"/>

        <!-- Bandes latérales rouge carmin Occitanie -->
        <path d="M6,0 H13 V54 L16.5,61 V126.5 C10.5,125.5 7.2,121.5 7.2,114 L9,91 L6,70 Z" fill="#dc143c"/>
        <path d="M50,0 H43 V54 L39.5,61 V126.5 C45.5,125.5 48.8,121.5 48.8,114 L47,91 L50,70 Z" fill="#dc143c"/>

        <!-- Accents jaune-orangé sur les bords du toit -->
        <polygon points="6,13 8.4,19 8.4,26 6,20" fill="#ffb300"/>
        <polygon points="6,30 8.4,36 8.4,46 6,40" fill="#ff9800"/>
        <polygon points="6,54 8.4,60 8.4,66 6,60" fill="#ffb300"/>
        <polygon points="50,13 47.6,19 47.6,26 50,20" fill="#ffb300"/>
        <polygon points="50,30 47.6,36 47.6,46 50,40" fill="#ff9800"/>
        <polygon points="50,54 47.6,60 47.6,66 50,60" fill="#ffb300"/>

        <!-- Module technique de toit épuré -->
        <rect x="17.5" y="35" width="21" height="16" rx="3.8" fill="#7c8a9e"/>
        <rect x="17.5" y="32" width="21" height="16" rx="3.8" fill="#9aa8ba"/>

        <!-- 3e feu central caractéristique au-dessus du pare-brise -->
        <ellipse cx="28" cy="89.5" rx="3.2" ry="4.6" fill="#9aa8ba"/>
        <ellipse cx="28" cy="90.6" rx="2.1" ry="2.8" fill="#32445e"/>
        <ellipse cx="28" cy="91.2" rx="1.4" ry="1.6" fill="#ffffff"/>

        <!-- Pare-brise cabine + reflet diagonal -->
        <path d="M16.5,98 Q28,100 39.5,98 L39,126.5 Q28,128 17,126.5 Z" fill="#182235"/>
        <path d="M18.5,100.5 Q28,102 37.5,100.5 L37,118 H19 Z" fill="#32445e"/>
        <polygon points="19,112 29,101 34.5,101 19,117.5" fill="#5b7291" opacity="0.55"/>

        <!-- Bandeau avant plat gris-blanc + deux phares -->
        <path d="M7.2,121 C11,126.5 18.5,128 28,128 C37.5,128 45,126.5 48.8,121 C49.2,127.5 44,132.5 28,133 C12,132.5 6.8,127.5 7.2,121 Z" fill="#e6ecf4"/>
        <ellipse cx="13.5" cy="127.6" rx="2.8" ry="1.6" transform="rotate(14 13.5 127.6)" fill="#ffffff"/>
        <ellipse cx="42.5" cy="127.6" rx="2.8" ry="1.6" transform="rotate(-14 42.5 127.6)" fill="#ffffff"/>
    </g>
</svg>
`;

function getVehicleMeta(routeName) {
    const r = String(routeName || '').trim().toUpperCase();
    if (r === 'TELEO' || r.includes('TELEO')) {
        return { kind: 'cable_car', label: 'téléphérique', prefix: `Téléphérique ${routeName}`, svg: TELEO_SVG_TOPDOWN };
    }
    if (r === 'TER') {
        return { kind: 'train', label: 'train TER', prefix: 'Train TER', svg: TER_SVG_TOPDOWN };
    }
    if (r.startsWith('LIO ') || r === 'LIO') {
        return { kind: 'bus', label: 'car liO', prefix: `Car ${routeName}`, svg: BUS_SVG_TOPDOWN };
    }
    if (/^T\d+$/.test(r)) {
        return { kind: 'tram', label: 'tram', prefix: `Tram ${routeName}`, svg: TRAM_SVG_TOPDOWN };
    }
    if (/^[A-C]$/.test(r)) {
        return { kind: 'metro', label: 'métro', prefix: `Métro ${routeName}`, svg: METRO_SVG_TOPDOWN };
    }
    const linePrefix = /^ligne\b/i.test(routeName) ? routeName : `Ligne ${routeName}`;
    return { kind: 'bus', label: 'bus', prefix: linePrefix, svg: BUS_SVG_TOPDOWN };
}

function injectTimelineModal() {
    if (document.getElementById('timeline-modal')) return;
    const div = document.createElement('div');
    div.innerHTML = `
        <div id="timeline-modal" class="modal" role="dialog" aria-modal="true" aria-labelledby="timeline-title">
            <div class="modal-content fullscreen-modal-content timeline-modal-shell">
                <div class="fullscreen-modal-header">
                    <div id="timeline-line-badge-wrap" class="timeline-header-badge"></div>
                    <div class="timeline-header-info">
                        <h3 id="timeline-title">Ligne</h3>
                        <div id="timeline-subtitle" class="timeline-subtitle">Suivi temps réel</div>
                    </div>
                    <button type="button" class="fullscreen-modal-close" onclick="closeTimelineModal()" aria-label="Fermer">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>

                <div id="timeline-scroll-area" class="fullscreen-modal-body timeline-scroll-body">
                    <div id="timeline-container" class="timeline-stage">
                        <div id="timeline-content" class="timeline-stops-col"></div>
                        <div id="timeline-road" class="timeline-road-lane" aria-hidden="true">
                            <div class="road-chevrons road-chevrons-top" style="display: none;">
                                <span></span><span></span>
                            </div>
                            <div id="timeline-bus" style="display: none;">
                                <div class="bus-halo"></div>
                                ${BUS_SVG_TOPDOWN}
                            </div>
                            <div class="road-chevrons road-chevrons-bottom" style="display: none;">
                                <span></span><span></span>
                            </div>
                        </div>
                    </div>
                </div>

                <button type="button" id="btn-recenter" onclick="centerBus()" title="Recentrer sur le bus" aria-label="Recentrer sur le bus">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="8"></circle>
                        <line x1="12" y1="2" x2="12" y2="5"></line>
                        <line x1="12" y1="19" x2="12" y2="22"></line>
                        <line x1="2" y1="12" x2="5" y2="12"></line>
                        <line x1="19" y1="12" x2="22" y2="12"></line>
                        <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"></circle>
                    </svg>
                    <span>Recentrer sur le bus</span>
                </button>

                <div id="timeline-footer" class="timeline-modal-footer">
                    ${formatServerUpdatedLabel()}
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(div.firstElementChild);
}

window.openTimeline = async function(tripId, route, color, text, dest) {
    currentTripId = tripId;
    const modal = document.getElementById('timeline-modal');
    if (modal) {
        modal.classList.remove('is-closing');
        delete modal.dataset.closing;
        modal.style.display = 'block';
    }

    const badgeWrap = document.getElementById('timeline-line-badge-wrap');
    if (badgeWrap) {
        badgeWrap.innerHTML = `<span class="badge timeline-route-badge${terBadgeExtraClass(route)}" style="background-color: #${color}; color: #${text};">${formatRouteBadgeContent(route, true)}</span>`;
    }
    const vMeta = getVehicleMeta(route);
    currentTimelineVehicleKind = vMeta.kind;
    document.getElementById('timeline-title').textContent = `${vMeta.prefix} — ${dest}`;
    const subEl = document.getElementById('timeline-subtitle');
    if (subEl) subEl.textContent = `Localisation du ${vMeta.label} en cours…`;

    const busBox = document.getElementById('timeline-bus');
    if (busBox) { busBox.classList.toggle('is-cable-car', vMeta.kind === 'cable_car'); busBox.innerHTML = `<div class="bus-halo"></div>${vMeta.svg}`; }
    const recBtn = document.getElementById('btn-recenter');
    if (recBtn) {
        const recTxt = `Recentrer sur le ${vMeta.label}`;
        recBtn.title = recTxt;
        recBtn.setAttribute('aria-label', recTxt);
        const recSpan = recBtn.querySelector('span');
        if (recSpan) recSpan.textContent = recTxt;
    }

    document.getElementById('timeline-content').innerHTML = `<p class="timeline-loading">Localisation du ${vMeta.label}…</p>`;
    document.getElementById('timeline-bus').style.display = 'none';
    document.querySelectorAll('#timeline-road .road-chevrons').forEach(el => { el.style.display = 'none'; });

    await renderTimelineData({ trackView: true });

    clearInterval(timelineInterval);
    clearInterval(timelineSyncInterval);
    timelineInterval = setInterval(updateBusPosition, 1000);
    timelineSyncInterval = setInterval(renderTimelineData, 60000);

    busIsCentered = true;
    document.getElementById('btn-recenter').style.display = 'none';

    const scrollArea = document.getElementById('timeline-scroll-area');
    scrollArea.style.scrollBehavior = 'auto';
    scrollArea.onscroll = () => {
        if (busIsCentered) {
            busIsCentered = false;
            document.getElementById('btn-recenter').style.display = 'inline-flex';
        }
    };
};

window.closeTimelineModal = function() {
    const modal = document.getElementById('timeline-modal');
    clearInterval(timelineInterval);
    clearInterval(timelineSyncInterval);
    timelineInterval = null;
    timelineSyncInterval = null;
    currentTripId = null;
    const busEl = document.getElementById('timeline-bus');
    if (busEl) busEl.style.display = 'none';
    document.querySelectorAll('#timeline-road .road-chevrons').forEach(el => { el.style.display = 'none'; });
    const recBtn = document.getElementById('btn-recenter');
    if (recBtn) recBtn.style.display = 'none';
    animateCloseModal(modal);
};

function _resolveTimelineStopRoutes(stopObj) {
    if (!stopObj || typeof stopObj !== 'object') return [];
    const saved = (typeof getSavedState === 'function') ? getSavedState() : {};
    const cache = saved.stop_routes_cache || {};
    const meta = saved.routes_meta || {};
    const candidates = [];

    const pushSid = (raw) => {
        const s = String(raw || '').trim();
        if (!s) return;
        candidates.push(s);
        if (s.startsWith('stop_point:')) candidates.push(s.replace(/^stop_point:/, 'stop_area:'));
        if (s.startsWith('stop_area:')) candidates.push(s.replace(/^stop_area:/, 'stop_point:'));
    };
    pushSid(stopObj.stop_id);
    pushSid(stopObj.parent_station);
    pushSid(stopObj.stop_area_id);
    if (Array.isArray(currentStopQuais)) {
        currentStopQuais.forEach(pushSid);
    }

    let routes = [];
    for (const sid of candidates) {
        if (Array.isArray(cache[sid]) && cache[sid].length) {
            routes = cache[sid];
            break;
        }
    }

    if (!routes.length && typeof stopsGeoCatalogCache !== 'undefined' && Array.isArray(stopsGeoCatalogCache)) {
        const candSet = new Set(candidates);
        const normName = String(stopObj.stop_name || '').trim().toLowerCase();
        for (const st of stopsGeoCatalogCache) {
            if (!st) continue;
            if (candSet.has(st.stop_id) || (normName && String(st.stop_name || '').trim().toLowerCase() === normName)) {
                if (Array.isArray(st.routes) && st.routes.length) {
                    routes = st.routes;
                    break;
                }
            }
        }
    }

    const seen = new Set();
    const out = [];
    for (const r of routes) {
        const code = String((r && (r.route_short_name || r.route_name)) || '').trim();
        if (!code) continue;
        const key = code.toUpperCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const m = meta[code] || meta[key] || {};
        const bg = String((r && r.route_color) || m.color || 'e36c0a').replace(/^#/, '');
        const fg = String((r && r.route_text_color) || m.text_color || 'ffffff').replace(/^#/, '');
        out.push({ code, bg, fg });
    }
    return out;
}

function _getTimelineStopBadgesHtml(stopObj) {
    const tripId = typeof currentTripId === "string" ? currentTripId : "";
    const isLioTrip = tripId.startsWith("lio_car:") || (stopObj && stopObj.source === "lio_car");
    if (isLioTrip) return '';
    const routes = _resolveTimelineStopRoutes(stopObj);
    if (!routes.length) return '';
    return `<div class="tl-stop-badges">` +
        routes.map(r => `<span class="badge tl-stop-badge${terBadgeExtraClass(r.code)}" style="background-color:#${escapeHtml(r.bg)};color:#${escapeHtml(r.fg)};">${formatRouteBadgeContent(r.code, true)}</span>`).join('') +
        `</div>`;
}

function renderTimelineDelayPill(delaySeconds) {
    const mins = Math.round((delaySeconds || 0) / 60);
    if (mins <= 0) return '';
    let level = 'tl-delay-low';
    if (mins >= 6) level = 'tl-delay-high';
    else if (mins >= 3) level = 'tl-delay-medium';
    const clockIcon = `<svg class="delay-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;
    return `<span class="tl-delay-pill ${level}">${clockIcon}<span>+${mins} min</span></span>`;
}

function isTimelineCurrentStop(stopObj) {
    if (!stopObj) return false;
    const activeId = (typeof currentFilteredStopId === "string" ? currentFilteredStopId : "").trim();
    const activeName = (typeof currentFilteredStopName === "string" ? currentFilteredStopName : "").trim().toLowerCase();
    const sId = String(stopObj.stop_id || "").trim();
    const sParentId = String(stopObj.parent_station || stopObj.stop_area_id || "").trim();
    const sName = String(stopObj.stop_name || "").trim().toLowerCase();

    if (activeId) {
        if (sId === activeId || sParentId === activeId) return true;
        if (Array.isArray(currentStopQuais) && currentStopQuais.includes(sId)) return true;
    }
    if (activeName && sName && sName === activeName) return true;
    return false;
}

function _crowdAlertsForTimelineStop(stopObj) {
    const list = typeof window._getCrowdActiveAlerts === 'function'
        ? window._getCrowdActiveAlerts()
        : (typeof crowdActiveAlerts !== 'undefined' && Array.isArray(crowdActiveAlerts) ? crowdActiveAlerts : []);
    if (!stopObj || !Array.isArray(list) || !list.length) return [];

    const sId = String(stopObj.stop_id || '').trim();
    const sParent = String(stopObj.parent_station || stopObj.stop_area_id || '').trim();
    const sNameNorm = typeof _crowdNormText === 'function' ? _crowdNormText(stopObj.stop_name || '') : String(stopObj.stop_name || '').trim().toLowerCase();

    const orderCats = ['pmr_access', 'skipped_stop', 'outage'];
    const foundCats = new Set();

    list.forEach(a => {
        if (!a) return;
        const aStopId = String(a.stop_id || '').trim();
        const aGroup = Array.isArray(a.group_ids) ? a.group_ids.map(x => String(x || '').trim()) : [];
        const idMatch = Boolean(sId && (aStopId === sId || aGroup.includes(sId))) ||
                        Boolean(sParent && (aStopId === sParent || aGroup.includes(sParent)));
        const aNameNorm = typeof _crowdNormText === 'function' ? _crowdNormText(a.stop_name || '') : String(a.stop_name || '').trim().toLowerCase();
        const nameMatch = Boolean(sNameNorm && aNameNorm && (sNameNorm === aNameNorm || sNameNorm.includes(aNameNorm) || aNameNorm.includes(sNameNorm)));

        if (idMatch || nameMatch) {
            const rawC = String(a.category || 'outage').trim().toLowerCase();
            foundCats.add(orderCats.includes(rawC) ? rawC : 'outage');
        }
    });

    return orderCats.filter(c => foundCats.has(c));
}

function _renderTimelineStopAlertIcons(stopObj) {
    const cats = _crowdAlertsForTimelineStop(stopObj);
    if (!cats.length) return '';
    const titleTxt = cats.map(c => (typeof _crowdCategoryLabel === 'function' ? _crowdCategoryLabel(c) : c)).join(' • ');
    const iconsHtml = cats.map(c => {
        if (typeof _crowdTypeLeadingIconSvg === 'function') return _crowdTypeLeadingIconSvg(c);
        if (typeof _crowdCategoryWarnIconSvg === 'function') return _crowdCategoryWarnIconSvg(c);
        return '';
    }).join('');
    return `<span class="tl-stop-alerts" title="${titleTxt.replace(/"/g, '&quot;')}" aria-label="${titleTxt.replace(/"/g, '&quot;')}">${iconsHtml}</span>`;
}

function _refreshTimelineAlertBadges() {
    if (typeof currentTripId === 'undefined' || !currentTripId) return;
    const modal = document.getElementById('timeline-modal');
    if (!modal || modal.style.display !== 'block') return;
    if (typeof renderTimelineData === 'function') {
        renderTimelineData();
    }
}

function _handleTimelineTripMissing(tripId) {
    if (currentTripId !== tripId) return;
    clearInterval(timelineInterval);
    clearInterval(timelineSyncInterval);
    timelineInterval = null;
    timelineSyncInterval = null;

    const subEl = document.getElementById('timeline-subtitle');
    if (subEl) subEl.textContent = 'Course terminée ou indisponible';

    const busEl = document.getElementById('timeline-bus');
    if (busEl) busEl.style.display = 'none';
    document.querySelectorAll('#timeline-road .road-chevrons').forEach(el => { el.style.display = 'none'; });
    const recBtn = document.getElementById('btn-recenter');
    if (recBtn) recBtn.style.display = 'none';

    const container = document.getElementById('timeline-content');
    if (container) {
        container.innerHTML = `
            <div class="timeline-empty-state" style="text-align:center;padding:36px 18px;color:var(--text-muted);">
                <p style="margin:0 0 8px 0;color:#ffffff;font-weight:700;">Ce véhicule n'apparaît plus dans le planning.</p>
                <p style="margin:0 0 16px 0;font-size:0.9em;">Il a probablement atteint son terminus ou a été retiré du flux temps réel.</p>
                <button type="button" class="btn-display" style="max-width:200px;" onclick="closeTimelineModal()">Fermer</button>
            </div>
        `;
    }
}

async function renderTimelineData(opts = {}) {
    const tripId = currentTripId;
    if (!tripId) return;
    const modal = document.getElementById('timeline-modal');
    if (!modal || modal.style.display !== 'block' || modal.classList.contains('is-closing')) return;

    try {
        let stops = [];
        let emptyConfirmed = false;
        try {
            const _tripUrl = `/api/trip/${encodeURIComponent(tripId)}` + (opts && opts.trackView ? '?track=1' : '');
            const res = await fetch(_tripUrl);
            if (currentTripId !== tripId) return;
            syncServerUpdatedAt(res);
            if (res.ok) {
                const payload = await res.json();
                if (currentTripId !== tripId) return;
                if (Array.isArray(payload) && payload.length) {
                    stops = payload;
                    saveTripStopsCache(tripId, stops);
                } else {
                    emptyConfirmed = true;
                    stops = getCachedTripStops(tripId) || [];
                }
            } else if (res.status === 404 || res.status === 410) {
                emptyConfirmed = true;
                stops = getCachedTripStops(tripId) || [];
            } else {
                stops = getCachedTripStops(tripId) || [];
            }
        } catch (_) {
            if (currentTripId !== tripId) return;
            stops = getCachedTripStops(tripId) || [];
        }

        if (currentTripId !== tripId) return;
        if (!Array.isArray(stops) || stops.length === 0) {
            if (emptyConfirmed || !document.querySelector('.tl-stop')) {
                _handleTimelineTripMissing(tripId);
            }
            return;
        }

        const container = document.getElementById('timeline-content');
        const scrollArea = document.getElementById('timeline-scroll-area');

        let anchorIndex = -1;
        let anchorOffset = 0;
        if (container.children.length > 0 && document.querySelectorAll('.tl-stop').length === stops.length) {
            const scrollTop = scrollArea.scrollTop;
            let minDist = Infinity;
            Array.from(document.querySelectorAll('.tl-stop')).forEach((el, idx) => {
                const dist = Math.abs(el.offsetTop - scrollTop);
                if (dist < minDist) {
                    minDist = dist;
                    anchorIndex = idx;
                    anchorOffset = el.offsetTop - scrollTop;
                }
            });
        }

        const isRebuild = document.querySelectorAll('.tl-stop').length !== stops.length;
        if (isRebuild) {
            let html = '';
            for (let i = 0; i < stops.length; i++) {
                const s = stops[i];
                const realTime = s.arrival_time + (s.delay || 0);
                const isLast = i === stops.length - 1;
                const isCurrent = isTimelineCurrentStop(s);
                const stopClasses = `${isLast ? ' is-terminus' : ''}${isCurrent ? ' is-current-stop' : ''}`;
                html += `
                    <div class="tl-stop${stopClasses}" style="--stagger-idx:${Math.min(i, 12)};" id="tl-stop-${i}" data-time="${realTime}" data-raw-time="${s.arrival_time}" data-delay="${s.delay || 0}">
                        <div class="tl-info">
                            <div class="tl-name"><span class="tl-name-row">${_renderTimelineStopAlertIcons(s)}<span>${s.stop_name}</span>${(s && s.is_pastel_plus === true) ? renderTerPastelBadgeForItem({ source: "sncf_ter", is_pastel_plus: true, fare_zone: "pastel_plus", requires_subscription: "Pastel +" }) : ""}</span></div>
                            ${_getTimelineStopBadgesHtml(s)}
                            <div class="tl-time" id="tl-time-${i}"></div>
                            ${isLast ? '<div class="tl-terminus-tag">Terminus</div>' : ''}
                        </div>
                        <div class="tl-track-col">
                            <div class="tl-dot"></div>
                            <span class="tl-check" aria-hidden="true">✓</span>
                        </div>
                    </div>
                `;
                if (i < stops.length - 1) {
                    html += `
                        <div class="tl-segment" id="tl-seg-${i}">
                            <div class="tl-seg-left"><span class="tl-duration" id="tl-dur-${i}"></span></div>
                            <div class="tl-track-col"><div class="tl-line"></div></div>
                        </div>
                    `;
                }
            }
            container.innerHTML = html;
        } else {
            stops.forEach((s, i) => {
                const realTime = s.arrival_time + (s.delay || 0);
                const stopEl = document.getElementById(`tl-stop-${i}`);
                const nameEl = stopEl ? stopEl.querySelector('.tl-name') : null;
                if (nameEl) {
                    const tlPastelHtml = (s && s.is_pastel_plus === true)
                        ? renderTerPastelBadgeForItem({ source: "sncf_ter", is_pastel_plus: true, fare_zone: "pastel_plus", requires_subscription: "Pastel +" })
                        : "";
                    nameEl.innerHTML = `<span class="tl-name-row">${_renderTimelineStopAlertIcons(s)}<span>${s.stop_name}</span>${tlPastelHtml}</span>`;
                }
                const infoEl = stopEl ? stopEl.querySelector('.tl-info') : null;
                if (infoEl) {
                    const nextBadgesHtml = _getTimelineStopBadgesHtml(s);
                    const curBadgesEl = infoEl.querySelector('.tl-stop-badges');
                    if (nextBadgesHtml) {
                        if (curBadgesEl) {
                            const tmp = document.createElement('div');
                            tmp.innerHTML = nextBadgesHtml;
                            if (curBadgesEl.outerHTML !== tmp.firstElementChild.outerHTML) {
                                curBadgesEl.outerHTML = nextBadgesHtml;
                            }
                        } else if (nameEl) {
                            nameEl.insertAdjacentHTML('afterend', nextBadgesHtml);
                        }
                    } else if (curBadgesEl) {
                        curBadgesEl.remove();
                    }
                }
                if (!stopEl) return;
                stopEl.dataset.time = realTime;
                stopEl.dataset.rawTime = s.arrival_time;
                stopEl.dataset.delay = s.delay || 0;
                stopEl.classList.toggle("is-current-stop", isTimelineCurrentStop(s));
            });
        }

        const now = Date.now() / 1000;
        let nextStopIdx = -1;

        for (let i = 0; i < stops.length; i++) {
            const stopEl = document.getElementById(`tl-stop-${i}`);
            const timeEl = document.getElementById(`tl-time-${i}`);
            const tCurrent = stops[i].arrival_time + (stops[i].delay || 0);
            const passedGrace = currentTimelineVehicleKind === 'metro' ? 0 : 15;
            const isPassed = tCurrent < now - passedGrace;

            if (!stopEl || !timeEl) continue;
            if (isPassed) {
                stopEl.classList.add('tl-passed');
                timeEl.innerHTML = `<span class="tl-passed-label">${formatTime(stops[i].arrival_time)} • Passé</span>`;
            } else {
                stopEl.classList.remove('tl-passed');
                if (nextStopIdx === -1) nextStopIdx = i;
                timeEl.innerHTML = `<span class="tl-upcoming-meta"><span>${formatTime(stops[i].arrival_time)}</span>${renderTimelineDelayPill(stops[i].delay)}</span>`;
            }

            if (i < stops.length - 1) {
                const tNext = stops[i + 1].arrival_time + (stops[i + 1].delay || 0);
                const dt = tNext - tCurrent;
                const segEl = document.getElementById(`tl-seg-${i}`);
                const durEl = document.getElementById(`tl-dur-${i}`);

                if (segEl) {
                    const height = Math.max(46, Math.min(165, (dt / 60) * 28));
                    segEl.style.height = `${height}px`;

                    const mins = Math.round(dt / 60);
                    if (durEl) {
                        if (height >= 54 && mins >= 1 && mins <= 120) {
                            durEl.innerHTML = `<svg class="delay-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg><span>${mins} min</span>`;
                            durEl.style.display = 'inline-flex';
                        } else {
                            durEl.style.display = 'none';
                        }
                    }

                    const segPassed = tNext < now - passedGrace;
                    segEl.classList.toggle('tl-passed', segPassed);
                    stopEl.classList.toggle('tl-out-passed', segPassed);
                }
            }
        }

        const subEl = document.getElementById('timeline-subtitle');
        if (subEl) {
            if (nextStopIdx !== -1) {
                const ns = stops[nextStopIdx];
                const eta = formatTime(ns.arrival_time + (ns.delay || 0));
                subEl.textContent = `Prochain arrêt : ${ns.stop_name} • ${eta}`;
            } else {
                subEl.textContent = 'Arrivé au terminus';
            }
        }

        updateAllServerFooters();

        if (!isRebuild && anchorIndex !== -1) {
            const anchorEl = document.getElementById(`tl-stop-${anchorIndex}`);
            if (anchorEl) scrollArea.scrollTop = anchorEl.offsetTop - anchorOffset;
        }
        updateBusPosition();

    } catch (e) { console.error("Erreur Timeline", e); }
}

function updateBusPosition() {
    if (!currentTripId) return;
    const stops = Array.from(document.querySelectorAll('.tl-stop'));
    if (stops.length === 0) return;

    const now = Date.now() / 1000;
    let busY = 0;
    let found = false;
    const busEl = document.getElementById('timeline-bus');
    const roadEl = document.getElementById('timeline-road');

    for (let i = 0; i < stops.length - 1; i++) {
        const t1 = parseFloat(stops[i].dataset.time);
        const t2 = parseFloat(stops[i + 1].dataset.time);

        if (now >= t1 && now < t2) {
            const progress = (now - t1) / (t2 - t1);
            const y1 = stops[i].offsetTop + 9;
            const y2 = stops[i + 1].offsetTop + 9;
            busY = y1 + (progress * (y2 - y1));
            found = true;
            break;
        }
    }

    if (!found && now < parseFloat(stops[0].dataset.time)) {
        busY = stops[0].offsetTop + 9;
        found = true;
    }

    if (!found && now >= parseFloat(stops[stops.length - 1].dataset.time)) {
        busY = stops[stops.length - 1].offsetTop + 9;
        found = true;
    }

    if (found && busEl) {
        const busHeight = 92;
        const isInitial = busEl.style.display === 'none';
        const topChev = roadEl ? roadEl.querySelector('.road-chevrons-top') : null;
        const botChev = roadEl ? roadEl.querySelector('.road-chevrons-bottom') : null;

        if (isInitial) {
            busEl.style.transition = 'none';
            if (topChev) topChev.style.transition = 'none';
            if (botChev) botChev.style.transition = 'none';
        }

        busEl.style.display = 'flex';
        busEl.style.top = `${busY - (busHeight / 2)}px`;

        if (topChev) {
            topChev.style.display = 'flex';
            topChev.style.top = `${Math.max(8, busY - (busHeight / 2) - 42)}px`;
        }
        if (botChev) {
            botChev.style.display = 'flex';
            botChev.style.top = `${busY + (busHeight / 2) + 14}px`;
        }

        if (isInitial) {
            void busEl.offsetHeight;
            busEl.style.transition = '';
            if (topChev) topChev.style.transition = '';
            if (botChev) botChev.style.transition = '';
        }

        if (busIsCentered) {
            const scrollArea = document.getElementById('timeline-scroll-area');
            const targetScroll = busY - (scrollArea.offsetHeight / 2);
            scrollArea.onscroll = null;
            scrollArea.style.scrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
            scrollArea.scrollTop = Math.max(0, targetScroll);

            setTimeout(() => {
                scrollArea.style.scrollBehavior = 'auto';
                scrollArea.onscroll = () => {
                    if (busIsCentered) {
                        busIsCentered = false;
                        document.getElementById('btn-recenter').style.display = 'inline-flex';
                    }
                };
            }, 400);
        }
    }
}

window.centerBus = function() {
    busIsCentered = true;
    document.getElementById('btn-recenter').style.display = 'none';
    updateBusPosition();
};

function syncEmptySavedStopsLayout() {
    const hasFavs = Array.isArray(window.FAVORITES) ? window.FAVORITES.length > 0 : false;
    const hasRecents = Array.isArray(window.RECENTS) ? window.RECENTS.length > 0 : false;
    const favCount = document.querySelectorAll('#favorites-list .stop-item, #favorites-section .stop-item, .favorites-list .stop-item').length;
    const recCount = document.querySelectorAll('#recents-list .stop-item, #recents-section .stop-item, .recents-list .stop-item').length;
    const isEmpty = !(hasFavs || hasRecents || favCount > 0 || recCount > 0);
    document.body.classList.toggle('no-saved-stops', isEmpty);
}

// --- DEBOUNCE RECHERCHE SANS MINIMUM ---
(() => {
  if (window.__tousteoSearchDebounceInstalled) return;
  window.__tousteoSearchDebounceInstalled = true;

  const DEBOUNCE_MS = 180;
  let timerId = null;

  async function runImmediateSearch() {
    const input = document.getElementById("stop-search-input");
    const list = document.getElementById("stop-results");
    if (!input || !list) return;

    const query = input.value;
    if (typeof updateSearchInputActions === "function") {
      updateSearchInputActions(query.length > 0);
    }

    if (!query || query.trim().length === 0) {
      list.style.display = "none";
      return;
    }

    if (window.__mainSearchAbortCtrl) {
      try { window.__mainSearchAbortCtrl.abort(); } catch (_) {}
    }
    window.__mainSearchAbortCtrl = new AbortController();

    try {
      const items = await fetchUnifiedSearch(query, window.__mainSearchAbortCtrl.signal);
      if (!Array.isArray(items) || items.length === 0) {
        list.style.display = "none";
        return;
      }
      const dedupedItems = (typeof _dedupSearchItems === "function")
        ? _dedupSearchItems(items, false)
        : items;
      list.innerHTML = "";
      dedupedItems.forEach((s, i) => {
        const li = document.createElement("li");
        const isStreet = isStreetSearchItem(s);
        li.className = isStreet ? "stop-result-item is-street-result" : "stop-result-item";
        li.style.setProperty("--stagger-idx", String(Math.min(i, 8)));

        if (isStreet) {
          const title = s.street_name || s.label || "";
          const sub = [s.postcode, s.commune].filter(Boolean).join(" ");
          li.innerHTML = `
            <span class="street-result-pin" aria-hidden="true">${SEARCH_STREET_PIN_SVG}</span>
            <div class="stop-result-main">
              <span class="stop-result-name">${escapeHtml(title)}</span>
              ${sub ? `<span class="stop-result-commune">${escapeHtml(sub)}</span>` : ""}
            </div>
          `;
          li.onclick = () => {
            list.style.display = "none";
            if (typeof window.openNearbyModalForCoords === "function") {
              window.openNearbyModalForCoords(s.lat, s.lon, title, null);
            }
          };
        } else if (isStationSearchItem(s) || isLioStopSearchItem(s)) {
          const isLioCoach = isLioStopSearchItem(s);
          const communeHtml = s.commune ? `<span class="stop-result-commune">${escapeHtml(s.commune)}</span>` : "";
          li.className = isLioCoach ? "stop-result-item is-station-result is-lio-stop-result" : "stop-result-item is-station-result";
          li.innerHTML = `
            <span class="station-result-badge${isLioCoach ? " is-lio-coach" : ""}" aria-hidden="true">${isLioCoach ? SEARCH_COACH_SVG : SEARCH_STATION_SVG}</span>
            <div class="stop-result-main">
              <span class="stop-result-name">${escapeHtml(s.stop_name || s.label || "")}</span>
              ${communeHtml}
            </div>
            ${typeof renderStopBadges === "function" ? renderStopBadges(s.routes) : ""}
          `;
          if (s.stop_id) li.appendChild(_createQuickFavButton(s.stop_id, s.stop_name || s.label || "", s.commune || "", isLioCoach ? "lio_stop" : "station"));
          li.onclick = () => window.selectStop(s.stop_id, s.stop_name || s.label || "", false, s.commune || "");
        } else {
          const communeHtml = s.commune ? `<span class="stop-result-commune">${escapeHtml(s.commune)}</span>` : "";
          li.innerHTML = `
            <div class="stop-result-main">
              <span class="stop-result-name">${escapeHtml(s.stop_name || s.label || "")}</span>
              ${communeHtml}
            </div>
            ${typeof renderStopBadges === "function" ? renderStopBadges(s.routes) : ""}
          `;
          if (s.stop_id) li.appendChild(_createQuickFavButton(s.stop_id, s.stop_name || s.label || "", s.commune || "", s.kind || "stop"));
          li.onclick = () => window.selectStop(s.stop_id, s.stop_name, false, s.commune || "");
        }
        list.appendChild(li);
        if (typeof _applyStopBadgeStackingIfTruncated === "function") {
          _applyStopBadgeStackingIfTruncated(li);
        }
      });
      if (typeof dedupStopResultsDom === "function") dedupStopResultsDom();
      list.style.display = "block";
    } catch (e) {
      if (e && e.name === "AbortError") return;
      console.error(e);
    }
  }

  window.searchStops = function() {
    if (timerId !== null) clearTimeout(timerId);
    timerId = setTimeout(() => {
      timerId = null;
      runImmediateSearch();
    }, DEBOUNCE_MS);
  };

})();

// --- LIMITE & COMPTEUR DE CARACTÈRES SUGGESTION ---
(() => {
  if (window.__tousteoGotifyCounterInstalled) return;
  window.__tousteoGotifyCounterInstalled = true;

  const LIMIT_MSG = 500;
  const LIMIT_CONTACT = 60;

  function bindCounter(inputId, counterId, limit) {
    const el = document.getElementById(inputId);
    if (!el) return;

    el.maxLength = limit;
    el.setAttribute("maxlength", String(limit));
    if ((el.value || "").length > limit) {
      el.value = el.value.slice(0, limit);
    }

    let counter = document.getElementById(counterId);
    if (!counter) {
      counter = document.createElement("div");
      counter.id = counterId;
      counter.className = "suggestion-char-counter";
      counter.setAttribute("aria-live", "polite");
      el.insertAdjacentElement("afterend", counter);
    }

    const len = (el.value || "").length;
    counter.textContent = `${len} / ${limit}`;
    counter.classList.toggle("is-near-limit", len >= Math.floor(limit * 0.9) && len < limit);
    counter.classList.toggle("is-full", len >= limit);
  }

  function updateGotifyCounters() {
    bindCounter("gotify-message-input", "gotify-char-counter", LIMIT_MSG);
    bindCounter("gotify-contact-input", "gotify-contact-char-counter", LIMIT_CONTACT);
  }

  document.addEventListener("input", (event) => {
    const id = event.target?.id;
    if (id === "gotify-message-input" || id === "gotify-contact-input") {
      updateGotifyCounters();
    }
  }, true);

  document.addEventListener("click", (event) => {
    if (event.target.closest("#btn-home-gotify, #gotify-submit-btn, [onclick*='Gotify']")) {
      setTimeout(updateGotifyCounters, 30);
    }
  }, true);

  if (document.readyState !== "loading") {
    updateGotifyCounters();
  } else {
    document.addEventListener("DOMContentLoaded", updateGotifyCounters);
  }

  window.updateGotifyCounters = updateGotifyCounters;
})();

// --- LOGIQUE BADGES INFO-TRAFIC MODE ARRÊT ---
(() => {
  if (window.__tousteoStopAlertBadgesInstalled) return;
  window.__tousteoStopAlertBadgesInstalled = true;

  let forceShowAllInactive = false;
  let lastStopLabel = "";
  let applyingFilter = false;

  function inStopView() {
    const header = document.getElementById("stop-top-header");
    const panelSearch = document.getElementById("panel-search");
    const titleEl = document.getElementById("selected-stop-title");
    const visibleHeader = header && getComputedStyle(header).display !== "none";
    const titleText = (titleEl?.textContent || "").trim();
    const hasStop = Boolean(titleText && titleText.toLowerCase() !== "arrêt");
    const activePanel = Boolean(panelSearch && !panelSearch.classList.contains("is-empty"));
    return Boolean(visibleHeader || (activePanel && hasStop));
  }

  function normCode(val) {
    return (val || "").replace(/\s+/g, " ").trim().split(" ")[0].toUpperCase();
  }

  function isGlobal(badge) {
    const code = normCode(badge.dataset.alertRoute || badge.getAttribute("data-alert-route") || badge.textContent);
    return code === "GLOBAL" || code.startsWith("GLOBAL");
  }

  function isSelected(badge) {
    const cls = badge.className || "";
    return (
      badge.classList.contains("is-selected") ||
      badge.classList.contains("active") ||
      badge.classList.contains("selected") ||
      badge.getAttribute("aria-pressed") === "true" ||
      /\bis-selected\b|\bactive\b|\bselected\b/.test(cls)
    );
  }

  function getServedRoutes() {
    const served = new Set();
    const root = document.getElementById("stop-schedule-container") || document.getElementById("panel-search");
    if (!root) return served;
    root.querySelectorAll("[data-route], .badge").forEach((el) => {
      if (el.closest("#alert-filter-badges")) return;
      const code = normCode(el.dataset.route || el.getAttribute("data-route") || el.textContent);
      if (code && code !== "GLOBAL" && !code.startsWith("GLOBAL") && code !== "TOUTES") {
        served.add(code);
      }
    });
    return served;
  }

  function getAlertBadges() {
    const box = document.getElementById("alert-filter-badges");
    if (!box) return [];
    return Array.from(box.querySelectorAll(".alert-filter-badge, .badge.filter-badge, [data-alert-route]"));
  }

  function setHidden(badge, hidden) {
    if (badge.classList.contains("trafic-hidden-by-stop") !== hidden) {
      badge.classList.toggle("trafic-hidden-by-stop", hidden);
    }
  }

  function showOnlyGlobalPlusServed(badges, served) {
    badges.forEach((b) => {
      const code = normCode(b.dataset.alertRoute || b.getAttribute("data-alert-route") || b.textContent);
      const keep = isGlobal(b) || served.has(code) || isSelected(b);
      setHidden(b, !keep);
    });
  }

  function showAll(badges) {
    badges.forEach((b) => setHidden(b, false));
  }

  function refreshStopAlertBadges() {
    if (applyingFilter) return;
    applyingFilter = true;
    try {
      const badges = getAlertBadges();
      if (!badges.length) return;

      if (!inStopView()) {
        forceShowAllInactive = false;
        lastStopLabel = "";
        showAll(badges);
        return;
      }

      const stopLabel = `${(document.getElementById("selected-stop-title")?.textContent || "").trim()}::${(document.getElementById("selected-stop-subtitle")?.textContent || "").trim()}`;
      if (stopLabel !== lastStopLabel) {
        lastStopLabel = stopLabel;
        forceShowAllInactive = false;
      }

      const served = getServedRoutes();
      if (forceShowAllInactive) {
        showAll(badges);
      } else {
        showOnlyGlobalPlusServed(badges, served);
      }
    } finally {
      applyingFilter = false;
    }
  }

  document.addEventListener("click", (event) => {
    if (!inStopView()) return;
    const badge = event.target.closest("#alert-filter-badges .alert-filter-badge, #alert-filter-badges .badge.filter-badge, #alert-filter-badges [data-alert-route]");
    if (!badge) return;

    const badges = getAlertBadges();
    const hadSelectedBefore = badges.some((b) => isSelected(b));
    const clickedCode = normCode(badge.dataset.alertRoute || badge.getAttribute("data-alert-route") || badge.textContent);
    const served = getServedRoutes();
    const clickedIsServed = served.has(clickedCode);

    setTimeout(() => {
      const currentBadges = getAlertBadges();
      const anySelectedAfter = currentBadges.some((b) => isSelected(b));

      if (!anySelectedAfter && hadSelectedBefore) {
        forceShowAllInactive = true;
        showAll(currentBadges);
        return;
      }

      if (forceShowAllInactive) {
        if (clickedIsServed) {
          forceShowAllInactive = false;
          showOnlyGlobalPlusServed(currentBadges, served);
        } else {
          showAll(currentBadges);
        }
        return;
      }

      showOnlyGlobalPlusServed(currentBadges, served);
    }, 20);
  }, true);

  const targetBox = document.getElementById("alert-filter-badges") || document.getElementById("panel-trafic") || document.body;
  const observer = new MutationObserver(() => {
    if (!applyingFilter) {
      refreshStopAlertBadges();
    }
  });
  observer.observe(targetBox, { childList: true, subtree: true });

  if (document.readyState !== "loading") {
    refreshStopAlertBadges();
  } else {
    document.addEventListener("DOMContentLoaded", refreshStopAlertBadges);
  }
})();

// --- ACCÈS /DEBUG PAR 8 CLICS SUR LE LOGO ---
(() => {
  if (window.__tousteoLogoDebugTriggerInstalled) return;
  window.__tousteoLogoDebugTriggerInstalled = true;

  const TARGET_TAPS = 8;
  const WINDOW_MS = 2500;
  let taps = [];

  document.addEventListener("click", (event) => {
    const logo = event.target && event.target.closest("img.empty-state-logo");
    if (!logo) return;

    const now = Date.now();
    taps = taps.filter((ts) => now - ts <= WINDOW_MS);
    taps.push(now);

    if (taps.length >= TARGET_TAPS) {
      taps = [];
      const curStop = (typeof currentFilteredStopId !== "undefined" && currentFilteredStopId)
        ? `?stop_id=${encodeURIComponent(currentFilteredStopId)}`
        : "";
      window.location.href = `/debug${curStop}`;
    }
  }, true);
})();

(function(){
  const FB_CD_KEY = "tousteo_feedback_cd_until_v1";
  const FB_CD_SEC = 60;

  function getFbRemSec() {
    try {
      const until = Number(localStorage.getItem(FB_CD_KEY) || "0");
      const rem = Math.ceil((until - Date.now()) / 1000);
      return rem > 0 ? rem : 0;
    } catch (e) {
      return 0;
    }
  }

  function setFbCooldown(sec = FB_CD_SEC) {
    try {
      localStorage.setItem(FB_CD_KEY, String(Date.now() + sec * 1000));
    } catch (e) {}
  }

  function syncFeedbackCooldownUI() {
    const rem = getFbRemSec();
    const form = document.getElementById("feedback-form") || document.querySelector("[data-feedback-form]");
    const btn = (form && form.querySelector('button[type="submit"]')) || document.getElementById("feedback-submit");
    const statusEl = document.getElementById("feedback-status");
    if (btn) {
      if (btn.dataset.origText === undefined) btn.dataset.origText = btn.textContent.trim() || "Envoyer";
      if (rem > 0) {
        btn.disabled = true;
        btn.textContent = `Patientez ${rem} s`;
      } else if (btn.dataset.sending !== "1") {
        btn.disabled = false;
        btn.textContent = btn.dataset.origText;
      }
    }
    if (statusEl && rem > 0 && statusEl.dataset.cdActive === "1") {
      statusEl.textContent = `Envoi déjà effectué. Nouveau message possible dans ${rem} s.`;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    syncFeedbackCooldownUI();
    setInterval(syncFeedbackCooldownUI, 1000);
  });

  document.addEventListener("submit", (ev) => {
    const form = ev.target;
    if (!form || !form.innerHTML.includes("/api/feedback") && form.id !== "feedback-form") return;
    if (getFbRemSec() > 0) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const statusEl = document.getElementById("feedback-status");
      if (statusEl) {
        statusEl.dataset.cdActive = "1";
        statusEl.textContent = `Envoi déjà effectué. Nouveau message possible dans ${getFbRemSec()} s.`;
      }
      syncFeedbackCooldownUI();
    }
  }, true);

  window.__tousteoNotifyFeedbackSent = function() {
    setFbCooldown(FB_CD_SEC);
    const statusEl = document.getElementById("feedback-status");
    if (statusEl) statusEl.dataset.cdActive = "1";
    syncFeedbackCooldownUI();
  };
})();

let itinSelectedFrom = null;
let itinSelectedTo = null;
let itinMode = "all";
let itinSearchTimer = null;
let itinLastRawOptions = null;

function _fmtSecToClock(val) {
  const n = Number(val) || 0;
  if (n > 1000000000) {
    return typeof formatTime === "function"
      ? formatTime(n)
      : new Date(n * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }
  const s = ((n % 86400) + 86400) % 86400;
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
}

function _getSavedFavoritesSafe() {
  try {
    const saved = typeof getSavedState === "function" ? getSavedState() : JSON.parse(localStorage.getItem("tousteo_nano_state_v1") || "{}");
    const favs = Array.isArray(saved?.favorites) ? saved.favorites : [];
    const routesCache = saved?.stop_routes_cache || {};
    const seen = new Set();
    return favs.filter(f => {
      const sid = f?.stop_id || f?.id;
      if (!sid || seen.has(sid)) return false;
      seen.add(sid);
      return true;
    }).map(f => ({
      ...f,
      routes: Array.isArray(f.routes) && f.routes.length ? f.routes : (routesCache[f.stop_id] || [])
    }));
  } catch (_) {
    return [];
  }
}

function placeItineraryHeaderIcon() {
  const btn = document.getElementById("btn-home-itinerary");
  const bar = document.getElementById("home-top-utility-bar");
  const alertBtn = document.getElementById("btn-home-crowd-alert");
  if (!btn || !bar) return;
  bar.style.removeProperty("justify-content");
  document.getElementById("home-utility-spacer-right")?.remove();
  if (alertBtn) {
    let leftSpacer = document.getElementById("home-utility-spacer-left");
    if (!leftSpacer) {
      leftSpacer = document.createElement("span");
      leftSpacer.id = "home-utility-spacer-left";
      leftSpacer.className = "home-utility-spacer";
      leftSpacer.setAttribute("aria-hidden", "true");
    }
    bar.prepend(alertBtn);
    alertBtn.insertAdjacentElement("afterend", leftSpacer);
    leftSpacer.insertAdjacentElement("afterend", btn);
  } else {
    bar.prepend(btn);
  }
}

function _syncItinInputButtons(kind) {
  const inp = document.getElementById(kind === "from" ? "itin-from-input" : "itin-to-input");
  const hasText = Boolean(inp && inp.value.length > 0);
  if (kind === "from") {
    const clearBtn = document.getElementById("itin-clear-from");
    const nearBtn = document.getElementById("itin-nearby-btn");
    if (clearBtn) clearBtn.style.display = hasText ? "inline-flex" : "none";
    if (nearBtn) nearBtn.style.display = hasText ? "none" : "inline-flex";
  } else {
    const clearBtn = document.getElementById("itin-clear-to");
    if (clearBtn) clearBtn.style.display = hasText ? "inline-flex" : "none";
  }
}

function _hideItinSuggestions(exceptKind = null) {
  ["from", "to"].forEach(k => {
    if (k === exceptKind) return;
    const b = document.getElementById(k === "from" ? "itin-from-suggestions" : "itin-to-suggestions");
    if (b) b.style.display = "none";
  });
}

function _ensureItinerarySelectedCards() {
  ["from", "to"].forEach((kind) => {
    const box = document.getElementById(kind === "from" ? "itin-from-search-box" : "itin-to-search-box");
    const group = document.querySelector(kind === "from" ? ".itin-field-from" : ".itin-field-to");
    const cardId = kind === "from" ? "itin-from-selected-card" : "itin-to-selected-card";
    if (!group || document.getElementById(cardId)) return;
    const card = document.createElement("div");
    card.id = cardId;
    card.className = "itin-selected-card";
    card.style.display = "none";
    card.onclick = () => reopenItineraryStopSearch(kind);
    if (box) box.insertAdjacentElement("afterend", card);
    else group.appendChild(card);
  });
}

function reopenItineraryStopSearch(kind) {
  if (kind === "from") itinSelectedFrom = null;
  else itinSelectedTo = null;
  itinLastRawOptions = null;
  _syncItinSelectionCards();
  const inp = document.getElementById(kind === "from" ? "itin-from-input" : "itin-to-input");
  if (inp) { inp.value = ""; inp.focus(); }
  _syncItinInputButtons(kind);
  onItineraryStopInput(kind, { type: "focus" });
}

function _syncItinSelectionCards() {
  _ensureItinerarySelectedCards();
  ["from", "to"].forEach((kind) => {
    const sel = kind === "from" ? itinSelectedFrom : itinSelectedTo;
    const box = document.getElementById(kind === "from" ? "itin-from-search-box" : "itin-to-search-box");
    const card = document.getElementById(kind === "from" ? "itin-from-selected-card" : "itin-to-selected-card");
    if (!box || !card) return;
    if (!sel || !sel.id) { card.style.display = "none"; box.style.display = ""; return; }
    const vm = buildStopRowViewModel({ stop_id: sel.id, stop_name: sel.name, commune: sel.commune || "", kind: sel.kind || "stop", routes: sel.routes || [], is_pastel_plus: sel.is_pastel_plus });
    const routesHtml = vm.routes.length ? `<div class="itin-selected-card-routes">${renderStopBadges(vm.routes)}</div>` : "";
    const iconHtml = vm.isStation ? `<span class="station-result-badge" aria-hidden="true">${SEARCH_STATION_SVG}</span>` : (vm.isCoach ? `<span class="station-result-badge is-lio-coach" aria-hidden="true">${SEARCH_COACH_SVG}</span>` : "");
    const clearLabel = kind === "from" ? "Effacer le départ" : "Effacer l'arrivée";
    card.innerHTML = `<div class="itin-stop-lead">${iconHtml}<div class="itin-selected-card-main"><span class="itin-selected-card-title">${escapeHtml(vm.name)}</span>${routesHtml}</div></div><div class="itin-selected-card-actions"><button type="button" class="clear-input-btn" style="position:static;transform:none;display:inline-flex;" aria-label="${clearLabel}" onclick="event.stopPropagation(); clearItineraryStopInput('${kind}')">${renderUiIconSvg("close", 14)}</button></div>`;
    box.style.display = "none";
    card.style.display = "flex";
  });
}

function clearItineraryStopInput(kind) {
  const inp = document.getElementById(kind === "from" ? "itin-from-input" : "itin-to-input");
  if (kind === "from") itinSelectedFrom = null;
  else itinSelectedTo = null;
  itinLastRawOptions = null;
  _syncItinSelectionCards();
  if (inp) { inp.value = ""; inp.focus(); }
  _syncItinInputButtons(kind);
  onItineraryStopInput(kind);
}

function _formatLocalIsoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function setItineraryTimeNow() {
  const now = new Date();
  const dateInp = document.getElementById("itin-date-input");
  if (dateInp) {
    const todayStr = _formatLocalIsoDate(now);
    dateInp.value = todayStr;
    dateInp.min = todayStr;
  }
  const inp = document.getElementById("itin-time-input");
  if (inp) {
    inp.value = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }
}

function openItineraryModal() {
  const modal = document.getElementById("itinerary-modal");
  if (!modal) return;
  _ensureItineraryPastelCheckbox();
  if (itinNetworkMode === "pastel_plus" && !window.TER_PASTEL_STATIONS && typeof loadTerPastelStations === "function") {
    loadTerPastelStations().then(() => _purgeIncompatibleItinerarySelections());
  }
  _purgeIncompatibleItinerarySelections();
  modal.classList.remove("is-closing");
  delete modal.dataset.closing;
  modal.style.display = "block";
  setItineraryTimeNow();
  _syncItinSelectionCards();
  _syncItinInputButtons("from");
  _syncItinInputButtons("to");
  _syncItinStrategyBarVisibility(itinLastRawOptions);
  _hideItinSuggestions(null);
}

function closeItineraryModal() {
  _hideItinSuggestions(null);
  const modal = document.getElementById("itinerary-modal");
  if (typeof animateCloseModal === "function") animateCloseModal(modal);
  else if (modal) modal.style.display = "none";
}

function setItineraryMode(mode) {
  itinMode = (mode === "fastest" || mode === "zen") ? mode : "all";
  ["all", "fastest", "zen"].forEach(m => {
    const btn = document.getElementById(`itin-mode-${m}`);
    if (btn) {
      const active = itinMode === m;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    }
  });
  if (Array.isArray(itinLastRawOptions)) {
    _renderItineraryOptionsList(itinLastRawOptions);
  } else if (itinSelectedFrom && itinSelectedTo) {
    runItinerarySearch(new Event("submit"));
  }
}

const WALK_LEG_SVG = '<svg class="itin-walk-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4.5" r="1.8" fill="currentColor" stroke="none"/><path d="M10.5 21l1.8-6.2-2.3-2 1.4-4.3 3.4 1.3 1.7 3.1"/><path d="M7.5 13.5l3.9-1.8"/><path d="M15.5 21l-1.5-5.2"/></svg>';
const STREET_PIN_SOLID_SVG = '<svg class="itin-street-pin-solid" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';

function _renderItinLegBadgeHtml(leg) {
  const isWalk = !!(leg && (leg.mode === "walk" || leg.source === "walk" || String(leg.route_name || "").trim().toLowerCase() === "marche"));
  if (isWalk) {
    return `<span class="itin-leg-badge is-walk" title="Marche">${WALK_LEG_SVG}</span>`;
  }
  const rName = escapeHtml(String((leg && (leg.route_name || leg.route_id)) || ""));
  const bg = String((leg && leg.route_color) || "475569").replace(/[^0-9a-fA-F]/g, "") || "475569";
  const fg = String((leg && leg.route_text_color) || "ffffff").replace(/[^0-9a-fA-F]/g, "") || "ffffff";
  return `<span class="itin-leg-badge" style="background:#${bg};color:#${fg}">${rName}</span>`;
}

function pickItineraryStreet(kind, streetItem) {
  const inp = document.getElementById(kind === "from" ? "itin-from-input" : "itin-to-input");
  const title = String((streetItem && (streetItem.street_name || streetItem.label)) || "Rue").trim();
  const lat = Number(streetItem && streetItem.lat);
  const lon = Number(streetItem && streetItem.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const entry = {
    id: `street:${lat.toFixed(5)},${lon.toFixed(5)}`,
    stop_id: `street:${lat.toFixed(5)},${lon.toFixed(5)}`,
    name: title,
    stop_name: title,
    kind: "street",
    lat,
    lon,
    commune: [streetItem.postcode, streetItem.commune].filter(Boolean).join(" "),
    routes: [],
  };
  if (kind === "from") itinSelectedFrom = entry;
  else itinSelectedTo = entry;
  itinLastRawOptions = null;
  if (inp) inp.value = title;
  _syncItinSelectionCards();
  _syncItinInputButtons(kind);
  _hideItinSuggestions(null);
}

function pickItineraryStop(kind, stopId, stopName, stopKind = "", isPastelPlus = null, routes = null, commune = "") {
  const inp = document.getElementById(kind === "from" ? "itin-from-input" : "itin-to-input");
  const sidStr = String(stopId || "");
  const inferredKind = stopKind || (sidStr.startsWith("lio_stop:") ? "lio_stop" : (sidStr.startsWith("StopArea:OCE") ? "station" : "stop"));
  let resolvedRoutes = Array.isArray(routes) ? routes : [];
  if (!resolvedRoutes.length && sidStr && typeof getSavedState === "function") {
    const cached = (getSavedState().stop_routes_cache || {})[sidStr];
    if (Array.isArray(cached) && cached.length) resolvedRoutes = cached;
  }
  const entry = { id: stopId, name: stopName, stop_id: stopId, stop_name: stopName, kind: inferredKind, is_pastel_plus: isPastelPlus, routes: resolvedRoutes, commune: commune || "" };
  if (kind === "from") itinSelectedFrom = entry;
  else itinSelectedTo = entry;
  itinLastRawOptions = null;
  if (inp) inp.value = stopName;
  _syncItinSelectionCards();
  _syncItinInputButtons(kind);
  _hideItinSuggestions(null);
  if (!resolvedRoutes.length && sidStr && typeof fetchStopRoutes === "function") {
    fetchStopRoutes(sidStr).then((fetched) => {
      if (!Array.isArray(fetched) || !fetched.length) return;
      const cur = kind === "from" ? itinSelectedFrom : itinSelectedTo;
      if (cur && cur.id === sidStr) { cur.routes = fetched; _syncItinSelectionCards(); }
    }).catch(() => {});
  }
}

function _dedupSearchItems(items, isFavList) {
  if (!Array.isArray(items) || isFavList) return items || [];
  const seen = new Map();
  const norm = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  for (const it of items) {
    if (!it) continue;
    const isStreet = typeof isStreetSearchItem === "function" && isStreetSearchItem(it);
    const title = norm(isStreet ? (it.street_name || it.label) : (it.stop_name || it.label || it.name || it.stop_id || it.id));
    const comm = norm(it.commune || "");
    const routes = Array.isArray(it.routes) ? it.routes.map(r => norm(r && (r.route_short_name || r.route_name || r))).filter(Boolean).sort().join(",") : "";
    const kindTag = isStreet ? "street" : ((typeof isLioStopSearchItem === "function" && isLioStopSearchItem(it)) ? "lio" : "stop");
    const key = `${kindTag}|${title}|${comm}|${routes}`;
    if (!seen.has(key)) {
      seen.set(key, it);
    } else {
      const prev = seen.get(key);
      const prevSid = String(prev.stop_id || prev.id || "");
      const curSid = String(it.stop_id || it.id || "");
      if (!prevSid && curSid) seen.set(key, it);
    }
  }
  return Array.from(seen.values());
}

function _fillStopListElement(listEl, kind, items, fallbackCommune = "", isFavList = false) {
  if (!listEl) return;
  listEl.innerHTML = "";
  const starSvg = isFavList
    ? `<svg class="itin-fav-star" viewBox="0 0 24 24" width="15" height="15" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`
    : "";
  _dedupSearchItems(items, isFavList).slice(0, 8).forEach((s, i) => {
    const isStreet = !isFavList && isStreetSearchItem(s);
    const li = document.createElement("li");
    li.className = isStreet ? "stop-result-item is-street-result" : "stop-result-item";
    li.style.setProperty("--stagger-idx", String(Math.min(i, 8)));

    if (isStreet) {
      const title = s.street_name || s.label || "";
      const sub = [s.postcode, s.commune].filter(Boolean).join(" ");
      li.innerHTML = `
        <span class="street-result-pin" aria-hidden="true">${SEARCH_STREET_PIN_SVG}</span>
        <div class="stop-result-main">
          <span class="stop-result-name">${escapeHtml(title)}</span>
          ${sub ? `<span class="stop-result-commune">${escapeHtml(sub)}</span>` : ""}
        </div>
      `;
      li.onclick = () => {
        _hideItinSuggestions(null);
        const lat = Number(s.lat);
        const lon = Number(s.lon);
        if (Number.isFinite(lat) && Number.isFinite(lon) && typeof pickItineraryStreet === "function") {
          pickItineraryStreet(kind, { ...s, street_name: title, label: title, lat, lon });
          return;
        }
        const target = kind === "to" ? "itin-to" : "itin-from";
        if (typeof window.openNearbyModal === "function") {
          window.openNearbyModal(target);
        }
      };
    } else {
      const vm = buildStopRowViewModel(s, fallbackCommune);
      li.className = vm.isCoach ? "stop-result-item is-station-result is-lio-stop-result" : (vm.isStation ? "stop-result-item is-station-result" : "stop-result-item");
      li.innerHTML = renderStopRowContentHtml(vm);
      if (isFavList && starSvg) {
        const lead = li.querySelector(".itin-stop-lead");
        if (lead) lead.insertAdjacentHTML("afterbegin", starSvg);
      }
      if (!isFavList && vm.sid) li.appendChild(_createQuickFavButton(vm.sid, vm.name, vm.commune, vm.kind));
      li.onclick = () => pickItineraryStop(kind, vm.sid, vm.name, vm.kind, vm.isPastelPlus, vm.routes, vm.commune);
    }
    listEl.appendChild(li);
  });
  listEl.style.display = listEl.children.length ? "block" : "none";
}

let _itinSearchAbortCtrl = null;
let _itinSearchReqSeq = 0;

function onItineraryStopInput(kind, ev) {
  _hideItinSuggestions(kind);
  if (ev && ev.type === "input") {
    if (kind === "from") itinSelectedFrom = null;
    else itinSelectedTo = null;
    itinLastRawOptions = null;
  }
  const inp = document.getElementById(kind === "from" ? "itin-from-input" : "itin-to-input");
  const box = document.getElementById(kind === "from" ? "itin-from-suggestions" : "itin-to-suggestions");
  if (!inp || !box) return;
  _syncItinInputButtons(kind);
  const q = inp.value;

  if (!q.trim()) {
    const favs = _getSavedFavoritesSafe().filter((f) => isItemAllowedForItinNetwork(f, itinNetworkMode));
    if (favs.length > 0) {
      _fillStopListElement(box, kind, favs, "", true);
      return;
    }
  }

  if (!q || q.trim().length === 0) {
    box.style.display = "none";
    return;
  }

  if (ev && ev.type === "focus" && ((kind === "from" && itinSelectedFrom) || (kind === "to" && itinSelectedTo))) {
    return;
  }

  clearTimeout(itinSearchTimer);
  const reqSeq = ++_itinSearchReqSeq;
  const activeMode = (itinNetworkMode === "pastel_plus" || itinNetworkMode === "lio") ? itinNetworkMode : "pastel";
  itinSearchTimer = setTimeout(async () => {
    if (_itinSearchAbortCtrl) {
      try { _itinSearchAbortCtrl.abort(); } catch (_) {}
    }
    const ctrl = new AbortController();
    _itinSearchAbortCtrl = ctrl;
    try {
      const stops = await fetchUnifiedSearch(q, ctrl.signal, activeMode);
      if (reqSeq !== _itinSearchReqSeq) return;
      if (!Array.isArray(stops) || stops.length === 0) {
        box.style.display = "none";
        return;
      }
      _fillStopListElement(box, kind, stops);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      box.style.display = "none";
    }
  }, 180);
}

function locateItineraryDeparture() {
  if (typeof window.openNearbyModal === "function") {
    window.openNearbyModal("itin-from");
  }
}

function _filterAndSortItinOptions(rawOpts, modeOverride = null) {
  const mode = modeOverride || itinMode;
  const list = Array.isArray(rawOpts) ? rawOpts.slice() : [];
  if (!list.length) return [];

  const byArrival = (a, b) =>
    (a.arrive_time - b.arrive_time) ||
    (a.transfers - b.transfers) ||
    (a.duration_sec - b.duration_sec) ||
    (b.depart_time - a.depart_time);

  if (mode === "fastest") {
    const sorted = list.slice().sort(byArrival);
    return sorted.filter((o, idx) =>
      !sorted.some((other, j) =>
        j !== idx &&
        other.arrive_time <= o.arrive_time &&
        other.depart_time >= o.depart_time &&
        (other.arrive_time < o.arrive_time || other.transfers < o.transfers || (other.transfers === o.transfers && j < idx))
      )
    );
  }

  if (mode === "zen") {
    const minTransfers = Math.min(...list.map(o => o.transfers));
    return list
      .filter(o => o.transfers === minTransfers)
      .sort(byArrival);
  }

  return list.sort(byArrival);
}

function _itinListSignature(opts) {
  if (!Array.isArray(opts) || !opts.length) return "";
  return opts.map(o => {
    const legsSig = (o.legs || []).map(l => `${l.route_name}:${l.depart_time}-${l.arrive_time}`).join(">");
    return `${o.depart_time}|${o.arrive_time}|${o.transfers}|${legsSig}`;
  }).join("||");
}

function _syncItinStrategyBarVisibility(rawOpts) {
  const bar = document.getElementById("itin-strategy-bar");
  if (!bar) return;
  if (!Array.isArray(rawOpts) || rawOpts.length <= 1) {
    bar.classList.add("hidden");
    return;
  }
  const sigAll = _itinListSignature(_filterAndSortItinOptions(rawOpts, "all"));
  const sigFast = _itinListSignature(_filterAndSortItinOptions(rawOpts, "fastest"));
  const sigZen = _itinListSignature(_filterAndSortItinOptions(rawOpts, "zen"));

  const allIdentical = (sigAll === sigFast) && (sigAll === sigZen);
  bar.classList.toggle("hidden", allIdentical);
}

function _getItinStopTransportKind(leg, side = "from") {
  if (!leg || typeof leg !== "object") return "tisseo";
  const src = String(leg.source || "").toLowerCase();
  const mode = String(leg.mode || "").toLowerCase();
  const rName = String(leg.route_name || "").trim().toUpperCase();
  const sid = String((side === "to" ? leg.to_stop_id : leg.from_stop_id) || "").trim();
  if (src === "lio_car" || mode === "coach" || sid.startsWith("lio_stop:") || rName.startsWith("LIO ") || rName === "LIO") {
    return "coach";
  }
  if (src === "sncf_ter" || src === "lio_ter" || mode === "train" || rName === "TER" || sid.startsWith("StopArea:OCE")) {
    return "train";
  }
  return "tisseo";
}

function _renderItinStopLabelHtml(label, transportKind = "tisseo") {
  const safeTxt = escapeHtml(label || "");
  if (transportKind === "train") {
    return `<span class="itin-tl-stop-wrap"><span class="itin-tl-mode-icon" aria-hidden="true">${SEARCH_STATION_SVG}</span><span class="itin-tl-stop-txt">${safeTxt}</span></span>`;
  }
  if (transportKind === "coach") {
    return `<span class="itin-tl-stop-wrap"><span class="itin-tl-mode-icon" aria-hidden="true">${SEARCH_COACH_SVG}</span><span class="itin-tl-stop-txt">${safeTxt}</span></span>`;
  }
  return `<span class="itin-tl-stop-wrap"><span class="itin-tl-stop-txt">${safeTxt}</span></span>`;
}

function _normItinStopCompare(val) {
  return String(val || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function _renderItineraryOptionsList(rawOpts) {
  _syncItinStrategyBarVisibility(rawOpts);
  const out = document.getElementById("itin-results");
  if (!out) return;
  const opts = _filterAndSortItinOptions(rawOpts);
  if (!opts.length) {
    out.innerHTML = `<div class="itin-empty-hint">Aucun itinéraire trouvé sur ce créneau.</div>`;
    return;
  }

  const arrNameFallback = itinSelectedTo?.name || "Arrivée";
  const depNameFallback = itinSelectedFrom?.name || "Départ";

  out.innerHTML = opts.map((o, idx) => {
    const mins = Math.max(1, Math.round((o.duration_sec || 0) / 60));
    const isDirect = o.transfers === 0;
    const xferLabel = isDirect ? "Direct" : `${o.transfers} corresp.`;
    const legs = o.legs || [];
    const rowsHtml = [];

    legs.forEach((l, li) => {
      const fromLabel = l.from_stop_name || (li === 0 ? depNameFallback : "");
      const destLabel = l.headsign || l.to_stop_name || "Direction";
      const rowPosClass = li === 0 ? (legs.length === 1 ? "is-only" : "is-first") : "";

      if (li === 0) {
        const startKind = _getItinStopTransportKind(l, "from");
        rowsHtml.push(`
          <div class="itin-tl-row ${rowPosClass}">
            <div class="itin-tl-start-line">
              ${_renderItinStopLabelHtml(fromLabel || "Départ", startKind)}
              <span class="itin-tl-time-pill">${_fmtSecToClock(l.depart_time)}</span>
            </div>
            <div class="itin-tl-leg-card">
              <div class="itin-tl-leg-row">
                <div class="itin-tl-dir-pill" style="background-color:#${l.route_color || "e63967"};color:#${l.route_text_color || "ffffff"};">
                <span class="itin-tl-dir-code">${escapeHtml(l.route_name || "")}</span>
                <span class="itin-tl-dir-sep">-</span>
                <span class="itin-tl-dir-text">${escapeHtml(destLabel)}</span>
              </div>
                <span class="itin-tl-leg-dur"><svg class="delay-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg><span>${Math.max(1, Math.round(((l.arrive_time || l.depart_time) - l.depart_time) / 60))} min</span></span>
              </div>
            </div>
          </div>`);
      }

      if (li < legs.length - 1) {
        const nextLeg = legs[li + 1];
        const arrStop = (l.to_stop_name || "").trim();
        const depStop = (nextLeg?.from_stop_name || "").trim();
        const arrKind = _getItinStopTransportKind(l, "to");
        const depKind = _getItinStopTransportKind(nextLeg, "from");
        const isWalkTransfer = Boolean(
          (arrStop && depStop && _normItinStopCompare(arrStop) !== _normItinStopCompare(depStop)) ||
          (arrKind !== depKind)
        );
        const xferHtml = isWalkTransfer
          ? `<div class="itin-tl-xfer-walk-group">
              <div class="itin-tl-xfer-card is-walk-step is-walk-arr">
                ${_renderItinStopLabelHtml(arrStop || depStop || "cet arrêt", arrKind)}
                <span class="itin-tl-wait-pill">${_fmtSecToClock(l.arrive_time)}</span>
              </div>
              <div class="itin-tl-xfer-card is-walk-step is-walk-dep">
                ${_renderItinStopLabelHtml(depStop || arrStop || "cet arrêt", depKind)}
                <span class="itin-tl-wait-pill">${_fmtSecToClock(nextLeg?.depart_time)}</span>
              </div>
            </div>`
          : `<div class="itin-tl-xfer-card">
              ${_renderItinStopLabelHtml(arrStop || depStop || "cet arrêt", depKind)}
              <span class="itin-tl-wait-pill">${_fmtSecToClock(l.arrive_time)} → ${_fmtSecToClock(nextLeg?.depart_time)}</span>
            </div>`;
        const nextDest = nextLeg?.headsign || nextLeg?.to_stop_name || "Direction";
        rowsHtml.push(`
          <div class="itin-tl-row">
            ${xferHtml}
            <div class="itin-tl-leg-card">
              <div class="itin-tl-leg-row">
                <div class="itin-tl-dir-pill" style="background-color:#${nextLeg?.route_color || "e63967"};color:#${nextLeg?.route_text_color || "ffffff"};">
                <span class="itin-tl-dir-code">${escapeHtml(nextLeg?.route_name || "")}</span>
                <span class="itin-tl-dir-sep">-</span>
                <span class="itin-tl-dir-text">${escapeHtml(nextDest)}</span>
              </div>
                <span class="itin-tl-leg-dur"><svg class="delay-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg><span>${Math.max(1, Math.round(((nextLeg?.arrive_time || nextLeg?.depart_time || 0) - (nextLeg?.depart_time || 0)) / 60))} min</span></span>
              </div>
            </div>
          </div>`);
      }
    });

    const lastLeg = legs[legs.length - 1];
    const finalStopName = lastLeg?.to_stop_name || arrNameFallback;
    const endKind = _getItinStopTransportKind(lastLeg, "to");
    rowsHtml.push(`
      <div class="itin-tl-row is-last">
        <div class="itin-tl-end-card">
          ${_renderItinStopLabelHtml(finalStopName, endKind)}
          <span class="itin-tl-time-pill">${_fmtSecToClock(o.arrive_time)}</span>
        </div>
      </div>`);

    return `
      <div class="departure-card itin-card" style="--stagger-idx:${Math.min(idx, 10)};">
        <div class="itin-card-head">
          <span class="itin-card-hours">${_fmtSecToClock(o.depart_time)} → ${_fmtSecToClock(o.arrive_time)}</span>
          <div class="itin-card-meta">
            <span class="itin-transfer-pill${isDirect ? "" : " has-xfer"}">${xferLabel}</span>${o.is_pastel_plus === true && typeof renderTerPastelBadge === "function" ? renderTerPastelBadge("sncf_ter") : ""}
            <span class="itin-duration-pill"><svg class="delay-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg><span>${mins} min</span></span>
          </div>
        </div>
        <div class="itin-timeline">${rowsHtml.join("")}</div>
      </div>`;
  }).join("");
}

let itinNetworkMode = (() => {
  try {
    const st = typeof getSavedState === "function" ? getSavedState() : {};
    const m = String(st.itin_network_mode || "").toLowerCase();
    if (m === "pastel" || m === "pastel_plus" || m === "lio") return m;
    return st.itin_include_ter_pastel ? "pastel_plus" : "pastel";
  } catch (_) {
    return "pastel";
  }
})();

function syncItineraryNetworkModeUI() {
  const map = {
    pastel: "itin-net-pastel",
    pastel_plus: "itin-net-pastel-plus",
    lio: "itin-net-lio",
  };
  Object.entries(map).forEach(([mode, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const active = itinNetworkMode === mode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  const pastelBtnSlot = document.getElementById("itin-pastel-label-slot");
  if (pastelBtnSlot && typeof _PASTEL_ONLY_SVG !== "undefined" && true) {
    pastelBtnSlot.innerHTML = _PASTEL_ONLY_SVG;
    pastelBtnSlot.dataset.hydrated = "1";
  }
  const pillSlot = document.getElementById("itin-pastel-pill-slot");
  if (pillSlot && typeof _TER_PASTEL_WORDMARK_SVG !== "undefined" && true) {
    pillSlot.innerHTML = _TER_PASTEL_WORDMARK_SVG;
    pillSlot.dataset.hydrated = "1";
  }
  const lioBtnSlot = document.getElementById("itin-lio-label-slot");
  if (lioBtnSlot && typeof _LIO_LETTERS_SVG !== "undefined" && true) {
    lioBtnSlot.innerHTML = _LIO_LETTERS_SVG;
    lioBtnSlot.dataset.hydrated = "1";
  }
  const cb = document.getElementById("itin-include-ter-checkbox");
  if (cb) cb.checked = itinNetworkMode === "pastel_plus";
  itinIncludeTerPastel = itinNetworkMode === "pastel_plus";
}

function _purgeIncompatibleItinerarySelections() {
  let cleared = false;
  if (itinSelectedFrom && !isItemAllowedForItinNetwork(itinSelectedFrom, itinNetworkMode, false)) {
    itinSelectedFrom = null;
    const fromInp = document.getElementById("itin-from-input");
    if (fromInp) fromInp.value = "";
    _syncItinSelectionCards();
    _syncItinInputButtons("from");
    cleared = true;
  }
  if (itinSelectedTo && !isItemAllowedForItinNetwork(itinSelectedTo, itinNetworkMode, false)) {
    itinSelectedTo = null;
    const toInp = document.getElementById("itin-to-input");
    if (toInp) toInp.value = "";
    _syncItinSelectionCards();
    _syncItinInputButtons("to");
    cleared = true;
  }
  if (cleared) {
    itinLastRawOptions = null;
    document.getElementById("itin-strategy-bar")?.classList.add("hidden");
    const out = document.getElementById("itin-results");
    if (out) {
      out.innerHTML = `<div class="itin-empty-hint">Sélectionnez un départ et une arrivée puis lancez la recherche.</div>`;
    }
  }
  return cleared;
}

window.setItineraryNetworkMode = async function(mode) {
  itinNetworkMode = (mode === "pastel_plus" || mode === "lio") ? mode : "pastel";
  if (typeof updateSavedState === "function") {
    updateSavedState({
      itin_network_mode: itinNetworkMode,
      itin_include_ter_pastel: itinNetworkMode === "pastel_plus",
    });
  }
  syncItineraryNetworkModeUI();
  clearTimeout(itinSearchTimer);
  if (_itinSearchAbortCtrl) {
    try { _itinSearchAbortCtrl.abort(); } catch (_) {}
    _itinSearchAbortCtrl = null;
  }
  _itinSearchReqSeq++;
  _hideItinSuggestions(null);

  if (itinNetworkMode === "pastel_plus" && !window.TER_PASTEL_STATIONS && typeof loadTerPastelStations === "function") {
    await loadTerPastelStations();
  }

  if (_purgeIncompatibleItinerarySelections()) {
    return;
  }

  if (itinSelectedFrom && itinSelectedTo) {
    runItinerarySearch(new Event("submit"));
  }
};

function isStationFavoriteStored(stopId) {
  if (!stopId || typeof getFavoritesFromState !== "function") return false;
  return getFavoritesFromState().some(f => f && f.stop_id === stopId);
}


function _createQuickFavButton(stopId, stopName, commune, kind = "stop") {
  const btn = document.createElement("button");
  btn.type = "button";
  const isFav = typeof isStationFavoriteStored === "function" && isStationFavoriteStored(stopId);
  btn.className = `itin-fav-btn${isFav ? " is-active" : ""}`;
  btn.title = isFav ? "Retirer des favoris" : "Ajouter aux favoris";
  btn.setAttribute("aria-label", btn.title);
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="${isFav ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`;
  btn.onclick = (ev) => toggleItineraryStationFavorite(stopId, stopName, commune, ev, kind);
  return btn;
}
window.toggleItineraryStationFavorite = function(stopId, stopName, commune, event, kind = "station") {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  if (!stopId || typeof getFavoritesFromState !== "function" || typeof updateSavedState !== "function") return;
  let favs = getFavoritesFromState().slice();
  const idx = favs.findIndex(f => f && f.stop_id === stopId && !(f.lines || f.quai));
  if (idx !== -1) {
    favs.splice(idx, 1);
  } else {
    favs.unshift({
      id: `${stopId}::`,
      stop_id: stopId,
      stop_name: stopName || stopId,
      commune: commune || "",
      kind: kind || "stop",
      source: kind === "station" ? "lio_ter" : (kind === "lio_stop" ? "lio_car" : "tisseo"),
      lines: null,
      quai: null,
    });
    if (typeof MAX_FAVORITES === "number" && favs.length > MAX_FAVORITES) {
      favs = favs.slice(0, MAX_FAVORITES);
    }
  }
  updateSavedState({ favorites: favs });
  if (typeof renderHomeScreen === "function" && !currentFilteredStopId) {
    renderHomeScreen();
  }
  const btn = event && event.currentTarget;
  if (btn) {
    const active = isStationFavoriteStored(stopId);
    btn.classList.toggle("is-active", active);
    const svg = btn.querySelector("svg");
    if (svg) svg.setAttribute("fill", active ? "currentColor" : "none");
  }
};

let itinIncludeTerPastel = (() => {
  try {
    return Boolean((typeof getSavedState === "function" ? getSavedState() : {}).itin_include_ter_pastel);
  } catch (_) {
    return false;
  }
})();

function _ensureItineraryPastelCheckbox() {
  const modal = document.getElementById("itinerary-modal");
  if (!modal) return;

  syncItineraryNetworkModeUI();
  const cb = document.getElementById("itin-include-ter-checkbox");
  if (!cb) return;

  cb.checked = Boolean(itinIncludeTerPastel);
  if (!cb.dataset.boundPastel) {
    cb.dataset.boundPastel = "1";
    cb.addEventListener("change", () => {
      itinIncludeTerPastel = Boolean(cb.checked);
      if (typeof updateSavedState === "function") {
        updateSavedState({ itin_include_ter_pastel: itinIncludeTerPastel });
      }
      if (itinSelectedFrom && itinSelectedTo) {
        runItinerarySearch(new Event("submit"));
      }
    });
  }
}

async function runItinerarySearch(ev) {
  if (ev) ev.preventDefault();
  _hideItinSuggestions(null);
  _ensureItineraryPastelCheckbox();
  const out = document.getElementById("itin-results");
  if (!out) return;
  const fromId = itinSelectedFrom?.id || "";
  const toId = itinSelectedTo?.id || "";
  if (!fromId || !toId) {
    out.innerHTML = `<div class="itin-empty-hint">Sélectionnez un arrêt de départ et un arrêt d'arrivée dans la liste.</div>`;
    return;
  }
  const cb = document.getElementById("itin-include-ter-checkbox");
  if (cb) itinIncludeTerPastel = Boolean(cb.checked);

  const dateStr = document.getElementById("itin-date-input")?.value || "";
  const timeStr = document.getElementById("itin-time-input")?.value || "";
  let departTs = Math.floor(Date.now() / 1000) - 30;
  if (/^\d{2}:\d{2}$/.test(timeStr)) {
    const [h, m] = timeStr.split(":").map(Number);
    const d = new Date();
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [yy, mm, dd] = dateStr.split("-").map(Number);
      d.setFullYear(yy, mm - 1, dd);
    }
    d.setHours(h, m, 0, 0);
    departTs = Math.floor(d.getTime() / 1000);
  }
  document.getElementById("itin-strategy-bar")?.classList.add("hidden");
  out.innerHTML = typeof renderSkeleton === "function" ? renderSkeleton(3) : `<div class="itin-empty-hint">Calcul des itinéraires...</div>`;
  try {
    const endpoint = itinNetworkMode === "lio" ? "/api/route_lio" : (itinNetworkMode === "pastel_plus" ? "/api/route_pastel" : "/api/route");
    const qParams = new URLSearchParams({ depart_ts: String(departTs) });
    if (itinSelectedFrom && itinSelectedFrom.kind === "street" && Number.isFinite(itinSelectedFrom.lat) && Number.isFinite(itinSelectedFrom.lon)) {
      qParams.set("from_stop_id", fromId);
      qParams.set("from_lat", String(itinSelectedFrom.lat));
      qParams.set("from_lon", String(itinSelectedFrom.lon));
      qParams.set("from_label", itinSelectedFrom.name || "Rue de départ");
    } else {
      qParams.set("from_stop_id", fromId);
    }
    if (itinSelectedTo && itinSelectedTo.kind === "street" && Number.isFinite(itinSelectedTo.lat) && Number.isFinite(itinSelectedTo.lon)) {
      qParams.set("to_stop_id", toId);
      qParams.set("to_lat", String(itinSelectedTo.lat));
      qParams.set("to_lon", String(itinSelectedTo.lon));
      qParams.set("to_label", itinSelectedTo.name || "Rue d'arrivée");
    } else {
      qParams.set("to_stop_id", toId);
    }
    const url = `${endpoint}?${qParams.toString()}`;
    const res = await fetch(url);
    if (typeof syncServerUpdatedAt === "function") syncServerUpdatedAt(res);
    const data = await res.json();
    const rawRoutes = Array.isArray(data?.routes) ? data.routes : [];
    itinLastRawOptions = rawRoutes.map(r => ({
      transfers: Number(r.transfers_count ?? Math.max(0, (r.legs?.length || 1) - 1)),
      depart_time: Number(r.departure_ts || 0),
      arrive_time: Number(r.arrival_ts || 0),
      duration_sec: Number(r.duration_sec || 0),
      includes_ter: Boolean(r.includes_ter),
      is_pastel_plus: Boolean(r.is_pastel_plus),
      legs: (r.legs || []).map(l => ({
        trip_id: l.trip_id,
        route_name: l.route_name,
        route_color: l.route_color,
        route_text_color: l.route_text_color,
        source: l.source || "",
        mode: l.mode || "",
        headsign: l.last_stop_name || "",
        from_stop_id: l.from_stop_id || "",
        from_stop_name: l.from_stop_name || "",
        to_stop_id: l.to_stop_id || "",
        to_stop_name: l.to_stop_name || "",
        depart_time: Number(l.dep_ts || l.dep_arrival_time || 0),
        arrive_time: Number(l.arr_ts || l.arr_arrival_time || 0)
      }))
    }));
    _renderItineraryOptionsList(itinLastRawOptions);
  } catch (_) {
    itinLastRawOptions = null;
    out.innerHTML = `<div class="itin-empty-hint">Erreur lors de la recherche d'itinéraire.</div>`;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  placeItineraryHeaderIcon();
  const modal = document.getElementById("itinerary-modal");
  if (modal) {
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) closeItineraryModal();
      else if (!ev.target.closest(".itin-field-from, .itin-field-to")) _hideItinSuggestions(null);
    });
  }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    const modal = document.getElementById("itinerary-modal");
    if (modal && modal.style.display === "block") closeItineraryModal();
  }
});

// ==========================================
// --- ALERTES TERRAIN COMMUNAUTAIRES (3A) ---
// ==========================================
let crowdTab = 'alert', crowdKind = 'outage', crowdStop = null, crowdMode = 'all';
let crowdLine = '', crowdVehicle = '', crowdRadiusKm = null, crowdUserCoords = null;
let crowdActiveAlerts = [], crowdStopRoutesList = [], crowdSearchTimer = null;
let crowdSelectedLines = new Set();
let crowdCategory = 'outage';

const _CROWD_CATEGORY_LABELS = {
    outage: 'Panne',
    skipped_stop: 'Arrêt non desservi',
    pmr_access: 'Accès handicapés compromis'
};

function _crowdCategoryLabel(cat) {
    const k = String(cat || 'outage').trim().toLowerCase();
    return _CROWD_CATEGORY_LABELS[k] || _CROWD_CATEGORY_LABELS.outage;
}

window.setCrowdCategory = function(cat) {
    crowdCategory = ['outage', 'skipped_stop', 'pmr_access'].includes(cat) ? cat : 'outage';
    document.querySelectorAll('#crowd-category-pills .crowd-category-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.category === crowdCategory);
    });
    if (crowdCategory === 'pmr_access') {
        crowdSelectedLines = new Set();
        crowdLine = '';
        window._crowdLastSelectedLines = [];
        document.querySelectorAll('#crowd-line-pills .badge[data-crowd-line]').forEach(b => {
            const on = crowdSelectedLines.has(b.dataset.crowdLine);
            b.classList.toggle('is-selected', on);
            b.classList.toggle('is-dimmed', crowdSelectedLines.size > 0 && !on);
        });
    }
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
    if (typeof _crowdRefreshFormFields === 'function') _crowdRefreshFormFields();
    if (typeof _crowdUpdateProgressiveVisibility === 'function') _crowdUpdateProgressiveVisibility();
    if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt();
};

function _crowdDetectMode(r) {
    const c = String((r && r.route_short_name) || '').trim().toUpperCase();
    if (!c || c === 'VILLE' || c === 'GLOBAL') return 'global';
    if (c === 'TELEO' || c.includes('TELEO')) return 'cable_car';
    if (/^T\d+$/.test(c)) return 'tram';
    if (['A', 'B', 'C'].includes(c)) return 'metro';
    if (r && r.route_type !== undefined && r.route_type !== null) {
        const rt = Number(r.route_type);
        if (rt === 1) return 'metro';
        if (rt === 0) return 'tram';
        if (rt === 6 || rt === 7) return 'cable_car';
        if (rt === 3) return 'bus';
    }
    return 'bus';
}

function _crowdSyncHomeButton() {
    const oldGotifyBtn = document.getElementById('btn-home-gotify');
    if (oldGotifyBtn) oldGotifyBtn.style.display = 'none';
    const alertBtn = document.getElementById('btn-home-crowd-alert');
    const isHome = !currentFilteredStopId && document.body.dataset.page === 'index';
    if (alertBtn) alertBtn.style.display = isHome ? 'inline-flex' : 'none';
    const footSug = document.getElementById('crowd-footer-suggestion-btn');
    if (footSug) footSug.style.display = (typeof isGotifyConfigured === 'function' && isGotifyConfigured()) ? 'inline-flex' : 'none';
}

const _origUpdateHomeUtility = typeof updateHomeUtilityBarVisibility === 'function' ? updateHomeUtilityBarVisibility : null;
updateHomeUtilityBarVisibility = function() {
    if (_origUpdateHomeUtility) _origUpdateHomeUtility();
    _crowdSyncHomeButton();
};

window.openCrowdAlertModal = function(tab = 'alert') {
    const modal = document.getElementById('crowd-alert-modal');
    if (!modal) return;
    if (typeof window._tousteoTrackEvent === 'function') window._tousteoTrackEvent('alert_view');
    modal.classList.remove('is-closing');
    delete modal.dataset.closing;
    modal.style.display = 'block';
    _crowdSyncHomeButton();
    if (!crowdStop && currentFilteredStopId) {
        _crowdSetStop(currentFilteredStopId, currentFilteredStopName || currentFilteredStopId);
    }
    window.switchCrowdAlertTab(tab);
    if (typeof _crowdUpdateProgressiveVisibility === 'function') _crowdUpdateProgressiveVisibility();
};

window.closeCrowdAlertModal = function() {
    if (typeof animateCloseModal === 'function') animateCloseModal(document.getElementById('crowd-alert-modal'));
    else { const m = document.getElementById('crowd-alert-modal'); if (m) m.style.display = 'none'; }
};

window.openSuggestionFromCrowdModal = function() {
    window.closeCrowdAlertModal();
    if (typeof window.openGotifyModal === 'function') setTimeout(() => window.openGotifyModal(), 120);
};

window.switchCrowdAlertTab = function(tab) {
    crowdTab = (tab === 'view') ? 'view' : 'alert';
    const bA = document.getElementById('crowd-tab-alert'), bV = document.getElementById('crowd-tab-view');
    const pA = document.getElementById('crowd-panel-alert'), pV = document.getElementById('crowd-panel-view');
    if (bA) { bA.classList.toggle('is-active', crowdTab === 'alert'); bA.setAttribute('aria-selected', String(crowdTab === 'alert')); }
    if (bV) { bV.classList.toggle('is-active', crowdTab === 'view'); bV.setAttribute('aria-selected', String(crowdTab === 'view')); }
    if (pA) pA.style.display = crowdTab === 'alert' ? '' : 'none';
    if (pV) pV.style.display = crowdTab === 'view' ? '' : 'none';
    if (crowdTab === 'view') { _crowdUpdateLocateButtonUI(); _crowdSyncRadiusButtons(); _crowdFetchAndRenderView();
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview(); }
};

window.setCrowdAlertKind = function() { crowdKind = 'outage'; _crowdRefreshFormFields(); };

function _crowdSetStop(stopId, stopName) {
    crowdStop = { stop_id: stopId, stop_name: stopName || stopId };
    window._crowdUserPickedLine = false;
    crowdMode = 'all'; crowdLine = ''; crowdVehicle = ''; crowdSelectedLines = new Set();
    const inp = document.getElementById('crowd-stop-input');
    if (inp) inp.value = crowdStop.stop_name;
    const sug = document.getElementById('crowd-stop-suggestions');
    if (sug) sug.style.display = 'none';
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
    _crowdLoadStopContext(stopId);
}

const _CROWD_MODE_ICONS = {
    all: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    metro: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="15" rx="3"/><line x1="5" y1="11" x2="19" y2="11"/><circle cx="8.5" cy="14.5" r="1"/><circle cx="15.5" cy="14.5" r="1"/><path d="M8 18l-2 3M16 18l2 3"/></svg>',
    tram: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="2" x2="16" y2="2"/><line x1="12" y1="2" x2="12" y2="5"/><rect x="5" y="5" width="14" height="13" rx="3"/><line x1="5" y1="11" x2="19" y2="11"/><circle cx="9" cy="15" r="1"/><circle cx="15" cy="15" r="1"/><path d="M8 18l-1.5 3M16 18l1.5 3"/></svg>',
    cable_car: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="7" x2="22" y2="3"/><line x1="12" y1="5" x2="12" y2="9.5"/><rect x="4" y="9.5" width="16" height="10.5" rx="2.5"/></svg>',
    bus: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="14" rx="2.5"/><line x1="4" y1="11" x2="20" y2="11"/><circle cx="8" cy="14.5" r="1"/><circle cx="16" cy="14.5" r="1"/><line x1="7" y1="18" x2="7" y2="20"/><line x1="17" y1="18" x2="17" y2="20"/></svg>'
};

async function _crowdLoadStopContext(stopId) {
    crowdStopRoutesList = (typeof fetchStopRoutes === 'function') ? await fetchStopRoutes(stopId) : [];
    const order = ['metro', 'tram', 'cable_car', 'bus'];
    const present = order.filter(m => crowdStopRoutesList.some(r => _crowdDetectMode(r) === m));
    const modeRow = document.getElementById('crowd-mode-row'), modePills = document.getElementById('crowd-mode-pills');
    if (modeRow && modePills) {
        if (present.length >= 2) {
            modeRow.style.display = '';
            const labels = { all: 'Tous', metro: 'Métro', tram: 'Tram', cable_car: 'Téléphérique', bus: 'Bus' };
            const opts = ['all', ...present];
            modePills.style.gridTemplateColumns = `repeat(${opts.length}, minmax(0, 1fr))`;
            modePills.innerHTML = opts.map(val => `<button type="button" class="crowd-mode-btn${crowdMode === val ? ' is-active' : ''}" data-mode="${val}" onclick="_crowdPickMode('${val}')">${_CROWD_MODE_ICONS[val] || ''}<span>${labels[val]}</span></button>`).join('');
        } else { modeRow.style.display = 'none'; }
    }
    _crowdRefreshFormFields();
}

window._crowdPickMode = function(m) {
    crowdMode = m || 'all';
    window._crowdUserPickedLine = false;
    crowdLine = ''; crowdVehicle = ''; crowdSelectedLines = new Set();
    document.querySelectorAll('#crowd-mode-pills .crowd-mode-btn').forEach(b => {
        b.classList.toggle('is-active', b.dataset.mode === crowdMode);
    });
    _crowdRefreshFormFields();
};

function _crowdNormText(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function _crowdFindMatchingTousteoInfos(linesList) {
    if (!Array.isArray(allAlerts) || allAlerts.length === 0) return [];
    const targetLines = new Set(
        (linesList || []).map(l => String(l || '').trim().toUpperCase()).filter(Boolean)
    );
    const rawStopName = (crowdStop && crowdStop.stop_name)
        ? crowdStop.stop_name
        : (document.getElementById('crowd-stop-input')?.value || '');
    const normStop = _crowdNormText(rawStopName);
    const stopTokens = normStop.split(' ').filter(w => w.length >= 4 && !['gare', 'station', 'arret', 'place', 'jean', 'saint', 'sainte'].includes(w));

    const matches = [];
    const seen = new Set();
    allAlerts.forEach((alert, idx) => {
        const rName = String(alert.route_name || 'Global').trim() || 'Global';
        const rUpper = rName.toUpperCase();
        const isLineMatch = targetLines.size > 0 && rUpper !== 'GLOBAL' && targetLines.has(rUpper);
        const hay = _crowdNormText(`${alert.header || ''} ${alert.description || ''}`);
        const isGlobalWithStation = (rUpper === 'GLOBAL') && Boolean(normStop) && (
            hay.includes(normStop) ||
            (stopTokens.length > 0 && stopTokens.every(tok => hay.includes(tok)))
        );
        if (isLineMatch || isGlobalWithStation) {
            const key = `${rUpper}|${alert.header || ''}|${alert._idx ?? idx}`;
            if (seen.has(key)) return;
            seen.add(key);
            matches.push({
                alert,
                idx: alert._idx !== undefined ? alert._idx : idx,
                priority: isLineMatch ? 0 : 1
            });
        }
    });
    matches.sort((a, b) => a.priority - b.priority || a.idx - b.idx);
    return matches.slice(0, 6);
}

function _crowdFindMatchingUserAlerts(linesList) {
    const list = typeof window._getCrowdActiveAlerts === 'function' ? window._getCrowdActiveAlerts() : (crowdActiveAlerts || []);
    if (!Array.isArray(list) || !list.length) return [];
    const curCat = (typeof crowdCategory !== 'undefined' && crowdCategory) ? String(crowdCategory).toLowerCase() : 'outage';
    const selectedSet = new Set(
        (typeof crowdSelectedLines !== 'undefined' && crowdSelectedLines && crowdSelectedLines.size > 0
            ? Array.from(crowdSelectedLines)
            : (linesList || [])
        ).map(l => String(l || '').trim().toUpperCase()).filter(Boolean)
    );
    const curStopId = crowdStop && crowdStop.stop_id ? String(crowdStop.stop_id) : '';
    const rawStopName = (crowdStop && crowdStop.stop_name)
        ? crowdStop.stop_name
        : (document.getElementById('crowd-stop-input')?.value || '');
    const normStop = typeof _crowdNormText === 'function' ? _crowdNormText(rawStopName) : '';

    const matches = [];
    const seen = new Set();
    list.forEach(a => {
        if (!a || !a.id || seen.has(a.id)) return;
        const aCat = String(a.category || 'outage').trim().toLowerCase();
        if (aCat !== curCat) return;

        const stopIdHit = Boolean(curStopId) && (
            String(a.stop_id || '') === curStopId ||
            (Array.isArray(a.group_ids) && a.group_ids.includes(curStopId))
        );
        const aStopNorm = typeof _crowdNormText === 'function' ? _crowdNormText(a.stop_name || '') : '';
        const stopNameHit = Boolean(normStop) && Boolean(aStopNorm) && (aStopNorm.includes(normStop) || normStop.includes(aStopNorm));
        if (!stopIdHit && !stopNameHit) return;

        if (curCat !== 'pmr_access' && selectedSet.size > 0) {
            const aLines = typeof _crowdAlertLinesList === 'function' ? _crowdAlertLinesList(a).map(x => x.toUpperCase()) : [];
            if (!aLines.some(l => selectedSet.has(l))) return;
        }

        seen.add(a.id);
        matches.push(a);
    });
    return matches.slice(0, 5);
}

function _crowdRenderUserAlertDedupCard(a) {
    return _crowdCardHtml(a);
}

function _crowdRenderTousteoDedupBox(linesList) {
    const userMatches = _crowdFindMatchingUserAlerts(linesList);
    const tousteoMatches = _crowdFindMatchingTousteoInfos(linesList);
    if (!userMatches.length && !tousteoMatches.length) return '';

    const userHtml = userMatches.length
        ? `<div class="crowd-dedup-subblock"><div class="crowd-dedup-sublabel"></div><div class="departures-cards-list crowd-dedup-user-list">${userMatches.map(_crowdRenderUserAlertDedupCard).join('')}</div></div>`
        : '';

    const tousteoHtml = tousteoMatches.length
        ? `<div class="crowd-dedup-subblock"><div class="crowd-dedup-sublabel">Infos Tisséo</div><div class="crowd-dedup-list">${tousteoMatches.map(({ alert, idx }) => {
            const bg = String(alert.route_color || 'e36c0a').replace(/^#/, '');
            const fg = String(alert.route_text_color || 'ffffff').replace(/^#/, '');
            const rName = alert.route_name || 'Global';
            return `<details class="crowd-dedup-item" data-alert-idx="${idx}"><summary><div><span class="badge" style="background-color:#${bg};color:#${fg};">${rName}</span><span>${alert.header || ''}</span></div></summary><div class="details-content" style="font-size:0.88em;">${alert.description || ''}</div></details>`;
        }).join('')}</div></div>`
        : '';

    return `<div id="crowd-tousteo-dedup-box" class="crowd-dedup-box"><div class="crowd-dedup-title"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg><span> Pas déjà annoncé ? <small style="opacity:0.75;font-weight:600;">(${typeof _crowdCategoryLabel === 'function' ? _crowdCategoryLabel(crowdCategory) : ''})</small></span></div>${userHtml}${tousteoHtml}</div>`;
}

function _crowdSyncTousteoDedupPreview() {
    const statusEl = document.getElementById('crowd-alert-status');
    if (!statusEl) return;
    const existing = document.getElementById('crowd-tousteo-dedup-box');
    const activeLines = crowdSelectedLines.size > 0
        ? Array.from(crowdSelectedLines)
        : crowdStopRoutesList
            .filter(r => crowdMode === 'all' || _crowdDetectMode(r) === crowdMode)
            .map(r => r.route_short_name)
            .filter(Boolean);
    const html = _crowdRenderTousteoDedupBox(activeLines);
    if (!html) {
        if (existing) existing.remove();
        return;
    }
    if (existing) {
        existing.outerHTML = html;
    } else {
        statusEl.insertAdjacentHTML('afterend', html);
    }
    if (typeof _crowdUpdateProgressiveVisibility === 'function') _crowdUpdateProgressiveVisibility();
}

function _crowdComputeRowWidths(count) {
    if (count <= 0) return [];
    if (count <= 7) return Array(count).fill(`${(100 / count).toFixed(4)}%`);
    const rows = Math.ceil(count / 7);
    const base = Math.floor(count / rows);
    const rem = count % rows;
    const widths = [];
    for (let r = 0; r < rows; r++) {
        const colsInRow = base + (r < rem ? 1 : 0);
        const w = `${(100 / colsInRow).toFixed(4)}%`;
        for (let c = 0; c < colsInRow; c++) widths.push(w);
    }
    return widths;
}

function _crowdUpdateProgressiveVisibility() {
    const hasStop = Boolean(crowdStop && crowdStop.stop_id);
    const modeRow = document.getElementById('crowd-mode-row');
    const lineRow = document.getElementById('crowd-line-row');
    const linePills = document.getElementById('crowd-line-pills');
    const lineLabel = document.getElementById('crowd-line-label');
    const lineGroup = lineRow || (linePills ? linePills.closest('.itin-field-group') : null);
    const catGroup = document.getElementById('crowd-category-group');
    const dedupBox = document.getElementById('crowd-tousteo-dedup-box');

    if (!hasStop) {
        if (modeRow) modeRow.style.display = 'none';
        if (lineGroup) lineGroup.style.display = 'none';
        if (catGroup) catGroup.style.display = 'none';
        if (dedupBox) dedupBox.style.display = 'none';
        return;
    }

    const isPmr = (typeof crowdCategory !== 'undefined' && crowdCategory === 'pmr_access');
    if (lineGroup) lineGroup.style.display = '';
    if (lineLabel) lineLabel.style.display = isPmr ? 'none' : '';
    if (linePills) linePills.style.display = isPmr ? 'none' : '';
    if (catGroup) catGroup.style.display = '';

    const hasLineChoice = crowdSelectedLines.size > 0 || isPmr;
    if (dedupBox) dedupBox.style.display = hasLineChoice ? '' : 'none';
}

function _crowdRefreshFormFields() {
    const pills = document.getElementById('crowd-line-pills'), lbl = document.getElementById('crowd-line-label');
    const filtered = crowdStopRoutesList.filter(r => crowdMode === 'all' || _crowdDetectMode(r) === crowdMode);
    if (lbl) lbl.textContent = (typeof crowdCategory !== 'undefined' && crowdCategory === 'pmr_access') ? 'Ligne(s) concernée(s) (optionnel)' : ((typeof crowdCategory !== 'undefined' && crowdCategory === 'skipped_stop') ? 'Ligne concernée' : 'Ligne en panne');
    const modeCodes = filtered.map(r => String(r.route_short_name || '').trim()).filter(Boolean);
    const validSelected = Array.from(crowdSelectedLines).filter(l => modeCodes.includes(l));
    if (window._crowdUserPickedLine && validSelected.length > 0) {
        crowdSelectedLines = new Set(validSelected);
    } else if (crowdMode !== 'all' && modeCodes.length > 0) {
        crowdSelectedLines = new Set(modeCodes);
    } else if (filtered.length === 1 && modeCodes.length === 1) {
        crowdSelectedLines = new Set([modeCodes[0]]);
    } else {
        crowdSelectedLines = new Set(validSelected);
    }
    crowdLine = crowdSelectedLines.size === 1 ? Array.from(crowdSelectedLines)[0] : '';
    window._crowdLastSelectedLines = Array.from(crowdSelectedLines);
    if (pills) {
        if (!filtered.length) {
            pills.innerHTML = '<span class="crowd-nolog-note">Aucune ligne détectée</span>';
        } else {
            const widths = _crowdComputeRowWidths(filtered.length);
            pills.innerHTML = filtered.map((r, idx) => {
                const code = String(r.route_short_name || '');
                const bg = r.route_color ? `#${r.route_color}` : '#e36c0a';
                const fg = r.route_text_color ? `#${r.route_text_color}` : '#ffffff';
                const hasPick = crowdSelectedLines.size > 0;
                const stateCls = !hasPick ? '' : (crowdSelectedLines.has(code) ? ' is-selected' : ' is-dimmed');
                const slotPct = widths[idx] || '14.2857%';
                return `<button type="button" class="badge filter-badge" style="--crowd-slot-w:${slotPct};background-color:${bg};color:${fg};" data-crowd-line="${code.replace(/"/g, '&quot;')}" onclick="_crowdToggleLinePill(this.dataset.crowdLine)"><span class="crowd-pill-label">${code}</span></button>`;
            }).join('');
            document.querySelectorAll('#crowd-line-pills .badge[data-crowd-line]').forEach(b => {
                const code = b.dataset.crowdLine;
                const active = crowdSelectedLines.has(code);
                const hasPick = crowdSelectedLines.size > 0;
                b.classList.toggle('is-selected', hasPick && active);
                b.classList.toggle('is-dimmed', hasPick && !active);
            });
        }
    }
    window.onCrowdLineChange();
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
    if (typeof _crowdUpdateProgressiveVisibility === 'function') _crowdUpdateProgressiveVisibility();
}

window._crowdToggleLinePill = function(code) {
    window._crowdUserPickedLine = true;
    if (!code) return;
    const isPmr = (typeof crowdCategory !== 'undefined' && crowdCategory === 'pmr_access');
    if (isPmr) {
        if (crowdSelectedLines.has(code)) crowdSelectedLines.delete(code);
        else crowdSelectedLines.add(code);
    } else {
        crowdSelectedLines = new Set([code]);
    }
    crowdLine = crowdSelectedLines.size === 1 ? Array.from(crowdSelectedLines)[0] : '';
    window._crowdLastSelectedLines = Array.from(crowdSelectedLines);
    const hasSel = crowdSelectedLines.size > 0;
    document.querySelectorAll('#crowd-line-pills .badge[data-crowd-line]').forEach(b => {
        const on = crowdSelectedLines.has(b.dataset.crowdLine);
        b.classList.toggle('is-selected', hasSel && on);
        b.classList.toggle('is-dimmed', hasSel && !on);
    });
    window.onCrowdLineChange();
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
};

window.onCrowdLineChange = async function() {
    crowdLine = crowdSelectedLines.size === 1 ? Array.from(crowdSelectedLines)[0] : '';
    const busRow = document.getElementById('crowd-bus-row'), busSel = document.getElementById('crowd-bus-select');
    const rObj = crowdStopRoutesList.find(r => String(r.route_short_name || '').toLowerCase() === String(crowdLine || '').toLowerCase());
    const effMode = rObj ? _crowdDetectMode(rObj) : crowdMode;
    if (crowdKind === 'outage' && crowdCategory !== 'skipped_stop' && effMode === 'bus' && crowdStop && crowdLine && busRow && busSel) {
        let matched = [];
        try {
            const res = await fetch(`/api/stop_schedules/${encodeURIComponent(crowdStop.stop_id)}`);
            if (res.ok) {
                const items = await res.json();
                const targetLine = String(crowdLine || '').trim().toLowerCase();
                matched = (Array.isArray(items) ? items : []).filter(s => String(s.route_name || '').trim().toLowerCase() === targetLine);
            }
        } catch (_) {}

        if (matched.length === 0) {
            busSel.innerHTML = '<option value="stop_only" selected>Aucun bus détecté</option>';
            busRow.style.display = 'none';
            crowdVehicle = '';
            if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt();
            return;
        }

        busRow.style.display = '';
        busSel.innerHTML = '';

        const optOther = document.createElement('option');
        optOther.value = 'other';
        optOther.textContent = 'Passage non listé / autre bus à cet arrêt';
        busSel.appendChild(optOther);

        matched.slice(0, 10).forEach(s => {
            const ref = s.trip_id || `${s.route_name}@${s.arrival_time}`;
            const opt = document.createElement('option');
            opt.value = ref;
            const ts = (s.arrival_time || 0) + (s.delay || 0);
            const timeTxt = ts && typeof formatTime === 'function' ? formatTime(ts) : '';
            opt.textContent = `${s.route_name} → ${s.last_stop_name}${timeTxt ? ` (${timeTxt})` : ''}`;
            busSel.appendChild(opt);
        });
        if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt();
    } else if (busRow) {
        busRow.style.display = 'none';
        crowdVehicle = '';
        if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt();
    }
};

window.onCrowdStopSearchInput = function() {
    clearTimeout(crowdSearchTimer);
    const inp = document.getElementById('crowd-stop-input'), box = document.getElementById('crowd-stop-suggestions');
    const q = (inp ? inp.value : '').trim();
    crowdStop = null;
    if (!q || !box) { if (box) box.style.display = 'none'; if (typeof _crowdUpdateProgressiveVisibility === 'function') _crowdUpdateProgressiveVisibility(); return; }
    crowdSearchTimer = setTimeout(async () => {
        if (window.__crowdSearchAbortCtrl) {
            try { window.__crowdSearchAbortCtrl.abort(); } catch (_) {}
        }
        window.__crowdSearchAbortCtrl = new AbortController();
        try {
            const items = await fetchUnifiedSearch(q, window.__crowdSearchAbortCtrl.signal);
            const stops = (Array.isArray(items) ? items : []).filter(s => !isStreetSearchItem(s));
            if (!stops.length) { box.style.display = 'none'; return; }
            box.innerHTML = stops.slice(0, 8).map((s, i) => {
                let distSub = '';
                const slat = s.lat != null ? s.lat : s.stop_lat;
                const slon = s.lon != null ? s.lon : s.stop_lon;
                if (crowdUserCoords && slat != null && slon != null && !Number.isNaN(parseFloat(slat)) && !Number.isNaN(parseFloat(slon))) {
                    const dk = haversineKm(crowdUserCoords.lat, crowdUserCoords.lon, parseFloat(slat), parseFloat(slon));
                    distSub = formatNearbyDistance(dk);
                }
                const metaParts = [s.commune, distSub].filter(Boolean);
                const communeHtml = metaParts.length ? `<span class="stop-result-commune">${metaParts.join(' • ')}</span>` : '';
                const badgesHtml = typeof renderStopBadges === 'function' ? renderStopBadges(s.routes || []) : '';
                return `<li class="stop-result-item" style="--stagger-idx:${Math.min(i, 8)};" data-sid="${String(s.stop_id).replace(/"/g, '&quot;')}" data-sname="${String(s.stop_name).replace(/"/g, '&quot;')}"><div class="stop-result-main"><span class="stop-result-name">${s.stop_name}</span>${communeHtml}</div>${badgesHtml}</li>`;
            }).join('');
            box.querySelectorAll('li').forEach(li => li.addEventListener('click', () => _crowdSetStop(li.dataset.sid, li.dataset.sname)));
            box.style.display = 'block';
        } catch (_) { box.style.display = 'none'; }
    }, 180);
};

// ==========================================
// --- ALERTES TERRAIN COMMUNAUTAIRES (3B) ---
// ==========================================
let _crowdHoldTimer = null, _crowdHoldStart = 0, _crowdHoldDone = false;
const _CROWD_HOLD_MS = 800;

function _crowdSetStatus(txt, cls = '') {
    const el = document.getElementById('crowd-alert-status');
    if (!el) return;
    el.textContent = txt || '';
    el.className = 'gotify-status-msg' + (cls ? ' ' + cls : '');
}

function _crowdGetMissingRequirementLabel() {
    const inpVal = (document.getElementById('crowd-stop-input')?.value || '').trim();
    const stopId = (typeof crowdStop !== 'undefined' && crowdStop && crowdStop.stop_id)
        || (typeof currentFilteredStopId !== 'undefined' && currentFilteredStopId)
        || inpVal;
    if (!stopId) {
        return "Préciser l'arrêt";
    }

    const cat = (typeof crowdCategory !== 'undefined') ? crowdCategory : 'outage';
    const isPmr = (cat === 'pmr_access');
    const hasLine = (typeof crowdSelectedLines !== 'undefined' && crowdSelectedLines && crowdSelectedLines.size > 0)
        || (Array.isArray(window._crowdLastSelectedLines) && window._crowdLastSelectedLines.length > 0);
    if (!isPmr && !hasLine) {
        return "Préciser la ligne";
    }

    const busRow = document.getElementById('crowd-bus-row');
    const busSelect = document.getElementById('crowd-bus-select');
    const busVisible = busRow && getComputedStyle(busRow).display !== 'none';
    if (busVisible && busSelect && !(busSelect.value || '').trim()) {
        return "Préciser le bus concerné";
    }

    return null;
}

function _crowdSyncHoldVisibilityAndPrompt() {
    const holdWrap = document.querySelector('.crowd-hold-wrap');
    const holdBtn = document.getElementById('crowd-hold-send-btn');
    if (!holdBtn) return;

    const missingLabel = _crowdGetMissingRequirementLabel();
    let promptEl = document.getElementById('crowd-missing-prompt');
    if (!promptEl) {
        promptEl = document.createElement('div');
        promptEl.id = 'crowd-missing-prompt';
        promptEl.className = 'crowd-missing-prompt';
        promptEl.setAttribute('aria-live', 'polite');
        if (holdWrap && holdWrap.parentNode) {
            holdWrap.parentNode.insertBefore(promptEl, holdWrap);
        } else if (holdBtn.parentNode) {
            holdBtn.parentNode.insertBefore(promptEl, holdBtn);
        }
    }

    if (missingLabel) {
        if (typeof _crowdCancelHold === 'function') {
            try { _crowdCancelHold(); } catch (_) {}
        }
        holdBtn.style.setProperty('display', 'none', 'important');
        if (holdWrap) holdWrap.style.setProperty('display', 'none', 'important');
        promptEl.textContent = missingLabel;
        promptEl.style.display = '';
    } else {
        promptEl.style.display = 'none';
        promptEl.textContent = '';
        if (holdWrap) holdWrap.style.removeProperty('display');
        holdBtn.style.removeProperty('display');
    }
}

function _crowdResetHoldUI() {
    if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt();
    clearInterval(_crowdHoldTimer); _crowdHoldTimer = null; _crowdHoldDone = false;
    const fill = document.getElementById('crowd-hold-fill'), lbl = document.getElementById('crowd-hold-label');
    if (fill) fill.style.width = '0%';
    if (lbl) lbl.textContent = 'Maintenez pour envoyer';
}

async function _crowdSubmitAlert() {
    if (_crowdHoldDone) return;
    _crowdHoldDone = true;
    const fill = document.getElementById('crowd-hold-fill'), lbl = document.getElementById('crowd-hold-label');
    if (fill) fill.style.width = '100%';
    if (lbl) lbl.textContent = 'Envoi...';
    const typedName = (document.getElementById('crowd-stop-input')?.value || '').trim();
    const stopId = (crowdStop && crowdStop.stop_id) || currentFilteredStopId || typedName;
    const stopName = (crowdStop && crowdStop.stop_name) || currentFilteredStopName || typedName || stopId;
    const isPmrSubmit = (typeof crowdCategory !== 'undefined' && crowdCategory === 'pmr_access');
    const _linesArr = isPmrSubmit
        ? []
        : (crowdSelectedLines.size > 0
            ? Array.from(crowdSelectedLines)
            : (Array.isArray(window._crowdLastSelectedLines) ? window._crowdLastSelectedLines.slice() : []));
    const lineVal = _linesArr.join(', ');
    const rawBusVal = (document.getElementById('crowd-bus-select')?.value || '').trim();
    const busVal = (rawBusVal && rawBusVal !== 'stop_only' && rawBusVal !== 'other') ? rawBusVal : '';
    if (!stopId) { _crowdSetStatus('Choisissez un arrêt.', 'is-error'); _crowdResetHoldUI(); return; }
    const isPmr = (typeof crowdCategory !== 'undefined' && crowdCategory === 'pmr_access');
    if (!lineVal && !isPmr) {
        const msg = (typeof crowdCategory !== 'undefined' && crowdCategory === 'skipped_stop')
            ? 'Sélectionnez la ligne concernée.'
            : 'Sélectionnez la ligne en panne.';
        _crowdSetStatus(msg, 'is-error');
        _crowdResetHoldUI();
        return;
    }
    try {
        const res = await fetch('/api/crowd_alerts', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind: crowdKind, category: crowdCategory, stop_id: stopId, stop_name: stopName, mode: crowdMode, line: lineVal || null, vehicle_ref: busVal || null })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
            if (navigator.vibrate) { try { navigator.vibrate(25); } catch (_) {} }
            _crowdSetStatus(data.merged ? `Alerte confirmée (${data.confirmations}x) • 30 min.` : 'Alerte envoyée • valable 30 min.', 'is-ok');
        if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
            setTimeout(() => { _crowdResetHoldUI(); window.switchCrowdAlertTab('view'); }, 650);
        } else { const errTxt = (data.error === 'Ligne obligatoire pour une panne' && (typeof crowdCategory !== 'undefined' && crowdCategory === 'pmr_access'))
            ? 'Envoi impossible pour l’accès PMR.'
            : (data.error || 'Envoi impossible.');
        _crowdSetStatus(errTxt, 'is-error'); _crowdResetHoldUI(); }
    } catch (_) { _crowdSetStatus('Erreur réseau.', 'is-error'); _crowdResetHoldUI(); }
}

function _crowdStartHold(ev) {
    if (ev && ev.cancelable) ev.preventDefault();
    if (_crowdHoldTimer) return;
    _crowdHoldStart = performance.now(); _crowdHoldDone = false;
    const fill = document.getElementById('crowd-hold-fill'), lbl = document.getElementById('crowd-hold-label');
    if (lbl) lbl.textContent = 'Continuez...';
    _crowdHoldTimer = setInterval(() => {
        const pct = Math.min(100, ((performance.now() - _crowdHoldStart) / _CROWD_HOLD_MS) * 100);
        if (fill) fill.style.width = `${pct.toFixed(1)}%`;
        if (pct >= 100) { clearInterval(_crowdHoldTimer); _crowdHoldTimer = null; _crowdSubmitAlert(); }
    }, 25);
}

function _crowdCancelHold() {
    if (_crowdHoldTimer && !_crowdHoldDone) { clearInterval(_crowdHoldTimer); _crowdHoldTimer = null; _crowdResetHoldUI(); }
}

let crowdViewLineFilters = new Set();
let crowdViewMode = 'all';

function _crowdResolveLineColors(code) {
    const clean = String(code || '').trim();
    const upper = clean.toUpperCase();
    const srv = (window._crowdRouteColors && (window._crowdRouteColors[clean] || window._crowdRouteColors[upper])) || null;
    const rObj = crowdStopRoutesList.find(r => String(r.route_short_name || '').trim().toUpperCase() === upper) || null;
    const meta = (typeof getSavedState === 'function' && getSavedState().routes_meta && (getSavedState().routes_meta[clean] || getSavedState().routes_meta[upper])) || null;
    let geoHit = null;
    if (!srv && !rObj && !meta && Array.isArray(stopsGeoCatalogCache)) {
        for (const st of stopsGeoCatalogCache) {
            const found = (st.routes || []).find(r => String(r.route_short_name || '').trim().toUpperCase() === upper);
            if (found) { geoHit = found; break; }
        }
    }
    const bg = `#${(srv && srv[0]) || (rObj && rObj.route_color) || (geoHit && geoHit.route_color) || (meta && meta.color) || 'e36c0a'}`.replace(/^##/, '#');
    const fg = `#${(srv && srv[1]) || (rObj && rObj.route_text_color) || (geoHit && geoHit.route_text_color) || (meta && meta.text_color) || 'ffffff'}`.replace(/^##/, '#');
    return { bg, fg };
}

function _crowdLineBadgeHtml(code) {
    const clean = String(code || '').trim();
    if (!clean) return '';
    const { bg, fg } = _crowdResolveLineColors(clean);
    return `<span class="badge crowd-view-badge" style="background-color:${bg};color:${fg};">${clean}</span>`;
}

function _crowdUpdateLocateButtonUI(state = 'idle') {
    const btn = document.getElementById('crowd-locate-sector-btn');
    const lbl = document.getElementById('crowd-locate-sector-label');
    const bar = document.getElementById('crowd-radius-pills');
    const hasPos = Boolean(crowdUserCoords);
    if (bar) bar.style.display = hasPos ? 'grid' : 'none';
    if (!btn || !lbl) return;
    btn.disabled = (state === 'loading');
    btn.classList.toggle('is-active', hasPos && state !== 'loading');
    btn.classList.toggle('is-loading', state === 'loading');
    btn.title = hasPos ? 'Cliquer pour actualiser ma position' : 'Activer la localisation locale';
    if (state === 'loading') lbl.textContent = hasPos ? 'Actualisation…' : 'Localisation…';
    else if (state === 'error') lbl.textContent = hasPos ? 'Échec MàJ • Réessayer' : 'GPS indisponible';
    else lbl.textContent = hasPos ? 'Actualiser ma position' : 'Se localiser';
}

window.locateCrowdUserSector = function(defaultKm = 3) {
    if (!navigator.geolocation) { _crowdUpdateLocateButtonUI('error'); return; }
    const isRefresh = Boolean(crowdUserCoords);
    _crowdUpdateLocateButtonUI('loading');
    getStopsGeoCatalog().catch(() => {});
    navigator.geolocation.getCurrentPosition(pos => {
        crowdUserCoords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        if (!isRefresh && crowdRadiusKm === null && defaultKm) {
            crowdRadiusKm = defaultKm;
        }
        _crowdUpdateLocateButtonUI('ok');
        _crowdSyncRadiusButtons();
        _crowdComputeLocalDistances();
        renderCrowdAlertsView();
    document.querySelectorAll('#crowd-alerts-list, .crowd-alerts-list, .crowd-view-list, .trafic-crowd-list, #crowd-dedup-preview, .crowd-dedup-list, .crowd-alerts-container').forEach(el => { if (typeof _crowdApplyLockedOrderToContainer === 'function') _crowdApplyLockedOrderToContainer(el); });
    if (typeof _refreshTimelineAlertBadges === 'function') _refreshTimelineAlertBadges();
    }, () => {
        _crowdUpdateLocateButtonUI('error');
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: isRefresh ? 0 : 30000 });
};

function _crowdSyncRadiusButtons() {
    const hasPos = Boolean(crowdUserCoords);
    const bar = document.getElementById('crowd-radius-pills');
    if (bar) bar.style.display = hasPos ? 'grid' : 'none';
    document.querySelectorAll('#crowd-radius-pills .crowd-radius-btn').forEach(b => {
        const r = b.dataset.radius;
        b.disabled = !hasPos;
        b.classList.toggle('is-active', (crowdRadiusKm === null && r === '') || (crowdRadiusKm !== null && Number(r) === crowdRadiusKm));
    });
}

window.setCrowdRadius = function(km) {
    if (!crowdUserCoords) return;
    crowdRadiusKm = km;
    _crowdSyncRadiusButtons();
    _crowdComputeLocalDistances();
    renderCrowdAlertsView();
};

function _crowdComputeLocalDistances() {
    if (!crowdUserCoords) return;
    crowdActiveAlerts.forEach(a => {
        let lat = typeof a.stop_lat === 'number' ? a.stop_lat : null;
        let lon = typeof a.stop_lon === 'number' ? a.stop_lon : null;
        if ((lat === null || lon === null) && Array.isArray(stopsGeoCatalogCache)) {
            const st = stopsGeoCatalogCache.find(s => s.stop_id === a.stop_id || (Array.isArray(a.group_ids) && a.group_ids.includes(s.stop_id)));
            if (st) { lat = st.lat; lon = st.lon; }
        }
        a.distance_km = (lat !== null && lon !== null) ? haversineKm(crowdUserCoords.lat, crowdUserCoords.lon, lat, lon) : null;
    });
}

async function _crowdFetchAndRenderView() {
    // ZÉRO LOG : aucun paramètre lat/lon n'est jamais envoyé au serveur
    try {
        if (!stopsGeoCatalogCache) getStopsGeoCatalog().then(() => { _crowdComputeLocalDistances(); _crowdPopulateLineFilterPills(); renderCrowdAlertsView(); }).catch(() => {});
        const res = await fetch('/api/crowd_alerts');
        if (res.ok) {
            const d = await res.json();
            crowdActiveAlerts = Array.isArray(d.alerts) ? d.alerts : [];
            if (d.route_colors && typeof d.route_colors === 'object') window._crowdRouteColors = d.route_colors;
        }
    } catch (_) {}
    _crowdComputeLocalDistances();
    _crowdPopulateLineFilterPills();
    renderCrowdAlertsView();
    _crowdDecorateBadges();
    if (typeof renderAlertFilterBadges === 'function') renderAlertFilterBadges();
    if (typeof window.filterAlerts === 'function') window.filterAlerts();
}
window._getCrowdActiveAlerts = () => Array.isArray(crowdActiveAlerts) ? crowdActiveAlerts : [];

function _crowdFormatAge(a) {
    const sec = (typeof a.age_sec === 'number')
        ? Math.max(0, a.age_sec)
        : Math.max(0, Math.floor(Date.now() / 1000) - Number(a.updated_at || a.created_at || Math.floor(Date.now() / 1000)));
    if (sec < 60) return "à l'instant";
    const mins = Math.floor(sec / 60);
    if (mins < 60) return `il y a ${mins} min`;
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    return remM ? `il y a ${hrs}h${String(remM).padStart(2, '0')}` : `il y a ${hrs}h`;
}

function _crowdAlertLinesList(a) {
    return a.line ? String(a.line).split(',').map(s => s.trim()).filter(Boolean) : [];
}

function _crowdLineMode(code) {
    const upper = String(code || '').trim().toUpperCase();
    const rObj = crowdStopRoutesList.find(r => String(r.route_short_name || '').trim().toUpperCase() === upper);
    if (rObj) return _crowdDetectMode(rObj);
    if (Array.isArray(stopsGeoCatalogCache)) {
        for (const st of stopsGeoCatalogCache) {
            const found = (st.routes || []).find(r => String(r.route_short_name || '').trim().toUpperCase() === upper);
            if (found) return _crowdDetectMode(found);
        }
    }
    return _crowdDetectMode({ route_short_name: upper });
}

window.setCrowdViewMode = function(mode) {
    crowdViewMode = mode || 'all';
    _crowdPopulateLineFilterPills();
    renderCrowdAlertsView();
};

function _crowdPopulateLineFilterPills() {
    const modeBox = document.getElementById('crowd-view-mode-pills');
    const box = document.getElementById('crowd-view-line-badges');
    const grp = document.getElementById('crowd-view-lines-group');
    if (!box) return;

    const allCounts = new Map();
    const allModesPresent = new Set();
    crowdActiveAlerts.forEach(a => {
        const seen = new Set();
        _crowdAlertLinesList(a).forEach(l => {
            const key = l.toUpperCase();
            allModesPresent.add(_crowdLineMode(l));
            if (seen.has(key)) return;
            seen.add(key);
            allCounts.set(l, (allCounts.get(l) || 0) + 1);
        });
    });

    if (allCounts.size === 0) {
        if (modeBox) modeBox.innerHTML = '';
        box.innerHTML = '';
        if (grp) grp.style.display = 'none';
        return;
    }
    if (grp) grp.style.display = '';

    const order = ['metro', 'tram', 'cable_car', 'bus'];
    const presentModes = order.filter(m => allModesPresent.has(m));
    if (crowdViewMode !== 'all' && !presentModes.includes(crowdViewMode)) {
        crowdViewMode = 'all';
    }

    if (modeBox) {
        const labels = { all: 'Tous', metro: 'Métro', tram: 'Tram', cable_car: 'Téléphérique', bus: 'Bus' };
        const opts = presentModes.length >= 2 ? ['all', ...presentModes] : (presentModes.length === 1 ? ['all', presentModes[0]] : ['all']);
        modeBox.style.gridTemplateColumns = `repeat(${opts.length}, minmax(0, 1fr))`;
        modeBox.innerHTML = opts.map(val => {
            const ico = (typeof _CROWD_MODE_ICONS !== 'undefined' && _CROWD_MODE_ICONS[val]) ? _CROWD_MODE_ICONS[val] : '';
            return `<button type="button" class="crowd-mode-btn${crowdViewMode === val ? ' is-active' : ''}" data-mode="${val}" onclick="setCrowdViewMode('${val}')">${ico}<span>${labels[val]}</span></button>`;
        }).join('');
    }

    const visibleEntries = Array.from(allCounts.entries()).filter(([name]) =>
        crowdViewMode === 'all' || _crowdLineMode(name) === crowdViewMode
    );

    const visibleUpper = new Set(visibleEntries.map(([name]) => name.toUpperCase()));
    Array.from(crowdViewLineFilters).forEach(sel => {
        if (!visibleUpper.has(sel)) crowdViewLineFilters.delete(sel);
    });

    const sorted = visibleEntries.sort((a, b) => a[0].localeCompare(b[0], 'fr', { numeric: true }));
    const hasFilter = crowdViewLineFilters.size > 0;
    box.innerHTML = `<span class="stop-badges">` + sorted.map(([name, cnt], i) => {
        const { bg, fg } = _crowdResolveLineColors(name);
        const upper = name.toUpperCase();
        const stateCls = hasFilter ? (crowdViewLineFilters.has(upper) ? ' is-selected' : ' is-dimmed') : '';
        const cntHtml = cnt > 1 ? `<span class="badge-count">${cnt}</span>` : '';
        const safe = upper.replace(/'/g, "\'");
        return `<span class="badge filter-badge alert-filter-badge${stateCls}" style="--stagger-idx:${i};background-color:${bg};color:${fg};" onclick="toggleCrowdViewLine('${safe}')" title="Filtrer la ligne ${name}">${name}${cntHtml}</span>`;
    }).join('') + `</span>`;
}

window.toggleCrowdViewLine = function(upperCode) {
    if (crowdViewLineFilters.has(upperCode)) crowdViewLineFilters.delete(upperCode);
    else crowdViewLineFilters.add(upperCode);
    _crowdPopulateLineFilterPills();
    renderCrowdAlertsView();
};

const _CROWD_VOTES_STORAGE_KEY = 'tousteo_crowd_votes_v1';

function _crowdGetVotesMap() {
    try {
        const raw = localStorage.getItem(_CROWD_VOTES_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (_) {
        return {};
    }
}

function _crowdSetUserVote(alertId, voteType) {
    if (!alertId) return;
    try {
        const map = _crowdGetVotesMap();
        if (voteType === 'up' || voteType === 'down') {
            map[String(alertId)] = voteType;
        } else {
            delete map[String(alertId)];
        }
_jsonStorageMem.set(_CROWD_VOTES_STORAGE_KEY, map);
        localStorage.setItem(_CROWD_VOTES_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {}
}

function _crowdExtractAlertIdFromBtn(btn) {
    if (!btn) return null;
    const direct = btn.dataset.alertId || btn.dataset.id || btn.getAttribute('data-alert-id');
    if (direct) return String(direct);
    const oc = btn.getAttribute('onclick') || '';
    const m = oc.match(/(?:confirmCrowdAlert|resolveCrowdAlert)\(['"]([^'"]+)['"]\)/);
    return m ? m[1] : null;
}

function _crowdApplyAplatStyle(btn, active, kind) {
    if (!btn) return;
    if (active) {
        btn.classList.add('is-voted');
        btn.setAttribute('data-voted', '1');
        const bg = kind === 'up' ? '#22c55e' : '#fb7185';
        const fg = kind === 'up' ? '#0b1910' : '#1f0810';
        btn.style.setProperty('background', bg, 'important');
        btn.style.setProperty('background-color', bg, 'important');
        btn.style.setProperty('color', fg, 'important');
        btn.style.setProperty('border', '2px solid #ffffff', 'important');
        btn.style.setProperty('opacity', '1', 'important');
        btn.style.setProperty('animation', 'none', 'important');
        btn.style.setProperty('transition', 'none', 'important');
    } else {
        btn.classList.remove('is-voted');
        btn.removeAttribute('data-voted');
        btn.style.removeProperty('background');
        btn.style.removeProperty('background-color');
        btn.style.removeProperty('color');
        btn.style.removeProperty('border');
        btn.style.removeProperty('opacity');
        btn.style.removeProperty('animation');
        btn.style.removeProperty('transition');
    }
}

function _crowdComputeAlertCardOpacity(alertObj, nowSec) {
    if (!alertObj) return 1;
    const now = Number(nowSec || Math.floor(Date.now() / 1000));
    const exp = Number(alertObj.expires_at ?? alertObj.expiresAt ?? 0);
    const created = Number(alertObj.created_at ?? alertObj.createdAt ?? 0);
    const updated = Number(alertObj.updated_at ?? alertObj.updatedAt ?? created);

    if (!exp || exp <= now) return 0.5;
    const remSec = Math.max(0, exp - now);

    // Dernières 10 minutes du chrono (600s -> 0s) : 0.80 -> 0.50
    if (remSec <= 600) {
        const ratio = Math.min(1, Math.max(0, (600 - remSec) / 600));
        return Number((0.80 - ratio * 0.30).toFixed(4));
    }

    // Sinon, l'ancienneté d'origine (created_at) gouverne : 1.00 -> 0.80 sur les 20 premières minutes
    const originTs = created > 0 ? created : (updated > 0 ? updated : (exp - 1800));
    const ageSec = Math.max(0, now - originTs);
    const first20MinSec = 20 * 60;
    if (ageSec < first20MinSec) {
        const ratio = Math.min(1, Math.max(0, ageSec / first20MinSec));
        return Number((1.0 - ratio * 0.20).toFixed(4));
    }

    return 0.80;
}

function _crowdApplyProgressiveCardOpacities() {
    const list = typeof window._getCrowdActiveAlerts === 'function'
        ? window._getCrowdActiveAlerts()
        : (typeof crowdActiveAlerts !== 'undefined' && Array.isArray(crowdActiveAlerts) ? crowdActiveAlerts : []);
    if (!Array.isArray(list) || !list.length) return;

    const byId = new Map();
    list.forEach(a => {
        if (a && a.id != null) byId.set(String(a.id), a);
    });

    const nowSec = Math.floor(Date.now() / 1000);
    document.querySelectorAll('.crowd-alert-card, .trafic-crowd-card').forEach(card => {
        let aid = card.dataset.alertId || card.dataset.id || '';
        if (!aid && typeof _crowdExtractAlertIdFromBtn === 'function') {
            aid = _crowdExtractAlertIdFromBtn(card.querySelector('.crowd-round-btn')) || '';
        }
        if (!aid) return;
        const alertObj = byId.get(String(aid));
        if (!alertObj) return;

        const op = _crowdComputeAlertCardOpacity(alertObj, nowSec);
        card.style.setProperty('--crowd-card-opacity', String(op));
        card.style.setProperty('opacity', String(op), 'important');
        card.style.setProperty('transition', 'opacity 0.6s linear', 'important');
    });
}

function _crowdEnsureSidebarSectionTitle() {
    const signBtn = Array.from(document.querySelectorAll('button, a')).find(el => {
        const txt = (el.textContent || '').trim();
        return txt === '+ Signaler' || txt.endsWith('+ Signaler');
    });
    if (!signBtn) return;

    const headerRow = signBtn.parentElement;
    if (!headerRow) return;

    let labelEl = headerRow.querySelector('.crowd-sidebar-section-title');
    if (!labelEl) {
        labelEl = document.createElement('span');
        labelEl.className = 'crowd-sidebar-section-title';
        labelEl.textContent = 'Alerte communauté';
        headerRow.insertBefore(labelEl, signBtn);
    } else if (labelEl.textContent !== 'Alerte communauté') {
        labelEl.textContent = 'Alerte communauté';
    }
}

function _crowdSyncVoteButtonsUI() {
    if (typeof _crowdEnsureSidebarSectionTitle === 'function') _crowdEnsureSidebarSectionTitle();
    if (typeof _crowdApplyProgressiveCardOpacities === 'function') _crowdApplyProgressiveCardOpacities();
    const map = _crowdGetVotesMap();
    const allBtns = document.querySelectorAll('.crowd-round-btn.is-confirm, .crowd-round-btn.is-resolve');
    allBtns.forEach(btn => {
        const card = btn.closest('.crowd-alert-card, .trafic-crowd-card, .departure-card');
        const alertId = _crowdExtractAlertIdFromBtn(btn) || (card ? _crowdExtractAlertIdFromBtn(card.querySelector('.crowd-round-btn')) : null);
        const vote = alertId ? map[String(alertId)] : null;
        const isConfirm = btn.classList.contains('is-confirm');
        const isResolve = btn.classList.contains('is-resolve');

        if (isConfirm && vote === 'up') {
            _crowdApplyAplatStyle(btn, true, 'up');
            btn.title = 'Vote enregistré (cliquer pour retirer)';
        } else if (isResolve && vote === 'down') {
            _crowdApplyAplatStyle(btn, true, 'down');
            btn.title = 'Réduction enregistrée (cliquer pour retirer)';
        } else {
            _crowdApplyAplatStyle(btn, false);
            if (isConfirm) btn.title = vote === 'down' ? 'Changer en confirmation' : 'Confirmer';
            if (isResolve) btn.title = vote === 'up' ? 'Changer en réduction de durée' : 'Réduire la durée de moitié';
        }
    });
}

function _crowdRunUiPass() {
    if (window._crowdUiPassRunning) return;
    window._crowdUiPassRunning = true;
    try {
        _crowdSyncVoteButtonsUI();
        if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt();
        if (typeof _crowdDecorateBadges === 'function' && crowdActiveAlerts.length) _crowdDecorateBadges();
    } finally { window._crowdUiPassRunning = false; }
}
function _crowdInstallVoteObserver() {
    if (window._crowdVoteObserverInstalled || !document.body) return;
    window._crowdVoteObserverInstalled = true;
    let rafId = null;
    const obs = new MutationObserver(() => {
        if (window._crowdUiPassRunning || rafId) return;
        rafId = requestAnimationFrame(() => { rafId = null; _crowdRunUiPass(); });
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { _crowdRunUiPass(); _crowdInstallVoteObserver(); });
} else { _crowdRunUiPass(); _crowdInstallVoteObserver(); }

let _crowdLockedOrderIds = null;
let _crowdOrderLockTimer = null;

function _crowdLockCurrentAlertOrder(durationMs = 8000) {
    const cards = Array.from(document.querySelectorAll('.crowd-alert-card[data-alert-id], .crowd-alert-card'));
    const ids = [];
    cards.forEach(c => {
        const id = c.dataset.alertId || (typeof _crowdExtractAlertIdFromBtn === 'function' ? _crowdExtractAlertIdFromBtn(c.querySelector('.crowd-round-btn')) : null);
        if (id && !ids.includes(String(id))) ids.push(String(id));
    });
    if (ids.length) {
        _crowdLockedOrderIds = ids;
        if (_crowdOrderLockTimer) clearTimeout(_crowdOrderLockTimer);
        _crowdOrderLockTimer = setTimeout(() => {
            _crowdLockedOrderIds = null;
        }, durationMs);
    }
}

function _crowdApplyLockedOrderToContainer(container) {
    if (!_crowdLockedOrderIds || !_crowdLockedOrderIds.length || !container) return;
    const cards = Array.from(container.querySelectorAll('.crowd-alert-card'));
    if (cards.length < 2) return;
    const rankMap = new Map(_crowdLockedOrderIds.map((id, idx) => [String(id), idx]));
    cards.sort((a, b) => {
        const idA = a.dataset.alertId || (typeof _crowdExtractAlertIdFromBtn === 'function' ? _crowdExtractAlertIdFromBtn(a.querySelector('.crowd-round-btn')) : '') || '';
        const idB = b.dataset.alertId || (typeof _crowdExtractAlertIdFromBtn === 'function' ? _crowdExtractAlertIdFromBtn(b.querySelector('.crowd-round-btn')) : '') || '';
        const rA = rankMap.has(String(idA)) ? rankMap.get(String(idA)) : 9999;
        const rB = rankMap.has(String(idB)) ? rankMap.get(String(idB)) : 9999;
        return rA - rB;
    });
    cards.forEach(card => container.appendChild(card));
}

window.confirmCrowdAlert = async function(id) {
    if (typeof _crowdLockCurrentAlertOrder === 'function') _crowdLockCurrentAlertOrder(10000);
    if (!id) return;
    const prev = _crowdGetVotesMap()[String(id)] || null;
    if (prev === 'up') {
        _crowdSetUserVote(id, null);
        _crowdSyncVoteButtonsUI();
        try {
            await fetch(`/api/crowd_alerts/${encodeURIComponent(id)}/unconfirm`, { method: 'POST' });
        } catch (_) {}
    } else {
        if (prev === 'down') {
            try {
                await fetch(`/api/crowd_alerts/${encodeURIComponent(id)}/unresolve`, { method: 'POST' });
            } catch (_) {}
        }
        _crowdSetUserVote(id, 'up');
        _crowdSyncVoteButtonsUI();
        try {
            await fetch(`/api/crowd_alerts/${encodeURIComponent(id)}/confirm`, { method: 'POST' });
        } catch (_) {}
    }
    _crowdFetchAndRenderView();
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
};

window.resolveCrowdAlert = async function(id) {
    if (typeof _crowdLockCurrentAlertOrder === 'function') _crowdLockCurrentAlertOrder(10000);
    if (!id) return;
    const prev = _crowdGetVotesMap()[String(id)] || null;
    if (prev === 'down') {
        _crowdSetUserVote(id, null);
        _crowdSyncVoteButtonsUI();
        try {
            await fetch(`/api/crowd_alerts/${encodeURIComponent(id)}/unresolve`, { method: 'POST' });
        } catch (_) {}
    } else {
        if (prev === 'up') {
            try {
                await fetch(`/api/crowd_alerts/${encodeURIComponent(id)}/unconfirm`, { method: 'POST' });
            } catch (_) {}
        }
        _crowdSetUserVote(id, 'down');
        _crowdSyncVoteButtonsUI();
        try {
            await fetch(`/api/crowd_alerts/${encodeURIComponent(id)}/resolve`, { method: 'POST' });
        } catch (_) {}
    }
    _crowdFetchAndRenderView();
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
};

window.renderCrowdAlertsView = function() {
    const list = document.getElementById('crowd-alerts-list');
    if (!list) return;
    const items = crowdActiveAlerts.filter(a => {
        if (crowdRadiusKm !== null && crowdUserCoords) {
            if (typeof a.distance_km !== 'number' || a.distance_km > crowdRadiusKm) return false;
        }
        const alertLines = _crowdAlertLinesList(a);
        if (crowdViewMode !== 'all') {
            if (!alertLines.some(l => _crowdLineMode(l) === crowdViewMode)) return false;
        }
        if (crowdViewLineFilters.size > 0) {
            const upperLines = alertLines.map(x => x.toUpperCase());
            if (!upperLines.some(l => crowdViewLineFilters.has(l))) return false;
        }
        return true;
    });
    if (!items.length) {
        list.innerHTML = '<div class="itin-empty-hint">Aucune alerte terrain active sur ce périmètre.</div>';
        return;
    }
    if (crowdUserCoords) {
        items.sort((a, b) => ((a.distance_km ?? 999) - (b.distance_km ?? 999)) || (b.updated_at - a.updated_at));
    }
    const groups = new Map();
    items.forEach(a => {
        const key = (a.stop_name || a.stop_id || 'Arrêt').trim();
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(a);
    });
    list.innerHTML = Array.from(groups.entries()).map(([stopTitle, gAlerts]) => {
        const dVal = gAlerts.find(x => typeof x.distance_km === 'number')?.distance_km;
        const distBadge = (crowdUserCoords && typeof dVal === 'number')
            ? `<span class="nearby-distance crowd-stop-dist-pill">${formatNearbyDistance(dVal)}</span>`
            : '';
        return `
        <div class="crowd-stop-group">
            <div class="crowd-stop-group-head">
                <span class="crowd-stop-group-title">${stopTitle}</span>
                ${distBadge}
            </div>
            ${gAlerts.map(_crowdCardHtml).join('')}
        </div>`;
    }).join('');
};

function _crowdCardHtml(a, opts = {}) {
    const extraCls = opts.extraClass ? ` ${opts.extraClass}` : '';
    const staggerAttr = (typeof opts.staggerIdx === 'number') ? ` style="--stagger-idx:${Math.min(opts.staggerIdx, 8)};"` : '';
    const tag = typeof _crowdCategoryLabel === 'function' ? _crowdCategoryLabel(a.category) : 'Panne';
    const parsedLines = a.line ? String(a.line).split(',').map(s => s.trim()).filter(Boolean) : (typeof _crowdAlertLinesList === 'function' ? _crowdAlertLinesList(a) : []);
    const rawLines = parsedLines.slice(0, 6);
    const badgesHtml = rawLines.length ? `<span class="stop-badges crowd-view-badges">${rawLines.map(code => { const { bg, fg } = typeof _crowdResolveLineColors === 'function' ? _crowdResolveLineColors(code) : { bg: '#e36c0a', fg: '#ffffff' }; return `<span class="badge crowd-view-badge" style="background-color:${bg};color:${fg};">${code}</span>`; }).join('')}</span>` : '';
    const stopLabel = `${a.stop_name || a.stop_id}${a.vehicle_ref ? ' • Bus' : ''}`;
    const hasDist = (typeof crowdUserCoords !== 'undefined' && crowdUserCoords && typeof a.distance_km === 'number');
    const distFormatted = hasDist ? formatNearbyDistance(a.distance_km) : '';
    const distPrefix = hasDist && opts.distPrefix ? `${distFormatted} • ` : '';
    const distSuffix = hasDist && !opts.distPrefix ? ` • ${distFormatted}` : '';
    const conf = a.confirmations || 1;
    const ageTxt = typeof _crowdFormatAge === 'function' ? _crowdFormatAge(a) : '';
    const sz = opts.extraClass === 'trafic-crowd-card' ? 15 : 16;
    const thumbSvg = `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>`;
    const crossSvg = `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    return `<div class="departure-card crowd-alert-card${extraCls}"${staggerAttr}><div class="dep-card-main"><div class="crowd-alert-line-type"><span class="crowd-type-lead">${_crowdTypeLeadingIconSvg(a.category)}<span class="crowd-type-title">${tag}</span></span>${badgesHtml}</div><div class="crowd-alert-line-stop">${stopLabel}</div><div class="dep-card-sub">${distPrefix}${conf} confirmation${conf > 1 ? 's' : ''}${distSuffix}${ageTxt ? ` • ${ageTxt}` : ''}</div></div><div class="crowd-card-actions"><button type="button" class="crowd-round-btn is-confirm" onclick="confirmCrowdAlert('${a.id}')" title="Confirmer" aria-label="Confirmer">${thumbSvg}</button><button type="button" class="crowd-round-btn is-resolve" onclick="resolveCrowdAlert('${a.id}')" title="Réduire la durée de moitié" aria-label="Réduire la durée de moitié">${crossSvg}</button></div></div>`;
}

function _crowdTypeLeadingIconSvg(cat) {
    const k = String(cat || 'outage').trim().toLowerCase();
    if (k === 'skipped_stop') {
        return '<svg class="crowd-type-ico is-skipped" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="6.5" y1="17.5" x2="17.5" y2="6.5"/></svg>';
    }
    if (k === 'pmr_access') {
        return '<svg class="crowd-type-ico is-pmr" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="5" r="2"/><path d="M11 7l1.5 6h4.5l2 5"/><path d="M12.5 13H9.5"/><path d="M7.5 11.5a5.5 5.5 0 1 0 7.2 5.2"/></svg>';
    }
    return '<svg class="crowd-type-ico is-outage" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
}

function _crowdCategoryWarnIconSvg(cat) {
    const k = String(cat || 'outage').trim().toLowerCase();
    if (k === 'skipped_stop') {
        return '<svg class="crowd-mini-sq is-skipped" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="0" y="0" width="12" height="12" rx="2" fill="#fb7185"/><line x1="3" y1="9" x2="9" y2="3" stroke="#14102b" stroke-width="1.9" stroke-linecap="round"/></svg>';
    }
    if (k === 'pmr_access') {
        return '<svg class="crowd-mini-sq is-pmr" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="0" y="0" width="12" height="12" rx="2" fill="#38bdf8"/><circle cx="6.2" cy="2.8" r="1.15" fill="#14102b"/><path d="M6.2 4.3v2.5h2.4M4.6 6.1a2.4 2.4 0 1 0 3.3 2.2" fill="none" stroke="#14102b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    return '<svg class="crowd-mini-sq is-outage" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="0" y="0" width="12" height="12" rx="2" fill="#f7c815"/><line x1="6" y1="2.6" x2="6" y2="6.8" stroke="#14102b" stroke-width="2" stroke-linecap="round"/><circle cx="6" cy="9.2" r="1.15" fill="#14102b"/></svg>';
}

function _crowdDecorateBadges() {
    const lineCatsMap = new Map();
    const orderCats = ['outage', 'skipped_stop', 'pmr_access'];

    crowdActiveAlerts.forEach(a => {
        const rawC = String(a.category || 'outage').trim().toLowerCase();
        const cat = orderCats.includes(rawC) ? rawC : 'outage';
        const lines = _crowdAlertLinesList(a);

        lines.forEach(l => {
            const k = String(l || '').trim().toUpperCase();
            if (!k) return;
            if (!lineCatsMap.has(k)) lineCatsMap.set(k, new Set());
            lineCatsMap.get(k).add(cat);
        });
    });

    document.querySelectorAll('.crowd-badge-ico').forEach(n => n.remove());
    document.querySelectorAll('.has-crowd-warn').forEach(b => b.classList.remove('has-crowd-warn'));

    if (!lineCatsMap.size) return;

    const selector = [
        '.dep-card-badge',
        '.board-card-badge',
        '.stop-result-item .badge',
        '.nearby-routes .badge',
        '.home-card-badges-row .badge'
    ].join(', ');

    document.querySelectorAll(selector).forEach(b => {
        if (b.classList.contains('filter-badge')) return;
        let baseTxt = b.dataset.route || '';
        if (!baseTxt) {
            const clone = b.cloneNode(true);
            clone.querySelectorAll('.badge-dir, .crowd-badge-ico').forEach(n => n.remove());
            baseTxt = clone.textContent || '';
        }
        const rawTxt = baseTxt.trim();
        const code = rawTxt.split(/[\s→]/)[0].trim().toUpperCase();
        if (!code || !lineCatsMap.has(code)) return;

        const ordered = orderCats.filter(c => lineCatsMap.get(code).has(c));
        if (!ordered.length) return;

        b.classList.add('has-crowd-warn');
        const wrap = document.createElement('span');
        wrap.className = 'crowd-badge-ico';
        wrap.title = ordered.map(c => (typeof _crowdCategoryLabel === 'function' ? _crowdCategoryLabel(c) : c)).join(' • ');
        wrap.innerHTML = ordered.map(c => _crowdCategoryWarnIconSvg(c)).join('');
        b.appendChild(wrap);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    _crowdSyncHomeButton();
    const holdBtn = document.getElementById('crowd-hold-send-btn');
    if (holdBtn) {
        holdBtn.addEventListener('pointerdown', _crowdStartHold);
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => holdBtn.addEventListener(ev, _crowdCancelHold));
        holdBtn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _crowdSubmitAlert(); } });
    }
    _crowdFetchAndRenderView();
    if (typeof _crowdSyncTousteoDedupPreview === 'function') _crowdSyncTousteoDedupPreview();
    setInterval(_crowdFetchAndRenderView, 30000);
});

window.locateCrowdStop = function() {
    if (typeof window.openNearbyModal === 'function') {
        window.openNearbyModal('crowd-stop');
    }
};

if (!window._crowdOpacityIntervalInstalled) {
    window._crowdOpacityIntervalInstalled = true;
    setInterval(() => {
        try {
            if (typeof _crowdApplyProgressiveCardOpacities === 'function') _crowdApplyProgressiveCardOpacities();
            if (typeof _crowdSyncVoteButtonsUI === 'function') _crowdSyncVoteButtonsUI();
        } catch (_) {}
    }, 15000);
}
if (!window._crowdFormPromptListenersInstalled) {
    window._crowdFormPromptListenersInstalled = true;
    const _syncPrompt = () => { if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt(); };
    document.addEventListener('input', _syncPrompt, true);
    document.addEventListener('change', _syncPrompt, true);
    document.addEventListener('click', () => requestAnimationFrame(_syncPrompt), true);
    _syncPrompt();
}
(function _ensureStartupAlertsLoad() {
    const runOnce = () => {
        try { if (typeof _crowdFetchAndRenderView === 'function') _crowdFetchAndRenderView(); } catch (_) {}
        try { if (typeof window.filterAlerts === 'function') window.filterAlerts(); } catch (_) {}
        try { if (typeof _crowdSyncHoldVisibilityAndPrompt === 'function') _crowdSyncHoldVisibilityAndPrompt(); } catch (_) {}
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', runOnce, { once: true });
    else runOnce();
})();

(() => {
    let deferredInstallPrompt = null;

    function isRunningAsPwa() {
        return (
            window.matchMedia("(display-mode: standalone)").matches ||
            window.matchMedia("(display-mode: fullscreen)").matches ||
            window.matchMedia("(display-mode: minimal-ui)").matches ||
            window.navigator.standalone === true
        );
    }

    function syncInstallBtn() {
        const btn = document.getElementById("pwa-install-btn");
        if (!btn) return;
        btn.hidden = isRunningAsPwa() || !deferredInstallPrompt;
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        syncInstallBtn();
    });

    window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        syncInstallBtn();
    });

    window.triggerPwaInstall = async () => {
        if (isRunningAsPwa()) {
            syncInstallBtn();
            return;
        }
        const promptEvent = deferredInstallPrompt || window.__tousteoDeferredPrompt || null;
        if (!promptEvent) {
            console.warn("[PWA] Aucun beforeinstallprompt disponible.");
            syncInstallBtn();
            return;
        }
        promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        deferredInstallPrompt = null;
        window.__tousteoDeferredPrompt = null;
        syncInstallBtn();
        return choice;
    };

    const origRefresh = window.refreshHomePreviews;
    if (typeof origRefresh === "function") {
        window.refreshHomePreviews = function (...args) {
            const res = origRefresh.apply(this, args);
            syncInstallBtn();
            return res;
        };
    }

    document.addEventListener("DOMContentLoaded", syncInstallBtn);
})();


const _TER_LOGO_SVG = `<svg class="ter-route-logo-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 398.9 193.4" aria-label="TER" role="img" focusable="false">
  <path fill="#034EA2" d="M143.2,144.6c0-1.2,0.1-2.4,0.4-3.6c1.5-7,6.9-14.3,13.9-18.6c22.2-13.6,40.6-9.6,43.3-8.1 c0.3,0.2,0.1,0.4-0.1,0.9c-2.5,6.4-25.6,26.7-55.2,37.5C144.1,150.4,143.2,147.3,143.2,144.6 M220,107.4c-2.8-3.1-10.2-6.5-20.2-8.1 c-9.7-1.5-29.8-2.6-51.6,8.6c-22.8,11.7-37.5,33.4-30.9,54c0.1,0-19.2,7.1-33.6,4.2c-7.8-1.6-15.1-7.3-17.4-15 c-3.6-11.8-0.6-32,19.6-50.4c26.7-24.4,66.8-33.1,83.9-36.8c7.9-1.7,8.9-2,9.1-3.1c0.1-0.5,0.4-2.3-1.2-4.2 c-2.4-2.8-9.3-5.8-28.3-3.8C129.8,55,103,62.9,95,65.4c5.5-11.5,22.5-42.1,25.5-47.9c4.9-9.4,6.7-13.4,6.7-15.6 c0-0.6-0.2-1.1-0.5-1.4c-2.8-2.6-18.8,6.1-31,20.5C83.4,35.4,76.9,47,67.2,62.2c-10.7,17-44.3,25.6-60.5,30c-4.3,1.2-5.6,1.4-6.2,2 c-0.5,0.6-0.7,1.4-0.5,2.2c1.4,4.8,9.6,9.9,18.1,10.3c6.2,0.3,13.5-0.7,25-3.9c-6.1,9.7-16.5,31.2-16.5,51.6 c0,15.9,7.3,34.8,38.4,37.8c24.5,2.3,48.2-6.4,64.9-12.8c18.8,14.6,44.4,13.8,44.5,13.8c65.7,0,96.2-52.6,101.8-62.4 c0,0.1,6,19.6,17.5,35.4c15.7,21.7,37.5,28.5,59.8,26.4c26.5-2.5,43.6-23,45.2-26.8c0.8-1.9,0-3.9-4.9-1.3 c-4.1,2.2-8.6,5.5-19.6,7.6c-49.2,9.3-63.9-41.8-74.4-63.7c-1.4-3.1-2.7-5.4-4.1-6c-3-1.2-26.2,2.9-28.7,7.8 c-25.8,48-59.4,58.7-84.8,59.1c-8.5,0.1-15.7-1.6-21.4-4.6c10-4.9,17-8.7,24.2-13.5c26.4-17.6,36-36.4,36-42.5 C220.8,108.3,220.5,107.9,220,107.4z"/>
</svg>`;

function isTerRouteLabel(label) {
    return String(label || "").trim().toUpperCase() === "TER";
}

function terBadgeExtraClass(label) {
    return isTerRouteLabel(label) ? " is-ter-route-badge" : "";
}

function formatRouteBadgeContent(label, escape = false) {
    const raw = String(label == null ? "" : label).trim();
    if (raw.toUpperCase() === "TER") return _TER_LOGO_SVG;
    return (escape && typeof escapeHtml === "function") ? escapeHtml(raw) : raw;
}

(function injectTerRouteLogoStyles() {
    if (typeof document === "undefined" || document.getElementById("ter-route-logo-style")) return;
    const st = document.createElement("style");
    st.id = "ter-route-logo-style";
    st.textContent = `
        .badge.is-ter-route-badge {
            background-color: #ffffff !important;
            color: #034ea2 !important;
            border: 1px solid rgba(3, 78, 162, 0.24);
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        .badge.is-ter-route-badge .ter-route-logo-svg {
            display: block;
            height: 0.92em;
            width: auto;
            overflow: visible;
        }
        .dep-card-badge.is-ter-route-badge .ter-route-logo-svg,
        .board-card-badge.is-ter-route-badge .ter-route-logo-svg {
            height: 1.08em;
        }
        .itin-tl-dir-code .ter-route-logo-svg {
            display: inline-block;
            height: 0.95em;
            width: auto;
            vertical-align: -0.1em;
        }
    `;
    (document.head || document.documentElement).appendChild(st);
})();

// --- TER Pastel + (badge léger & rappel abonnement) ---
window.TER_PASTEL_STATIONS = window.TER_PASTEL_STATIONS || null;
window.TER_PASTEL_NOTICE = "Abonnement Pastel + requis (périmètre Toulouse & gares éligibles).";

async function loadTerPastelStations() {
    if (window.TER_PASTEL_STATIONS) return window.TER_PASTEL_STATIONS;
    try {
        const res = await fetch("/api/ter_pastel/stations", { cache: "no-store" });
        if (!res.ok) return null;
        const data = await res.json();
        window.TER_PASTEL_STATIONS = data.stations || {};
        if (data.notice) window.TER_PASTEL_NOTICE = data.notice;
        return window.TER_PASTEL_STATIONS;
    } catch (_) {
        return null;
    }
}

function renderTerPastelBadgeForItem(itemOrSource) {
    if (!itemOrSource || typeof itemOrSource === "string") return "";
    const srcType = itemOrSource.source || "";
    const route = String(itemOrSource.route_name || itemOrSource.route || "").toUpperCase();
    const isTer = srcType === "sncf_ter" || (srcType.startsWith("sncf") && route === "TER");
    if (!isTer) return "";
    if (itemOrSource.is_pastel_plus === false) return "";
    const zone = String(itemOrSource.fare_zone || "").toLowerCase();
    if (itemOrSource.is_pastel_plus === true || zone === "pastel_plus") {
        return renderTerPastelBadge("sncf_ter");
    }
    return "";
}
/* ter-pastel-badge-wired */

const _PASTEL_ONLY_SVG = `<svg class="itin-net-pastel-svg" viewBox="0 0 128 54" height="19" aria-label="Pastel" role="img" focusable="false"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path stroke="#f8fafc" stroke-width="4.4" d="M8 18 L12.5 49 M8.5 18.5 C16.5 16 23.5 18.5 23 25 C22.5 31.5 16 35.5 11 36.5"/><path stroke="#f8fafc" stroke-width="4.2" d="M29 28.5 C34.5 25.5 40.5 27.5 39.8 34.5 C39.3 39.5 36.5 44.5 34.5 48.5 M38.2 38 C32.5 35.5 25.5 37.5 25 42.5 C24.6 46.5 30 48 35.5 44.5"/><path stroke="#f8fafc" stroke-width="4.2" d="M55 22.5 C50 25 46.5 28.5 47 32 C47.5 35.5 52.5 37 51.5 41.5 C50.5 45 47 47 43.5 48"/><path stroke="#f8fafc" stroke-width="4.3" d="M66 19.5 C64.5 29 63 39 62 48.5 M57 29.5 L72.5 28.8"/><path stroke="#f8fafc" stroke-width="4.2" d="M76.5 39.5 C83 37.5 90.5 35 90.5 31 C90.5 27.5 84.5 27 79.5 31 C74.5 35.5 73.5 44 78.5 47.5 C82.5 50 87.5 48.5 90 46"/><path stroke="#f8fafc" stroke-width="4.3" d="M105.5 16.5 C103 24 98 37.5 98 44 C98 48.5 101 50.5 104.5 50"/><path stroke="#f8fafc" stroke-width="3.6" d="M97.5 16.5 C98.5 19.5 99.5 22 100 24.5"/><path stroke="#f8fafc" stroke-width="3.6" d="M114.5 19.5 C112 21.5 110 23 108 25"/><circle cx="93.5" cy="9" r="3.4" stroke="#f39c12" stroke-width="2.7"/><circle cx="108.5" cy="9" r="3.4" stroke="#f39c12" stroke-width="2.7"/><circle cx="121" cy="16" r="3.4" stroke="#f39c12" stroke-width="2.7"/></g></svg>`;

const _LIO_LETTERS_SVG = `<svg class="lio-wordmark-svg" viewBox="0 0 102 64" height="16" aria-label="liO" role="img" focusable="false"><rect x="4" y="4" width="10.5" height="56" rx="5.25" fill="#ffffff"/><circle cx="27.5" cy="9.5" r="5.5" fill="#d43822"/><rect x="22.25" y="19.5" width="10.5" height="40.5" rx="5.25" fill="#ffffff"/><circle cx="70" cy="32" r="22.75" fill="none" stroke="#ffffff" stroke-width="10.5"/></svg>`;

const _TER_PASTEL_WORDMARK_SVG = `<svg class="ter-pastel-svg" viewBox="0 0 148 54" height="17" aria-hidden="true" focusable="false"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path stroke="#f8fafc" stroke-width="4.4" d="M8 18 L12.5 49 M8.5 18.5 C16.5 16 23.5 18.5 23 25 C22.5 31.5 16 35.5 11 36.5"/><path stroke="#f8fafc" stroke-width="4.2" d="M29 28.5 C34.5 25.5 40.5 27.5 39.8 34.5 C39.3 39.5 36.5 44.5 34.5 48.5 M38.2 38 C32.5 35.5 25.5 37.5 25 42.5 C24.6 46.5 30 48 35.5 44.5"/><path stroke="#f8fafc" stroke-width="4.2" d="M55 22.5 C50 25 46.5 28.5 47 32 C47.5 35.5 52.5 37 51.5 41.5 C50.5 45 47 47 43.5 48"/><path stroke="#f8fafc" stroke-width="4.3" d="M66 19.5 C64.5 29 63 39 62 48.5 M57 29.5 L72.5 28.8"/><path stroke="#f8fafc" stroke-width="4.2" d="M76.5 39.5 C83 37.5 90.5 35 90.5 31 C90.5 27.5 84.5 27 79.5 31 C74.5 35.5 73.5 44 78.5 47.5 C82.5 50 87.5 48.5 90 46"/><path stroke="#f8fafc" stroke-width="4.3" d="M105.5 16.5 C103 24 98 37.5 98 44 C98 48.5 101 50.5 104.5 50"/><path stroke="#f8fafc" stroke-width="3.6" d="M97.5 16.5 C98.5 19.5 99.5 22 100 24.5"/><path stroke="#f8fafc" stroke-width="3.6" d="M114.5 19.5 C112 21.5 110 23 108 25"/><circle cx="93.5" cy="9" r="3.4" stroke="#f39c12" stroke-width="2.7"/><circle cx="108.5" cy="9" r="3.4" stroke="#f39c12" stroke-width="2.7"/><circle cx="121" cy="16" r="3.4" stroke="#f39c12" stroke-width="2.7"/><path stroke="#fbbf24" stroke-width="4.2" d="M137 22 L137 38 M129 30 L145 30"/></g></svg>`;

(function injectTerPastelPillStyles() {
    if (typeof document === "undefined" || document.getElementById("ter-pastel-pill-style")) return;
    const st = document.createElement("style");
    st.id = "ter-pastel-pill-style";
    st.textContent = `
        .dep-card-dest, .board-card-dest {
            display: inline-flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
        }
        .ter-pastel-pill {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            height: 16px;
            padding: 0 5px 0 5.5px;
            border-radius: 999px;
            background: linear-gradient(135deg, rgba(31, 78, 158, 0.42), rgba(23, 56, 118, 0.34));
            border: 1px solid rgba(125, 175, 248, 0.34);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
            vertical-align: middle;
            line-height: 1;
            flex-shrink: 0;
            transform: translateY(-0.5px);
        }
        .ter-pastel-pill .ter-pastel-svg {
            display: block;
            height: 11px;
            width: auto;
        }
        .board-card-dest .ter-pastel-pill {
            height: 18px;
            padding: 0 6px;
        }
        .board-card-dest .ter-pastel-pill .ter-pastel-svg {
            height: 12.5px;
        }
        .next-theo-cell-badge .ter-pastel-pill {
            height: 14px;
            padding: 0 4.5px;
            margin-left: 4px;
        }
        .next-theo-cell-badge .ter-pastel-pill .ter-pastel-svg {
            height: 9.5px;
        }
    `;
    (document.head || document.documentElement).appendChild(st);
})();

function renderTerPastelBadge(source) {
    if (source !== "sncf_ter") return "";
    const title = typeof escapeHtml === "function"
        ? escapeHtml(window.TER_PASTEL_NOTICE)
        : window.TER_PASTEL_NOTICE;
    return `<span class="ter-pastel-pill" title="${title}" aria-label="Pastel +">${_TER_PASTEL_WORDMARK_SVG}</span>`;
}

document.addEventListener("DOMContentLoaded", () => {
    loadTerPastelStations();
});


/* --- Toustéo: stacking badges sous le nom si troncature réelle (sans observer) --- */

/* --- Toustéo: DOM dedup for #stop-results duplicates --- */
function dedupStopResultsDom() {
  const list = document.getElementById("stop-results");
  if (!list) return;
  const norm = (v) => String(v || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const seen = new Set();
  Array.from(list.querySelectorAll(":scope > li.stop-result-item")).forEach((li) => {
    const name = norm(li.querySelector(".stop-result-name")?.textContent || "");
    const comm = norm(li.querySelector(".stop-result-commune")?.textContent || "");
    const badges = Array.from(li.querySelectorAll(".stop-badges .badge"))
      .map((b) => norm(b.dataset.route || b.textContent || ""))
      .filter(Boolean)
      .sort()
      .join(",");
    const kind = li.classList.contains("is-lio-stop-result") ? "lio" : (li.classList.contains("is-street-result") ? "street" : "stop");
    if (!name) return;
    const key = `${kind}|${name}|${comm}|${badges}`;
    if (seen.has(key)) {
      li.remove();
    } else {
      seen.add(key);
    }
  });
}

function _applyStopBadgeStackingIfTruncated(li) {
  if (!li || !li.classList.contains("stop-result-item")) return;
  const badgeCount = li.querySelectorAll(".stop-badges .badge").length;
  if (!badgeCount) {
    li.classList.remove("is-badges-below");
    return;
  }
  requestAnimationFrame(() => {
    if (!li.isConnected) return;
    const nameEl = li.querySelector(".stop-result-name");
    const isLio = li.classList.contains("is-lio-stop-result");
    const truncated = nameEl ? (nameEl.scrollWidth - nameEl.clientWidth > 3) : false;
    const isStation = li.classList.contains("is-station-result");
    const shouldStack = (isLio && badgeCount >= 3) || (truncated && (badgeCount >= 2 || isStation));
    li.classList.toggle("is-badges-below", shouldStack);
  });
}


const _STOP_COORDS_MEM = new Map();

function getMapUrl(lat, lng, label = '') {
    const encodedLabel = encodeURIComponent(label);
    const ua = navigator.userAgent || '';

    // Android : utilise le standard geo: (ouvre l'app par défaut)
    if (/android/i.test(ua)) {
        return `geo:${lat},${lng}?q=${lat},${lng}(${encodedLabel})`;
    }

    // iOS / iPadOS / macOS : utilise Apple Maps
    if (/iPad|iPhone|iPod|Macintosh/.test(ua)) {
        return `https://maps.apple.com/?ll=${lat},${lng}&q=${encodedLabel}`;
    }

    // Fallback universel (Desktop Windows/Linux)
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

window.openCurrentStopInMaps = async function() {
    const sid = (typeof currentFilteredStopId !== 'undefined' && currentFilteredStopId) || '';
    if (!sid) return;
    const fallbackLabel = (typeof currentFilteredStopName !== 'undefined' && currentFilteredStopName) || sid;

    let coords = _STOP_COORDS_MEM.get(sid);
    if (!coords) {
        try {
            const res = await fetch(`/api/stop_coords/${encodeURIComponent(sid)}`);
            if (!res.ok) return;
            const data = await res.json();
            if (!data || !data.ok || data.lat == null || data.lon == null) return;
            coords = { lat: data.lat, lon: data.lon, label: data.stop_name || fallbackLabel };
            _STOP_COORDS_MEM.set(sid, coords);
        } catch (e) {
            console.error('Erreur chargement coordonnées arrêt:', e);
            return;
        }
    }

    const url = getMapUrl(coords.lat, coords.lon, coords.label || fallbackLabel);
    if (url.startsWith('geo:')) {
        window.location.href = url;
    } else {
        window.open(url, '_blank', 'noopener,noreferrer');
    }
};

/* tousteo-crowd-alert-dot */
(function initCrowdAlertDot() {
  const findBtn = () => document.getElementById('btn-home-crowd-alert');
  const ensureDot = (btn) => {
    if (!btn) return null;
    let dot = btn.querySelector('.crowd-alert-dot');
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'crowd-alert-dot';
      dot.setAttribute('aria-hidden', 'true');
      btn.appendChild(dot);
    }
    return dot;
  };
  const extractItems = (payload) => {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== 'object') return [];
    for (const k of ['alerts', 'items', 'crowd_alerts', 'data', 'results']) {
      if (Array.isArray(payload[k])) return payload[k];
    }
    return [];
  };
  const isActiveAlert = (a) => {
    if (!a || typeof a !== 'object') return false;
    if (a.resolved === true || a.is_resolved === true) return false;
    const st = String(a.status || a.state || '').toLowerCase();
    return !['resolved', 'closed', 'archived', 'expired'].includes(st);
  };
  const refreshDot = async () => {
    const btn = findBtn();
    const dot = ensureDot(btn);
    if (!dot) return;
    try {
      const sep = '/api/crowd_alerts'.includes('?') ? '&' : '?';
      const url = `/api/crowd_alerts${sep}_=${Date.now()}`;
      const r = await fetch(url, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
      });
      if (!r.ok) return;
      const payload = await r.json();
      const active = extractItems(payload).filter(isActiveAlert);
      dot.classList.toggle('is-active', active.length > 0);
      btn.setAttribute(
        'title',
        active.length > 0 ? `Signaler ou voir une panne (${active.length} active)` : 'Signaler ou voir une panne'
      );
    } catch (_) {}
  };

  window.refreshCrowdAlertDot = refreshDot;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshDot, { once: true });
  } else {
    refreshDot();
  }
  window.addEventListener('focus', refreshDot);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshDot();
  });
  document.addEventListener('click', (ev) => {
    if (ev.target && ev.target.closest('#crowd-alert-modal, .crowd-alert-card, #btn-home-crowd-alert')) {
      setTimeout(refreshDot, 400);
    }
  });
  setInterval(() => {
    if (!document.hidden) refreshDot();
  }, 30000);
})();

/* tousteo-zero-log-metrics */
window._tousteoTrackEvent = function(eventName, dimension = '') {
  try {
    const payload = JSON.stringify({ event: String(eventName || ''), dimension: String(dimension || '') });
    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/stats/event', blob);
    } else {
      fetch('/api/stats/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
        cache: 'no-store'
      }).catch(() => {});
    }
  } catch (_) {}
};

window._tousteoInferFavType = function(stopId) {
  const s = String(stopId || '').trim();
  const low = s.toLowerCase();
  if (low.startsWith('lio_stop:') || low.includes('lio')) return 'lio';
  if (low.startsWith('stoparea:oce') || low.startsWith('sncf:') || low.startsWith('uic:') || /^\d{8}$/.test(s)) return 'station';
  if (low.startsWith('street:') || low.startsWith('ban:')) return 'street';
  return 'tisseo';
};

document.addEventListener('click', function(ev) {
  const el = ev.target && ev.target.closest ? ev.target.closest('[data-tab], #tab-btn-alerts, #tab-btn-trafic, [onclick*="switchTab"]') : null;
  if (!el) return;
  const tab = (el.getAttribute('data-tab') || '').toLowerCase();
  const oc = (el.getAttribute('onclick') || '').toLowerCase();
  const id = (el.id || '').toLowerCase();
  if (tab === 'alerts' || tab === 'trafic' || id.includes('alert') || id.includes('trafic') || oc.includes('alert') || oc.includes('trafic')) {
    window._tousteoTrackEvent('alert_view');
  }
}, { passive: true });


(function _enhanceItinStreetAndWalkVisuals() {
  if (window.__tousteoItinWalkPinHooked) return;
  window.__tousteoItinWalkPinHooked = true;
  const applyVisuals = (root) => {
    const scope = root || document;
    scope.querySelectorAll(".itin-leg-badge, .route-leg-badge, [class*='leg'] .badge, [class*='walk']").forEach((el) => {
      if (el.dataset.walkIconDone) return;
      const txt = (el.textContent || "").trim();
      if (/^marche$/i.test(txt)) {
        el.dataset.walkIconDone = "1";
        el.classList.add("is-walk-icon");
        el.setAttribute("aria-label", "Marche");
        el.innerHTML = WALK_LEG_SVG;
      }
    });
    scope.querySelectorAll("[data-stop-id^='street:'], .itin-stop-row, .route-stop-row").forEach((row) => {
      const sid = row.getAttribute("data-stop-id") || "";
      const txt = (row.textContent || "");
      const isStreet = sid.startsWith("street:") || /\b(rue|avenue|boulevard|place|impasse|all[ée]e|chemin|cours|quai)\b/i.test(txt.split("\n")[0] || "");
      if (!isStreet) return;
      const dot = row.querySelector(".itin-dot, .stop-dot, .timeline-dot, .node-dot, [class*='dot']");
      if (dot && !dot.dataset.streetPinDone) {
        dot.dataset.streetPinDone = "1";
        dot.classList.add("is-street-pin");
        dot.innerHTML = STREET_PIN_SOLID_SVG;
      }
    });
  };
  const obs = new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n && n.nodeType === 1) applyVisuals(n);
      }
    }
  });
  const start = () => {
    applyVisuals(document);
    obs.observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
