const $ = (selector) => document.querySelector(selector);
const formatDate = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric' });
const placesApi = window.KystblikkPlaces;

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}
function readPlaces() { return placesApi?.read() || []; }
function renderPlaces() {
  const places = readPlaces().slice().sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  $('#places-count').textContent = places.length.toLocaleString('nb-NO');
  const list = $('#places-list');
  if (!places.length) { list.innerHTML = '<p class="empty-state">Ingen steder er lagret ennå.</p>'; return; }
  list.innerHTML = places.map((place) => `<article class="place-card" data-id="${escapeHtml(place.id)}">
    <div><small>${formatDate.format(new Date(place.savedAt))}</small><h3>${escapeHtml(place.name)}</h3><p>${escapeHtml(place.note || 'Ingen notater')}</p><span>${Number(place.lat).toFixed(5)}, ${Number(place.lon).toFixed(5)}</span></div>
    <div class="place-actions"><a class="mini-button" href="index.html?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}&name=${encodeURIComponent(place.name)}">Bruk på Dykk</a><a class="mini-button" href="sjokart.html?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}">Vis i sjøkart</a><button class="mini-button danger-button" type="button" data-action="remove">Slett</button></div>
  </article>`).join('');
}
function updateStorageLabels() {
  const signedIn = placesApi?.isSignedIn();
  const badge = document.querySelector('.header-actions .data-status');
  if (badge) { badge.className = `data-status ${signedIn ? 'ok' : ''}`; badge.querySelector('span').textContent = signedIn ? 'Synkronisert' : 'Lagres lokalt'; }
  const lead = document.querySelector('.subpage-hero p:not(.eyebrow)');
  if (lead) lead.textContent = signedIn
    ? 'Stedene dine lagres på profilen og følger deg mellom enhetene.'
    : 'Stedene lagres på denne enheten. Logg inn for å synkronisere dem mellom enheter.';
  const eyebrow = document.querySelector('.saved-places .eyebrow');
  if (eyebrow) eyebrow.textContent = signedIn ? 'KONTO-SYNKRONISERT' : 'LOKALT LAGRET';
}
function bindForm() {
  $('#place-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('#place-name-input').value.trim();
    const lat = Number(String($('#place-lat').value).trim().replace(',', '.'));
    const lon = Number(String($('#place-lon').value).trim().replace(',', '.'));
    const note = $('#place-note').value.trim();
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      $('#place-message').textContent = 'Kontroller navn og koordinater.'; return;
    }
    const button = event.submitter; button.disabled = true;
    try {
      const result = await placesApi.save({ name, lat, lon, note, savedAt: new Date().toISOString() });
      event.target.reset();
      $('#place-message').textContent = result.synced ? 'Stedet er lagret på profilen din.' : 'Stedet er lagret på denne enheten. Logg inn for å synkronisere.';
      renderPlaces(); updateStorageLabels();
    } catch (error) { $('#place-message').textContent = `Stedet kunne ikke lagres: ${error.message}`; }
    finally { button.disabled = false; }
  });
  $('#fill-position').addEventListener('click', () => {
    if (!navigator.geolocation) { $('#place-message').textContent = 'Posisjon er ikke tilgjengelig.'; return; }
    const button = $('#fill-position'); button.disabled = true; button.textContent = 'Finner posisjon …';
    navigator.geolocation.getCurrentPosition((position) => {
      $('#place-lat').value = position.coords.latitude.toFixed(6); $('#place-lon').value = position.coords.longitude.toFixed(6);
      $('#place-message').textContent = 'Posisjonen er fylt inn. Gi stedet et navn og lagre.'; button.disabled = false; button.textContent = 'Oppdater posisjon';
    }, () => { $('#place-message').textContent = 'Kystblikk fikk ikke tilgang til posisjonen.'; button.disabled = false; button.textContent = 'Bruk min posisjon'; }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
  });
  $('#places-list').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action="remove"]'); if (!button) return;
    const card = button.closest('.place-card'); button.disabled = true;
    try { await placesApi.remove(card.dataset.id); renderPlaces(); }
    catch (error) { $('#place-message').textContent = `Stedet kunne ikke slettes: ${error.message}`; button.disabled = false; }
  });
}
document.addEventListener('DOMContentLoaded', async () => {
  bindForm(); renderPlaces(); updateStorageLabels();
  await placesApi?.ready();
  renderPlaces(); updateStorageLabels();
});
document.addEventListener('kystblikk-places-updated', () => { renderPlaces(); updateStorageLabels(); });
document.addEventListener('kystblikk-places-sync-error', () => {
  const message = $('#place-message');
  if (message) message.textContent = 'Stedene vises lokalt, men kunne ikke synkroniseres nå.';
});
