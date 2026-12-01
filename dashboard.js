const DEFAULT_PLACE = { name: 'Karmøy', lat: 59.267, lon: 5.306 };
const VISIBILITY_KEY = 'kystblikk-water-visibility-v1';
const $ = (selector) => document.querySelector(selector);
const formatTime = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit' });
const formatDateTime = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function finite(value) { return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)); }
function number(value, digits = 1) { return Number(value).toLocaleString('nb-NO', { maximumFractionDigits: digits, minimumFractionDigits: digits }); }
function direction(degrees) {
  if (!finite(degrees)) return 'ukjent retning';
  const names = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
  return names[Math.round(Number(degrees) / 45) % 8];
}
function weatherText(code) {
  const c = Number(code);
  if (c === 0) return 'Klarvær';
  if ([1, 2].includes(c)) return 'Lettskyet';
  if (c === 3) return 'Overskyet';
  if ([45, 48].includes(c)) return 'Tåke';
  if ([51, 53, 55, 56, 57].includes(c)) return 'Yr';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return 'Regn';
  if ([71, 73, 75, 77, 85, 86].includes(c)) return 'Snø';
  if ([95, 96, 99].includes(c)) return 'Tordenvær';
  return 'Værdata';
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || typeof data !== 'object') throw new Error('Ugyldig svar');
    return data;
  } finally { window.clearTimeout(timer); }
}

function nearestHourly(data, key) {
  const times = data?.hourly?.time;
  const values = data?.hourly?.[key];
  if (!Array.isArray(times) || !Array.isArray(values) || !times.length) return null;
  const now = Date.now();
  let best = 0;
  for (let i = 1; i < times.length; i += 1) {
    if (Math.abs(new Date(times[i]).getTime() - now) < Math.abs(new Date(times[best]).getTime() - now)) best = i;
  }
  return values[best];
}

function valueFrom(data, key) {
  const current = data?.current?.[key];
  return finite(current) ? Number(current) : nearestHourly(data, key);
}

function unitFrom(data, key) {
  return data?.current_units?.[key] || data?.hourly_units?.[key] || '';
}

function windMs(value, unit) {
  if (!finite(value)) return null;
  const normalized = String(unit).toLowerCase().replaceAll(' ', '');
  if (['m/s', 'ms-1', 'm·s⁻¹'].includes(normalized)) return Number(value);
  if (['km/h', 'kmh', 'kmh-1'].includes(normalized)) return Number(value) / 3.6;
  return null;
}

function currentKnots(value, unit) {
  if (!finite(value)) return null;
  const normalized = String(unit).toLowerCase().replaceAll(' ', '');
  if (['kn', 'kt', 'kts', 'knot', 'knots'].includes(normalized)) return Number(value);
  if (['km/h', 'kmh', 'kmh-1'].includes(normalized)) return Number(value) / 1.852;
  if (['m/s', 'ms-1', 'm·s⁻¹'].includes(normalized)) return Number(value) * 1.943844;
  return null;
}

function setSource(source, ok, text) {
  document.querySelectorAll(`[data-source="${source}"]`).forEach((card) => card.classList.toggle('source-error', !ok));
  const dot = $(`#${source}-dot`);
  const status = $(`#${source}-source-status`);
  if (dot) dot.className = `source-dot ${ok ? 'ok' : 'error'}`;
  if (status) status.textContent = text;
}

function setUnavailable(source, message) {
  document.querySelectorAll(`[data-source="${source}"]`).forEach((card) => {
    card.classList.add('source-error');
    const values = card.querySelector('.condition-values');
    if (values) values.querySelectorAll('strong, b').forEach((element) => { element.textContent = '–'; });
    else card.querySelector('strong').textContent = 'Utilgjengelig';
    card.querySelector('small').textContent = message;
  });
  setSource(source, false, message);
}

function renderWeather(data) {
  const current = data?.current;
  if (!current || !finite(current.temperature_2m) || !finite(current.wind_speed_10m)) throw new Error('Værsvaret mangler verdier');
  const meanWind = windMs(current.wind_speed_10m, data?.current_units?.wind_speed_10m);
  const gustWind = windMs(current.wind_gusts_10m, data?.current_units?.wind_gusts_10m);
  if (!finite(meanWind) || !finite(gustWind)) throw new Error('Vindsvaret mangler kjent måleenhet');
  $('#weather-value').textContent = `${number(current.temperature_2m)} °C`;
  $('#weather-detail').textContent = weatherText(current.weather_code);
  $('#wind-value').textContent = `${number(meanWind)} m/s`;
  $('#gust-value').textContent = `${number(gustWind)} m/s`;
  $('#wind-detail').textContent = `Fra ${direction(current.wind_direction_10m)}`;
  setSource('weather', true, 'Live værdata kontrollert');
}

function tideTrend(data, currentLevel) {
  const times = data?.hourly?.time || [];
  const values = data?.hourly?.sea_level_height_msl || [];
  if (!times.length || !values.length || !finite(currentLevel)) return 'Trend ikke tilgjengelig';
  const now = Date.now();
  const index = times.findIndex((time) => new Date(time).getTime() >= now);
  const next = values[Math.min(Math.max(index + 1, 0), values.length - 1)];
  if (!finite(next)) return 'Trend ikke tilgjengelig';
  if (Number(next) > Number(currentLevel) + .01) return 'Stigende vannstand';
  if (Number(next) < Number(currentLevel) - .01) return 'Synkende vannstand';
  return 'Nær vendepunkt';
}

function renderMarine(data) {
  const waveHeight = valueFrom(data, 'wave_height');
  const wavePeriod = valueFrom(data, 'wave_period');
  const waveDirection = valueFrom(data, 'wave_direction');
  const seaTemp = valueFrom(data, 'sea_surface_temperature');
  const currentVelocity = valueFrom(data, 'ocean_current_velocity');
  const currentDirection = valueFrom(data, 'ocean_current_direction');
  const currentVelocityKnots = currentKnots(currentVelocity, unitFrom(data, 'ocean_current_velocity'));
  const seaLevel = valueFrom(data, 'sea_level_height_msl');
  const available = [waveHeight, seaTemp, currentVelocityKnots, seaLevel].filter(finite).length;
  if (available < 2) throw new Error('Havsvaret mangler verdier');

  $('#wave-value').textContent = finite(waveHeight) ? `${number(waveHeight)} m` : 'Ikke beregnet';
  $('#wave-detail').textContent = finite(wavePeriod) ? `${number(wavePeriod)} s · fra ${direction(waveDirection)}` : 'Periode ikke tilgjengelig';
  $('#tide-value').textContent = finite(seaLevel) ? `${number(seaLevel, 2)} m` : 'Ikke beregnet';
  $('#tide-detail').textContent = tideTrend(data, seaLevel);
  if (finite(currentVelocityKnots) && finite(currentDirection)) {
    $('#current-value').textContent = `${number(currentVelocityKnots, 2)} kn`;
    $('#current-direction').textContent = `Mot ${direction(currentDirection)} (${Math.round(Number(currentDirection))}°)`;
    $('#current-detail').textContent = 'Modellert strømprognose · ca. 8 km oppløsning';
  } else {
    $('#current-value').textContent = '–';
    $('#current-direction').textContent = '–';
    $('#current-detail').textContent = 'Ingen tilgjengelige strømdata med kjent enhet og retning';
  }
  $('#sea-temp-value').textContent = finite(seaTemp) ? `${number(seaTemp)} °C` : 'Ikke beregnet';
  $('#sea-temp-detail').textContent = 'Modellert overflatetemperatur';
  setSource('marine', true, 'Live havdata kontrollert');
}

function weatherUrl(place) {
  const params = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'Europe/Oslo', forecast_days: '2',
    wind_speed_unit: 'ms',
    current: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}
function marineUrl(place) {
  const variables = 'wave_height,wave_direction,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl';
  const params = new URLSearchParams({ latitude: place.lat, longitude: place.lon, timezone: 'Europe/Oslo', forecast_days: '2', current: variables, hourly: variables });
  return `https://marine-api.open-meteo.com/v1/marine?${params}`;
}

async function loadConditions(place = DEFAULT_PLACE) {
  $('#place-name').textContent = place.name;
  $('#conditions-updated').textContent = 'Henter og kontrollerer datakilder …';
  const results = await Promise.allSettled([fetchJson(weatherUrl(place)), fetchJson(marineUrl(place))]);
  let sourcesOk = 0;
  if (results[0].status === 'fulfilled') {
    try { renderWeather(results[0].value); sourcesOk += 1; } catch (error) { setUnavailable('weather', 'Værdata kunne ikke valideres'); }
  } else setUnavailable('weather', 'Værkilden svarte ikke');
  if (results[1].status === 'fulfilled') {
    try { renderMarine(results[1].value); sourcesOk += 1; } catch (error) { setUnavailable('marine', 'Havdata kunne ikke valideres'); }
  } else setUnavailable('marine', 'Havkilden svarte ikke');
  $('#conditions-updated').textContent = `${sourcesOk}/2 livekilder kontrollert · ${formatTime.format(new Date())}`;
  const badge = $('#marine-status');
  badge.className = `data-status ${sourcesOk ? 'ok' : 'error'}`;
  badge.querySelector('span').textContent = sourcesOk === 2 ? 'Live forhold' : sourcesOk ? 'Delvis live' : 'Kilder utilgjengelige';
}

function renderVisibility() {
  try {
    const saved = JSON.parse(localStorage.getItem(VISIBILITY_KEY));
    if (!saved || !finite(saved.meters)) return;
    $('#visibility-value').textContent = `${number(saved.meters)} m`;
    $('#visibility-detail').textContent = `Registrert ${formatDateTime.format(new Date(saved.savedAt))}`;
  } catch (_) { /* Ignore invalid local values. */ }
}

function bindVisibility() {
  $('#record-visibility').addEventListener('click', () => {
    const input = window.prompt('Hvor mange meter sikt i sjøen ble observert?', '5');
    if (input === null) return;
    const meters = Number(String(input).replace(',', '.'));
    if (!Number.isFinite(meters) || meters <= 0 || meters > 100) {
      window.alert('Skriv inn et tall mellom 0 og 100 meter.');
      return;
    }
    localStorage.setItem(VISIBILITY_KEY, JSON.stringify({ meters, savedAt: new Date().toISOString() }));
    renderVisibility();
  });
}

function bindLocation() {
  $('#use-location').addEventListener('click', () => {
    if (!navigator.geolocation) { window.alert('Posisjon er ikke tilgjengelig i denne nettleseren.'); return; }
    const button = $('#use-location');
    button.disabled = true;
    button.textContent = 'Finner posisjon …';
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const place = { name: 'din posisjon', lat: position.coords.latitude.toFixed(4), lon: position.coords.longitude.toFixed(4) };
        loadConditions(place).finally(() => { button.disabled = false; button.textContent = 'Oppdater min posisjon'; });
      },
      () => { button.disabled = false; button.textContent = 'Bruk min posisjon'; window.alert('Kystblikk fikk ikke tilgang til posisjonen.'); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 }
    );
  });
}

document.addEventListener('DOMContentLoaded', () => {
  renderVisibility();
  bindVisibility();
  bindLocation();
  loadConditions();
});


if (typeof module !== 'undefined' && module.exports) {
  module.exports = { windMs, currentKnots, weatherUrl };
}
