const SOURCE_URL = 'https://www.mattilsynet.no/mat-og-drikke/forbrukere/blaskjellvarsel';
const $ = selector => document.querySelector(selector);
const state = { data: null, region: 'all', search: '' };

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
  const label = sourceLabel ? sourceLabel.charAt(0).toLocaleUpperCase('nb-NO') + sourceLabel.slice(1) : 'Uavklart';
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
      <td><strong>${escapeHtml(location.municipality)} – ${escapeHtml(location.station)}</strong><small>${escapeHtml(location.species)}</small></td>
      <td>${location.region}</td>
      <td><span class="status-chip ${status.key}">${escapeHtml(status.label)}</span><small>${escapeHtml(status.detail)}</small></td>
      <td>${escapeHtml(formatDate(location.sample_date))}</td>
      <td><a href="${sourceLink(location)}" target="_blank" rel="noopener noreferrer" aria-label="Åpne ${escapeHtml(location.station)} hos Mattilsynet">Åpne ↗</a></td>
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
