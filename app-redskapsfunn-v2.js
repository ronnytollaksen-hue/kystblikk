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
  const currentCount = state.yearCounts.get(Number(year)) ?? current.length;
  $('#year-count').textContent = formatNumber.format(currentCount);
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
  const years = availableYears();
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
  if (state.map) { drawMap({ fit: false }); return; }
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
  state.depthLayer = state.mapLayers.depthOverlay;
  state.seamarkLayer = state.mapLayers.seamarks;
  if ($('#toggle-depth').checked) state.depthLayer.addTo(state.map);
  if ($('#toggle-seamarks').checked) state.seamarkLayer.addTo(state.map);
  state.layer = L.layerGroup().addTo(state.map);
  bindExternalLayerControls(baseLayers);
  // Behold Kopervik som første kartutsnitt. Årsfilter og «Siste funn» kan
  // fortsatt flytte/zoome kartet når brukeren ber om det.
  drawMap({ fit: false });
  $('#gear-map-status').textContent = 'Sjøkart og KSDK-funn lastet. Dybdekoter og sjømerker kan slås på ved behov.';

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

function scheduleMapInit() {
  const mapElement = $('#map');
  if (!('IntersectionObserver' in window)) { initMap(); return; }
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    initMap();
  }, { rootMargin: '240px 0px' });
  observer.observe(mapElement);
  state.mapInitObserver = observer;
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
  if (!feature || !coordinates) return;
  if (!state.map) initMap();
  if (!state.map) return;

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

async function fetchGearData(config, fetcher = fetch) {
  if (!gearConfigurationValid(config)) throw new Error('Supabase-oppsettet for Redskapsfunn er ugyldig');
  const response = await fetcher(gearEndpoint(config), {
    method: 'GET', headers: { Accept: 'application/json' }, cache: 'default', credentials: 'omit'
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) { throw new Error('Supabase svarte med ugyldige data'); }
  if (!response.ok) throw new Error(data.message || `HTTP ${response.status}`);
  if (!Array.isArray(data.features) || !Array.isArray(data.year_counts)) {
    throw new Error('Supabase-svaret mangler kartfunn eller årstellinger');
  }
  return data;
}

async function load() {
  bindLatest();
  try {
    const data = await fetchGearData(window.KYSTBLIKK_GEAR_CONFIG);
    state.status = {
      current_year: Number(data.current_year) || new Date().getFullYear(),
      generated_at: data.generated_at || null
    };
    state.features = uniqueFeatures(data.features);
    state.yearCounts = new Map(data.year_counts
      .map((row) => [Number(row.year), Number(row.total)])
      .filter(([year, total]) => Number.isInteger(year) && Number.isFinite(total) && total >= 0));
    if (!state.features.length || !state.yearCounts.size) throw new Error('Supabase returnerte ingen KSDK-data');
    buildYearColors();
    updateSummary();
    renderBodycount();
    renderYearFilters();
    renderLatest();
    scheduleMapInit();
    const years = availableYears();
    setStatus('ok', `${formatNumber.format(state.features.length)} funn fordelt på ${formatNumber.format(years.length)} år`);
  } catch (error) {
    console.error(error);
    setStatus('error', 'Data utilgjengelig');
    $('#map').innerHTML = '<p class="map-message">Funnene kunne ikke lastes akkurat nå.</p>';
    $('#latest-list').innerHTML = '<p class="sr-error">Dataene kunne ikke lastes. Prøv igjen senere.</p>';
  }
}

document.addEventListener('DOMContentLoaded', load);
