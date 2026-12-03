const SOURCE_URL = 'https://www.mattilsynet.no/mat-og-drikke/forbrukere/blaskjellvarsel';
const $ = selector => document.querySelector(selector);
const state = { data: null, region: 'Vestlandet', search: '', map: null, markerLayer: null };

function formatDate(value) {
  if (!value) return 'Ikke oppgitt i varselet';
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return 'Ukjent dato';
  return new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Oslo' }).format(date);
}

function resolveStatus(location, now = new Date()) {
  const checkedAt = new Date(state.data?.source?.checked_at || '').getTime();
  if (!Number.isFinite(checkedAt) || now.getTime() - checkedAt > 8 * 24 * 60 * 60 * 1000) {
    const checkedText = Number.isFinite(checkedAt) ? formatDate(new Date(checkedAt).toISOString().slice(0, 10)) : 'ukjent dato';
    return { key: 'expired', label: 'Utdatert data', detail: 'Sist hentet ' + checkedText + ' · kontroller originalvarselet' };
  }
  if (location.status === 'not_measured') {
    return { key: 'not-measured', label: 'Ikke målt', detail: 'Ingen gyldig prøve' };
  }
  const sourceLabel = String(location.status_text || '').trim();
  const normalizedLabel = sourceLabel.toLocaleLowerCase('nb-NO');
  const label = sourceLabel ? sourceLabel.charAt(0).toLocaleUpperCase('nb-NO') + sourceLabel.slice(1) : 'Uavklart';
  if (location.status === 'caution' || (location.status === 'avoid' && normalizedLabel.includes('begrens inntaket'))) {
    return { key: 'caution', label: sourceLabel || 'Begrens inntaket', detail: location.sample_date ? 'Prøve fra ' + formatDate(location.sample_date) : 'Følg Mattilsynets råd' };
  }
  if (location.status === 'safe') {
    return { key: 'safe', label, detail: location.sample_date ? 'Prøve fra ' + formatDate(location.sample_date) : 'Mattilsynet oppgir ikke prøvedato her' };
  }
  if (location.status === 'avoid') {
    return { key: 'avoid', label, detail: location.sample_date ? 'Prøve fra ' + formatDate(location.sample_date) : 'Følg Mattilsynets råd' };
  }
  return { key: 'unknown', label, detail: 'Se Mattilsynets originalvarsel' };
}

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function sourceLink(location) {
  const url = new URL(SOURCE_URL);
  url.searchParams.set('bId', location.source_id);
  return url.toString();
}

function filteredLocations() {
  if (!state.data) return [];
  const query = state.search.trim().toLocaleLowerCase('nb-NO');
  return state.data.locations.filter(location => {
    const matchesRegion = state.region === 'all' || location.region === state.region;
    const haystack = `${location.municipality} ${location.station}`.toLocaleLowerCase('nb-NO');
    return matchesRegion && (!query || haystack.includes(query));
  });
}

function coordinatesOf(location) {
  if (location.latitude == null || location.longitude == null) return null;
  const lat = Number(location.latitude);
  const lon = Number(location.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lat, lon];
}

function markerIcon(statusKey) {
  const label = statusKey === 'safe' ? 'Kan spises'
    : statusKey === 'caution' ? 'Begrens inntaket'
      : statusKey === 'avoid' ? 'Ikke spis'
        : statusKey === 'not-measured' ? 'Ikke målt'
          : statusKey === 'expired' ? 'Utdatert data' : 'Uavklart status';
  const svg = `<svg class="shellfish-marker-shell ${statusKey}" viewBox="0 0 38 42" role="img" aria-label="${label}">
    <path d="M19 3 C11 3 5 8 3.5 16 C2.2 23 6.1 31.1 14.1 37.1 C16 38.5 18 37.7 19 35.7 C20 37.7 22 38.5 23.9 37.1 C31.9 31.1 35.8 23 34.5 16 C33 8 27 3 19 3Z" fill="var(--shell-fill)" stroke="#002231" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M19 6V35 M12.5 8.5L17 35 M25.5 8.5L21 35 M7.6 14L15 34 M30.4 14L23 34" fill="none" stroke="#f4fff9" stroke-opacity=".82" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M10 29 C13 32 16 33 19 32 C22 33 25 32 28 29" fill="none" stroke="#002231" stroke-opacity=".52" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;
  return L.divIcon({
    className: 'shellfish-marker-icon',
    html: svg,
    iconSize: [38, 42],
    iconAnchor: [19, 37],
    popupAnchor: [0, -34]
  });
}

function popupHtml(location, status) {
  return `<div class="shellfish-popup">
    <h3>${escapeHtml(location.municipality)} – ${escapeHtml(location.station)}</h3>
    <span class="status-chip ${status.key}">${escapeHtml(status.label)}</span>
    <p>${escapeHtml(location.species)} · ${escapeHtml(status.detail)}</p>
    ${location.sample_date ? `<p>Prøvedato: ${escapeHtml(formatDate(location.sample_date))}</p>` : ''}
    <a href="${escapeHtml(sourceLink(location))}" target="_blank" rel="noopener noreferrer">Åpne hos Mattilsynet ↗</a>
  </div>`;
}

function initializeMap() {
  const element = $('#station-map');
  if (!element) return false;
  if (!window.L || !window.KystblikkMapLayers) {
    element.innerHTML = '<p class="map-message">Kartbiblioteket kunne ikke lastes. Målestedene vises i listen nedenfor.</p>';
    return false;
  }
  state.map = L.map('station-map', KystblikkMapLayers.mapOptions({ preferCanvas: true }))
    .setView([60.4, 6.8], 6);
  KystblikkMapLayers.createBaseLayer().addTo(state.map);
  state.markerLayer = L.layerGroup().addTo(state.map);
  requestAnimationFrame(() => state.map.invalidateSize({ pan: false }));
  return true;
}

function renderMap() {
  if (!state.map || !state.markerLayer) return;
  state.markerLayer.clearLayers();
  const locations = filteredLocations();
  const points = [];
  let markerCount = 0;
  locations.forEach(location => {
    const coordinates = coordinatesOf(location);
    if (!coordinates) return;
    const status = resolveStatus(location);
    const marker = L.marker(coordinates, {
      icon: markerIcon(status.key),
      title: `${location.station}: ${status.label}`,
      alt: `${location.station}: ${status.label}`
    }).bindPopup(popupHtml(location, status), { maxWidth: 280 });
    marker.addTo(state.markerLayer);
    points.push(coordinates);
    markerCount += 1;
  });

  const regionName = state.region === 'all' ? 'alle områder' : state.region;
  $('#map-station-count').textContent = markerCount === locations.length
    ? `${markerCount} målesteder på kartet · ${regionName}`
    : `${markerCount} av ${locations.length} målesteder har kartpunkt · ${regionName}`;

  if (state.region === 'Vestlandet' && !state.search.trim()) {
    // Start med Karmøy og Ryfylke som fokus, men behold et regionalt utsnitt.
    state.map.setView([59.3, 5.2], 7.5);
  } else if (points.length === 1) {
    state.map.setView(points[0], 11);
  } else if (points.length > 1) {
    state.map.fitBounds(L.latLngBounds(points).pad(.15), { maxZoom: 9 });
  } else {
    state.map.setView([60.4, 6.8], 6);
  }
  requestAnimationFrame(() => state.map.invalidateSize({ pan: false }));
}

function renderRows() {
  const body = $('#station-rows');
  if (!body || !state.data) return;
  const rows = filteredLocations();
  $('#list-station-count').textContent = `${rows.length} målesteder`;
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="5">Ingen målesteder passer med filteret.</td></tr>';
    return;
  }
  body.innerHTML = rows.map(location => {
    const status = resolveStatus(location);
    return `<tr>
      <td><strong>${escapeHtml(location.municipality)} – ${escapeHtml(location.station)}</strong><small>${escapeHtml(location.species)}</small></td>
      <td>${escapeHtml(location.region)}</td>
      <td><span class="status-chip ${status.key}">${escapeHtml(status.label)}</span><small>${escapeHtml(status.detail)}</small></td>
      <td>${escapeHtml(formatDate(location.sample_date))}</td>
      <td><a href="${escapeHtml(sourceLink(location))}" target="_blank" rel="noopener noreferrer" aria-label="Åpne ${escapeHtml(location.station)} hos Mattilsynet">Åpne ↗</a></td>
    </tr>`;
  }).join('');
}

function initialiseFilters() {
  const regionFilter = $('#region-filter');
  const regions = [...new Set(state.data.locations.map(location => location.region))];
  const orderedRegions = ['Vestlandet', ...regions.filter(region => region !== 'Vestlandet').sort((a, b) => a.localeCompare(b, 'nb-NO'))];
  regionFilter.innerHTML = '<option value="all">Alle områder</option>' + orderedRegions
    .map(region => `<option value="${escapeHtml(region)}">${escapeHtml(region)}</option>`).join('');
  regionFilter.value = state.region;
  regionFilter.addEventListener('change', event => {
    state.region = event.target.value;
    renderRows();
    renderMap();
  });
  $('#station-search').addEventListener('input', event => {
    state.search = event.target.value;
    renderRows();
    renderMap();
  });
}

function markLoaded(data) {
  $('#station-count').textContent = `${data.locations.length} målesteder`;
  $('#season-message').textContent = data.source.season_message || 'Se Mattilsynets livevarsel for sesongstatus.';
  const checkedAt = new Date(data.source.checked_at || '');
  const validCheckedAt = Number.isFinite(checkedAt.getTime());
  $('#snapshot-date').textContent = validCheckedAt
    ? `Sist hentet: ${new Intl.DateTimeFormat('nb-NO', { dateStyle: 'long', timeZone: 'Europe/Oslo' }).format(checkedAt)}`
    : 'Sist hentet: ukjent dato';
  const stale = !validCheckedAt || Date.now() - checkedAt.getTime() > 8 * 24 * 60 * 60 * 1000;
  const badge = $('#shellfish-data-status');
  badge?.classList.toggle('error', stale);
  badge?.classList.toggle('ok', !stale);
  const badgeText = badge?.querySelector('span');
  if (badgeText) badgeText.textContent = stale ? 'Utdatert data' : 'Hentet fra Mattilsynet';
}

async function loadShellfishStatus() {
  try {
    const response = await fetch('data/shellfish-status.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.locations) || !data.source?.checked_at) throw new Error('Uventet dataformat');
    state.data = data;
    markLoaded(data);
    initialiseFilters();
    if (initializeMap()) {
      renderMap();
      renderRows();
    } else {
      renderRows();
    }
  } catch (error) {
    const body = $('#station-rows');
    if (body) body.innerHTML = '<tr><td colspan="5">Reserveoversikten kunne ikke lastes. Åpne Mattilsynets livevarsel.</td></tr>';
    const badge = $('#shellfish-data-status');
    badge?.classList.add('error');
    const badgeText = badge?.querySelector('span');
    if (badgeText) badgeText.textContent = 'Data mangler';
    const mapCount = $('#map-station-count');
    if (mapCount) mapCount.textContent = 'Målestedene kunne ikke lastes';
  }
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', loadShellfishStatus);
if (typeof module !== 'undefined') module.exports = { formatDate, resolveStatus, sourceLink };
