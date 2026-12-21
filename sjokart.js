const PLACES_KEY = 'kystblikk-places-v1';
const SOURCE_TIMEOUT_MS = 15000;
const $ = (selector) => document.querySelector(selector);
let map;
let userMarker;
let activeBaseLayer;
let depthLayer;
let seamarkLayer;
let wreckLayer;
let placeLayer;
let webcamLayer;
let webcamBoundsFitted = false;
let windOverlay;
let visibilityLayer;
let chlorophyllLayer;
let visibilityDraftMarker;
let visibilitySelectingLocation = false;
let visibilityDialogClosingForPick = false;
let visibilitySelectedLocation = null;
let visibilityReports = [];
let visibilityFetchedAt = 0;
let visibilityFetchPromise = null;

const sourceState = {
  base: { label: 'Grunnkart', loaded: false, finished: false, errors: 0 },
  depth: { label: 'Dybdedata', loaded: false, finished: false, errors: 0 },
  seamarks: { label: 'Sjømerker', loaded: false, finished: false, errors: 0 }
};

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}
function readPlaces() {
  try {
    const places = JSON.parse(localStorage.getItem(PLACES_KEY));
    return Array.isArray(places) ? places.filter((place) => Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon))) : [];
  } catch (_) { return []; }
}
function queryLocation(search = location.search) {
  const params = new URLSearchParams(search);
  const rawLat = params.get('lat');
  const rawLon = params.get('lon');

  // Number(null) og Number('') blir 0 i JavaScript. Uten denne kontrollen
  // ble en vanlig kartadresse derfor feilaktig tolket som koordinatene 0,0,
  // og den valgte posisjonen overstyrte standardvisningen i Kopervik.
  if (rawLat === null || rawLon === null || rawLat.trim() === '' || rawLon.trim() === '') return null;

  const lat = Number(rawLat);
  const lon = Number(rawLon);
  const valid = Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  return valid ? [lat, lon] : null;
}
function setSourceBadge(kind, text) {
  const badge = $('#map-source-status');
  if (!badge) return;
  badge.classList.remove('ok', 'error');
  if (kind) badge.classList.add(kind);
  const label = badge.querySelector('span');
  if (label) label.textContent = text;
}
function updateSourceStatus(finalCheck = false) {
  const status = $('#chart-status');
  const base = sourceState.base.loaded;
  const depth = sourceState.depth.loaded;
  const seamarks = sourceState.seamarks.loaded;
  const allFinished = Object.values(sourceState).every((source) => source.finished);
  const settled = finalCheck || allFinished;

  if (base && depth) {
    status.textContent = seamarks
      ? 'Grunnkart, Kartverkets dybdedata og sjømerker lastet'
      : settled
        ? 'Grunnkart og Kartverkets dybdedata lastet. Sjømerker svarer ikke.'
        : 'Grunnkart og Kartverkets dybdedata lastet. Laster sjømerker …';
    setSourceBadge('ok', 'Dybdekart klart');
    return;
  }
  if (!settled) {
    const loaded = [base && 'grunnkart', depth && 'dybdedata', seamarks && 'sjømerker'].filter(Boolean);
    status.textContent = loaded.length ? `${loaded.join(', ')} lastet. Venter på resten …` : 'Laster grunnkart og dybdedata …';
    setSourceBadge('', 'Laster kart');
    return;
  }
  if (base && !depth) {
    status.textContent = 'Grunnkart lastet, men Kartverkets dybdedata kunne ikke lastes. Prøv igjen senere.';
    setSourceBadge('error', 'Dybdedata mangler');
  } else if (!base && depth) {
    status.textContent = 'Kartverkets dybdedata lastet, men grunnkartet kunne ikke lastes. Prøv igjen senere.';
    setSourceBadge('error', 'Grunnkart mangler');
  } else {
    status.textContent = 'Grunnkart og dybdedata kunne ikke lastes. Kontroller nettforbindelsen og prøv igjen.';
    setSourceBadge('error', 'Kart utilgjengelig');
  }
}
function monitorLayer(layer, key) {
  const state = sourceState[key];
  layer.on('loading', () => { state.finished = false; updateSourceStatus(); });
  layer.on('tileload', () => { state.loaded = true; updateSourceStatus(); });
  layer.on('tileerror', () => { state.errors += 1; });
  layer.on('load', () => { state.finished = true; updateSourceStatus(); });
  return layer;
}
function setLayerVisible(layer, visible) {
  if (!map || !layer) return;
  if (visible && !map.hasLayer(layer)) layer.addTo(map);
  if (!visible && map.hasLayer(layer)) map.removeLayer(layer);
}
function bindExternalLayerControls(baseLayers) {
  const panel = $('#map-layer-panel');
  if (!panel) return;

  panel.addEventListener('change', (event) => {
    const target = event.target;
    if (target.name === 'base-map') {
      const nextBase = baseLayers[target.value] || baseLayers.street;
      if (activeBaseLayer !== nextBase) {
        if (activeBaseLayer && map.hasLayer(activeBaseLayer)) map.removeLayer(activeBaseLayer);
        Object.assign(sourceState.base, { loaded: false, finished: false, errors: 0 });
        activeBaseLayer = nextBase.addTo(map);
        activeBaseLayer.bringToBack();
        updateSourceStatus();
      }
      return;
    }
    if (target.id === 'toggle-depth') setLayerVisible(depthLayer, target.checked);
    if (target.id === 'toggle-seamarks') setLayerVisible(seamarkLayer, target.checked);
    if (target.id === 'toggle-wrecks') setLayerVisible(wreckLayer, target.checked);
    if (target.id === 'toggle-places') setLayerVisible(placeLayer, target.checked);
    if (target.id === 'toggle-wind') windOverlay.setEnabled(target.checked);
    if (target.id === 'toggle-visibility') {
      if (target.checked) loadVisibilityReports(true);
      else if (visibilityLayer && map.hasLayer(visibilityLayer)) map.removeLayer(visibilityLayer);
    }
    if (target.id === 'toggle-chlorophyll') {
      const status = $('#chlorophyll-layer-status');
      const legend = $('#chlorophyll-legend');
      const date = $('#chlorophyll-date')?.value;
      if (legend) legend.hidden = !target.checked;
      if (target.checked) {
        chlorophyllLayer.addTo(map);
        if (status) status.textContent = 'Klorofyll-a fra ' + new Intl.DateTimeFormat('nb-NO').format(new Date(date + 'T12:00:00')) + '. Skyer kan gi hull.';
      } else {
        if (chlorophyllLayer && map.hasLayer(chlorophyllLayer)) map.removeLayer(chlorophyllLayer);
        if (status) status.textContent = 'Slå på laget for å vise satellittdata.';
      }
    }
    if (target.id === 'chlorophyll-date' && chlorophyllLayer) {
      chlorophyllLayer.setParams({ TIME: target.value });
      $('#chlorophyll-layer-status').textContent = 'Viser satellittdata for ' + new Intl.DateTimeFormat('nb-NO').format(new Date(target.value + 'T12:00:00')) + '. Skyer kan gi hull.';
    }
    if (target.id === 'toggle-webcams') {
      setLayerVisible(webcamLayer, target.checked);
      if (target.checked && !webcamBoundsFitted && webcamLayer.getLayers().length) {
        map.fitBounds(webcamLayer.getBounds().pad(0.12), { maxZoom: 10 });
        webcamBoundsFitted = true;
      }
    }
    if (target.id === 'toggle-depth') $('#depth-opacity').disabled = !target.checked;
  });

  const opacity = $('#depth-opacity');
  opacity.addEventListener('input', () => {
    const value = Number(opacity.value) / 100;
    depthLayer.setOpacity(value);
    $('#depth-opacity-value').textContent = `${opacity.value} %`;
  });
}

const WIND_COLORS = [
  { max: 2, color: '#4e9fe8' },
  { max: 5, color: '#43cf91' },
  { max: 8, color: '#d9e65c' },
  { max: 12, color: '#ffae43' },
  { max: 17, color: '#f05b49' },
  { max: Infinity, color: '#bb55d9' }
];
function windColor(speed) {
  return WIND_COLORS.find((band) => speed < band.max).color;
}
function createWindOverlay() {
  const fieldCanvas = L.DomUtil.create('canvas', 'wind-field-canvas', map.getContainer());
  const fieldContext = fieldCanvas.getContext('2d');
  const canvas = L.DomUtil.create('canvas', 'wind-particle-canvas', map.getContainer());
  const context = canvas.getContext('2d');
  const status = $('#wind-layer-status');
  const legend = $('#wind-legend');
  const timeSlider = $('#wind-time-slider');
  const timeLabel = $('#wind-time-label');
  const playButton = $('#wind-time-play');
  const baseParticleCount = 360;
  let enabled = false;
  let animationFrame = 0;
  let refreshTimer = 0;
  let abortController;
  let grid;
  let forecastTimes = [];
  let forecastFrames = [];
  let playbackTimer = 0;
  let particles = [];
  let lastFrame = 0;
  let lastFetchCenter;
  let lastFetchZoom = -1;

  function resizeCanvas() {
    const rect = map.getContainer().getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      for (const layer of [fieldCanvas, canvas]) {
        layer.width = width;
        layer.height = height;
        layer.style.width = `${rect.width}px`;
        layer.style.height = `${rect.height}px`;
      }
      fieldContext.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      fieldContext.clearRect(0, 0, rect.width, rect.height);
      context.clearRect(0, 0, rect.width, rect.height);
      syncParticleCount(rect.width, rect.height);
      drawWindField();
    }
  }
  function makeParticle(width = canvas.clientWidth, height = canvas.clientHeight) {
    return { x: Math.random() * Math.max(1, width), y: Math.random() * Math.max(1, height), age: Math.random() * 120 };
  }
  function syncParticleCount(width = canvas.clientWidth, height = canvas.clientHeight) {
    const zoomSteps = Math.max(0, map.getZoom() - 8);
    const target = Math.max(64, Math.round(baseParticleCount * (0.82 ** zoomSteps)));
    if (particles.length > target) particles.length = target;
    while (particles.length < target) particles.push(makeParticle(width, height));
  }
  function updateStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle('error', error);
  }
  function parseWindData(payload, rows, cols, south, north, west, east) {
    const locations = Array.isArray(payload) ? payload : [payload];
    const times = locations[0]?.hourly?.time;
    if (!Array.isArray(times) || !times.length || locations.length !== rows * cols) throw new Error('Ufullstendige vindprognoser');
    const frames = times.map((time, index) => {
      const cells = locations.map((location) => {
        const hourly = location?.hourly;
        const speed = Number(hourly?.wind_speed_10m?.[index]);
        const degrees = Number(hourly?.wind_direction_10m?.[index]);
        if (!Number.isFinite(speed) || !Number.isFinite(degrees)) return null;
        const direction = degrees * Math.PI / 180;
        return { speed, east: -Math.sin(direction) * speed, north: -Math.cos(direction) * speed };
      });
      if (cells.some((cell) => !cell)) throw new Error('Ufullstendige vindprognoser');
      return { rows, cols, south, north, west, east, cells, fetchedAt: Date.now() };
    });
    return { times, frames };
  }
  function renderForecast(index = Number(timeSlider.value)) {
    if (!forecastFrames.length) return;
    const safeIndex = Math.max(0, Math.min(forecastFrames.length - 1, Number(index) || 0));
    timeSlider.value = String(safeIndex);
    grid = forecastFrames[safeIndex];
    drawWindField();
    const date = new Date(forecastTimes[safeIndex]);
    timeLabel.textContent = new Intl.DateTimeFormat('nb-NO', {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo'
    }).format(date);
    updateStatus('Vindprognose for ' + timeLabel.textContent + ' · m/s');
  }
  function stopPlayback() {
    clearInterval(playbackTimer);
    playbackTimer = 0;
    playButton.textContent = '▶';
    playButton.setAttribute('aria-label', 'Spill av vindprognosen');
  }
  timeSlider.addEventListener('input', () => renderForecast(timeSlider.value));
  playButton.addEventListener('click', () => {
    if (playbackTimer) { stopPlayback(); return; }
    if (!forecastFrames.length) return;
    playButton.textContent = 'Ⅱ';
    playButton.setAttribute('aria-label', 'Pause vindprognosen');
    playbackTimer = window.setInterval(() => {
      const next = Number(timeSlider.value) + 3;
      renderForecast(next >= forecastFrames.length ? 0 : next);
    }, 1200);
  });
  function drawWindField() {
    const width = fieldCanvas.clientWidth;
    const height = fieldCanvas.clientHeight;
    fieldContext.clearRect(0, 0, width, height);
    if (!grid) return;
    fieldContext.globalAlpha = .28;
    for (let row = 0; row < grid.rows - 1; row += 1) {
      for (let col = 0; col < grid.cols - 1; col += 1) {
        const at = (r, c) => grid.cells[r * grid.cols + c];
        const averageSpeed = (at(row, col).speed + at(row, col + 1).speed + at(row + 1, col).speed + at(row + 1, col + 1).speed) / 4;
        const north = grid.north - (grid.north - grid.south) * row / (grid.rows - 1);
        const south = grid.north - (grid.north - grid.south) * (row + 1) / (grid.rows - 1);
        const west = grid.west + (grid.east - grid.west) * col / (grid.cols - 1);
        const east = grid.west + (grid.east - grid.west) * (col + 1) / (grid.cols - 1);
        const points = [
          map.latLngToContainerPoint([north, west]), map.latLngToContainerPoint([north, east]),
          map.latLngToContainerPoint([south, east]), map.latLngToContainerPoint([south, west])
        ];
        fieldContext.fillStyle = windColor(averageSpeed);
        fieldContext.beginPath();
        fieldContext.moveTo(points[0].x, points[0].y);
        points.slice(1).forEach((point) => fieldContext.lineTo(point.x, point.y));
        fieldContext.closePath();
        fieldContext.fill();
      }
    }
    fieldContext.globalAlpha = 1;
  }
  function boundsGrid() {
    const bounds = map.getBounds();
    const latSpan = Math.max(.16, bounds.getNorth() - bounds.getSouth());
    const lonSpan = Math.max(.16, bounds.getEast() - bounds.getWest());
    const south = bounds.getSouth() - latSpan * .25;
    const north = bounds.getNorth() + latSpan * .25;
    const west = bounds.getWest() - lonSpan * .25;
    const east = bounds.getEast() + lonSpan * .25;
    const rows = 7;
    const cols = 7;
    const latitudes = [];
    const longitudes = [];
    for (let row = 0; row < rows; row += 1) latitudes.push((north - ((north - south) * row / (rows - 1))).toFixed(4));
    for (let col = 0; col < cols; col += 1) longitudes.push((west + ((east - west) * col / (cols - 1))).toFixed(4));
    const coordinates = [];
    latitudes.forEach((lat) => longitudes.forEach((lon) => coordinates.push({ lat, lon })));
    return { rows, cols, south: Number(south), north: Number(north), west: Number(west), east: Number(east), coordinates };
  }
  async function loadWind(force = false) {
    if (!enabled) return;
    const center = map.getCenter();
    const zoom = map.getZoom();
    if (!force && forecastFrames.length && lastFetchCenter && Date.now() - forecastFrames[0].fetchedAt < 15 * 60 * 1000
      && center.distanceTo(lastFetchCenter) < 18000 && Math.abs(zoom - lastFetchZoom) < 2) return;
    if (abortController) abortController.abort();
    abortController = new AbortController();
    updateStatus('Henter vindprognose …');
    const extent = boundsGrid();
    const latitudes = extent.coordinates.map((point) => point.lat).join(',');
    const longitudes = extent.coordinates.map((point) => point.lon).join(',');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitudes}&longitude=${longitudes}&hourly=wind_speed_10m,wind_direction_10m&forecast_days=7&wind_speed_unit=ms&timezone=Europe%2FOslo`;
    try {
      const response = await fetch(url, { signal: abortController.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Vindkilden svarte ${response.status}`);
      const forecast = parseWindData(await response.json(), extent.rows, extent.cols, extent.south, extent.north, extent.west, extent.east);
      forecastTimes = forecast.times;
      forecastFrames = forecast.frames;
      timeSlider.max = String(forecastFrames.length - 1);
      timeSlider.step = '3';
      timeSlider.disabled = false;
      playButton.disabled = false;
      renderForecast(Math.min(Number(timeSlider.value) || 0, forecastFrames.length - 1));
      lastFetchCenter = center;
      lastFetchZoom = zoom;
    } catch (error) {
      if (error.name === 'AbortError') return;
      updateStatus('Vinddata kunne ikke lastes akkurat nå.', true);
    }
  }
  function sample(lat, lon) {
    if (!grid || lat < grid.south || lat > grid.north || lon < grid.west || lon > grid.east) return null;
    const x = Math.max(0, Math.min(grid.cols - 1, (lon - grid.west) / (grid.east - grid.west) * (grid.cols - 1)));
    const y = Math.max(0, Math.min(grid.rows - 1, (grid.north - lat) / (grid.north - grid.south) * (grid.rows - 1)));
    const x0 = Math.floor(x), x1 = Math.min(grid.cols - 1, x0 + 1);
    const y0 = Math.floor(y), y1 = Math.min(grid.rows - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    const at = (row, col) => grid.cells[row * grid.cols + col];
    const mix = (key) => {
      const top = at(y0, x0)[key] * (1 - fx) + at(y0, x1)[key] * fx;
      const bottom = at(y1, x0)[key] * (1 - fx) + at(y1, x1)[key] * fx;
      return top * (1 - fy) + bottom * fy;
    };
    const east = mix('east'), north = mix('north');
    return { east, north, speed: Math.hypot(east, north) };
  }
  function animate(timestamp) {
    if (!enabled) return;
    resizeCanvas();
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const elapsed = lastFrame ? Math.min((timestamp - lastFrame) / 1000, .05) : 0;
    lastFrame = timestamp;
    // Fade only the existing particle trails; never paint a dark film over the map.
    context.globalCompositeOperation = 'destination-in';
    context.globalAlpha = .965;
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = 1;
    particles.forEach((particle, index) => {
      const latlng = map.containerPointToLatLng([particle.x, particle.y]);
      const wind = latlng && sample(latlng.lat, latlng.lng);
      if (!wind || wind.speed < .35) {
        Object.assign(particle, makeParticle(width, height));
        return;
      }
      // Keep the animation calm at low wind and consistent on screen at any zoom.
      // The square-root response still makes stronger wind visibly move faster.
      const scale = elapsed * 2 / Math.sqrt(Math.max(.1, wind.speed));
      const nextX = particle.x + wind.east * scale;
      const nextY = particle.y - wind.north * scale;
      context.strokeStyle = 'rgba(255,255,255,.94)';
      context.globalAlpha = Math.min(.96, .58 + wind.speed / 32);
      context.lineWidth = 1.8;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(particle.x, particle.y);
      context.lineTo(nextX, nextY);
      context.stroke();
      if (index % 3 === 0) {
        const angle = Math.atan2(nextY - particle.y, nextX - particle.x);
        const head = 4.5;
        context.lineWidth = 1.5;
        context.beginPath();
        context.moveTo(nextX, nextY);
        context.lineTo(nextX - head * Math.cos(angle - Math.PI / 5), nextY - head * Math.sin(angle - Math.PI / 5));
        context.moveTo(nextX, nextY);
        context.lineTo(nextX - head * Math.cos(angle + Math.PI / 5), nextY - head * Math.sin(angle + Math.PI / 5));
        context.stroke();
      }
      particle.x = nextX;
      particle.y = nextY;
      particle.age += 1;
      if (particle.x < 0 || particle.y < 0 || particle.x > width || particle.y > height || particle.age > 180) {
        Object.assign(particle, makeParticle(width, height));
      }
    });
    context.globalAlpha = 1;
    animationFrame = requestAnimationFrame(animate);
  }
  function enable(value) {
    enabled = value;
    legend.hidden = !value;
    canvas.style.display = value ? 'block' : 'none';
    fieldCanvas.style.display = value ? 'block' : 'none';
    if (!value) {
      cancelAnimationFrame(animationFrame);
      clearInterval(refreshTimer);
      stopPlayback();
      if (abortController) abortController.abort();
      context.clearRect(0, 0, canvas.width, canvas.height);
      fieldContext.clearRect(0, 0, fieldCanvas.width, fieldCanvas.height);
      lastFrame = 0;
      updateStatus('Slå på laget for å hente vinddata.');
      return;
    }
    resizeCanvas();
    updateStatus('Henter vinddata …');
    loadWind(true);
    animationFrame = requestAnimationFrame(animate);
    refreshTimer = window.setInterval(() => loadWind(true), 15 * 60 * 1000);
  }
  map.on('moveend zoomend', () => {
    if (!enabled) return;
    syncParticleCount();
    drawWindField();
    loadWind(false);
  });
  map.on('resize', resizeCanvas);
  window.addEventListener('resize', resizeCanvas, { passive: true });
  updateStatus('Slå på laget for å hente vinddata.');
  return { setEnabled: enable };
}

function showCurrentPlacePrompt(targetMap, latlng, options = {}) {
  const prompt = L.DomUtil.create('div', 'map-use-place-prompt');
  const question = L.DomUtil.create('strong', '', prompt);
  question.textContent = 'Vil du bruke dette som gjeldende sted?';
  const actions = L.DomUtil.create('div', 'map-use-place-actions', prompt);
  const yes = L.DomUtil.create('button', 'button primary', actions);
  yes.type = 'button';
  yes.textContent = 'Ja';
  const no = L.DomUtil.create('button', 'button secondary', actions);
  no.type = 'button';
  no.textContent = 'Nei';
  L.DomEvent.disableClickPropagation(prompt);
  L.DomEvent.disableScrollPropagation(prompt);
  const popup = L.popup({ className: 'map-use-place-popup', closeButton: true, autoClose: true })
    .setLatLng(latlng).setContent(prompt).openOn(targetMap);
  yes.addEventListener('click', () => {
    targetMap.closePopup(popup);
    options.onYes?.();
  });
  no.addEventListener('click', () => targetMap.closePopup(popup));
}

const VISIBILITY_ENDPOINT = '/rest/v1/visibility_reports';
const VISIBILITY_MAX_AGE_DAYS = 30;
const VISIBILITY_STALE_HOURS = 48;
function visibilityApiUrl() {
  const config = window.KYSTBLIKK_SUPABASE;
  if (!config || !config.url || !config.publishableKey) throw new Error('Siktlagring er ikke konfigurert.');
  return config.url.replace(/\/$/, '') + VISIBILITY_ENDPOINT;
}
function visibilityHeaders(extra) {
  const config = window.KYSTBLIKK_SUPABASE;
  return Object.assign({
    apikey: config.publishableKey,
    Authorization: 'Bearer ' + config.publishableKey,
    Accept: 'application/json'
  }, extra || {});
}
function visibilityColor(report) {
  const age = Date.now() - new Date(report.observed_at).getTime();
  if (!Number.isFinite(age) || age > VISIBILITY_STALE_HOURS * 60 * 60 * 1000) return '#91a3ad';
  if (Number(report.visibility_m) >= 15) return '#35c6ef';
  if (Number(report.visibility_m) >= 8) return '#39d98a';
  if (Number(report.visibility_m) >= 3) return '#f2bb4b';
  return '#f26067';
}
function visibilityConditionLabel(value) {
  return ({
    clear: 'Klart vann',
    algae: 'Alger eller plankton',
    runoff: 'Avrenning eller partikler',
    stirred: 'Oppvirvlet bunn',
    unknown: 'Ukjent årsak'
  })[value] || 'Ukjent årsak';
}
function renderVisibilityReports() {
  if (!visibilityLayer) return;
  visibilityLayer.clearLayers();
  visibilityReports.forEach((report) => {
    const color = visibilityColor(report);
    const observed = new Date(report.observed_at);
    const date = Number.isNaN(observed.getTime()) ? 'Ukjent tidspunkt' : new Intl.DateTimeFormat('nb-NO', {
      dateStyle: 'medium', timeStyle: 'short'
    }).format(observed);
    const depth = report.depth_m === null || report.depth_m === undefined ? 'Ikke oppgitt' : Number(report.depth_m).toLocaleString('nb-NO') + ' m';
    const marker = L.circleMarker([Number(report.latitude), Number(report.longitude)], {
      radius: 18, color, weight: 2, opacity: .88, fillColor: color, fillOpacity: .32
    });
    marker.bindPopup('<div class="visibility-popup"><strong>Sikt: ' + Number(report.visibility_m).toLocaleString('nb-NO') +
      ' m</strong><span>Dybde: ' + escapeHtml(depth) + '</span><span>' +
      escapeHtml(visibilityConditionLabel(report.conditions)) + '</span><time>' + escapeHtml(date) +
      '</time></div>');
    marker.addTo(visibilityLayer);
  });
  const count = visibilityReports.length;
  const latest = visibilityReports[0];
  const status = $('#visibility-layer-status');
  if (status) {
    status.classList.remove('error');
    if (!count) status.textContent = 'Ingen rapporter de siste 30 dagene.';
    else {
      const stamp = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        .format(new Date(latest.observed_at));
      status.textContent = count + ' rapport' + (count === 1 ? '' : 'er') + ' · siste ' + stamp;
    }
  }
  if ($('#toggle-visibility')?.checked && !map.hasLayer(visibilityLayer)) visibilityLayer.addTo(map);
}
async function loadVisibilityReports(force = false) {
  if (visibilityFetchPromise) return visibilityFetchPromise;
  if (!force && Date.now() - visibilityFetchedAt < 120000) return visibilityReports;
  const status = $('#visibility-layer-status');
  if (status) { status.classList.remove('error'); status.textContent = 'Henter siktobservasjoner …'; }
  visibilityFetchPromise = (async () => {
    const since = new Date(Date.now() - VISIBILITY_MAX_AGE_DAYS * 86400000).toISOString();
    const url = new URL(visibilityApiUrl());
    url.searchParams.set('select', 'id,latitude,longitude,visibility_m,depth_m,conditions,observed_at');
    url.searchParams.set('observed_at', 'gte.' + since);
    url.searchParams.set('order', 'observed_at.desc');
    url.searchParams.set('limit', '500');
    const response = await fetch(url.toString(), {
      headers: visibilityHeaders(), method: 'GET', cache: 'no-store', credentials: 'omit'
    });
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.json()).message || ''; } catch (_) {}
      throw new Error(detail || 'Databasen svarte ' + response.status + '.');
    }
    const rows = await response.json();
    visibilityReports = Array.isArray(rows) ? rows.filter((report) =>
      Number.isFinite(Number(report.latitude)) && Number.isFinite(Number(report.longitude)) &&
      Number.isFinite(Number(report.visibility_m)) && !Number.isNaN(new Date(report.observed_at).getTime())
    ) : [];
    visibilityFetchedAt = Date.now();
    renderVisibilityReports();
    return visibilityReports;
  })().catch((error) => {
    if (status) {
      status.classList.add('error');
      status.textContent = 'Siktdata kan ikke lastes. Databasetabellen må være satt opp.';
    }
    return [];
  }).finally(() => { visibilityFetchPromise = null; });
  return visibilityFetchPromise;
}
function updateVisibilityLocation(latlng) {
  visibilitySelectedLocation = { latitude: latlng.lat, longitude: latlng.lng };
  if (visibilityDraftMarker) visibilityDraftMarker.remove();
  visibilityDraftMarker = L.circleMarker(latlng, {
    radius: 10, color: '#00131f', weight: 3, fillColor: '#ffd76a', fillOpacity: 1
  }).addTo(map);
  const output = $('#visibility-location-value');
  if (output) output.textContent = latlng.lat.toFixed(5) + ', ' + latlng.lng.toFixed(5);
  const submit = $('#visibility-submit');
  if (submit) submit.disabled = false;
  $('#visibility-report-message').textContent = '';
}
function cancelVisibilityPick() {
  visibilitySelectingLocation = false;
  map.getContainer().classList.remove('visibility-picking');
  const button = $('#visibility-report-open');
  if (button) button.textContent = 'Rapporter sikt';
}
function startVisibilityPick() {
  visibilityDialogClosingForPick = true;
  $('#visibility-report-dialog').close();
  visibilitySelectingLocation = true;
  map.getContainer().classList.add('visibility-picking');
  $('#visibility-report-open').textContent = 'Avbryt stedsvalg';
  $('#chart-status').textContent = 'Trykk på kartet for å velge stedet du målte sikten.';
}
function openVisibilityReport() {
  if (visibilitySelectingLocation) {
    cancelVisibilityPick();
    $('#chart-status').textContent = 'Stedsvalg avbrutt.';
    return;
  }
  const form = $('#visibility-report-form');
  form.reset();
  $('#visibility-report-message').className = 'form-message';
  $('#visibility-report-message').textContent = '';
  $('#visibility-report-time').value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  if (visibilitySelectedLocation) {
    $('#visibility-location-value').textContent = visibilitySelectedLocation.latitude.toFixed(5) + ', ' + visibilitySelectedLocation.longitude.toFixed(5);
    $('#visibility-submit').disabled = false;
  } else {
    $('#visibility-location-value').textContent = 'Velg stedet i kartet';
    $('#visibility-submit').disabled = true;
  }
  $('#visibility-report-dialog').showModal();
}
function bindVisibilityReporting() {
  const dialog = $('#visibility-report-dialog');
  const form = $('#visibility-report-form');
  $('#visibility-report-open').addEventListener('click', openVisibilityReport);
  $('#visibility-pick-location').addEventListener('click', startVisibilityPick);
  $('#visibility-report-cancel').addEventListener('click', () => dialog.close());
  $('#visibility-report-cancel-bottom').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (visibilityDialogClosingForPick) {
      visibilityDialogClosingForPick = false;
      return;
    }
    cancelVisibilityPick();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!visibilitySelectedLocation || !form.reportValidity()) return;
    const submit = $('#visibility-submit');
    const message = $('#visibility-report-message');
    const value = Number($('#visibility-report-value').value);
    const depthValue = $('#visibility-report-depth').value;
    const observedLocal = $('#visibility-report-time').value;
    const payload = {
      latitude: visibilitySelectedLocation.latitude,
      longitude: visibilitySelectedLocation.longitude,
      visibility_m: value,
      depth_m: depthValue === '' ? null : Number(depthValue),
      conditions: $('#visibility-report-condition').value,
      observed_at: new Date(observedLocal).toISOString()
    };
    submit.disabled = true;
    message.className = 'form-message';
    message.textContent = 'Lagrer siktobservasjonen …';
    try {
      const response = await fetch(visibilityApiUrl(), {
        method: 'POST',
        headers: visibilityHeaders({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify(payload),
        cache: 'no-store',
        credentials: 'omit'
      });
      if (!response.ok) {
        let detail = '';
        try { detail = (await response.json()).message || ''; } catch (_) {}
        throw new Error(detail || 'Databasen svarte ' + response.status + '.');
      }
      $('#toggle-visibility').checked = true;
      dialog.close();
      if (visibilityDraftMarker) { visibilityDraftMarker.remove(); visibilityDraftMarker = null; }
      visibilitySelectedLocation = null;
      await loadVisibilityReports(true);
      map.flyTo([payload.latitude, payload.longitude], Math.max(map.getZoom(), 12));
      message.textContent = '';
      $('#chart-status').textContent = 'Siktobservasjonen er registrert og vises i kartet.';
    } catch (error) {
      message.className = 'form-message error';
      message.textContent = 'Rapporten ble ikke lagret. Kontroller at siktlagring er satt opp i databasen.';
    } finally {
      submit.disabled = !visibilitySelectedLocation;
    }
  });
}

function initializeMap() {
  if (!window.L || !window.KystblikkMapLayers) {
    $('#sea-map').innerHTML = '<p class="map-message">Kartbiblioteket kunne ikke lastes.</p>';
    $('#chart-status').textContent = 'Kartet er utilgjengelig';
    setSourceBadge('error', 'Kart utilgjengelig');
    return;
  }
  const selectedLocation = queryLocation();
  const target = selectedLocation || KystblikkMapLayers.DEFAULT_CENTER;
  const zoom = selectedLocation ? 14 : KystblikkMapLayers.DEFAULT_ZOOM;
  map = L.map('sea-map', KystblikkMapLayers.mapOptions()).setView(target, zoom);

  // Bildeflisene har bevisst ikke crossOrigin-attributt; det bevarer fungerende
  // visning i Safari. Sjøkartet bruker et eget kontur-/punktlag uten Dybdelag,
  // slik at satellittfotoet ikke skjules av heldekkende dybdeflater.
  const sharedLayers = KystblikkMapLayers.createDetailedSeaLayers();
  const baseLayers = {
    street: monitorLayer(sharedLayers.base, 'base'),
    satellite: monitorLayer(sharedLayers.satellite, 'base')
  };
  activeBaseLayer = baseLayers.street.addTo(map);
  depthLayer = monitorLayer(sharedLayers.depthOverlay, 'depth').addTo(map);
  seamarkLayer = monitorLayer(sharedLayers.seamarks, 'seamarks').addTo(map);
  wreckLayer = KystblikkMapLayers.createWreckLayer();
  if ($('#toggle-wrecks')?.checked) wreckLayer.addTo(map);

  placeLayer = L.layerGroup().addTo(map);
  const places = readPlaces();
  places.forEach((place) => {
    L.circleMarker([place.lat, place.lon], { radius: 8, color: '#002231', weight: 2, fillColor: '#64edc8', fillOpacity: .95 })
      .bindPopup(`<strong>${escapeHtml(place.name || 'Lagret sted')}</strong><br>${Number(place.lat).toFixed(5)}, ${Number(place.lon).toFixed(5)}`)
      .addTo(placeLayer);
  });
  visibilityLayer = L.layerGroup();
  const chlorophyllDate = $('#chlorophyll-date');
  const satelliteDate = new Date();
  satelliteDate.setDate(satelliteDate.getDate() - 2);
  const satelliteDateValue = satelliteDate.toISOString().slice(0, 10);
  if (chlorophyllDate) {
    chlorophyllDate.value = satelliteDateValue;
    chlorophyllDate.max = new Date().toISOString().slice(0, 10);
  }
  chlorophyllLayer = L.tileLayer.wms('https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi', {
    layers: 'MODIS_Terra_L2_Chlorophyll_A,MODIS_Aqua_L2_Chlorophyll_A,VIIRS_SNPP_L2_Chlorophyll_A',
    format: 'image/png',
    transparent: true,
    version: '1.1.1',
    TIME: satelliteDateValue,
    opacity: 0.72,
    attribution: 'NASA EOSDIS GIBS · chlorofyll-a'
  });
  bindVisibilityReporting();
  webcamLayer = L.layerGroup();
  const webcams = [
    { name: 'Smedasundet, Haugesund', lat: 59.4112, lon: 5.2684, url: 'https://www.jatec.no/wp-content/uploads/Smedasundet/Smedasundet000M.jpg', source: 'Jatec · direkte kamerabilde' },
    { name: 'Haraldshaugen, Haugesund', lat: 59.42775, lon: 5.25854, url: 'https://www.hhcamping.com/webcamera', source: 'Haraldshaugen Camping' },
    { name: 'Skudeneshavn, Karmøy', lat: 59.148733, lon: 5.2569, source: 'Skudeneshavn Båtforening', links: [
      { label: 'Kamera ved kaien', url: 'https://www.4280skudeneshavn.no/kaien.jpg' },
      { label: 'Ventusky-visning', url: 'https://www.ventusky.com/webcam-514947195' }
    ] },
    { name: 'Vigane Båtklubb, Karmøy', lat: 59.333, lon: 5.185, source: 'Vigane Båtklubb', links: [
      { label: 'Direkte kameravisning', url: 'http://vigane.synology.me:82/#view' },
      { label: 'Ventusky-visning', url: 'https://www.ventusky.com/webcam-845848094' }
    ] },
    { name: 'Syre, Karmøy', lat: 59.15056, lon: 5.21278, source: 'Syre Båtforening · tre livevisninger', links: [
      { label: 'Kamera 1', url: 'http://79.161.177.154:8001/view/view.shtml?id=11380&imagepath=%2Fmjpg%2Fvideo.mjpg%3Fcamera%3D1&size=1' },
      { label: 'Kamera 2', url: 'http://79.161.177.154:8000/camera/index.html#/video' },
      { label: 'Kamera 3', url: 'http://79.161.177.154:8002/#view' }
    ] },
    { name: 'Hervik havn, Tysvær', lat: 59.32583, lon: 5.60458, url: 'https://rtsp.me/embed/kriY4fE9/', source: 'Hervik Camping · direkte kameravisning' },
    { name: 'Vikedal båthavn, Vindafjord', lat: 59.498, lon: 5.906, url: 'https://vikedal-baathavn.no/assets/images/webkamera/webcam.jpg', source: 'Vikedal Båthavn · direkte kamerabilde' },
    { name: 'Kulleseidkanalen, Bømlo', lat: 59.7423, lon: 5.2359, url: 'https://www.kulleseidkanalen.no/wp-content/uploads/2022/02/snap.jpeg', source: 'Kulleseidkanalen · direkte kamerabilde' },
    { name: 'Mortavika ferjekai, Rennesøy', lat: 59.13718, lon: 5.59183, url: 'https://www.vegvesen.no/trafikk/vaerveikamera/?lat=59.13718&lng=5.59183&zoom=12', source: 'Statens vegvesen · veikamera' },
    { name: 'Kobbernaglen, Kopervik', lat: 59.28431, lon: 5.29987, url: 'https://kobbernaglen.no/wp/wp-content/uploads/2025/C12/snap_c1.jpg', source: 'Kobbernaglen · direkte kamerabilde' },
    { name: 'Karmsundbrua, Statens vegvesen', lat: 59.37553, lon: 5.29608, source: 'To kameraretninger · direkte bilder', links: [
      { label: 'Mot Haugesund', url: 'https://kamera.atlas.vegvesen.no/api/images/1129019_1' },
      { label: 'Mot Karmøy', url: 'https://kamera.atlas.vegvesen.no/api/images/1129015_1' }
    ] },
    { name: 'Jørpeland Vågen, Ryfylke', lat: 59.0225, lon: 6.04082, url: 'https://www.youtube.com/@KGrodeland/live', source: 'YouTube · livekamera' },
    { name: 'Skartveit gjestehavn, Ryfylke', lat: 59.1976, lon: 5.9578, url: 'https://skartveitgjestehavn.no/webkamera/', source: 'Skartveit Gjestehavn' },
    { name: 'Sauda gjestehavn, Ryfylke', lat: 59.65, lon: 6.35, url: 'https://www.saudambf.no/webcam/webcam1.jpg', source: 'Sauda Motorbåtforening · direkte kamerabilde' }
  ];
  webcams.forEach((camera) => {
    const marker = L.marker([camera.lat, camera.lon], {
      icon: L.divIcon({ className: 'webcam-marker-icon', html: '<span aria-hidden="true">📹</span>', iconSize: [34, 34], iconAnchor: [17, 17] }),
      title: camera.name,
      alt: `Webkamera: ${camera.name}`
    });
    const links = camera.links || [{ label: 'Åpne kameravisning', url: camera.url }];
    const linkMarkup = links.map((link) => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)} ↗</a>`).join('');
    marker.bindPopup(`<div class="webcam-popup"><strong>${escapeHtml(camera.name)}</strong><small>${escapeHtml(camera.source)}</small>${linkMarkup}</div>`);
    marker.addTo(webcamLayer);
  });
  map.on('click', (event) => {
    if (visibilitySelectingLocation) {
      const chosen = event.latlng;
      cancelVisibilityPick();
      updateVisibilityLocation(chosen);
      $('#chart-status').textContent = 'Sted valgt. Fyll ut og lagre siktrapporten.';
      $('#visibility-report-dialog').showModal();
      return;
    }
    const point = event.latlng;
    const params = new URLSearchParams({
      lat: point.lat.toFixed(6),
      lon: point.lng.toFixed(6),
      name: 'valgt dykkested'
    });
    showCurrentPlacePrompt(map, point, {
      onYes: () => { window.location.href = 'index.html?' + params.toString(); }
    });
  });
    windOverlay = createWindOverlay();
  bindExternalLayerControls(baseLayers);

  if (selectedLocation) {
    L.circleMarker(target, { radius: 9, color: '#00131f', weight: 3, fillColor: '#ffd76a', fillOpacity: 1 })
      .bindPopup('Valgt sted').addTo(map).openPopup();
  }
  requestAnimationFrame(() => map.invalidateSize());
  window.setTimeout(() => updateSourceStatus(true), SOURCE_TIMEOUT_MS);
}
function requestDevicePosition(onSuccess, onError) {
  const attempts = [
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 },
    { enableHighAccuracy: false, timeout: 20000, maximumAge: 120000 }
  ];
  const request = (index) => navigator.geolocation.getCurrentPosition(onSuccess, (error) => {
    // Tilgangsavslag kan ikke løses ved å prøve en annen posisjonsmetode.
    if (error.code === 1 || index === attempts.length - 1) onError(error);
    else request(index + 1);
  }, attempts[index]);
  request(0);
}
function positionErrorMessage(error) {
  if (error?.code === 1) return 'Posisjonstilgang er avslått. Tillat posisjon for Kystblikk i nettleseren og prøv igjen.';
  if (error?.code === 3) return 'Det tok for lang tid å finne posisjonen. Kontroller at stedstjenester er på, og prøv igjen.';
  return 'Enheten fant ikke posisjonen. Kontroller stedstjenester og prøv igjen.';
}
function locate() {
  if (!navigator.geolocation || !map) { window.alert('Posisjon er ikke tilgjengelig.'); return; }
  const button = $('#locate-map');
  button.disabled = true; button.textContent = 'Finner posisjon …';
  requestDevicePosition((position) => {
    const latlng = [position.coords.latitude, position.coords.longitude];
    if (userMarker) userMarker.remove();
    userMarker = L.circleMarker(latlng, { radius: 9, color: '#fff', weight: 3, fillColor: '#35c6ef', fillOpacity: 1 }).bindPopup('Din posisjon').addTo(map);
    map.flyTo(latlng, 14); userMarker.openPopup();
    button.disabled = false; button.textContent = 'Oppdater min posisjon';
  }, (error) => {
    button.disabled = false;
    button.textContent = 'Vis min posisjon';
    window.alert(positionErrorMessage(error));
  });
}

document.addEventListener('DOMContentLoaded', () => { initializeMap(); $('#locate-map').addEventListener('click', locate); });

if (typeof module !== 'undefined') module.exports = { sourceState, updateSourceStatus, queryLocation };
