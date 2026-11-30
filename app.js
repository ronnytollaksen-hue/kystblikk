const DATA_URL = 'data/gear.geojson';
const STATUS_URL = 'data/status.json';

let allFeatures = [];
let markers = [];
let map;
let midnightTimer;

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
    .filter(feature => (
      feature?.properties?.source_kind === 'club_report' && featureYear(feature) === year
    ))
    .reduce((total, feature) => total + gearQuantity(feature.properties?.quantity), 0);
}

function updateClubYearStat(now = new Date()) {
  const year = now.getFullYear();
  const count = countClubGearForYear(allFeatures, year);
  const countElement = document.getElementById('club-count');
  const labelElement = document.getElementById('club-count-label');

  if (countElement) countElement.textContent = new Intl.NumberFormat('no-NO').format(count);
  if (labelElement) labelElement.textContent = `Redskaper funnet av KSDK i ${year}`;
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

function markerIcon(kind) {
  const color = kind === 'club_report' ? '#63f1c8' : '#ffd166';
  return L.divIcon({
    className: '',
    html: `<span style="display:block;width:16px;height:16px;border:3px solid #062033;border-radius:50%;background:${color};box-shadow:0 0 0 5px ${color}35,0 4px 14px #0008"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8]
  });
}

function renderMap(filter = 'all') {
  markers.forEach(marker => marker.remove());
  markers = [];
  const located = allFeatures.filter(feature => (
    feature.geometry?.type === 'Point' &&
    Array.isArray(feature.geometry.coordinates) &&
    (filter === 'all' || feature.properties.source_kind === filter)
  ));

  located.forEach(feature => {
    const [lon, lat] = feature.geometry.coordinates;
    const properties = feature.properties || {};
    const marker = L.marker([lat, lon], { icon: markerIcon(properties.source_kind) })
      .bindPopup(`<strong>${esc(properties.gear_type || properties.title || 'Redskapsfunn')}</strong><br>${esc(properties.club || properties.source_label || properties.source || '')}<br><small>${esc(fmtDate(properties.date))}</small>`)
      .addTo(map);
    markers.push(marker);
  });

  document.getElementById('map-empty').hidden = located.length > 0;
  if (located.length && located.length <= 50) {
    const group = L.featureGroup(markers);
    map.fitBounds(group.getBounds().pad(.2), { maxZoom: 11 });
  } else {
    map.setView([59.28, 5.30], 9);
  }
}

function renderFindings() {
  const list = document.getElementById('findings-list');
  const sorted = [...allFeatures]
    .sort((a, b) => String(b.properties?.date || '').localeCompare(String(a.properties?.date || '')))
    .slice(0, 12);

  if (!sorted.length) {
    list.innerHTML = '<p class="data-note">Ingen registreringer er lastet inn ennå. Se synkroniseringsstatusen.</p>';
    return;
  }

  list.innerHTML = sorted.map(feature => {
    const properties = feature.properties || {};
    const isClub = properties.source_kind === 'club_report';
    const quantity = properties.quantity && Number(properties.quantity) > 1
      ? ` · ${esc(properties.quantity)} stk.`
      : '';
    const source = isClub
      ? (properties.club || 'Karmøy Sportsdykker Klubb')
      : (properties.source_layer || 'Fiskeridirektoratet');

    return `<article class="finding"><span class="finding-mark ${isClub ? 'club' : 'official'}">${isClub ? 'K' : 'F'}</span><div><h3>${esc(properties.gear_type || properties.title || 'Redskapsfunn')}${quantity}</h3><p>${esc(source)}</p></div><time>${esc(fmtDate(properties.date))}</time></article>`;
  }).join('');
}

function setStatus(status) {
  const official = allFeatures.filter(feature => feature.properties?.source_kind === 'official_cleanup').length;
  updateClubYearStat();
  document.getElementById('official-count').textContent = new Intl.NumberFormat('no-NO').format(official);
  document.getElementById('last-update').textContent = status?.generated_at ? fmtDate(status.generated_at) : 'Ukjent';

  const pill = document.getElementById('sync-pill');
  const failed = Object.values(status?.sources || {}).some(source => source.status === 'error');
  pill.className = `sync-pill ${failed ? 'error' : 'ok'}`;
  pill.innerHTML = `<span></span>${failed ? 'Delvis oppdatert' : 'Daglig synk aktiv'}`;

  const clubState = status?.sources?.club_reports;
  document.getElementById('data-note').textContent = clubState?.status === 'error'
    ? 'Klubbkilden svarte ikke ved siste kjøring. Tidligere data er beholdt.'
    : 'Kilder: Fiskeridirektoratet og publisert statistikk fra Fritidsfiskeappen. Data brukes under NLOD der det gjelder.';
}

async function start() {
  initMap();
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
    const pill = document.getElementById('sync-pill');
    pill.className = 'sync-pill error';
    pill.innerHTML = '<span></span>Data utilgjengelig';
    document.getElementById('findings-list').innerHTML = '<p class="data-note">Kunne ikke lese datasettet. Kjør oppdateringsskriptet først.</p>';
    document.getElementById('map-empty').hidden = false;
    console.error(error);
  }

  document.querySelectorAll('.filter').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    renderMap(button.dataset.filter);
  }));

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateClubYearStat();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { yearFromValue, featureYear, gearQuantity, countClubGearForYear };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') start();
