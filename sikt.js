(function (global) {
  'use strict';

  const DEFAULT_PLACE = Object.freeze({ name: 'Kopervik', lat: 59.28354, lon: 5.30671 });
  const REPORTS_KEY = 'kystblikk-visibility-reports-v2';
  const LEGACY_KEY = 'kystblikk-water-visibility-v1';
  const WMTS_URL = 'https://wmts.marine.copernicus.eu/teroWmts';
  const ATLANTIC_PRODUCT = 'OCEANCOLOUR_ATL_BGC_L3_NRT_009_111';
  const GLOBAL_PRODUCT = 'OCEANCOLOUR_GLO_BGC_L4_NRT_009_102';
  const ATLANTIC_EXTENT = Object.freeze({ south: 20, north: 66, west: -46, east: 13 });
  const ACCESS_CHECK_ZOOM = 8;

  const INDICATORS = Object.freeze({
    zsd: Object.freeze({
      label: 'Secchi-dybde',
      explanation: 'Beregnet vertikal gjennomsiktighet – ikke horisontal dykkersikt.',
      style: 'cmap:haline,range=0/30',
      candidates: Object.freeze([
        Object.freeze({ product: ATLANTIC_PRODUCT, dataset: 'cmems_obs-oc_atl_bgc-transp_nrt_l3-multi-1km_P1D_202311', variable: 'ZSD', resolution: 'ca. 1 km', type: 'daglig satellittobservasjon' }),
        Object.freeze({ product: GLOBAL_PRODUCT, dataset: 'cmems_obs-oc_glo_bgc-transp_nrt_l4-gapfree-multi-4km_P1D_202311', variable: 'ZSD', resolution: 'ca. 4 km', type: 'daglig gap-fylt satellittprodukt' })
      ])
    }),
    chl: Object.freeze({
      label: 'Klorofyll-a',
      explanation: 'Indirekte indikator for planteplankton i overflatevannet.',
      style: 'cmap:algae,logScale,range=0.05/20',
      candidates: Object.freeze([
        Object.freeze({ product: ATLANTIC_PRODUCT, dataset: 'cmems_obs-oc_atl_bgc-plankton_nrt_l3-multi-1km_P1D_202611', variable: 'CHL', resolution: 'ca. 1 km', type: 'daglig satellittobservasjon' }),
        Object.freeze({ product: GLOBAL_PRODUCT, dataset: 'cmems_obs-oc_glo_bgc-plankton_nrt_l4-gapfree-multi-4km_P1D_202311', variable: 'CHL', resolution: 'ca. 4 km', type: 'daglig gap-fylt satellittprodukt' })
      ])
    }),
    spm: Object.freeze({
      label: 'Partikler',
      explanation: 'Suspendert materiale i overflatevannet der variabelen er tilgjengelig.',
      style: 'cmap:matter,logScale,range=0.05/10',
      candidates: Object.freeze([
        Object.freeze({ product: ATLANTIC_PRODUCT, dataset: 'cmems_obs-oc_atl_bgc-transp_nrt_l3-multi-1km_P1D_202311', variable: 'SPM', resolution: 'ca. 1 km', type: 'daglig satellittobservasjon' }),
        Object.freeze({ product: ATLANTIC_PRODUCT, dataset: 'cmems_obs-oc_atl_bgc-optics_nrt_l3-multi-1km_P1D_202311', variable: 'SPM', resolution: 'ca. 1 km', type: 'daglig satellittobservasjon' }),
        Object.freeze({ product: GLOBAL_PRODUCT, dataset: 'cmems_obs-oc_glo_bgc-transp_nrt_l4-gapfree-multi-4km_P1D_202311', variable: 'SPM', resolution: 'ca. 4 km', type: 'daglig gap-fylt satellittprodukt' })
      ])
    })
  });

  let selectedPlace = { ...DEFAULT_PLACE };
  let map;
  let marker;
  let activeLayer;
  let activeIndicator;
  let testGeneration = 0;
  const verifiedSources = {};

  function finite(value) { return value !== null && value !== '' && Number.isFinite(Number(value)); }
  function validCoordinates(lat, lon) { return finite(lat) && finite(lon) && Number(lat) >= -90 && Number(lat) <= 90 && Number(lon) >= -180 && Number(lon) <= 180; }
  function withinAtlanticCoverage(lat, lon) {
    return validCoordinates(lat, lon) && Number(lat) >= ATLANTIC_EXTENT.south && Number(lat) <= ATLANTIC_EXTENT.north
      && Number(lon) >= ATLANTIC_EXTENT.west && Number(lon) <= ATLANTIC_EXTENT.east;
  }
  function tileCoordinates(lat, lon, zoom = ACCESS_CHECK_ZOOM) {
    if (!validCoordinates(lat, lon)) return null;
    const size = 2 ** Number(zoom);
    const xFloat = (Number(lon) + 180) / 360 * size;
    const limitedLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat)));
    const yFloat = (1 - Math.asinh(Math.tan(limitedLat * Math.PI / 180)) / Math.PI) / 2 * size;
    const x = Math.floor(xFloat);
    const y = Math.floor(yFloat);
    return { z: Number(zoom), x, y, i: Math.floor((xFloat - x) * 256), j: Math.floor((yFloat - y) * 256) };
  }
  function layerName(source) { return `${source.product}/${source.dataset}/${source.variable}`; }
  function sourceDoi(source) { return source.product === GLOBAL_PRODUCT ? '10.48670/moi-00279' : '10.48670/moi-00284'; }
  function wmtsTileUrl(source, tile, style = '') {
    const query = [
      'SERVICE=WMTS', 'REQUEST=GetTile', 'VERSION=1.0.0', 'FORMAT=image/png',
      'TILEMATRIXSET=EPSG:3857', `TILEMATRIX=${tile.z}`, `TILEROW=${tile.y}`, `TILECOL=${tile.x}`,
      `LAYER=${layerName(source)}`, `STYLE=${encodeURIComponent(style)}`
    ];
    return `${WMTS_URL}?${query.join('&')}`;
  }
  function wmtsTemplateUrl(source, style = '') {
    return `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&FORMAT=image/png&TILEMATRIXSET=EPSG:3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&LAYER=${layerName(source)}&STYLE=${encodeURIComponent(style)}`;
  }
  function wmtsLegendUrl(source, style = '') {
    return `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetLegend&VERSION=1.0.0&FORMAT=image/png&LAYER=${layerName(source)}&STYLE=${encodeURIComponent(style)}`;
  }

  async function imageFromBlob(blob) {
    if (typeof global.createImageBitmap === 'function') return global.createImageBitmap(blob);
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Kartbildet kunne ikke dekodes')); };
      image.src = url;
    });
  }
  async function inspectTileCoverage(source, indicator, place, fetcher = global.fetch) {
    if (!withinAtlanticCoverage(place.lat, place.lon)) return { ok: false, reason: 'Stedet ligger utenfor produktets katalogdekning.' };
    if (typeof fetcher !== 'function') return { ok: false, reason: 'Nettleseren mangler støtte for kildetesten.' };
    const tile = tileCoordinates(place.lat, place.lon, ACCESS_CHECK_ZOOM);
    const response = await fetcher(wmtsTileUrl(source, tile, indicator.style), { mode: 'cors', cache: 'no-store' });
    if (!response.ok) return { ok: false, reason: `Datakilden svarte HTTP ${response.status}.` };
    const blob = await response.blob();
    if (!String(blob.type || '').toLowerCase().startsWith('image/')) return { ok: false, reason: 'Datakilden svarte uten et gyldig kartbilde.' };
    const image = await imageFromBlob(blob);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    if (typeof image.close === 'function') image.close();
    const scaleX = canvas.width / 256;
    const scaleY = canvas.height / 256;
    const centerX = Math.round(tile.i * scaleX);
    const centerY = Math.round(tile.j * scaleY);
    const radius = Math.max(10, Math.round(22 * Math.max(scaleX, scaleY)));
    const left = Math.max(0, centerX - radius);
    const top = Math.max(0, centerY - radius);
    const width = Math.min(canvas.width - left, radius * 2 + 1);
    const height = Math.min(canvas.height - top, radius * 2 + 1);
    const pixels = context.getImageData(left, top, width, height).data;
    let visible = 0;
    for (let index = 3; index < pixels.length; index += 4) if (pixels[index] > 12) visible += 1;
    const share = pixels.length ? visible / (pixels.length / 4) : 0;
    return share > 0.002
      ? { ok: true, share, tile, source, url: wmtsTileUrl(source, tile, indicator.style) }
      : { ok: false, reason: 'Kartflisen svarte, men hadde ingen lesbare datapiksler nær valgt sted.' };
  }
  async function findAvailableSource(id, place, inspector = inspectTileCoverage) {
    const indicator = INDICATORS[id];
    if (!indicator) return { ok: false, reason: 'Ukjent indikator.' };
    let lastReason = 'Ingen kandidatkilde svarte.';
    for (const source of indicator.candidates) {
      try {
        const result = await inspector(source, indicator, place);
        if (result.ok) return { ...result, indicator: id };
        lastReason = result.reason || lastReason;
      } catch (error) { lastReason = error?.message || 'Tilgangstesten mislyktes.'; }
    }
    return { ok: false, indicator: id, reason: lastReason };
  }

  function queryPlace(search = global.location?.search || '') {
    const params = new URLSearchParams(search);
    const lat = Number(params.get('lat'));
    const lon = Number(params.get('lon'));
    if (!validCoordinates(lat, lon)) return { ...DEFAULT_PLACE };
    return { name: String(params.get('name') || 'Valgt dykkested').trim() || 'Valgt dykkested', lat, lon };
  }
  function localInputValue(date = new Date()) {
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  function readReports() {
    try {
      const reports = JSON.parse(localStorage.getItem(REPORTS_KEY));
      return Array.isArray(reports) ? reports : [];
    } catch (_) { return []; }
  }
  function migrateLegacyReport() {
    if (readReports().length) return;
    try {
      const old = JSON.parse(localStorage.getItem(LEGACY_KEY));
      if (!old || !finite(old.meters) || !old.savedAt) return;
      localStorage.setItem(REPORTS_KEY, JSON.stringify([{ id: `legacy-${old.savedAt}`, meters: Number(old.meters), observedAt: old.savedAt, savedAt: old.savedAt, name: 'Ukjent sted', lat: null, lon: null, note: 'Overført fra tidligere lokal siktrapport.' }]));
    } catch (_) { /* Ignore damaged local data. */ }
  }
  function distanceKm(a, b) {
    if (!a || !b || !validCoordinates(a.lat, a.lon) || !validCoordinates(b.lat, b.lon)) return Infinity;
    const rad = (value) => Number(value) * Math.PI / 180;
    const dLat = rad(Number(b.lat) - Number(a.lat));
    const dLon = rad(Number(b.lon) - Number(a.lon));
    const value = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
  }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
  }

  function setSelectedPlace(place, options = {}) {
    if (!validCoordinates(place.lat, place.lon)) return;
    selectedPlace = { name: String(place.name || 'Valgt sted'), lat: Number(place.lat), lon: Number(place.lon) };
    document.querySelector('#visibility-place-label').textContent = `Tester dekning rundt ${selectedPlace.name} · ${selectedPlace.lat.toFixed(5)}, ${selectedPlace.lon.toFixed(5)}`;
    document.querySelector('#report-location-label').textContent = `Sted: ${selectedPlace.name} · ${selectedPlace.lat.toFixed(5)}, ${selectedPlace.lon.toFixed(5)}`;
    if (map && global.L) {
      if (marker) marker.remove();
      marker = L.circleMarker([selectedPlace.lat, selectedPlace.lon], { radius: 9, color: '#00131f', weight: 3, fillColor: '#ffd76a', fillOpacity: 1 }).bindPopup('Valgt punkt').addTo(map);
      if (options.center !== false) map.setView([selectedPlace.lat, selectedPlace.lon], Math.max(map.getZoom(), 11));
    }
    renderReports();
    testAllIndicators();
  }
  function initializeMap() {
    if (!global.L || !global.KystblikkMapLayers) {
      document.querySelector('#visibility-map').innerHTML = '<p class="map-message">Kartet kunne ikke lastes.</p>';
      document.querySelector('#visibility-map-status').textContent = 'Leaflet eller grunnkartet er utilgjengelig.';
      return false;
    }
    map = L.map('visibility-map', KystblikkMapLayers.mapOptions()).setView([selectedPlace.lat, selectedPlace.lon], 11);
    KystblikkMapLayers.createBaseLayer().addTo(map);
    map.on('click', (event) => setSelectedPlace({ name: 'valgt kartpunkt', lat: event.latlng.lat, lon: event.latlng.lng }, { center: false }));
    marker = L.circleMarker([selectedPlace.lat, selectedPlace.lon], { radius: 9, color: '#00131f', weight: 3, fillColor: '#ffd76a', fillOpacity: 1 }).bindPopup('Valgt punkt').addTo(map);
    return true;
  }
  function setIndicatorStatus(id, result) {
    const card = document.querySelector(`#source-${id}`);
    const dot = card.querySelector('.source-dot');
    const text = card.querySelector('p');
    const button = document.querySelector(`[data-indicator="${id}"]`);
    dot.className = `source-dot ${result.ok ? 'ok' : 'error'}`;
    if (result.ok) {
      text.textContent = `Dekning funnet nær valgt sted · ${result.source.resolution} · ${result.source.type}.`;
      button.disabled = false;
      button.title = `Vis ${INDICATORS[id].label}`;
    } else {
      text.textContent = `Ikke aktivert: ${result.reason}`;
      button.disabled = true;
      button.classList.remove('active');
    }
  }
  function activateIndicator(id) {
    const result = verifiedSources[id];
    if (!result?.ok || !map || !global.L) return false;
    if (activeLayer) activeLayer.remove();
    const indicator = INDICATORS[id];
    activeLayer = L.tileLayer(wmtsTemplateUrl(result.source, indicator.style), {
      minZoom: 0, maxNativeZoom: 10, maxZoom: 18, opacity: 0.76, crossOrigin: true, zIndex: 300,
      attribution: `E.U. Copernicus Marine Service Information · DOI ${sourceDoi(result.source)}`
    }).addTo(map);
    activeIndicator = id;
    document.querySelectorAll('.visibility-layer-button').forEach((button) => button.classList.toggle('active', button.dataset.indicator === id));
    document.querySelector('#visibility-map-status').textContent = `${indicator.label} vises for ${selectedPlace.name}. Dette er en satellittindikator for overflatevannet.`;
    const legend = document.querySelector('#visibility-legend');
    legend.innerHTML = `<strong>${escapeHtml(indicator.label)} · Copernicus Marine</strong><img src="${escapeHtml(wmtsLegendUrl(result.source, indicator.style))}" alt="Fargeskala for ${escapeHtml(indicator.label)}"><p>${escapeHtml(indicator.explanation)}</p>`;
    return true;
  }
  async function testAllIndicators() {
    const generation = ++testGeneration;
    if (activeLayer) { activeLayer.remove(); activeLayer = null; activeIndicator = null; }
    document.querySelectorAll('.visibility-layer-button').forEach((button) => { button.disabled = true; button.classList.remove('active'); });
    document.querySelectorAll('.visibility-source-card').forEach((card) => {
      card.querySelector('.source-dot').className = 'source-dot testing';
      card.querySelector('p').textContent = 'Tester faktisk datatilgang og pikseldekning nær valgt sted …';
    });
    document.querySelector('#visibility-map-status').textContent = 'Tester Copernicus Marine-lag før aktivering …';
    const entries = await Promise.all(Object.keys(INDICATORS).map(async (id) => [id, await findAvailableSource(id, selectedPlace)]));
    if (generation !== testGeneration) return;
    entries.forEach(([id, result]) => { verifiedSources[id] = result; setIndicatorStatus(id, result); });
    const available = entries.filter(([, result]) => result.ok).map(([id]) => id);
    const badge = document.querySelector('#visibility-source-status');
    badge.className = `data-status ${available.length ? 'ok' : 'error'}`;
    badge.querySelector('span').textContent = available.length === 3 ? '3 satellittlag tilgjengelig' : available.length ? `${available.length}/3 satellittlag` : 'Ingen satellittlag aktivert';
    document.querySelector('#visibility-place-label').textContent = `${available.length}/3 lag med testet dekning rundt ${selectedPlace.name}`;
    if (available.length) activateIndicator(available[0]);
    else document.querySelector('#visibility-map-status').textContent = 'Ingen satellittlag ble aktivert. Grunnkart og lokale rapporter er fortsatt tilgjengelige.';
  }

  function renderReports() {
    const container = document.querySelector('#visibility-report-list');
    if (!container) return;
    const reports = readReports().sort((a, b) => new Date(b.observedAt || b.savedAt) - new Date(a.observedAt || a.savedAt));
    if (!reports.length) { container.innerHTML = '<p>Ingen lokale rapporter er lagret ennå.</p>'; return; }
    container.innerHTML = reports.slice(0, 8).map((report) => {
      const distance = distanceKm(selectedPlace, report);
      const proximity = Number.isFinite(distance) ? (distance < 0.05 ? 'ved valgt punkt' : `${distance.toLocaleString('nb-NO', { maximumFractionDigits: 1 })} km unna`) : 'uten lagret posisjon';
      const date = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(report.observedAt || report.savedAt));
      return `<article><div><span>LOKAL DYKKERRAPPORT</span><h3>${Number(report.meters).toLocaleString('nb-NO', { maximumFractionDigits: 1 })} m horisontal sikt</h3></div><p>${escapeHtml(report.name || 'Ukjent sted')} · ${escapeHtml(proximity)}</p><small>${escapeHtml(date)}${report.note ? ` · ${escapeHtml(report.note)}` : ''}</small></article>`;
    }).join('');
  }
  function bindReportForm() {
    const form = document.querySelector('#visibility-report-form');
    const time = document.querySelector('#report-time');
    time.value = localInputValue(new Date());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const meters = Number(String(document.querySelector('#report-meters').value).replace(',', '.'));
      const observedAt = new Date(time.value);
      const status = document.querySelector('#report-form-status');
      if (!Number.isFinite(meters) || meters <= 0 || meters > 100 || !Number.isFinite(observedAt.getTime())) { status.textContent = 'Kontroller siktverdi og tidspunkt.'; return; }
      const reports = readReports();
      const savedAt = new Date().toISOString();
      reports.push({ id: global.crypto?.randomUUID ? global.crypto.randomUUID() : `${Date.now()}-${Math.random()}`, meters, observedAt: observedAt.toISOString(), savedAt, name: selectedPlace.name, lat: selectedPlace.lat, lon: selectedPlace.lon, note: document.querySelector('#report-note').value.trim() });
      localStorage.setItem(REPORTS_KEY, JSON.stringify(reports.slice(-100)));
      localStorage.setItem(LEGACY_KEY, JSON.stringify({ meters, savedAt }));
      form.reset();
      time.value = localInputValue(new Date());
      status.textContent = 'Lokal dykkerrapport er lagret på denne enheten.';
      renderReports();
    });
  }
  function bindControls() {
    document.querySelectorAll('.visibility-layer-button').forEach((button) => button.addEventListener('click', () => activateIndicator(button.dataset.indicator)));
    document.querySelector('#visibility-locate').addEventListener('click', () => {
      if (!navigator.geolocation) { document.querySelector('#visibility-map-status').textContent = 'Posisjon er ikke tilgjengelig i denne nettleseren.'; return; }
      navigator.geolocation.getCurrentPosition(
        (position) => setSelectedPlace({ name: 'din posisjon', lat: position.coords.latitude, lon: position.coords.longitude }),
        () => { document.querySelector('#visibility-map-status').textContent = 'Kystblikk fikk ikke tilgang til posisjonen.'; },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 }
      );
    });
  }
  function initialize() {
    selectedPlace = queryPlace();
    migrateLegacyReport();
    initializeMap();
    bindControls();
    bindReportForm();
    setSelectedPlace(selectedPlace, { center: false });
  }

  const api = Object.freeze({ DEFAULT_PLACE, ATLANTIC_EXTENT, INDICATORS, validCoordinates, withinAtlanticCoverage, tileCoordinates, layerName, sourceDoi, wmtsTileUrl, wmtsTemplateUrl, wmtsLegendUrl, findAvailableSource, queryPlace, localInputValue, distanceKm });
  if (typeof module !== 'undefined') module.exports = api;
  global.KystblikkVisibility = api;
  if (global.document) document.addEventListener('DOMContentLoaded', initialize);
})(typeof window !== 'undefined' ? window : globalThis);
