const PLACES_KEY = 'kystblikk-places-v1';
const SOURCE_TIMEOUT_MS = 15000;
const $ = (selector) => document.querySelector(selector);
let map;
let userMarker;
let activeBaseLayer;
let depthLayer;
let seamarkLayer;
let placeLayer;
let webcamLayer;
let webcamBoundsFitted = false;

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
function queryLocation(search = location.search) {
  const params = new URLSearchParams(search);
  const rawLat = params.get('lat');
  const rawLon = params.get('lon');

  // Number(null) og Number('') blir 0 i JavaScript. Uten denne kontrollen
  // ble en vanlig kartadresse derfor feilaktig tolket som koordinatene 0,0,
  // og den valgte posisjonen overstyrte standardvisningen i Kopervik.
  if (rawLat === null || rawLon === null || rawLat.trim() === '' || rawLon.trim() === '') return null;

  const lat = Number(rawLat);
  const lon = Number(rawLon);
  const valid = Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  return valid ? [lat, lon] : null;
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
function setLayerVisible(layer, visible) {
  if (!map || !layer) return;
  if (visible && !map.hasLayer(layer)) layer.addTo(map);
  if (!visible && map.hasLayer(layer)) map.removeLayer(layer);
}
function bindExternalLayerControls(baseLayers) {
  const panel = $('#map-layer-panel');
  if (!panel) return;

  panel.addEventListener('change', (event) => {
    const target = event.target;
    if (target.name === 'base-map') {
      const nextBase = baseLayers[target.value] || baseLayers.street;
      if (activeBaseLayer !== nextBase) {
        if (activeBaseLayer && map.hasLayer(activeBaseLayer)) map.removeLayer(activeBaseLayer);
        Object.assign(sourceState.base, { loaded: false, finished: false, errors: 0 });
        activeBaseLayer = nextBase.addTo(map);
        activeBaseLayer.bringToBack();
        updateSourceStatus();
      }
      return;
    }
    if (target.id === 'toggle-depth') setLayerVisible(depthLayer, target.checked);
    if (target.id === 'toggle-seamarks') setLayerVisible(seamarkLayer, target.checked);
    if (target.id === 'toggle-places') setLayerVisible(placeLayer, target.checked);
    if (target.id === 'toggle-webcams') {
      setLayerVisible(webcamLayer, target.checked);
      if (target.checked && !webcamBoundsFitted && webcamLayer.getLayers().length) {
        map.fitBounds(webcamLayer.getBounds().pad(0.12), { maxZoom: 10 });
        webcamBoundsFitted = true;
      }
    }
    if (target.id === 'toggle-depth') $('#depth-opacity').disabled = !target.checked;
  });

  const opacity = $('#depth-opacity');
  opacity.addEventListener('input', () => {
    const value = Number(opacity.value) / 100;
    depthLayer.setOpacity(value);
    $('#depth-opacity-value').textContent = `${opacity.value} %`;
  });
}
function initializeMap() {
  if (!window.L || !window.KystblikkMapLayers) {
    $('#sea-map').innerHTML = '<p class="map-message">Kartbiblioteket kunne ikke lastes.</p>';
    $('#chart-status').textContent = 'Kartet er utilgjengelig';
    setSourceBadge('error', 'Kart utilgjengelig');
    return;
  }
  const selectedLocation = queryLocation();
  const target = selectedLocation || KystblikkMapLayers.DEFAULT_CENTER;
  const zoom = selectedLocation ? 14 : KystblikkMapLayers.DEFAULT_ZOOM;
  map = L.map('sea-map', KystblikkMapLayers.mapOptions()).setView(target, zoom);

  // Bildeflisene har bevisst ikke crossOrigin-attributt; det bevarer fungerende
  // visning i Safari. Sjøkartet bruker et eget kontur-/punktlag uten Dybdelag,
  // slik at satellittfotoet ikke skjules av heldekkende dybdeflater.
  const sharedLayers = KystblikkMapLayers.createDetailedSeaLayers();
  const baseLayers = {
    street: monitorLayer(sharedLayers.base, 'base'),
    satellite: monitorLayer(sharedLayers.satellite, 'base')
  };
  activeBaseLayer = baseLayers.street.addTo(map);
  depthLayer = monitorLayer(sharedLayers.depthOverlay, 'depth').addTo(map);
  seamarkLayer = monitorLayer(sharedLayers.seamarks, 'seamarks').addTo(map);

  placeLayer = L.layerGroup().addTo(map);
  const places = readPlaces();
  places.forEach((place) => {
    L.circleMarker([place.lat, place.lon], { radius: 8, color: '#002231', weight: 2, fillColor: '#64edc8', fillOpacity: .95 })
      .bindPopup(`<strong>${escapeHtml(place.name || 'Lagret sted')}</strong><br>${Number(place.lat).toFixed(5)}, ${Number(place.lon).toFixed(5)}`)
      .addTo(placeLayer);
  });
  webcamLayer = L.layerGroup();
  const webcams = [
    { name: 'Smedasundet, Haugesund', lat: 59.4112, lon: 5.2684, url: 'https://www.jatec.no/wp-content/uploads/Smedasundet/Smedasundet000M.jpg', source: 'Jatec · direkte kamerabilde' },
    { name: 'Haraldshaugen, Haugesund', lat: 59.42775, lon: 5.25854, url: 'https://www.hhcamping.com/webcamera', source: 'Haraldshaugen Camping' },
    { name: 'Skudeneshavn, Karmøy', lat: 59.148733, lon: 5.2569, source: 'Skudeneshavn Båtforening', links: [
      { label: 'Kamera ved kaien', url: 'https://www.4280skudeneshavn.no/kaien.jpg' },
      { label: 'Ventusky-visning', url: 'https://www.ventusky.com/webcam-514947195' }
    ] },
    { name: 'Vigane Båtklubb, Karmøy', lat: 59.333, lon: 5.185, source: 'Vigane Båtklubb', links: [
      { label: 'Direkte kameravisning', url: 'http://vigane.synology.me:82/#view' },
      { label: 'Ventusky-visning', url: 'https://www.ventusky.com/webcam-845848094' }
    ] },
    { name: 'Syre, Karmøy', lat: 59.15056, lon: 5.21278, source: 'Syre Båtforening · tre livevisninger', links: [
      { label: 'Kamera 1', url: 'http://79.161.177.154:8001/view/view.shtml?id=11380&imagepath=%2Fmjpg%2Fvideo.mjpg%3Fcamera%3D1&size=1' },
      { label: 'Kamera 2', url: 'http://79.161.177.154:8000/camera/index.html#/video' },
      { label: 'Kamera 3', url: 'http://79.161.177.154:8002/#view' }
    ] },
    { name: 'Hervik havn, Tysvær', lat: 59.32583, lon: 5.60458, url: 'https://rtsp.me/embed/kriY4fE9/', source: 'Hervik Camping · direkte kameravisning' },
    { name: 'Vikedal båthavn, Vindafjord', lat: 59.498, lon: 5.906, url: 'https://vikedal-baathavn.no/assets/images/webkamera/webcam.jpg', source: 'Vikedal Båthavn · direkte kamerabilde' },
    { name: 'Kulleseidkanalen, Bømlo', lat: 59.7423, lon: 5.2359, url: 'https://www.kulleseidkanalen.no/wp-content/uploads/2022/02/snap.jpeg', source: 'Kulleseidkanalen · direkte kamerabilde' },
    { name: 'Mortavika ferjekai, Rennesøy', lat: 59.13718, lon: 5.59183, url: 'https://www.vegvesen.no/trafikk/vaerveikamera/?lat=59.13718&lng=5.59183&zoom=12', source: 'Statens vegvesen · veikamera' },
    { name: 'Kobbernaglen, Kopervik', lat: 59.28431, lon: 5.29987, url: 'https://kobbernaglen.no/wp/wp-content/uploads/2025/C12/snap_c1.jpg', source: 'Kobbernaglen · direkte kamerabilde' },
    { name: 'Karmsundbrua, Statens vegvesen', lat: 59.37553, lon: 5.29608, source: 'To kameraretninger · direkte bilder', links: [
      { label: 'Mot Haugesund', url: 'https://kamera.atlas.vegvesen.no/api/images/1129019_1' },
      { label: 'Mot Karmøy', url: 'https://kamera.atlas.vegvesen.no/api/images/1129015_1' }
    ] },
    { name: 'Jørpeland Vågen, Ryfylke', lat: 59.0225, lon: 6.04082, url: 'https://www.youtube.com/@KGrodeland/live', source: 'YouTube · livekamera' },
    { name: 'Skartveit gjestehavn, Ryfylke', lat: 59.1976, lon: 5.9578, url: 'https://skartveitgjestehavn.no/webkamera/', source: 'Skartveit Gjestehavn' },
    { name: 'Sauda gjestehavn, Ryfylke', lat: 59.65, lon: 6.35, url: 'https://www.saudambf.no/webcam/webcam1.jpg', source: 'Sauda Motorbåtforening · direkte kamerabilde' }
  ];
  webcams.forEach((camera) => {
    const marker = L.marker([camera.lat, camera.lon], {
      icon: L.divIcon({ className: 'webcam-marker-icon', html: '<span aria-hidden="true">📹</span>', iconSize: [34, 34], iconAnchor: [17, 17] }),
      title: camera.name,
      alt: `Webkamera: ${camera.name}`
    });
    const links = camera.links || [{ label: 'Åpne kameravisning', url: camera.url }];
    const linkMarkup = links.map((link) => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)} ↗</a>`).join('');
    marker.bindPopup(`<div class="webcam-popup"><strong>${escapeHtml(camera.name)}</strong><small>${escapeHtml(camera.source)}</small>${linkMarkup}</div>`);
    marker.addTo(webcamLayer);
  });
  bindExternalLayerControls(baseLayers);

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

if (typeof module !== 'undefined') module.exports = { sourceState, updateSourceStatus, queryLocation };
