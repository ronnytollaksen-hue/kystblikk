const state = {
  status: null,
  features: [],
  map: null,
  layer: null,
  mapLayers: null,
  activeBaseLayer: null,
  depthLayer: null,
  seamarkLayer: null,
  markers: new Map(),
  filter: 'Alle',
  yearColors: new Map(),
  selectedCountYears: new Set(),
  yearCounts: new Map()
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const formatNumber = new Intl.NumberFormat('nb-NO');
const formatDate = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric' });

function asDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateText(value) {
  const date = asDate(value);
  return date ? formatDate.format(date) : 'Ikke oppgitt';
}

function depthText(value) {
  return Number.isFinite(Number(value)) ? `${Number(value).toLocaleString('nb-NO')} m` : 'Ikke oppgitt';
}

function uniqueFeatures(features) {
  const byId = new Map();
  features.forEach((feature) => {
    const id = feature.id || feature.properties?.id;
    if (id && !byId.has(id)) byId.set(id, feature);
  });
  return [...byId.values()];
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function setStatus(kind, text) {
  const badge = $('#data-status');
  badge.className = `data-status ${kind}`;
  badge.querySelector('span').textContent = text;
}

function currentYearFeatures() {
  const year = state.status?.current_year || new Date().getFullYear();
  return state.features.filter((feature) => Number(feature.properties.year) === Number(year));
}

function availableYears() {
  return [...new Set([
    ...state.features.map((feature) => Number(feature.properties.year)),
    ...state.yearCounts.keys()
  ].filter(Number.isInteger))].sort((a, b) => b - a);
}

function buildYearColors() {
  const palette = ['#64edc8', '#35c6ef', '#ffd166', '#a99bff', '#ff7c99', '#ff9f5a', '#8bd17c', '#ef88df'];
  state.yearColors = new Map(availableYears().map((year, index) => [year, palette[index % palette.length]]));
}

function yearColor(value) {
  return state.yearColors.get(Number(value)) || '#eefbff';
}

function updateSummary() {
  const current = currentYearFeatures();
  const year = state.status?.current_year || new Date().getFullYear();
  const currentCount = state.yearCounts.get(Number(year));
  $('#year-count').textContent = Number.isFinite(currentCount) ? formatNumber.format(currentCount) : '–';
  $('#year-label').textContent = `Redskaper funnet i ${year}`;
  const latest = current.map((f) => asDate(f.properties.foundDate)).filter(Boolean).sort((a,b) => b-a)[0];
  $('#latest-date').textContent = latest ? formatDate.format(latest) : 'Ikke oppgitt';
  const generated = asDate(state.status?.generated_at);
  $('#updated-at').textContent = generated ? `Data hentet ${formatDate.format(generated)}` : 'Oppdatering: ukjent';
}

function updateBodycount() {
  const total = [...state.selectedCountYears]
    .reduce((sum, year) => sum + Number(state.yearCounts.get(Number(year)) || 0), 0);
  $('#bodycount-count').textContent = formatNumber.format(total);
}

function renderBodycount() {
  const years = [...state.yearCounts.keys()].sort((a, b) => b - a);
  state.selectedCountYears = new Set(years);
  const controls = $('#bodycount-years');
  controls.innerHTML = years.map((year) => `<label class="year-choice">
    <input type="checkbox" value="${year}" checked>
    <span class="year-swatch" style="background:${yearColor(year)}" aria-hidden="true"></span>
    <span>${year}</span>
  </label>`).join('');

  controls.addEventListener('change', (event) => {
    if (!event.target.matches('input[type="checkbox"]')) return;
    const year = Number(event.target.value);
    if (event.target.checked) state.selectedCountYears.add(year);
    else state.selectedCountYears.delete(year);
    updateBodycount();
  });

  $('.bodycount-actions').addEventListener('click', (event) => {
    const action = event.target.closest('button')?.dataset.action;
    if (!action) return;
    const selectAll = action === 'all';
    controls.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      input.checked = selectAll;
    });
    state.selectedCountYears = selectAll ? new Set(years) : new Set();
    updateBodycount();
  });
  updateBodycount();
}

function popupHtml(properties) {
  return `<div class="popup">
    <h3>${escapeHtml(properties.gearDetail || properties.gearGroup)}</h3>
    <dl>
      <div><dt>Funnet</dt><dd>${escapeHtml(dateText(properties.foundDate))}</dd></div>
      <div><dt>Funnår</dt><dd>${escapeHtml(properties.year || 'Ikke oppgitt')}</dd></div>
      <div><dt>Dybde</dt><dd>${escapeHtml(depthText(properties.depthMeters))}</dd></div>
      <div><dt>Bunn</dt><dd>${escapeHtml(properties.seabed || 'Ikke oppgitt')}</dd></div>
    </dl>
  </div>`;
}

function markerStyle(properties) {
  return { radius: 7, color: '#002231', weight: 2, fillColor: yearColor(properties.year), fillOpacity: .92 };
}

function pointCoordinates(feature) {
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const lon = Number(coordinates[0]);
  const lat = Number(coordinates[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
  return [lat, lon];
}

function filteredFeatures() {
  return state.filter === 'Alle'
    ? state.features
    : state.features.filter((feature) => String(feature.properties.year) === String(state.filter));
}

function drawMap({ fit = false } = {}) {
  if (!state.map || !window.L) return;
  if (!state.layer) state.layer = L.layerGroup().addTo(state.map);
  else state.layer.clearLayers();
  state.markers.clear();
  const visible = filteredFeatures().filter(pointCoordinates);
  visible.forEach((feature) => {
    const marker = L.circleMarker(pointCoordinates(feature), markerStyle(feature.properties))
      .bindPopup(popupHtml(feature.properties))
      .addTo(state.layer);
    const id = feature.id || feature.properties?.id;
    if (id) state.markers.set(String(id), marker);
  });
  $('#visible-count').textContent = formatNumber.format(visible.length);
  if (fit && visible.length) {
    const bounds = L.latLngBounds(visible.map(pointCoordinates));
    state.map.fitBounds(bounds.pad(.12), { maxZoom: 12 });
  }
}

function refreshMapSize() {
  if (!state.map) return;
  state.map.invalidateSize({ pan: false });
}

function setLayerVisible(layer, visible) {
  if (!state.map || !layer) return;
  if (visible && !state.map.hasLayer(layer)) layer.addTo(state.map);
  if (!visible && state.map.hasLayer(layer)) state.map.removeLayer(layer);
}

function bindExternalLayerControls(baseLayers) {
  const panel = $('#map-layer-panel');
  if (!panel) return;

  panel.addEventListener('change', (event) => {
    const target = event.target;
    if (target.name === 'base-map') {
      const nextBase = baseLayers[target.value] || baseLayers.street;
      if (state.activeBaseLayer !== nextBase) {
        if (state.activeBaseLayer && state.map.hasLayer(state.activeBaseLayer)) {
          state.map.removeLayer(state.activeBaseLayer);
        }
        state.activeBaseLayer = nextBase.addTo(state.map);
        state.activeBaseLayer.bringToBack();
        $('#gear-map-status').textContent = target.value === 'satellite'
          ? 'Flyfoto, gjennomsiktige dybdekoter og KSDK-funn vises'
          : 'Sjøkart, dybdekoter og KSDK-funn vises';
      }
      return;
    }
    if (target.id === 'toggle-depth') {
      setLayerVisible(state.depthLayer, target.checked);
      $('#depth-opacity').disabled = !target.checked;
    }
    if (target.id === 'toggle-seamarks') setLayerVisible(state.seamarkLayer, target.checked);
    if (target.id === 'toggle-gear') setLayerVisible(state.layer, target.checked);
  });

  const opacity = $('#depth-opacity');
  opacity.addEventListener('input', () => {
    state.depthLayer.setOpacity(Number(opacity.value) / 100);
    $('#depth-opacity-value').textContent = `${opacity.value} %`;
  });
}

function initMap() {
  if (!window.L || !window.KystblikkMapLayers) {
    $('#map').innerHTML = '<p class="map-message">Kartbiblioteket kunne ikke lastes. Prøv å oppdatere siden.</p>';
    return;
  }
  state.map = L.map('map', KystblikkMapLayers.mapOptions({ preferCanvas: true }))
    .setView(KystblikkMapLayers.DEFAULT_CENTER, KystblikkMapLayers.DEFAULT_ZOOM);
  state.mapLayers = KystblikkMapLayers.createDetailedSeaLayers();
  const baseLayers = {
    street: state.mapLayers.base,
    satellite: state.mapLayers.satellite
  };
  state.activeBaseLayer = baseLayers.street.addTo(state.map);
  // Samme gjennomsiktige dybdelag som på Sjøkart. Det heldekkende dybdelaget
  // brukes ikke her, slik at flyfotoet og mulige bunnfarger forblir synlige.
  state.depthLayer = state.mapLayers.depthOverlay.addTo(state.map);
  state.seamarkLayer = state.mapLayers.seamarks.addTo(state.map);
  state.layer = L.layerGroup().addTo(state.map);
  bindExternalLayerControls(baseLayers);
  // Behold Kopervik som første kartutsnitt. Årsfilter og «Siste funn» kan
  // fortsatt flytte/zoome kartet når brukeren ber om det.
  drawMap({ fit: false });
  $('#gear-map-status').textContent = 'Sjøkart, dybdekoter, sjømerker og KSDK-funn lastet';

  // Leaflet measures the container when the map is created. Re-measure after
  // layout and on later responsive changes so tiles and points fill the card.
  requestAnimationFrame(refreshMapSize);
  window.setTimeout(refreshMapSize, 150);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(refreshMapSize);
    observer.observe($('#map'));
    state.resizeObserver = observer;
  } else {
    window.addEventListener('resize', refreshMapSize, { passive: true });
  }
}

function renderLatest() {
  const latest = state.features
    .slice()
    .sort((a,b) => String(b.properties.foundDate).localeCompare(String(a.properties.foundDate)))
    .slice(0, 6);
  const list = $('#latest-list');
  if (!latest.length) {
    list.innerHTML = '<p class="sr-error">Ingen funn er tilgjengelige for året.</p>';
    return;
  }
  list.innerHTML = latest.map((feature) => {
    const p = feature.properties;
    const id = feature.id || p.id;
    return `<button type="button" class="find-card" data-feature-id="${escapeHtml(id)}" aria-label="Vis ${escapeHtml(p.gearDetail || p.gearGroup)} funnet ${escapeHtml(dateText(p.foundDate))} i kartet">
    <span class="date">${escapeHtml(dateText(p.foundDate))}</span>
    <h3>${escapeHtml(p.gearDetail || p.gearGroup)}</h3>
    <dl>
      <div><dt>Dybde</dt><dd>${escapeHtml(depthText(p.depthMeters))}</dd></div>
      <div><dt>Bunnforhold</dt><dd>${escapeHtml(p.seabed || 'Ikke oppgitt')}</dd></div>
    </dl>
    <span class="card-action">Vis i kart <span aria-hidden="true">→</span></span>
  </button>`;
  }).join('');
}

function setFilter(value, { fit = false } = {}) {
  state.filter = String(value);
  $$('.filter').forEach((item) => {
    const active = item.dataset.filter === state.filter;
    item.classList.toggle('active', active);
    item.setAttribute('aria-pressed', String(active));
  });
  drawMap({ fit });
}

function renderYearFilters() {
  const bar = $('#year-filters');
  const buttons = [
    '<button class="filter active" type="button" data-filter="Alle" aria-pressed="true">Alle år</button>',
    ...availableYears().map((year) => `<button class="filter" type="button" data-filter="${year}" aria-pressed="false"><span class="year-swatch" style="background:${yearColor(year)}" aria-hidden="true"></span>${year}</button>`)
  ];
  bar.innerHTML = buttons.join('');
  bar.addEventListener('click', (event) => {
    const button = event.target.closest('.filter');
    if (button && bar.contains(button)) setFilter(button.dataset.filter, { fit: true });
  });
}

function focusFeature(featureId) {
  const feature = state.features.find((item) => String(item.id || item.properties?.id) === String(featureId));
  const coordinates = pointCoordinates(feature);
  if (!feature || !coordinates || !state.map) return;

  // Et valg fra «Siste funn» skal alltid kunne vises, også dersom brukeren
  // nettopp har slått av KSDK-laget i lagpanelet.
  const gearToggle = $('#toggle-gear');
  if (gearToggle) gearToggle.checked = true;
  setLayerVisible(state.layer, true);
  setFilter(String(feature.properties.year), { fit: false });
  $('#kart').scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start'
  });
  refreshMapSize();

  const openSelectedPopup = () => state.markers.get(String(featureId))?.openPopup();
  state.map.once('moveend', openSelectedPopup);
  state.map.flyTo(coordinates, 16, { duration: .8 });
  window.setTimeout(openSelectedPopup, 900);
}

function bindLatest() {
  $('#latest-list').addEventListener('click', (event) => {
    const card = event.target.closest('.find-card');
    if (card) focusFeature(card.dataset.featureId);
  });
}

function gearConfigurationValid(config) {
  return Boolean(
    config?.enabled === true
    && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(String(config.supabaseUrl || ''))
    && /^[a-z0-9-]+$/i.test(String(config.functionName || ''))
  );
}

function gearEndpoint(config) {
  return `${config.supabaseUrl}/functions/v1/${config.functionName}`;
}

async function fetchGearData(config, view, fetcher = fetch) {
  if (!gearConfigurationValid(config)) throw new Error('Supabase-oppsettet for Redskapsfunn er ugyldig');
  if (!['counts', 'map'].includes(view)) throw new Error('Ukjent Redskapsfunn-visning');
  const url = new URL(gearEndpoint(config));
  url.searchParams.set('view', view);
  const response = await fetcher(url.toString(), {
    method: 'GET', headers: { Accept: 'application/json' }, cache: 'default', credentials: 'omit'
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) { throw new Error('Supabase svarte med ugyldige data'); }
  if (!response.ok) throw new Error(data.message || `HTTP ${response.status}`);
  const valid = view === 'counts'
    ? Array.isArray(data.year_counts)
    : Array.isArray(data.features);
  if (!valid) throw new Error(view === 'counts'
    ? 'Supabase-svaret mangler årstellinger'
    : 'Supabase-svaret mangler kartfunn');
  return data;
}

async function load() {
  bindLatest();
  bindClubLeaderboardToggle();
  loadClubLeaderboard();
  const config = window.KYSTBLIKK_GEAR_CONFIG;
  const countRequest = fetchGearData(config, 'counts')
    .then((data) => ({ data }), (error) => ({ error }));
  const mapRequest = fetchGearData(config, 'map')
    .then((data) => ({ data }), (error) => ({ error }));

  const countResult = await countRequest;
  if (countResult.error) {
    console.error(countResult.error);
    state.yearCounts = new Map();
    state.status = { current_year: new Date().getFullYear(), generated_at: null };
    updateSummary();
    renderBodycount();
    setStatus('loading', 'Henter kartfunn …');
  } else {
    const countData = countResult.data;
    state.status = {
      current_year: Number(countData.current_year) || new Date().getFullYear(),
      generated_at: countData.generated_at || null
    };
    state.yearCounts = new Map(countData.year_counts
      .map((row) => [Number(row.year), Number(row.total)])
      .filter(([year, total]) => Number.isInteger(year) && Number.isFinite(total) && total >= 0));
    buildYearColors();
    updateSummary();
    renderBodycount();
    setStatus('loading', 'Årstelling lastet · henter kartfunn …');
  }

  try {
    const mapResult = await mapRequest;
    if (mapResult.error) throw mapResult.error;
    const mapData = mapResult.data;
    state.features = uniqueFeatures(mapData.features);
    if (!state.features.length) throw new Error('Supabase returnerte ingen kartfunn');
    if (mapData.current_year) state.status.current_year = Number(mapData.current_year);
    if (mapData.generated_at) state.status.generated_at = mapData.generated_at;
    buildYearColors();
    updateSummary();
    renderYearFilters();
    renderLatest();
    initMap();
    const years = availableYears();
    const countNote = countResult.error ? ' · årstelling utilgjengelig' : '';
    setStatus('ok', `${formatNumber.format(state.features.length)} funn fordelt på ${formatNumber.format(years.length)} år${countNote}`);
  } catch (error) {
    console.error(error);
    setStatus('error', 'Data utilgjengelig');
    $('#map').innerHTML = '<p class="map-message">Funnene kunne ikke lastes akkurat nå.</p>';
    $('#latest-list').innerHTML = '<p class="sr-error">Dataene kunne ikke lastes. Prøv igjen senere.</p>';
  }
}

function normalizedClubName(value) {
  return String(value ?? '').toLowerCase().replaceAll('ø', 'o').replaceAll('å', 'a').replaceAll('æ', 'ae').replace(/[^a-z0-9]+/g, ' ').trim();
}

function formatClubDifference(value) {
  return formatNumber.format(Math.max(0, Number(value) || 0));
}

function renderClubLeaderboard(rows, year) {
  $('#club-leaderboard-period').textContent = 'Antall funnede redskaper · ' + year;
  const chart = $('#club-chart-list');
  const tableBody = $('#club-table-body');
  const status = $('#club-ksdk-status');
  const note = $('#club-leaderboard-note');
  const ranked = rows
    .filter((row) => {
      const club = normalizedClubName(row.club_name);
      return club && club !== 'for havet' && club !== 'ukjent'
        && Number.isFinite(Number(row.total)) && Number(row.total) >= 0;
    })
    .map((row) => ({ name: String(row.club_name).trim(), total: Number(row.total) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'nb'));
  const ksdkIndex = ranked.findIndex((row) => normalizedClubName(row.name).includes('karmoy sportsdykker'));
  if (!ranked.length || ksdkIndex < 0) throw new Error('Klubbrangeringen mangler gyldige tall eller KSDK');

  const topTen = ranked.slice(0, 10);
  const maxTotal = Math.max(1, topTen[0]?.total || 0);
  chart.innerHTML = topTen.map((club, index) => {
    const rank = index + 1;
    const isKsdk = normalizedClubName(club.name).includes('karmoy sportsdykker');
    const gap = rank === 1 ? 'Flest funn' : formatClubDifference(topTen[index - 1].total - club.total) + ' bak nr. ' + (rank - 1);
    const width = Math.max(club.total > 0 ? 2 : 0, club.total / maxTotal * 100);
    return '<li class="club-bar-row' + (isKsdk ? ' is-ksdk' : '') + '">' +
      '<div class="club-bar-label"><span class="club-bar-rank">' + rank + '</span>' +
      '<strong class="club-bar-name" title="' + escapeHtml(club.name) + '">' + escapeHtml(club.name) + '</strong>' +
      '<span class="club-bar-total">' + formatNumber.format(club.total) + '</span></div>' +
      '<div class="club-bar-track" role="img" aria-label="' + escapeHtml(club.name) + ': ' + formatNumber.format(club.total) + ' funn">' +
      '<span style="width:' + width + '%"></span></div><small class="club-bar-gap">' + gap + '</small></li>';
  }).join('');

  tableBody.innerHTML = topTen.map((club, index) => {
    const rank = index + 1;
    const isKsdk = normalizedClubName(club.name).includes('karmoy sportsdykker');
    const gap = rank === 1 ? 'Leder' : formatClubDifference(topTen[index - 1].total - club.total);
    return '<tr' + (isKsdk ? ' class="is-ksdk"' : '') + '><td>' + rank + '</td><th scope="row">' +
      escapeHtml(club.name) + (isKsdk ? '<span class="club-ksdk-tag">KSDK</span>' : '') +
      '</th><td>' + formatNumber.format(club.total) + '</td><td>' + gap + '</td></tr>';
  }).join('');

  const ksdk = ranked[ksdkIndex];
  const ksdkRank = ksdkIndex + 1;
  const ksdkGap = ksdkRank > 10
    ? ' · ' + formatClubDifference(topTen[9].total - ksdk.total) + ' bak topp 10'
    : '';
  status.innerHTML = '<strong>KSDK er nr. ' + ksdkRank + '</strong><span>' +
    formatNumber.format(ksdk.total) + ' redskap i ' + year + ksdkGap + '</span>';
  status.classList.toggle('is-top-ten', ksdkRank <= 10);
  if (ksdkRank <= 10) status.querySelector('strong').textContent += ' · markert med turkis';
  note.textContent = 'Kilde: Fiskeridirektoratets funnstatistikk · ' + year + '. KSDK er markert med turkis.';
}

function bindClubLeaderboardToggle() {
  const buttons = [...document.querySelectorAll('[data-club-view]')];
  const chart = $('#club-chart-view');
  const table = $('#club-table-view');
  buttons.forEach((button) => button.addEventListener('click', () => {
    const showTable = button.dataset.clubView === 'table';
    chart.hidden = showTable;
    table.hidden = !showTable;
    buttons.forEach((item) => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
  }));
}

async function loadClubLeaderboard() {
  const status = $('#club-ksdk-status');
  try {
    const config = window.KYSTBLIKK_SUPABASE;
    if (!config?.url || !config?.publishableKey) throw new Error('Supabase-lesetilgang mangler');
    const year = new Date().getFullYear();
    const endpoint = new URL(config.url + '/rest/v1/fiskeridir_club_gear_counts');
    endpoint.search = new URLSearchParams({
      select: 'club_name,total',
      year: 'eq.' + year,
      order: 'total.desc',
      limit: '1000'
    }).toString();
    const response = await fetch(endpoint, {
      headers: { apikey: config.publishableKey, Authorization: 'Bearer ' + config.publishableKey }
    });
    if (!response.ok) throw new Error('Klubbrangeringen kunne ikke hentes');
    renderClubLeaderboard(await response.json(), year);
  } catch (error) {
    console.error(error);
    status.textContent = 'Klubbrangeringen er ikke tilgjengelig akkurat nå.';
    $('#club-podium').innerHTML = '';
    $('#club-rank-list').innerHTML = '';
    $('#club-leaderboard-note').textContent = 'Prøv å laste siden på nytt senere.';
  }
}

document.addEventListener('DOMContentLoaded', load);
