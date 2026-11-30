const DATA_URL = 'data/gear.geojson';
const STATUS_URL = 'data/status.json';
const VISITS_KEY = 'kystblikk.visits.v1';
const MAX_VISITS = 100;

let allFeatures = [];
let visits = [];
let markers = [];
let map;
let midnightTimer;
let activeFilter = 'mission';

const esc = value => String(value ?? '').replace(
  /[&<>"']/g,
  character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]
);

const fmtDate = value => {
  if (!value) return 'Ukjent dato';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat('no-NO', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
};

const fmtDateTime = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Ukjent tidspunkt'
    : new Intl.DateTimeFormat('no-NO', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(date);
};

function yearFromValue(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getFullYear();
  const text = String(value).trim();
  const explicitYear = text.match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/);
  if (explicitYear) return Number(explicitYear[1]);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getFullYear();
}

function featureYear(feature) {
  const properties = feature?.properties || {};
  return yearFromValue(properties.date) ?? yearFromValue(properties.year);
}

function gearQuantity(value) {
  if (value === null || value === undefined || value === '') return 1;
  const number = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : 1;
}

function countClubGearForYear(features, year) {
  return features
    .filter(feature => feature?.properties?.source_kind === 'club_report' && featureYear(feature) === year)
    .reduce((total, feature) => total + gearQuantity(feature.properties?.quantity), 0);
}

function normalizeVisitHistory(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(visit => visit && Number.isFinite(Number(visit.lat)) && Number.isFinite(Number(visit.lon)))
    .map((visit, index) => ({
      id: String(visit.id || `visit-${index}`),
      lat: Number(visit.lat),
      lon: Number(visit.lon),
      accuracy: Number.isFinite(Number(visit.accuracy)) ? Number(visit.accuracy) : null,
      visitedAt: String(visit.visitedAt || new Date(0).toISOString()),
      name: String(visit.name || '').trim().slice(0, 80) || 'Uten navn'
    }))
    .filter(visit => visit.lat >= -90 && visit.lat <= 90 && visit.lon >= -180 && visit.lon <= 180)
    .sort((a, b) => String(b.visitedAt).localeCompare(String(a.visitedAt)))
    .slice(0, MAX_VISITS);
}

function countVisitedAreas(history) {
  return new Set(normalizeVisitHistory(history).map(visit => `${visit.lat.toFixed(3)}:${visit.lon.toFixed(3)}`)).size;
}

function loadVisits(storage) {
  try {
    return normalizeVisitHistory(JSON.parse(storage.getItem(VISITS_KEY) || '[]'));
  } catch (error) {
    console.warn('Kunne ikke lese tidligere tokt.', error);
    return [];
  }
}

function persistVisits() {
  try {
    localStorage.setItem(VISITS_KEY, JSON.stringify(visits));
  } catch (error) {
    console.warn('Kunne ikke lagre tokt lokalt.', error);
  }
}

function updateClubYearStat(now = new Date()) {
  const year = now.getFullYear();
  const count = countClubGearForYear(allFeatures, year);
  document.getElementById('club-count').textContent = new Intl.NumberFormat('no-NO').format(count);
  document.getElementById('club-count-label').textContent = `Redskaper funnet av KSDK i ${year}`;
}

function scheduleCalendarRefresh(now = new Date()) {
  clearTimeout(midnightTimer);
  const nextMidnight = new Date(now);
  nextMidnight.setHours(24, 0, 0, 0);
  midnightTimer = setTimeout(() => {
    updateClubYearStat();
    scheduleCalendarRefresh();
  }, Math.max(1000, nextMidnight.getTime() - now.getTime()));
}

function initMap() {
  map = L.map('map', { zoomControl: false }).setView([59.28, 5.30], 9);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);
}

function markerIcon(kind, isLatest = false) {
  const color = kind === 'visit' ? (isLatest ? '#53ddff' : '#a38bff') : kind === 'club_report' ? '#63f1c8' : '#ffd166';
  const size = isLatest ? 20 : 16;
  return L.divIcon({
    className: '',
    html: `<span style="display:block;width:${size}px;height:${size}px;border:3px solid #062033;border-radius:${kind === 'visit' ? '5px' : '50%'};background:${color};box-shadow:0 0 0 5px ${color}35,0 4px 14px #0008"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2]
  });
}

function featureMatchesFilter(feature, filter) {
  const kind = feature?.properties?.source_kind;
  if (filter === 'mission') return kind === 'club_report';
  if (filter === 'club_report') return kind === 'club_report';
  if (filter === 'visits') return false;
  return true;
}

function visitsMatchFilter(filter) {
  return filter === 'mission' || filter === 'visits' || filter === 'all';
}

function renderMap(filter = activeFilter, focusLatest = false) {
  activeFilter = filter;
  markers.forEach(marker => marker.remove());
  markers = [];

  const located = allFeatures.filter(feature => (
    feature.geometry?.type === 'Point' &&
    Array.isArray(feature.geometry.coordinates) &&
    featureMatchesFilter(feature, filter)
  ));

  located.forEach(feature => {
    const [lon, lat] = feature.geometry.coordinates;
    const properties = feature.properties || {};
    const marker = L.marker([lat, lon], { icon: markerIcon(properties.source_kind) })
      .bindPopup(`<strong>${esc(properties.gear_type || properties.title || 'Redskapsfunn')}</strong><br>${esc(properties.club || properties.source_label || properties.source || '')}<br><small>${esc(fmtDate(properties.date))}</small>`)
      .addTo(map);
    markers.push(marker);
  });

  if (visitsMatchFilter(filter)) {
    visits.forEach((visit, index) => {
      const latest = index === 0;
      const accuracy = visit.accuracy ? `<br><small>Nøyaktighet ca. ${Math.round(visit.accuracy)} m</small>` : '';
      const marker = L.marker([visit.lat, visit.lon], { icon: markerIcon('visit', latest) })
        .bindPopup(`<strong>${esc(latest ? 'Siste posisjon: ' : '')}${esc(visit.name)}</strong><br>${esc(fmtDateTime(visit.visitedAt))}${accuracy}`)
        .addTo(map);
      markers.push(marker);
    });
  }

  document.getElementById('map-empty').hidden = markers.length > 0;
  if (focusLatest && visits[0]) {
    map.setView([visits[0].lat, visits[0].lon], 13);
    return;
  }
  if (markers.length && markers.length <= 50) {
    const group = L.featureGroup(markers);
    map.fitBounds(group.getBounds().pad(.2), { maxZoom: 11 });
  } else {
    map.setView([59.28, 5.30], 9);
  }
}

function renderFindings() {
  const list = document.getElementById('findings-list');
  const sorted = allFeatures
    .filter(feature => feature.properties?.source_kind === 'club_report')
    .sort((a, b) => String(b.properties?.date || '').localeCompare(String(a.properties?.date || '')))
    .slice(0, 12);
  if (!sorted.length) {
    list.innerHTML = '<p class="data-note">Ingen bekreftede KSDK-registreringer er lastet inn ennå.</p>';
    return;
  }
  list.innerHTML = sorted.map(feature => {
    const properties = feature.properties || {};
    const quantity = gearQuantity(properties.quantity);
    return `<article class="finding"><span class="finding-mark club">K</span><div><h3>${esc(properties.gear_type || 'Redskapsfunn')}${quantity > 1 ? ` · ${esc(quantity)} stk.` : ''}</h3><p>${esc(properties.club || 'Karmøy Sportsdykker Klubb')}</p></div><time>${esc(fmtDate(properties.date))}</time></article>`;
  }).join('');
}

function renderVisits() {
  const last = visits[0];
  document.getElementById('visited-count').textContent = new Intl.NumberFormat('no-NO').format(countVisitedAreas(visits));
  document.getElementById('last-place').textContent = last ? last.name : 'Ikke lagret';
  document.getElementById('last-place-meta').textContent = last ? fmtDateTime(last.visitedAt) : 'Lagre posisjonen på neste tokt';
  document.getElementById('show-last').disabled = !last;

  const list = document.getElementById('visits-list');
  if (!visits.length) {
    list.innerHTML = '<p class="empty-state">Ingen tidligere områder er lagret på denne enheten.</p>';
    return;
  }
  list.innerHTML = visits.map((visit, index) => `
    <article class="visit-row">
      <span class="visit-number">${index + 1}</span>
      <div><strong>${esc(visit.name)}</strong><small>${esc(fmtDateTime(visit.visitedAt))} · ${visit.lat.toFixed(4)}, ${visit.lon.toFixed(4)}</small></div>
      <button class="text-button" data-show-visit="${esc(visit.id)}">Vis</button>
      <button class="text-button danger" data-delete-visit="${esc(visit.id)}" aria-label="Slett ${esc(visit.name)}">Slett</button>
    </article>`).join('');
}

function setPositionMessage(message, state = '') {
  const element = document.getElementById('position-message');
  element.textContent = message;
  element.className = `position-message ${state}`.trim();
}

function saveCurrentPosition() {
  if (!navigator.geolocation) {
    setPositionMessage('Denne nettleseren støtter ikke posisjon.', 'error');
    return;
  }
  const button = document.getElementById('save-position');
  button.disabled = true;
  setPositionMessage('Henter posisjon …');
  navigator.geolocation.getCurrentPosition(position => {
    const nameInput = document.getElementById('area-name');
    const visitedAt = new Date().toISOString();
    const name = nameInput.value.trim() || `Dykketokt ${fmtDate(visitedAt)}`;
    const visit = {
      id: `visit-${Date.now()}`,
      lat: position.coords.latitude,
      lon: position.coords.longitude,
      accuracy: position.coords.accuracy,
      visitedAt,
      name
    };
    visits = normalizeVisitHistory([visit, ...visits]);
    persistVisits();
    nameInput.value = '';
    renderVisits();
    renderMap('mission', true);
    document.querySelectorAll('.filter').forEach(item => item.classList.toggle('active', item.dataset.filter === 'mission'));
    setPositionMessage('Posisjonen er lagret på denne enheten.', 'success');
    button.disabled = false;
  }, error => {
    const messages = {
      1: 'Posisjonstilgang ble ikke tillatt.',
      2: 'Posisjonen kunne ikke bestemmes.',
      3: 'Det tok for lang tid å hente posisjonen.'
    };
    setPositionMessage(messages[error.code] || 'Kunne ikke lagre posisjonen.', 'error');
    button.disabled = false;
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}

function showVisit(id) {
  const visit = visits.find(item => item.id === id);
  if (!visit) return;
  activeFilter = 'visits';
  document.querySelectorAll('.filter').forEach(item => item.classList.toggle('active', item.dataset.filter === 'visits'));
  renderMap('visits');
  map.setView([visit.lat, visit.lon], 14);
  document.getElementById('kart').scrollIntoView({ behavior: 'smooth' });
}

function deleteVisit(id) {
  visits = visits.filter(visit => visit.id !== id);
  persistVisits();
  renderVisits();
  renderMap(activeFilter);
  setPositionMessage('Besøket er slettet fra denne enheten.');
}

function setStatus(status) {
  updateClubYearStat();
  const pill = document.getElementById('sync-pill');
  const failed = Object.values(status?.sources || {}).some(source => source.status === 'error');
  pill.className = `sync-pill ${failed ? 'error' : 'ok'}`;
  pill.innerHTML = `<span></span>${failed ? 'Delvis oppdatert' : 'Daglig synk aktiv'}`;
  const clubState = status?.sources?.club_reports;
  document.getElementById('data-note').textContent = clubState?.status === 'error'
    ? 'Klubbkilden svarte ikke ved siste kjøring. Tidligere KSDK-data er beholdt.'
    : `KSDK-data sist synkronisert ${status?.generated_at ? fmtDateTime(status.generated_at) : 'på ukjent tidspunkt'}.`;
}

async function start() {
  visits = loadVisits(localStorage);
  initMap();
  renderVisits();
  try {
    const [geoResponse, statusResponse] = await Promise.all([
      fetch(DATA_URL, { cache: 'no-store' }),
      fetch(STATUS_URL, { cache: 'no-store' })
    ]);
    if (!geoResponse.ok) throw new Error(`Data ${geoResponse.status}`);
    const geo = await geoResponse.json();
    const status = statusResponse.ok ? await statusResponse.json() : {};
    allFeatures = Array.isArray(geo.features) ? geo.features : [];
    renderMap();
    renderFindings();
    setStatus(status);
    scheduleCalendarRefresh();
  } catch (error) {
    renderMap();
    const pill = document.getElementById('sync-pill');
    pill.className = 'sync-pill error';
    pill.innerHTML = '<span></span>KSDK-data utilgjengelig';
    document.getElementById('findings-list').innerHTML = '<p class="data-note">Kunne ikke lese KSDK-datasettet. Tidligere besøkte områder er fortsatt tilgjengelige.</p>';
    console.error(error);
  }

  document.querySelectorAll('.filter').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    renderMap(button.dataset.filter);
  }));
  document.getElementById('save-position').addEventListener('click', saveCurrentPosition);
  document.getElementById('show-last').addEventListener('click', () => visits[0] && showVisit(visits[0].id));
  document.getElementById('visits-list').addEventListener('click', event => {
    const showButton = event.target.closest('[data-show-visit]');
    const deleteButton = event.target.closest('[data-delete-visit]');
    if (showButton) showVisit(showButton.dataset.showVisit);
    if (deleteButton) deleteVisit(deleteButton.dataset.deleteVisit);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateClubYearStat();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    yearFromValue,
    featureYear,
    gearQuantity,
    countClubGearForYear,
    normalizeVisitHistory,
    countVisitedAreas
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') start();
