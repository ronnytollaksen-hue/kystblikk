const SOURCE_URL = 'https://www.mattilsynet.no/mat-og-drikke/forbrukere/blaskjellvarsel';
const $ = selector => document.querySelector(selector);
const state = { data: null, region: 'all', search: '' };

function formatDate(value) {
  if (!value) return 'Ingen gyldig prøve';
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return 'Ukjent dato';
  return new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Oslo' }).format(date);
}

function resolveStatus(location, now = new Date()) {
  if (!location.sample_date || location.status === 'not_measured') {
    return { key: 'not-measured', label: 'Ikke målt', detail: 'Ingen gyldig prøve' };
  }
  const validUntil = location.valid_until ? new Date(`${location.valid_until}T23:59:59Z`) : null;
  if (!validUntil || Number.isNaN(validUntil.getTime()) || validUntil < now) {
    return { key: 'expired', label: 'Utløpt', detail: `Prøve fra ${formatDate(location.sample_date)}` };
  }
  if (location.status === 'safe') return { key: 'safe', label: 'Kan spises', detail: `Gyldig til ${formatDate(location.valid_until)}` };
  if (location.status === 'avoid') return { key: 'avoid', label: 'Ikke spis', detail: `Gyldig til ${formatDate(location.valid_until)}` };
  return { key: 'unknown', label: 'Uavklart', detail: 'Kontroller Mattilsynet' };
}

function sourceLink(location) {
  const url = new URL(SOURCE_URL);
  url.searchParams.set('bId', location.source_id);
  return url.toString();
}

function renderRows() {
  const body = $('#station-rows');
  if (!body || !state.data) return;
  const query = state.search.trim().toLocaleLowerCase('nb-NO');
  const rows = state.data.locations.filter(location => {
    const matchesRegion = state.region === 'all' || location.region === state.region;
    const haystack = `${location.municipality} ${location.station}`.toLocaleLowerCase('nb-NO');
    return matchesRegion && (!query || haystack.includes(query));
  });
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="5">Ingen målesteder passer med filteret.</td></tr>';
    return;
  }
  body.innerHTML = rows.map(location => {
    const status = resolveStatus(location);
    return `<tr>
      <td><strong>${location.municipality} – ${location.station}</strong><small>${location.species}</small></td>
      <td>${location.region}</td>
      <td><span class="status-chip ${status.key}">${status.label}</span><small>${status.detail}</small></td>
      <td>${formatDate(location.sample_date)}</td>
      <td><a href="${sourceLink(location)}" target="_blank" rel="noopener noreferrer" aria-label="Åpne ${location.station} hos Mattilsynet">Åpne ↗</a></td>
    </tr>`;
  }).join('');
}

function initialiseFilters() {
  const regionFilter = $('#region-filter');
  const regions = [...new Set(state.data.locations.map(location => location.region))];
  regions.forEach(region => {
    const option = document.createElement('option');
    option.value = region;
    option.textContent = region;
    regionFilter.append(option);
  });
  regionFilter.addEventListener('change', event => { state.region = event.target.value; renderRows(); });
  $('#station-search').addEventListener('input', event => { state.search = event.target.value; renderRows(); });
}

function markLoaded(data) {
  $('#station-count').textContent = `${data.locations.length} målesteder`;
  $('#season-message').textContent = data.source.season_message;
  $('#snapshot-date').textContent = `Kontrollert: ${new Intl.DateTimeFormat('nb-NO', { dateStyle: 'long', timeZone: 'Europe/Oslo' }).format(new Date(data.source.checked_at))}`;
  const badge = $('#shellfish-data-status');
  badge?.classList.add('error');
  const badgeText = badge?.querySelector('span');
  if (badgeText) badgeText.textContent = 'Reserveoversikt';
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
    renderRows();
  } catch (error) {
    const body = $('#station-rows');
    if (body) body.innerHTML = '<tr><td colspan="5">Reserveoversikten kunne ikke lastes. Åpne Mattilsynets livevarsel.</td></tr>';
    const badge = $('#shellfish-data-status');
    badge?.classList.add('error');
    const badgeText = badge?.querySelector('span');
    if (badgeText) badgeText.textContent = 'Data mangler';
  }
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', loadShellfishStatus);
if (typeof module !== 'undefined') module.exports = { formatDate, resolveStatus, sourceLink };
