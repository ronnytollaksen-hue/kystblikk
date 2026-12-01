const PLACES_KEY = 'kystblikk-places-v1';
const DEPTH_WMS_URL = 'https://wms.geonorge.no/skwms1/wms.dybdedata2';
const DEPTH_LAYERS = 'Dybdelag,Dybdekontur,Dybdepunkt';
const SOURCE_TIMEOUT_MS = 15000;
const $ = (selector) => document.querySelector(selector);
let map;
let userMarker;

const sourceState = {
  base: { label: 'Grunnkart', loaded: false, finished: false, errors: 0 },
  depth: { label: 'Dybdedata', loaded: false, finished: false, errors: 0 },
  seamarks: { label: 'Sjømerker', loaded: false, finished: false, errors: 0 }
};

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}
function readPlaces() {
  try {
    const places = JSON.parse(localStorage.getItem(PLACES_KEY));
    return Array.isArray(places) ? places.filter((place) => Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon))) : [];
  } catch (_) { return []; }
}
function queryLocation() {
  const params = new URLSearchParams(location.search);
  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));
  return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
}
function setSourceBadge(kind, text) {
  const badge = $('#map-source-status');
  if (!badge) return;
  badge.classList.remove('ok', 'error');
  if (kind) badge.classList.add(kind);
  const label = badge.querySelector('span');
  if (label) label.textContent = text;
}
function updateSourceStatus(finalCheck = false) {
  const status = $('#chart-status');
  const base = sourceState.base.loaded;
  const depth = sourceState.depth.loaded;
  const seamarks = sourceState.seamarks.loaded;
  const allFinished = Object.values(sourceState).every((source) => source.finished);
  const settled = finalCheck || allFinished;

  if (base && depth) {
    status.textContent = seamarks
      ? 'Grunnkart, Kartverkets dybdedata og sjømerker lastet'
      : settled
        ? 'Grunnkart og Kartverkets dybdedata lastet. Sjømerker svarer ikke.'
        : 'Grunnkart og Kartverkets dybdedata lastet. Laster sjømerker …';
    setSourceBadge('ok', 'Dybdekart klart');
    return;
  }
  if (!settled) {
    const loaded = [base && 'grunnkart', depth && 'dybdedata', seamarks && 'sjømerker'].filter(Boolean);
    status.textContent = loaded.length ? `${loaded.join(', ')} lastet. Venter på resten …` : 'Laster grunnkart og dybdedata …';
    setSourceBadge('', 'Laster kart');
    return;
  }
  if (base && !depth) {
    status.textContent = 'Grunnkart lastet, men Kartverkets dybdedata kunne ikke lastes. Prøv igjen senere.';
    setSourceBadge('error', 'Dybdedata mangler');
  } else if (!base && depth) {
    status.textContent = 'Kartverkets dybdedata lastet, men grunnkartet kunne ikke lastes. Prøv igjen senere.';
    setSourceBadge('error', 'Grunnkart mangler');
  } else {
    status.textContent = 'Grunnkart og dybdedata kunne ikke lastes. Kontroller nettforbindelsen og prøv igjen.';
    setSourceBadge('error', 'Kart utilgjengelig');
  }
}
function monitorLayer(layer, key) {
  const state = sourceState[key];
  layer.on('loading', () => { state.finished = false; updateSourceStatus(); });
  layer.on('tileload', () => { state.loaded = true; updateSourceStatus(); });
  layer.on('tileerror', () => { state.errors += 1; });
  layer.on('load', () => { state.finished = true; updateSourceStatus(); });
  return layer;
}
function initializeMap() {
  if (!window.L) {
    $('#sea-map').innerHTML = '<p class="map-message">Kartbiblioteket kunne ikke lastes.</p>';
    $('#chart-status').textContent = 'Kartet er utilgjengelig';
    setSourceBadge('error', 'Kart utilgjengelig');
    return;
  }
  const selectedLocation = queryLocation();
  const target = selectedLocation || [59.27, 5.32];
  map = L.map('sea-map', { zoomControl: true, scrollWheelZoom: false }).setView(target, selectedLocation ? 14 : 10);

  // Do not set crossOrigin on image tiles. These layers can be displayed safely
  // cross-origin without CORS headers; forcing anonymous CORS makes iOS/Safari
  // reject otherwise valid map images.
  const base = monitorLayer(L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }), 'base').addTo(map);
  const depth = monitorLayer(L.tileLayer.wms(DEPTH_WMS_URL, {
    layers: DEPTH_LAYERS,
    styles: '',
    format: 'image/png',
    transparent: true,
    version: '1.1.1',
    crs: L.CRS.EPSG3857,
    maxZoom: 18,
    opacity: .92,
    attribution: 'Dybdedata &copy; <a href="https://www.kartverket.no/">Kartverket</a>'
  }), 'depth').addTo(map);
  const seamarks = monitorLayer(L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
    maxZoom: 18,
    opacity: .9,
    attribution: 'Sjømerker &copy; <a href="https://www.openseamap.org">OpenSeaMap</a>'
  }), 'seamarks').addTo(map);

  const placeLayer = L.layerGroup().addTo(map);
  const places = readPlaces();
  places.forEach((place) => {
    L.circleMarker([place.lat, place.lon], { radius: 8, color: '#002231', weight: 2, fillColor: '#64edc8', fillOpacity: .95 })
      .bindPopup(`<strong>${escapeHtml(place.name || 'Lagret sted')}</strong><br>${Number(place.lat).toFixed(5)}, ${Number(place.lon).toFixed(5)}`)
      .addTo(placeLayer);
  });
  $('#saved-place-count').textContent = places.length.toLocaleString('nb-NO');
  L.control.layers(
    { 'OpenStreetMap grunnkart': base },
    { 'Dybder (Kartverket)': depth, 'Sjømerker (OpenSeaMap)': seamarks, 'Mine steder': placeLayer },
    { collapsed: true }
  ).addTo(map);

  if (selectedLocation) {
    L.circleMarker(target, { radius: 9, color: '#00131f', weight: 3, fillColor: '#ffd76a', fillOpacity: 1 })
      .bindPopup('Valgt sted').addTo(map).openPopup();
  }
  requestAnimationFrame(() => map.invalidateSize());
  window.setTimeout(() => updateSourceStatus(true), SOURCE_TIMEOUT_MS);
}
function locate() {
  if (!navigator.geolocation || !map) { window.alert('Posisjon er ikke tilgjengelig.'); return; }
  const button = $('#locate-map');
  button.disabled = true; button.textContent = 'Finner posisjon …';
  navigator.geolocation.getCurrentPosition((position) => {
    const latlng = [position.coords.latitude, position.coords.longitude];
    if (userMarker) userMarker.remove();
    userMarker = L.circleMarker(latlng, { radius: 9, color: '#fff', weight: 3, fillColor: '#35c6ef', fillOpacity: 1 }).bindPopup('Din posisjon').addTo(map);
    map.flyTo(latlng, 14); userMarker.openPopup();
    button.disabled = false; button.textContent = 'Oppdater min posisjon';
  }, () => { button.disabled = false; button.textContent = 'Vis min posisjon'; window.alert('Kystblikk fikk ikke tilgang til posisjonen.'); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
}

document.addEventListener('DOMContentLoaded', () => { initializeMap(); $('#locate-map').addEventListener('click', locate); });

if (typeof module !== 'undefined') module.exports = { DEPTH_WMS_URL, DEPTH_LAYERS, sourceState, updateSourceStatus };
