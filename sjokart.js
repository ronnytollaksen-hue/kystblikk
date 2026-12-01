const PLACES_KEY = 'kystblikk-places-v1';
const $ = (selector) => document.querySelector(selector);
let map;
let userMarker;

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
function initializeMap() {
  if (!window.L) {
    $('#sea-map').innerHTML = '<p class="map-message">Kartbiblioteket kunne ikke lastes.</p>';
    $('#chart-status').textContent = 'Kartet er utilgjengelig';
    return;
  }
  const target = queryLocation() || [59.27, 5.32];
  map = L.map('sea-map', { zoomControl: true, scrollWheelZoom: false }).setView(target, queryLocation() ? 14 : 10);
  const base = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18, crossOrigin: true, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  const seamarks = L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
    maxZoom: 18, opacity: .9, crossOrigin: true, attribution: 'Sjømerker &copy; <a href="https://www.openseamap.org">OpenSeaMap</a>'
  }).addTo(map);
  const placeLayer = L.layerGroup().addTo(map);
  const places = readPlaces();
  places.forEach((place) => {
    L.circleMarker([place.lat, place.lon], { radius: 8, color: '#002231', weight: 2, fillColor: '#64edc8', fillOpacity: .95 })
      .bindPopup(`<strong>${escapeHtml(place.name || 'Lagret sted')}</strong><br>${Number(place.lat).toFixed(5)}, ${Number(place.lon).toFixed(5)}`)
      .addTo(placeLayer);
  });
  $('#saved-place-count').textContent = places.length.toLocaleString('nb-NO');
  L.control.layers({ 'Grunnkart': base }, { 'Sjømerker': seamarks, 'Mine steder': placeLayer }, { collapsed: true }).addTo(map);
  if (queryLocation()) L.marker(target).bindPopup('Valgt sted').addTo(map).openPopup();
  $('#chart-status').textContent = 'Kart og sjømerker lastet';
  requestAnimationFrame(() => map.invalidateSize());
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
