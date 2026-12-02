const PLACES_KEY = 'kystblikk-places-v1';
const $ = (selector) => document.querySelector(selector);
const formatDate = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric' });

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}
function readPlaces() {
  try { const value = JSON.parse(localStorage.getItem(PLACES_KEY)); return Array.isArray(value) ? value : []; }
  catch (_) { return []; }
}
function writePlaces(places) { localStorage.setItem(PLACES_KEY, JSON.stringify(places)); }
function normalizeCoordinate(value) { return Number(String(value).trim().replace(',', '.')); }
function renderPlaces() {
  const places = readPlaces().slice().sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  $('#places-count').textContent = places.length.toLocaleString('nb-NO');
  const list = $('#places-list');
  if (!places.length) { list.innerHTML = '<p class="empty-state">Ingen steder er lagret på denne enheten ennå.</p>'; return; }
  list.innerHTML = places.map((place) => `<article class="place-card" data-id="${escapeHtml(place.id)}">
    <div><small>${formatDate.format(new Date(place.savedAt))}</small><h3>${escapeHtml(place.name)}</h3><p>${escapeHtml(place.note || 'Ingen notater')}</p><span>${Number(place.lat).toFixed(5)}, ${Number(place.lon).toFixed(5)}</span></div>
    <div class="place-actions"><a class="mini-button" href="index.html?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}&name=${encodeURIComponent(place.name)}">Bruk på Dykk</a><a class="mini-button" href="sjokart.html?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}">Vis i sjøkart</a><button class="mini-button danger-button" type="button" data-action="remove">Slett</button></div>
  </article>`).join('');
}
function bindForm() {
  $('#place-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = $('#place-name-input').value.trim();
    const lat = normalizeCoordinate($('#place-lat').value);
    const lon = normalizeCoordinate($('#place-lon').value);
    const note = $('#place-note').value.trim();
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      $('#place-message').textContent = 'Kontroller navn og koordinater.'; return;
    }
    const places = readPlaces();
    places.push({ id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, name, lat, lon, note, savedAt: new Date().toISOString() });
    writePlaces(places); event.target.reset(); $('#place-message').textContent = 'Stedet er lagret på denne enheten.'; renderPlaces();
  });
  $('#fill-position').addEventListener('click', () => {
    if (!navigator.geolocation) { $('#place-message').textContent = 'Posisjon er ikke tilgjengelig.'; return; }
    const button = $('#fill-position'); button.disabled = true; button.textContent = 'Finner posisjon …';
    navigator.geolocation.getCurrentPosition((position) => {
      $('#place-lat').value = position.coords.latitude.toFixed(6); $('#place-lon').value = position.coords.longitude.toFixed(6);
      $('#place-message').textContent = 'Posisjonen er fylt inn. Gi stedet et navn og lagre.'; button.disabled = false; button.textContent = 'Oppdater posisjon';
    }, () => { $('#place-message').textContent = 'Kystblikk fikk ikke tilgang til posisjonen.'; button.disabled = false; button.textContent = 'Bruk min posisjon'; }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
  });
  $('#places-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="remove"]'); if (!button) return;
    const card = button.closest('.place-card'); writePlaces(readPlaces().filter((place) => String(place.id) !== String(card.dataset.id))); renderPlaces();
  });
}
document.addEventListener('DOMContentLoaded', () => { bindForm(); renderPlaces(); });
