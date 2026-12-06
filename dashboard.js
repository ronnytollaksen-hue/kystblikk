const DEFAULT_PLACE = { name: 'Kopervik', lat: 59.28354, lon: 5.30671 };
const PLACES_KEY = 'kystblikk-places-v1';
const KARTVERKET_TIDE_API = 'https://vannstand.kartverket.no/tideapi.php';
const $ = (selector) => document.querySelector(selector);
const formatTime = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit' });
const formatForecastDateTime = new Intl.DateTimeFormat('nb-NO', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const formatChartTime = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit' });
const formatChartDate = new Intl.DateTimeFormat('nb-NO', { weekday: 'short', day: 'numeric', month: 'short' });
const formatDirectionDay = new Intl.DateTimeFormat('nb-NO', { weekday: 'short', day: 'numeric', month: 'short' });
let selectedPlace = initialPlaceFromUrl();
let selectedForecastTime = new Date();
let locationMap;
let locationMarker;
let pendingLocation;
let savedLocationChoices = [];
let activeConditionDetail = null;
let activeDetailRange = 'hours';
let activeTideReference = 'cd';
const detailState = { weather: null, marine: null, tide: null, tideReferences: { cd: null, nn2000: null }, loading: false };

function finite(value) { return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)); }
function number(value, digits = 1) { return Number(value).toLocaleString('nb-NO', { maximumFractionDigits: digits, minimumFractionDigits: digits }); }
function signedNumber(value, digits = 0) { const n = Number(value); return `${n > 0 ? '+' : ''}${number(n, digits)}`; }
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
  if ([51, 53, 56].includes(c)) return 'Lett yr';
  if ([55, 57].includes(c)) return 'Kraftig yr';
  if ([61, 80].includes(c)) return 'Lett regn';
  if ([63, 66, 81].includes(c)) return 'Regn';
  if ([65, 67, 82].includes(c)) return 'Kraftig regn';
  if ([71, 77, 85].includes(c)) return 'Lett snø';
  if ([73].includes(c)) return 'Snø';
  if ([75, 86].includes(c)) return 'Kraftig snø';
  if ([95, 96, 99].includes(c)) return 'Tordenvær';
  return 'Værdata';
}
function weatherKind(code) {
  const c = Number(code);
  if (c === 0) return 'sun';
  if ([1, 2].includes(c)) return 'partly';
  if (c === 3) return 'cloud';
  if ([45, 48].includes(c)) return 'fog';
  if ([51, 53, 55, 56, 57].includes(c)) return 'drizzle';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return 'rain';
  if ([71, 73, 75, 77, 85, 86].includes(c)) return 'snow';
  if ([95, 96, 99].includes(c)) return 'thunder';
  return 'cloud';
}

function precipitationSummary(data, now = new Date(), maximumHours = 6) {
  const times = data?.hourly?.time;
  const values = data?.hourly?.precipitation;
  const unit = String(data?.hourly_units?.precipitation || '').toLowerCase();
  if (!Array.isArray(times) || !Array.isArray(values) || !times.length || !unit.includes('mm')) return null;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs)) return null;
  const points = times.map((time, index) => ({ time: new Date(time).getTime(), value: Number(values[index]) }))
    .filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value) && point.time >= nowMs)
    .sort((a, b) => a.time - b.time);
  if (!points.length) return null;
  const allTimes = times.map((time) => new Date(time).getTime()).filter(Number.isFinite).sort((a, b) => a - b);
  const stepHours = allTimes.length > 1 ? Math.max(1, Math.round((allTimes[1] - allTimes[0]) / 3600000)) : 1;
  const wantedPoints = Math.max(1, Math.ceil(maximumHours / stepHours));
  const selected = points.slice(0, wantedPoints);
  const periodHours = Math.min(maximumHours, selected.length * stepHours);
  return { amount: selected.reduce((sum, point) => sum + point.value, 0), periodHours };
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || typeof data !== 'object') throw new Error('Ugyldig svar');
    return data;
  } finally { window.clearTimeout(timer); }
}
async function fetchText(url) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (!text || text.length < 20) throw new Error('Tomt svar');
    return text;
  } finally { window.clearTimeout(timer); }
}

function hourlyIndexAtTime(data, target, maximumMinutes = 90) {
  const times = data?.hourly?.time;
  if (!Array.isArray(times) || !times.length) return -1;
  const targetMs = target instanceof Date ? target.getTime() : new Date(target).getTime();
  if (!Number.isFinite(targetMs)) return -1;
  let best = 0;
  for (let i = 1; i < times.length; i += 1) {
    if (Math.abs(new Date(times[i]).getTime() - targetMs) < Math.abs(new Date(times[best]).getTime() - targetMs)) best = i;
  }
  return Math.abs(new Date(times[best]).getTime() - targetMs) <= maximumMinutes * 60000 ? best : -1;
}
function hourlyValue(data, key, index) {
  const values = data?.hourly?.[key];
  return index >= 0 && Array.isArray(values) && finite(values[index]) ? Number(values[index]) : null;
}
function unitFrom(data, key) { return data?.current_units?.[key] || data?.hourly_units?.[key] || ''; }
function forecastDaysFor(target, now = new Date()) {
  const targetMs = target instanceof Date ? target.getTime() : new Date(target).getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(targetMs) || !Number.isFinite(nowMs)) return 2;
  return Math.min(16, Math.max(2, Math.ceil((targetMs - nowMs) / 86400000) + 2));
}
function detailForecastDaysFor(target, now = new Date()) {
  return Math.min(16, Math.max(8, forecastDaysFor(target, now) + 6));
}
function forecastLabel(target) {
  const date = target instanceof Date ? target : new Date(target);
  return Number.isFinite(date.getTime()) ? formatForecastDateTime.format(date) : 'ukjent tidspunkt';
}

function validCoordinates(lat, lon) {
  return finite(lat) && finite(lon) && Number(lat) >= -90 && Number(lat) <= 90 && Number(lon) >= -180 && Number(lon) <= 180;
}
function coordinatesLabel(lat, lon) {
  return validCoordinates(lat, lon) ? `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}` : 'Ikke valgt';
}
function readPlaces() {
  try {
    const places = JSON.parse(localStorage.getItem(PLACES_KEY));
    return Array.isArray(places) ? places : [];
  } catch (_) { return []; }
}
function availableSavedPlaces(places = []) {
  return (Array.isArray(places) ? places : [])
    .filter((place) => place && validCoordinates(place.lat, place.lon))
    .map((place) => ({
      id: String(place.id ?? ''),
      name: String(place.name || 'Lagret sted').trim() || 'Lagret sted',
      lat: Number(place.lat),
      lon: Number(place.lon)
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}
function renderSavedLocationOptions() {
  const select = $('#saved-location');
  const help = $('#saved-location-help');
  if (!select) return [];
  savedLocationChoices = availableSavedPlaces(readPlaces());
  select.replaceChildren();

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = savedLocationChoices.length
    ? `Velg blant ${savedLocationChoices.length} ${savedLocationChoices.length === 1 ? 'lagret sted' : 'lagrede steder'}`
    : 'Ingen lagrede steder på denne enheten';
  select.append(placeholder);

  savedLocationChoices.forEach((place, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = `${place.name} · ${coordinatesLabel(place.lat, place.lon)}`;
    select.append(option);
  });
  select.disabled = savedLocationChoices.length === 0;
  if (help) {
    help.innerHTML = savedLocationChoices.length
      ? 'Velg et sted for å vise det i kartet. Du kan fortsatt flytte punktet.'
      : 'Ingen steder er lagret ennå. <a href="mine-steder.html">Legg til et sted i Mine steder</a>.';
  }
  return savedLocationChoices;
}
function savePlace(place) {
  if (!place || !validCoordinates(place.lat, place.lon)) return false;
  const places = readPlaces();
  const normalizedName = String(place.name || 'Dykkested').trim() || 'Dykkested';
  const duplicate = places.some((saved) => String(saved.name || '').trim().toLowerCase() === normalizedName.toLowerCase()
    && Math.abs(Number(saved.lat) - Number(place.lat)) < 0.00001
    && Math.abs(Number(saved.lon) - Number(place.lon)) < 0.00001);
  if (duplicate) return false;
  places.push({
    id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    name: normalizedName,
    lat: Number(place.lat),
    lon: Number(place.lon),
    note: 'Lagret fra dykkeplanlegging',
    savedAt: new Date().toISOString()
  });
  localStorage.setItem(PLACES_KEY, JSON.stringify(places));
  return true;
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
function windStrength(value) {
  if (!finite(value)) return 0;
  if (Number(value) < 3.4) return 1;
  if (Number(value) < 8) return 2;
  if (Number(value) < 13.9) return 3;
  return 4;
}
function currentStrength(value) {
  if (!finite(value)) return 0;
  if (Number(value) < 0.5) return 1;
  if (Number(value) < 1) return 2;
  if (Number(value) < 2) return 3;
  return 4;
}
function waveStrength(value) {
  if (!finite(value)) return 0;
  if (Number(value) < 0.5) return 1;
  if (Number(value) < 1.25) return 2;
  if (Number(value) < 2.5) return 3;
  return 4;
}
function strengthText(level) { return ['Ukjent', 'Svak', 'Moderat', 'Sterk', 'Svært sterk'][level] || 'Ukjent'; }

function weatherSymbol(kind, label) {
  const cloud = '<path class="wx-cloud" d="M18 45h29a10 10 0 0 0 1-20 15 15 0 0 0-28-4 12 12 0 0 0-2 24Z"/>';
  const sun = '<circle class="wx-sun" cx="26" cy="25" r="10"/><path class="wx-ray" d="M26 5v6M26 39v6M6 25h6M40 25h6M12 11l5 5M35 34l5 5M40 11l-5 5M17 34l-5 5"/>';
  let body = cloud;
  if (kind === 'sun') body = '<circle class="wx-sun" cx="32" cy="32" r="13"/><path class="wx-ray" d="M32 6v9M32 49v9M6 32h9M49 32h9M14 14l7 7M43 43l7 7M50 14l-7 7M21 43l-7 7"/>';
  if (kind === 'partly') body = `${sun}${cloud}`;
  if (kind === 'rain' || kind === 'drizzle') body = `${cloud}<path class="wx-rain" d="M22 50l-3 7M34 50l-3 7M46 50l-3 7"/>`;
  if (kind === 'snow') body = `${cloud}<path class="wx-snow" d="M22 50v9m-4-4h8M38 50v9m-4-4h8"/>`;
  if (kind === 'thunder') body = `${cloud}<path class="wx-thunder" d="M34 47l-7 11h7l-4 8 14-14h-8l4-5Z"/>`;
  if (kind === 'fog') body = `${cloud}<path class="wx-fog" d="M13 51h38M18 58h30"/>`;
  return `<svg class="weather-svg weather-${kind}" viewBox="0 0 64 64" role="img" aria-label="${label}">${body}</svg>`;
}
function directionSymbol(degrees, level, mode) {
  if (!finite(degrees)) return '';
  const raw = Number(degrees);
  const comesFrom = mode === 'wind' || mode === 'wave';
  const travel = comesFrom ? (raw + 180) % 360 : raw;
  const marks = [1, 2, 3, 4].map((n) => `<path class="strength-mark mark-${n}" d="M${18 + ((n - 1) * 9)} 55v5"/>`).join('');
  const aria = mode === 'wind'
    ? `Vind fra ${direction(raw)}, ${strengthText(level)}`
    : mode === 'wave'
      ? `Bølger fra ${direction(raw)}, ${strengthText(level)}`
      : `Strøm mot ${direction(raw)}, ${strengthText(level)}`;
  return `<svg class="direction-svg strength-${level}" viewBox="0 0 64 64" role="img" aria-label="${aria}"><g class="direction-rotor" transform="rotate(${travel} 32 32)"><path class="direction-shaft" d="M32 53V13"/><path class="direction-head" d="M21 25l11-12 11 12"/></g>${marks}</svg>`;
}

function waveComponentText(label, height, period, degrees) {
  if (![height, period, degrees].some(finite)) return `${label}: ikke tilgjengelig`;
  const parts = [];
  if (finite(height)) parts.push(`${number(height)} m`);
  if (finite(period)) parts.push(`${number(period)} s`);
  if (finite(degrees)) parts.push(`fra ${direction(degrees)} (${Math.round(Number(degrees))}°)`);
  return `${label}: ${parts.join(' · ')}`;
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
    card.querySelectorAll('.condition-values strong, .condition-values b').forEach((element) => { element.textContent = '–'; });
    const primary = card.querySelector(':scope > strong');
    if (primary) primary.textContent = 'Utilgjengelig';
    const detail = card.querySelector(':scope > small');
    if (detail) detail.textContent = message;
    card.querySelectorAll('.weather-description, .tide-next-extreme').forEach((element) => { element.textContent = '–'; });
    card.querySelectorAll('.tide-normal-note').forEach((element) => {
      element.textContent = '–';
      element.className = 'tide-normal-note missing';
    });
    card.querySelectorAll('.wave-components small').forEach((element) => { element.textContent = '–'; });
    card.querySelectorAll('.graphic-symbol').forEach((element) => { element.innerHTML = ''; });
  });
  setSource(source, false, message);
}

function renderWeather(data, target) {
  const index = hourlyIndexAtTime(data, target);
  if (index < 0) throw new Error('Ingen værprognose for valgt tidspunkt');
  const temperature = hourlyValue(data, 'temperature_2m', index);
  const weatherCode = hourlyValue(data, 'weather_code', index);
  const windDirection = hourlyValue(data, 'wind_direction_10m', index);
  const meanWind = windMs(hourlyValue(data, 'wind_speed_10m', index), data?.hourly_units?.wind_speed_10m);
  const gustWind = windMs(hourlyValue(data, 'wind_gusts_10m', index), data?.hourly_units?.wind_gusts_10m);
  if (!finite(temperature) || !finite(weatherCode) || !finite(meanWind)) throw new Error('Værprognosen mangler verdier for valgt tidspunkt');
  const condition = weatherText(weatherCode);
  const kind = weatherKind(weatherCode);
  const precipitation = ['rain', 'drizzle'].includes(kind) ? precipitationSummary(data, target) : null;
  const windLevel = windStrength(meanWind);
  $('#weather-symbol').innerHTML = weatherSymbol(kind, condition);
  $('#weather-value').textContent = `${number(temperature)} °C`;
  $('#weather-description').textContent = condition;
  $('#weather-detail').textContent = precipitation
    ? `${number(precipitation.amount)} mm neste ${precipitation.periodHours} ${precipitation.periodHours === 1 ? 'time' : 'timer'}`
    : 'Ingen nedbørsmengde oppgitt for perioden';
  $('#wind-symbol').innerHTML = finite(windDirection) ? directionSymbol(windDirection, windLevel, 'wind') : '';
  $('#wind-value').textContent = `${number(meanWind)} m/s`;
  $('#gust-value').textContent = finite(gustWind) ? `${number(gustWind)} m/s` : 'Ikke tilgjengelig';
  $('#wind-detail').textContent = finite(windDirection)
    ? `${strengthText(windLevel)} · fra ${direction(windDirection)} (${Math.round(Number(windDirection))}°)`
    : `${strengthText(windLevel)} · vindretning ikke tilgjengelig`;
  setSource('weather', true, `Værprognose for ${forecastLabel(target)}`);
}

function renderMarine(data, target) {
  const index = hourlyIndexAtTime(data, target);
  if (index < 0) throw new Error('Ingen sjøprognose for valgt tidspunkt');
  const waveHeight = hourlyValue(data, 'wave_height', index);
  const wavePeriod = hourlyValue(data, 'wave_period', index);
  const wavePeakPeriod = hourlyValue(data, 'wave_peak_period', index);
  const waveDirection = hourlyValue(data, 'wave_direction', index);
  const swellHeight = hourlyValue(data, 'swell_wave_height', index);
  const swellPeriod = hourlyValue(data, 'swell_wave_period', index);
  const swellDirection = hourlyValue(data, 'swell_wave_direction', index);
  const windWaveHeight = hourlyValue(data, 'wind_wave_height', index);
  const windWavePeriod = hourlyValue(data, 'wind_wave_period', index);
  const windWaveDirection = hourlyValue(data, 'wind_wave_direction', index);
  const seaTemp = hourlyValue(data, 'sea_surface_temperature', index);
  const currentVelocity = hourlyValue(data, 'ocean_current_velocity', index);
  const currentDirection = hourlyValue(data, 'ocean_current_direction', index);
  const currentVelocityKnots = currentKnots(currentVelocity, unitFrom(data, 'ocean_current_velocity'));
  const available = [waveHeight, seaTemp, currentVelocityKnots].filter(finite).length;
  if (!available) throw new Error('Sjøprognosen mangler verdier for valgt tidspunkt');

  $('#wave-symbol').innerHTML = finite(waveDirection) ? directionSymbol(waveDirection, waveStrength(waveHeight), 'wave') : '';
  $('#wave-value').textContent = finite(waveHeight) ? `${number(waveHeight)} m` : 'Ikke tilgjengelig';
  const periods = [];
  if (finite(wavePeriod)) periods.push(`periode ${number(wavePeriod)} s`);
  if (finite(wavePeakPeriod)) periods.push(`topp ${number(wavePeakPeriod)} s`);
  if (finite(waveDirection)) periods.push(`fra ${direction(waveDirection)} (${Math.round(Number(waveDirection))}°)`);
  $('#wave-detail').textContent = periods.length ? periods.join(' · ') : 'Ingen bølgedata for valgt tidspunkt';
  $('#swell-detail').textContent = waveComponentText('Dønning', swellHeight, swellPeriod, swellDirection);
  $('#wind-wave-detail').textContent = waveComponentText('Vindbølger', windWaveHeight, windWavePeriod, windWaveDirection);
  if (finite(currentVelocityKnots) && finite(currentDirection)) {
    const level = currentStrength(currentVelocityKnots);
    $('#current-symbol').innerHTML = directionSymbol(currentDirection, level, 'current');
    $('#current-value').textContent = `${number(currentVelocityKnots, 2)} kn`;
    $('#current-direction').textContent = `Mot ${direction(currentDirection)} (${Math.round(Number(currentDirection))}°)`;
    const currentSource = data.currentSources?.[index] || 'Open-Meteo Marine';
    const currentPoint = data.currentSourcePoints?.[index];
    const pointDistance = currentPoint ? distanceKm(selectedPlace, currentPoint) : null;
    const pointNote = finite(pointDistance)
      ? `modellpunkt ca. ${number(pointDistance, 1)} km unna`
      : currentSource === 'Open-Meteo Marine' ? 'modellrute ca. 8 km oppløsning' : 'nærmeste modellpunkt';
    $('#current-detail').textContent = `${currentSource} · ${strengthText(level).toLowerCase()} · ${pointNote}`;
  } else {
    $('#current-symbol').innerHTML = '';
    $('#current-value').textContent = '–';
    $('#current-direction').textContent = '–';
    $('#current-detail').textContent = 'Ingen tilgjengelige strømdata med kjent enhet og retning';
  }
  $('#sea-temp-value').textContent = finite(seaTemp) ? `${number(seaTemp)} °C` : 'Ikke tilgjengelig';
  $('#sea-temp-detail').textContent = finite(seaTemp) ? 'Modellert overflatetemperatur' : 'Ingen sjøtemperatur for valgt tidspunkt';
  const marineSource = data?.forecastSource || 'Open-Meteo';
  const sourcePoint = data?.sourcePoint;
  const pointNote = sourcePoint
    ? ` · modellpunkt ca. ${distanceKm(selectedPlace, sourcePoint).toLocaleString('nb-NO', { maximumFractionDigits: 1 })} km unna`
    : ' · nærmeste sjømodellrute';
  setSource('marine', true, `${marineSource}${pointNote} · prognose for ${forecastLabel(target)}`);
}

function distanceKm(a, b) {
  const radians = (value) => Number(value) * Math.PI / 180;
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}


function apiDateTime(date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}
function tideUrl(place, datatype = 'all', now = new Date(), reference = 'cd') {
  const start = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  const end = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const params = new URLSearchParams({
    tide_request: 'locationdata', lat: place.lat, lon: place.lon,
    fromtime: apiDateTime(start), totime: apiDateTime(end), datatype,
    refcode: ['cd', 'nn2000'].includes(reference) ? reference : 'cd', lang: 'nb', interval: '10', dst: '1', tzone: '1'
  });
  return `${KARTVERKET_TIDE_API}?${params}`;
}
function parseWaterLevels(xmlText) {
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (xml.querySelector('parsererror, error')) throw new Error(xml.querySelector('error')?.textContent || 'Ugyldig XML');
  const location = xml.querySelector('location');
  const result = {
    reference: (xml.querySelector('reflevelcode')?.textContent || '').trim().toUpperCase(),
    location: location ? {
      name: location.getAttribute('name') || location.getAttribute('place') || '',
      code: location.getAttribute('code') || '',
      observationName: location.getAttribute('obsname') || '',
      observationCode: location.getAttribute('obscode') || ''
    } : {},
    observations: [], predictions: [], forecasts: [], surge: [], extremes: []
  };
  xml.querySelectorAll('data').forEach((group) => {
    const type = (group.getAttribute('type') || '').toLowerCase();
    group.querySelectorAll('waterlevel').forEach((node) => {
      const value = Number(node.getAttribute('value'));
      const time = node.getAttribute('time');
      const flag = (node.getAttribute('flag') || '').toLowerCase();
      if (!Number.isFinite(value) || !time || Number.isNaN(new Date(time).getTime())) return;
      const item = { value, time, flag, type };
      if (['high', 'low'].includes(flag)) result.extremes.push(item);
      else if (type.includes('observ')) result.observations.push(item);
      else if (type.includes('surge') || type.includes('weather')) result.surge.push(item);
      else if (type.includes('forecast') || type.includes('progn')) result.forecasts.push(item);
      else if (type.includes('predict') || type.includes('tide')) result.predictions.push(item);
    });
  });
  Object.keys(result).forEach((key) => { if (Array.isArray(result[key])) result[key].sort((a, b) => new Date(a.time) - new Date(b.time)); });
  return result;
}
function nearestRecord(series, target, maximumMinutes = Infinity) {
  if (!Array.isArray(series) || !series.length) return null;
  const targetMs = target instanceof Date ? target.getTime() : new Date(target).getTime();
  let best = series[0];
  for (let i = 1; i < series.length; i += 1) {
    if (Math.abs(new Date(series[i].time).getTime() - targetMs) < Math.abs(new Date(best.time).getTime() - targetMs)) best = series[i];
  }
  return Math.abs(new Date(best.time).getTime() - targetMs) <= maximumMinutes * 60000 ? best : null;
}
function deviationText(value) {
  if (!finite(value)) return { value: 'Ikke tilgjengelig', detail: 'Værbidrag kan ikke beregnes uten både vannstand og astronomisk tide', state: 'missing' };
  const magnitude = Math.abs(Number(value));
  if (magnitude < 0.5) return { value: 'Som astronomisk tide', detail: 'Avvik mindre enn 0,5 cm ved samme tidspunkt', state: 'neutral' };
  return {
    value: `${number(magnitude, 0)} cm ${Number(value) > 0 ? 'høyere' : 'lavere'}`,
    detail: 'enn astronomisk tide ved samme tidspunkt (værbidrag)',
    state: Number(value) > 0 ? 'positive' : 'negative'
  };
}
function compactTideStatus(value) {
  if (!finite(value)) return { value: 'Ikke tilgjengelig', detail: 'Kartverket mangler sammenlignbare data', state: 'missing' };
  const amount = Number(value);
  if (Math.abs(amount) < 0.5) return { value: 'Som normalt', detail: 'Omtrent som astronomisk tide', state: 'neutral' };
  return {
    value: `${amount > 0 ? 'Høyere' : 'Lavere'} enn normalt`,
    detail: 'Sammenlignet med astronomisk tide',
    state: amount > 0 ? 'positive' : 'negative'
  };
}
function nextTideExtreme(extremes, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs)) return null;
  return (extremes || [])
    .filter((item) => ['high', 'low'].includes(item?.flag) && new Date(item.time).getTime() > nowMs)
    .sort((a, b) => new Date(a.time) - new Date(b.time))[0] || null;
}
function nextTideExtremeByFlag(extremes, flag, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs) || !['high', 'low'].includes(flag)) return null;
  return (extremes || [])
    .filter((item) => item?.flag === flag && new Date(item.time).getTime() > nowMs)
    .sort((a, b) => new Date(a.time) - new Date(b.time))[0] || null;
}
function tideExtremeLabel(item, fallback) {
  if (!item || !Number.isFinite(new Date(item.time).getTime())) return fallback;
  const height = finite(item.value) ? ` · ${waterLevelCentimetres(item.value)}` : '';
  return `${formatTime.format(new Date(item.time))}${height}`;
}
function nextTideExtremeText(extremes, now = new Date()) {
  const next = nextTideExtreme(extremes, now);
  if (!next) return 'Neste høy- eller lavvann er ikke tilgjengelig';
  const label = next.flag === 'high' ? 'Neste høyvann' : 'Neste lavvann';
  return `${label} kl. ${formatTime.format(new Date(next.time))}`;
}
function tideMovement(predictions, extremes, now = new Date()) {
  const nextExtreme = nextTideExtreme(extremes, now);
  if (nextExtreme) return nextExtreme.flag === 'high' ? 'På vei mot flo' : 'På vei mot fjære';

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const series = (predictions || [])
    .filter((item) => finite(item?.value) && Number.isFinite(new Date(item.time).getTime()))
    .sort((a, b) => new Date(a.time) - new Date(b.time));
  if (!Number.isFinite(nowMs) || series.length < 2) return 'Retning ikke tilgjengelig';
  const before = [...series].reverse().find((item) => new Date(item.time).getTime() <= nowMs);
  const after = series.find((item) => new Date(item.time).getTime() > nowMs);
  if (!before || !after) return 'Retning ikke tilgjengelig';
  const change = Number(after.value) - Number(before.value);
  if (change > 0.2) return 'På vei mot flo';
  if (change < -0.2) return 'På vei mot fjære';
  return 'Nær vendepunkt';
}
function waterLevelCentimetres(value) {
  if (!finite(value)) return 'Ikke tilgjengelig';
  const rounded = Math.round(Number(value));
  return `${rounded < 0 ? '−' : ''}${Math.abs(rounded).toLocaleString('nb-NO')} cm`;
}
function parseTideResponses(allXml, tabXml, expectedReference = 'cd') {
  const data = parseWaterLevels(allXml);
  const expected = String(expectedReference).toUpperCase();
  if (data.reference !== expected) throw new Error(`Kartverket returnerte ikke ${expected}-verdier for valgt sted`);
  if (tabXml) {
    const turns = parseWaterLevels(tabXml);
    if (turns.reference !== expected) throw new Error(`Kartverket returnerte ikke ${expected}-vendepunkter for valgt sted`);
    data.extremes = [...data.extremes, ...turns.extremes].sort((a, b) => new Date(a.time) - new Date(b.time));
  }
  if (!data.predictions.length && !data.observations.length && !data.forecasts.length) throw new Error('Vannstandssvaret mangler data');
  data.reference = expectedReference;
  return data;
}
function tideReferenceName(reference) { return reference === 'nn2000' ? 'NN2000' : 'sjøkartnull'; }
function renderTideData(data, now = new Date(), reference = activeTideReference) {
  const observation = nearestRecord(data.observations, now, 90);
  const forecast = nearestRecord(data.forecasts, now, 180);
  const primary = observation || forecast || nearestRecord(data.predictions, now, 180);
  if (!primary) throw new Error('Ingen tidevannsdata for valgt tidspunkt');
  const tideAtTime = primary ? nearestRecord(data.predictions, new Date(primary.time), 90) : null;
  const surgeAtTime = primary ? nearestRecord(data.surge, new Date(primary.time), 90) : null;
  const deviation = surgeAtTime?.value ?? (primary && tideAtTime && (observation || forecast) ? primary.value - tideAtTime.value : null);
  const compact = compactTideStatus(deviation);
  $('#tide-value').textContent = primary ? waterLevelCentimetres(primary.value) : 'Ikke tilgjengelig';
  $('#tide-trend').textContent = tideMovement(data.predictions, data.extremes, now);
  $('#tide-next-extreme').textContent = nextTideExtremeText(data.extremes, now);
  $('#tide-normal').textContent = compact.value;
  $('#tide-normal').className = `tide-normal-note ${compact.state}`;
  setSource('tide', true, `Kartverket for ${forecastLabel(now)} · ${tideReferenceName(reference)} · ${observation ? 'observasjon og tideprognose' : forecast ? 'vannstandsvarsel' : 'astronomisk tideprognose'}`);
  return data;
}
function renderTide(allXml, tabXml, now = new Date(), reference = 'cd') {
  return renderTideData(parseTideResponses(allXml, tabXml, reference), now, reference);
}

function weatherUrl(place, target = new Date()) {
  const params = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'Europe/Oslo', forecast_days: String(detailForecastDaysFor(target)), wind_speed_unit: 'ms',
    hourly: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation'
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}
function marineUrl(place, target = new Date()) {
  const variables = 'wave_height,wave_direction,wave_period,wave_peak_period,wind_wave_height,wind_wave_direction,wind_wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction';
  const params = new URLSearchParams({ latitude: place.lat, longitude: place.lon, timezone: 'Europe/Oslo', forecast_days: String(detailForecastDaysFor(target)), cell_selection: 'sea', wind_speed_unit: 'ms', hourly: variables });
  return `https://marine-api.open-meteo.com/v1/marine?${params}`;
}

function oceanForecastUrl(place) {
  const config = window.KYSTBLIKK_SUPABASE;
  if (!config?.url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(String(config.url))) throw new Error('MET Norge-proxyen er ikke konfigurert');
  const params = new URLSearchParams({ lat: String(place.lat), lon: String(place.lon) });
  return `${config.url}/functions/v1/oceanforecast?${params}`;
}
function normalizeOceanForecast(data) {
  const series = data?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) throw new Error('MET Norge leverte ingen bølgeprognose for punktet');
  const hourly = {
    time: [], wave_height: [], wave_direction: [], wave_period: [], wave_peak_period: [],
    swell_wave_height: [], swell_wave_direction: [], swell_wave_period: [],
    wind_wave_height: [], wind_wave_direction: [], wind_wave_period: [],
    sea_surface_temperature: [], ocean_current_velocity: [], ocean_current_direction: []
  };
  for (const entry of series) {
    const details = entry?.data?.instant?.details;
    if (!entry?.time || !details) continue;
    hourly.time.push(entry.time);
    hourly.wave_height.push(details.sea_surface_wave_height ?? null);
    hourly.wave_direction.push(details.sea_surface_wave_from_direction ?? null);
    hourly.wave_period.push(details.sea_surface_wave_mean_period ?? null);
    hourly.wave_peak_period.push(details.sea_surface_wave_period_at_variance_spectral_density_maximum ?? null);
    hourly.swell_wave_height.push(null); hourly.swell_wave_direction.push(null); hourly.swell_wave_period.push(null);
    hourly.wind_wave_height.push(null); hourly.wind_wave_direction.push(null); hourly.wind_wave_period.push(null);
    hourly.sea_surface_temperature.push(details.sea_water_temperature ?? null);
    hourly.ocean_current_velocity.push(details.sea_water_speed ?? null);
    hourly.ocean_current_direction.push(details.sea_water_to_direction ?? null);
  }
  if (!hourly.time.length || !hourly.wave_height.some(finite)) throw new Error('MET Norge mangler bølgehøyde for punktet');
  const coordinates = data?.geometry?.coordinates;
  return {
    hourly,
    hourly_units: { wave_height: 'm', wave_direction: '°', wave_period: 's', wave_peak_period: 's', ocean_current_velocity: 'm/s', sea_surface_temperature: '°C' },
    forecastSource: 'MET Norge Oceanforecast',
    sourcePoint: Array.isArray(coordinates) && coordinates.length >= 2 ? { lat: Number(coordinates[1]), lon: Number(coordinates[0]) } : null,
    modelUpdatedAt: data?.properties?.meta?.updated_at || null
  };
}
function marinePoint(data) {
  return finite(data?.latitude) && finite(data?.longitude)
    ? { lat: Number(data.latitude), lon: Number(data.longitude) }
    : null;
}
function addOpenMeteoCurrentMetadata(data) {
  const point = marinePoint(data);
  const times = data?.hourly?.time || [];
  const speeds = data?.hourly?.ocean_current_velocity || [];
  const directions = data?.hourly?.ocean_current_direction || [];
  return {
    ...data,
    forecastSource: data?.forecastSource || 'Open-Meteo Marine',
    currentSources: times.map((_, index) => finite(speeds[index]) && finite(directions[index]) ? 'Open-Meteo Marine' : null),
    currentSourcePoints: times.map(() => point)
  };
}
function mergeMarineForecasts(oceanForecast, openMeteo) {
  const preferred = normalizeOceanForecast(oceanForecast);
  const ancillary = ['swell_wave_height', 'swell_wave_direction', 'swell_wave_period', 'wind_wave_height', 'wind_wave_direction', 'wind_wave_period', 'sea_surface_temperature'];
  const times = preferred.hourly.time.map((time) => new Date(time).getTime());
  for (const key of ancillary) {
    preferred.hourly[key] = times.map((time) => {
      const index = hourlyIndexAtTime(openMeteo, new Date(time));
      return hourlyValue(openMeteo, key, index);
    });
    if (openMeteo?.hourly_units?.[key]) preferred.hourly_units[key] = openMeteo.hourly_units[key];
  }

  const openPoint = marinePoint(openMeteo);
  preferred.currentSources = [];
  preferred.currentSourcePoints = [];
  const speeds = [];
  const directions = [];
  for (const time of times) {
    const index = hourlyIndexAtTime(openMeteo, new Date(time));
    const metSpeed = hourlyValue(preferred, 'ocean_current_velocity', hourlyIndexAtTime(preferred, new Date(time)));
    const metDirection = hourlyValue(preferred, 'ocean_current_direction', hourlyIndexAtTime(preferred, new Date(time)));
    const openSpeed = hourlyValue(openMeteo, 'ocean_current_velocity', index);
    const openDirection = hourlyValue(openMeteo, 'ocean_current_direction', index);
    const useMet = finite(metSpeed) && finite(metDirection);
    const useOpenMeteo = !useMet && finite(openSpeed) && finite(openDirection);
    speeds.push(useMet ? metSpeed : useOpenMeteo ? openSpeed : null);
    directions.push(useMet ? metDirection : useOpenMeteo ? openDirection : null);
    preferred.currentSources.push(useMet ? 'MET Norge Oceanforecast' : useOpenMeteo ? 'Open-Meteo Marine' : null);
    preferred.currentSourcePoints.push(useMet ? preferred.sourcePoint : useOpenMeteo ? openPoint : null);
  }
  preferred.hourly.ocean_current_velocity = speeds;
  preferred.hourly.ocean_current_direction = directions;
  if (openMeteo?.hourly_units?.ocean_current_velocity && !speeds.some((_, index) => preferred.currentSources[index] === 'MET Norge Oceanforecast')) {
    preferred.hourly_units.ocean_current_velocity = openMeteo.hourly_units.ocean_current_velocity;
  }
  return preferred;
}
function preferredMarineForecast(oceanForecast, openMeteo, target) {
  if (oceanForecast) {
    try {
      const preferred = mergeMarineForecasts(oceanForecast, openMeteo);
      const index = hourlyIndexAtTime(preferred, target);
      if (index >= 0 && finite(hourlyValue(preferred, 'wave_height', index))) return preferred;
    } catch (_) { /* Use Open-Meteo when MET Norway has no usable point or time. */ }
  }
  if (!openMeteo) throw new Error('Ingen tilgjengelig sjøprognose for valgt tidspunkt');
  return addOpenMeteoCurrentMetadata(openMeteo);
}


function seriesFromHourly(data, key, start, horizonHours, transform = (value) => value, sampleEvery = 1) {
  const times = data?.hourly?.time;
  const values = data?.hourly?.[key];
  if (!Array.isArray(times) || !Array.isArray(values)) return [];
  const startMs = start instanceof Date ? start.getTime() : new Date(start).getTime();
  const endMs = startMs + horizonHours * 3600000;
  return times.map((time, index) => ({ time: new Date(time), value: transform(values[index], data) }))
    .filter((point, index) => index % sampleEvery === 0
      && Number.isFinite(point.time.getTime())
      && point.time.getTime() >= startMs
      && point.time.getTime() <= endMs
      && finite(point.value))
    .map((point) => ({ time: point.time, value: Number(point.value) }));
}

function windDirectionPoints(data, start, horizonHours, sampleEvery = 6) {
  const times = data?.hourly?.time;
  const directions = data?.hourly?.wind_direction_10m;
  const speeds = data?.hourly?.wind_speed_10m;
  const gusts = data?.hourly?.wind_gusts_10m;
  if (!Array.isArray(times) || !Array.isArray(directions)) return [];
  const startMs = start instanceof Date ? start.getTime() : new Date(start).getTime();
  const endMs = startMs + horizonHours * 3600000;
  const windUnit = data?.hourly_units?.wind_speed_10m;
  const gustUnit = data?.hourly_units?.wind_gusts_10m;
  return times.map((time, index) => ({
    time: new Date(time),
    degrees: Number(directions[index]),
    speed: finite(speeds?.[index]) ? windMs(speeds[index], windUnit) : null,
    gust: finite(gusts?.[index]) ? windMs(gusts[index], gustUnit) : null
  }))
    .filter((point) => Number.isFinite(point.time.getTime())
      && point.time.getTime() >= startMs
      && point.time.getTime() <= endMs
      && finite(point.degrees))
    .filter((point, index) => index % sampleEvery === 0);
}

function currentDirectionPoints(data, start, horizonHours, sampleEvery = 6) {
  const times = data?.hourly?.time;
  const directions = data?.hourly?.ocean_current_direction;
  const speeds = data?.hourly?.ocean_current_velocity;
  if (!Array.isArray(times) || !Array.isArray(directions)) return [];
  const startMs = start instanceof Date ? start.getTime() : new Date(start).getTime();
  const endMs = startMs + horizonHours * 3600000;
  const currentUnit = data?.hourly_units?.ocean_current_velocity;
  return times.map((time, index) => ({
    time: new Date(time),
    degrees: Number(directions[index]),
    speed: finite(speeds?.[index]) ? currentKnots(speeds[index], currentUnit) : null
  }))
    .filter((point) => Number.isFinite(point.time.getTime())
      && point.time.getTime() >= startMs
      && point.time.getTime() <= endMs
      && finite(point.degrees))
    .filter((point, index) => index % sampleEvery === 0);
}

function waveDirectionPoints(data, start, horizonHours, sampleEvery = 6) {
  const times = data?.hourly?.time;
  const directions = data?.hourly?.wave_direction;
  const heights = data?.hourly?.wave_height;
  const periods = data?.hourly?.wave_period;
  if (!Array.isArray(times) || !Array.isArray(directions)) return [];
  const startMs = start instanceof Date ? start.getTime() : new Date(start).getTime();
  const endMs = startMs + horizonHours * 3600000;
  return times.map((time, index) => ({
    time: new Date(time),
    degrees: Number(directions[index]),
    height: finite(heights?.[index]) ? Number(heights[index]) : null,
    period: finite(periods?.[index]) ? Number(periods[index]) : null
  }))
    .filter((point) => Number.isFinite(point.time.getTime())
      && point.time.getTime() >= startMs
      && point.time.getTime() <= endMs
      && finite(point.degrees))
    .filter((point, index) => index % sampleEvery === 0);
}

function weatherDetailPoints(data, start, horizonHours, sampleEvery = 3) {
  const times = data?.hourly?.time;
  const codes = data?.hourly?.weather_code;
  const temperatures = data?.hourly?.temperature_2m;
  const precipitation = data?.hourly?.precipitation;
  const precipitationUnit = String(data?.hourly_units?.precipitation || '').toLowerCase();
  if (!Array.isArray(times) || !Array.isArray(codes)) return [];
  const startMs = start instanceof Date ? start.getTime() : new Date(start).getTime();
  const endMs = startMs + horizonHours * 3600000;
  return times.map((time, index) => ({
    time: new Date(time),
    code: finite(codes[index]) ? Number(codes[index]) : null,
    temperature: finite(temperatures?.[index]) ? Number(temperatures[index]) : null,
    precipitation: precipitationUnit.includes('mm') && finite(precipitation?.[index]) ? Number(precipitation[index]) : null
  }))
    .filter((point) => Number.isFinite(point.time.getTime())
      && point.time.getTime() >= startMs
      && point.time.getTime() <= endMs
      && finite(point.code))
    .filter((point, index) => index % sampleEvery === 0);
}

function buildDirectionTimeline(points, range = 'hours', mode = 'wind') {
  if (!Array.isArray(points) || !points.length) return '';
  const current = mode === 'current';
  const wave = mode === 'wave';
  const groups = [];
  points.forEach((point) => {
    const key = `${point.time.getFullYear()}-${point.time.getMonth()}-${point.time.getDate()}`;
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, label: formatDirectionDay.format(point.time), points: [] };
      groups.push(group);
    }
    group.points.push(point);
  });
  const rows = groups.map((group) => {
    const samples = group.points.map((point) => {
      const degrees = ((Number(point.degrees) % 360) + 360) % 360;
      const travel = current ? degrees : (degrees + 180) % 360;
      const compass = direction(degrees);
      // A non-breaking space keeps the unit attached to the value even in a
      // narrow time card. The CSS also treats the complete value as one item.
      const speed = finite(point.speed) ? `${number(point.speed, current ? 2 : 1)}\u00a0${current ? 'kn' : 'm/s'}` : '–';
      const gust = !current && finite(point.gust) ? `${number(point.gust, 1)}\u00a0m/s` : '–';
      const height = wave && finite(point.height) ? `${number(point.height, 1)}\u00a0m` : '–';
      const period = wave && finite(point.period) ? `${number(point.period, 1)}\u00a0s` : '';
      const label = current
        ? `${formatChartTime.format(point.time)}: strøm mot ${compass}, ${speed}`
        : wave
          ? `${formatChartTime.format(point.time)}: bølger fra ${compass}, høyde ${height}${period ? `, periode ${period}` : ''}`
          : `${formatChartTime.format(point.time)}: vind fra ${compass}, middelvind ${speed}, vindkast ${gust}`;
      const values = current
        ? `<div class="direction-values"><span><b>Strøm</b><em>${speed}</em></span></div>`
        : wave
          ? `<div class="direction-values"><span><b>Høyde</b><em>${height}</em></span>${period ? `<span><b>Periode</b><em>${period}</em></span>` : ''}</div>`
          : `<div class="direction-values"><span><b>Middel</b><em>${speed}</em></span><span><b>Kast</b><em>${gust}</em></span></div>`;
      const modeClass = current ? ' current-direction-point' : wave ? ' wave-direction-point' : '';
      return `<div class="wind-direction-point${modeClass}" title="${label}" aria-label="${label}"><time datetime="${point.time.toISOString()}">${formatChartTime.format(point.time)}</time><div class="direction-bearing"><span class="wind-direction-arrow" style="--wind-travel:${travel}deg" aria-hidden="true">↑</span><strong>${compass}</strong></div>${values}</div>`;
    }).join('');
    return `<div class="wind-direction-day"><h4>${group.label}</h4><div class="wind-direction-points">${samples}</div></div>`;
  }).join('');
  const heading = `${current ? 'Strømretning' : wave ? 'Bølgeretning' : 'Vindretning'} de neste ${range === 'days' ? '7 døgnene' : '48 timene'}`;
  const explanation = current
    ? 'Pilen og bokstavene viser hvilken retning strømmen går mot.'
    : wave
      ? 'Pilen viser hvor bølgene beveger seg. Bokstavene viser hvor bølgene kommer fra.'
      : 'Pilen viser hvor vinden blåser. Bokstavene viser hvor vinden kommer fra.';
  return `<section aria-labelledby="direction-timeline-title"><div class="wind-direction-heading"><div><p class="eyebrow">RETNING GJENNOM PERIODEN</p><h3 id="direction-timeline-title">${heading}</h3></div><p>${explanation}</p></div><div class="wind-direction-days">${rows}</div></section>`;
}

function buildWindDirectionTimeline(points, range = 'hours') { return buildDirectionTimeline(points, range, 'wind'); }
function buildCurrentDirectionTimeline(points, range = 'hours') { return buildDirectionTimeline(points, range, 'current'); }
function buildWaveDirectionTimeline(points, range = 'hours') { return buildDirectionTimeline(points, range, 'wave'); }

function buildWeatherTimeline(points, range = 'hours') {
  if (!Array.isArray(points) || !points.length) return '';
  const groups = [];
  points.forEach((point) => {
    const key = `${point.time.getFullYear()}-${point.time.getMonth()}-${point.time.getDate()}`;
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, label: formatDirectionDay.format(point.time), points: [] };
      groups.push(group);
    }
    group.points.push(point);
  });
  const rows = groups.map((group) => {
    const samples = group.points.map((point) => {
      const description = weatherText(point.code);
      const temperature = finite(point.temperature) ? `${number(point.temperature, 1)}\u00a0°C` : '–';
      const precipitation = finite(point.precipitation) ? `${number(point.precipitation, 1)}\u00a0mm / 1\u00a0t` : '';
      const label = `${formatChartTime.format(point.time)}: ${description}, temperatur ${temperature}${precipitation ? `, nedbør ${precipitation}` : ''}`;
      return `<div class="wind-direction-point weather-timeline-point" title="${label}" aria-label="${label}"><time datetime="${point.time.toISOString()}">${formatChartTime.format(point.time)}</time><div class="weather-timeline-symbol">${weatherSymbol(point.code)}</div><div class="direction-values"><span><b>Vær</b><em>${description}</em></span><span><b>Temp.</b><em>${temperature}</em></span>${precipitation ? `<span><b>Nedbør</b><em>${precipitation}</em></span>` : ''}</div></div>`;
    }).join('');
    return `<div class="wind-direction-day"><h4>${group.label}</h4><div class="wind-direction-points weather-timeline-points">${samples}</div></div>`;
  }).join('');
  const heading = `Værutvikling de neste ${range === 'days' ? '7 døgnene' : '48 timene'}`;
  return `<section aria-labelledby="weather-timeline-title"><div class="wind-direction-heading"><div><p class="eyebrow">VÆR GJENNOM PERIODEN</p><h3 id="weather-timeline-title">${heading}</h3></div><p>Nedbør vises som millimeter for den oppgitte prognosetimen.</p></div><div class="wind-direction-days">${rows}</div></section>`;
}

function conditionDetailSeries(type, state, start = new Date(), range = 'hours') {
  const horizonHours = range === 'days' ? 168 : 48;
  const sampleEvery = range === 'days' ? 3 : 1;
  if (type === 'weather' && state?.weather) {
    return {
      unit: '°C', minZero: false,
      weatherPoints: weatherDetailPoints(state.weather, start, horizonHours, range === 'days' ? 6 : 3),
      series: [{ label: 'Lufttemperatur', color: '#64edc8', points: seriesFromHourly(state.weather, 'temperature_2m', start, horizonHours, Number, sampleEvery) }],
      note: 'Timeprognose fra Open-Meteo. Værboksene viser værtype, lufttemperatur og nedbør i millimeter for én prognosetime når kilden leverer verdien.'
    };
  }
  if (type === 'wind' && state?.weather) {
    const windUnit = state.weather?.hourly_units?.wind_speed_10m;
    const gustUnit = state.weather?.hourly_units?.wind_gusts_10m;
    return {
      unit: 'm/s', minZero: true, directionMode: 'from',
      directionPoints: windDirectionPoints(state.weather, start, horizonHours, range === 'days' ? 6 : 3),
      series: [
        { label: 'Middelvind', color: '#64edc8', points: seriesFromHourly(state.weather, 'wind_speed_10m', start, horizonHours, (value) => windMs(value, windUnit), sampleEvery) },
        { label: 'Vindkast', color: '#ffd76a', points: seriesFromHourly(state.weather, 'wind_gusts_10m', start, horizonHours, (value) => windMs(value, gustUnit), sampleEvery) }
      ],
      note: 'Timeprognose fra Open-Meteo. Vindpilen på flisen viser hvor vinden kommer fra.'
    };
  }
  if (type === 'wave' && state?.marine) {
    return {
      unit: 'm', minZero: true, directionMode: 'from',
      directionPoints: waveDirectionPoints(state.marine, start, horizonHours, range === 'days' ? 6 : 3),
      series: [
        { label: 'Bølgehøyde', color: '#35c6ef', points: seriesFromHourly(state.marine, 'wave_height', start, horizonHours, Number, sampleEvery) },
        { label: 'Dønning', color: '#64edc8', points: seriesFromHourly(state.marine, 'swell_wave_height', start, horizonHours, Number, sampleEvery) },
        { label: 'Vindbølger', color: '#ffd76a', points: seriesFromHourly(state.marine, 'wind_wave_height', start, horizonHours, Number, sampleEvery) }
      ],
      note: 'Modellprognose fra nærmeste sjømodellrute. Tidsboksene viser samlet bølgehøyde, retning og periode der kilden har data. Lokal vind, skjerming og grunne områder kan gi andre forhold.'
    };
  }
  if (type === 'current' && state?.marine) {
    const currentUnit = state.marine?.hourly_units?.ocean_current_velocity;
    return {
      unit: 'kn', minZero: true, directionMode: 'toward',
      directionPoints: currentDirectionPoints(state.marine, start, horizonHours, range === 'days' ? 6 : 3),
      series: [{
        label: 'Strømstyrke',
        color: '#64edc8',
        points: seriesFromHourly(state.marine, 'ocean_current_velocity', start, horizonHours, (value) => currentKnots(value, currentUnit), sampleEvery)
      }],
      note: `Modellert overflatestrøm i knop. Kilde for perioden: ${[...new Set(state.marine.currentSources?.filter(Boolean) || [])].join(' / ') || 'ikke tilgjengelig'}. MET Norge prioriteres når modellen har strømdata; Open-Meteo brukes som reserve. Pilene viser hvilken retning strømmen går.`
    };
  }
  if (type === 'sea-temperature' && state?.marine) {
    return {
      unit: '°C', minZero: false,
      series: [{ label: 'Sjøtemperatur', color: '#35c6ef', points: seriesFromHourly(state.marine, 'sea_surface_temperature', start, horizonHours, Number, sampleEvery) }],
      note: 'Modellert sjøoverflatetemperatur fra Open-Meteo Marine for valgt GPS-punkt og tidspunkt. Grafen viser bare verdier som finnes i kildens tidsserie; manglende timer fylles ikke inn.'
    };
  }
  if (type === 'tide' && state?.tide) {
    const startMs = start instanceof Date ? start.getTime() : new Date(start).getTime();
    const endMs = startMs + horizonHours * 3600000;
    const interval = range === 'days' ? 6 : 3;
    const tidePoints = (items) => (items || [])
      .filter((item, index) => index % interval === 0 && finite(item?.value))
      .map((item) => ({ time: new Date(item.time), value: Number(item.value) }))
      .filter((point) => Number.isFinite(point.time.getTime()) && point.time.getTime() >= startMs && point.time.getTime() <= endMs);
    return {
      unit: 'cm', minZero: false,
      // Flo/fjære remains in the summary cards below, but the chart itself is
      // deliberately kept free of black labels and point markers.
      markers: [],
      series: [
        { label: 'Målt vannstand', color: '#35c6ef', points: tidePoints(state.tide.observations) },
        { label: 'Vannstandsvarsel', color: '#64edc8', points: tidePoints(state.tide.forecasts) },
        { label: 'Beregnet tidevann', color: '#ffd76a', points: tidePoints(state.tide.predictions) }
      ],
      note: `Kartverket-data i centimeter over ${tideReferenceName(activeTideReference)} for valgt GPS-punkt. Blå viser målinger, grønn viser vannstandsvarsel med værpåvirkning, og gul viser beregnet astronomisk tidevann. Målinger vises bare for tidspunkter der observasjoner finnes.`
    };
  }
  return { unit: '', minZero: false, series: [], note: '' };
}

function chartBounds(model) {
  const values = (model?.series || []).flatMap((series) => series.points || []).map((point) => Number(point.value)).filter(Number.isFinite);
  if (!values.length) return null;
  let minimum = Math.min(...values);
  let maximum = Math.max(...values);
  if (model.minZero) minimum = Math.min(0, minimum);
  if (!model.minZero && minimum > 0) minimum *= 0.92;
  if (maximum < 0) maximum *= 0.92;
  if (Math.abs(maximum - minimum) < 0.01) { minimum -= 0.5; maximum += 0.5; }
  const padding = (maximum - minimum) * 0.08;
  return { minimum: minimum - (model.minZero && minimum === 0 ? 0 : padding), maximum: maximum + padding };
}

function chartTooltipDetails(model, directionIndex) {
  const point = model?.directionPoints?.[directionIndex];
  if (!point?.time || !finite(point.degrees)) return null;
  const timeMs = point.time.getTime();
  const values = (model.series || []).map((series) => {
    const candidates = (series.points || []).filter((item) => item?.time instanceof Date && finite(item.value));
    if (!candidates.length) return null;
    const nearest = candidates.reduce((best, item) => Math.abs(item.time.getTime() - timeMs) < Math.abs(best.time.getTime() - timeMs) ? item : best);
    const digits = model.unit === 'kn' ? 2 : model.unit === 'cm' ? 0 : 1;
    return { label: series.label, value: `${number(nearest.value, digits)} ${model.unit}`.trim() };
  }).filter(Boolean);
  const degrees = ((Number(point.degrees) % 360) + 360) % 360;
  return {
    time: formatForecastDateTime.format(point.time),
    direction: `${model.directionMode === 'from' ? 'Fra' : 'Mot'} ${direction(degrees)} (${Math.round(degrees)}°)`,
    values
  };
}

function buildLineChart(model, range = 'hours') {
  const allPoints = (model?.series || []).flatMap((series) => series.points || []);
  const bounds = chartBounds(model);
  if (!bounds || !allPoints.length) return '';
  const directionPoints = Array.isArray(model?.directionPoints) ? model.directionPoints : [];
  const hasDirections = directionPoints.length > 0;
  const width = 820; const height = hasDirections ? 370 : 330;
  const left = 72; const right = 22; const top = 24; const bottom = hasDirections ? 88 : 54;
  const plotWidth = width - left - right; const plotHeight = height - top - bottom;
  const times = allPoints.map((point) => point.time.getTime()).filter(Number.isFinite);
  const firstTime = Math.min(...times); const lastTime = Math.max(...times);
  const timeSpan = Math.max(1, lastTime - firstTime);
  const valueSpan = Math.max(0.0001, bounds.maximum - bounds.minimum);
  const x = (time) => left + ((time.getTime() - firstTime) / timeSpan) * plotWidth;
  const y = (value) => top + ((bounds.maximum - Number(value)) / valueSpan) * plotHeight;
  const valueLabel = (value) => `${number(value, model.unit === 'cm' ? 0 : Math.abs(value) < 10 ? 1 : 0)} ${model.unit}`.trim();
  const yGrid = Array.from({ length: 5 }, (_, index) => {
    const ratio = index / 4; const value = bounds.maximum - valueSpan * ratio; const yPos = top + plotHeight * ratio;
    return `<g><line class="detail-chart-grid" x1="${left}" y1="${yPos.toFixed(1)}" x2="${width - right}" y2="${yPos.toFixed(1)}"/><text class="detail-chart-axis" x="${left - 10}" y="${(yPos + 4).toFixed(1)}" text-anchor="end">${valueLabel(value)}</text></g>`;
  }).join('');
  const xGrid = Array.from({ length: 5 }, (_, index) => {
    const ratio = index / 4; const time = new Date(firstTime + timeSpan * ratio); const xPos = left + plotWidth * ratio;
    const label = range === 'days' ? formatChartDate.format(time) : formatChartTime.format(time);
    return `<g><line class="detail-chart-grid detail-chart-grid--vertical" x1="${xPos.toFixed(1)}" y1="${top}" x2="${xPos.toFixed(1)}" y2="${height - bottom}"/><text class="detail-chart-axis" x="${xPos.toFixed(1)}" y="${height - 21}" text-anchor="middle">${label}</text></g>`;
  }).join('');
  const lines = (model.series || []).map((series) => {
    const points = (series.points || []).map((point) => `${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ');
    if (!points) return '';
    return `<polyline class="detail-chart-line" style="--series-color:${series.color}" points="${points}"/>`;
  }).join('');
  const markers = (model.markers || []).map((marker) => {
    if (!(marker?.time instanceof Date) || !finite(marker.value) || marker.time.getTime() < firstTime || marker.time.getTime() > lastTime) return '';
    const xPos = x(marker.time); const yPos = y(marker.value);
    return `<g class="detail-chart-extreme"><circle cx="${xPos.toFixed(1)}" cy="${yPos.toFixed(1)}" r="5"/><text x="${xPos.toFixed(1)}" y="${Math.max(top + 12, yPos - 11).toFixed(1)}" text-anchor="middle">${marker.label}</text></g>`;
  }).join('');
  const directionY = height - bottom + 29;
  const visibleDirections = directionPoints
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => point.time.getTime() >= firstTime && point.time.getTime() <= lastTime);
  const directionArrows = hasDirections ? visibleDirections
    .map(({ point }) => {
      const raw = ((Number(point.degrees) % 360) + 360) % 360;
      const travel = model.directionMode === 'from' ? (raw + 180) % 360 : raw;
      const xPos = x(point.time);
      return `<text class="detail-chart-direction-arrow" x="${xPos.toFixed(1)}" y="${directionY}" text-anchor="middle" transform="rotate(${travel} ${xPos.toFixed(1)} ${directionY})" aria-hidden="true">↑</text>`;
    }).join('') : '';
  const directionHits = hasDirections ? visibleDirections.map(({ point, index }, visibleIndex) => {
    const center = x(point.time);
    const previous = visibleIndex > 0 ? x(visibleDirections[visibleIndex - 1].point.time) : left;
    const next = visibleIndex < visibleDirections.length - 1 ? x(visibleDirections[visibleIndex + 1].point.time) : width - right;
    const xStart = visibleIndex > 0 ? (previous + center) / 2 : left;
    const xEnd = visibleIndex < visibleDirections.length - 1 ? (center + next) / 2 : width - right;
    const details = chartTooltipDetails(model, index);
    const aria = details ? `${details.time}. ${details.values.map((item) => `${item.label} ${item.value}`).join('. ')}. Retning ${details.direction}.` : 'Vis detalj for tidspunkt';
    return `<rect class="detail-chart-hit-area" x="${xStart.toFixed(1)}" y="${top}" width="${Math.max(2, xEnd - xStart).toFixed(1)}" height="${(directionY - top + 12).toFixed(1)}" data-direction-index="${index}" tabindex="0" role="button" aria-label="${aria}"/>`;
  }).join('') : '';
  const directionLabel = hasDirections ? `<text class="detail-chart-direction-label" x="${left - 10}" y="${directionY + 3}" text-anchor="end">Retning</text>` : '';
  const description = hasDirections ? ', med retningspiler langs tidsaksen' : '';
  return `<svg class="detail-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Prognosegraf for ${range === 'days' ? 'de neste sju døgnene' : 'de neste 48 timene'}${description}">${yGrid}${xGrid}${directionHits}${lines}${markers}${directionLabel}${directionArrows}</svg>`;
}

function bindDetailChartInteractions(container, model) {
  const hitAreas = Array.from(container.querySelectorAll('.detail-chart-hit-area'));
  if (!hitAreas.length) return;
  const tooltip = document.createElement('div');
  tooltip.className = 'detail-chart-tooltip';
  tooltip.setAttribute('role', 'status');
  tooltip.hidden = true;
  container.append(tooltip);
  const hide = () => {
    tooltip.hidden = true;
    hitAreas.forEach((area) => area.classList.remove('active'));
  };
  const show = (area) => {
    const details = chartTooltipDetails(model, Number(area.dataset.directionIndex));
    if (!details) return;
    hitAreas.forEach((item) => item.classList.toggle('active', item === area));
    tooltip.replaceChildren();
    const heading = document.createElement('strong');
    heading.textContent = details.time;
    tooltip.append(heading);
    details.values.forEach((item) => {
      const row = document.createElement('span');
      row.textContent = `${item.label}: ${item.value}`;
      tooltip.append(row);
    });
    const directionRow = document.createElement('span');
    directionRow.textContent = `Retning: ${details.direction}`;
    tooltip.append(directionRow);
    tooltip.hidden = false;
    const containerBox = container.getBoundingClientRect();
    const areaBox = area.getBoundingClientRect();
    const anchor = areaBox.left - containerBox.left + areaBox.width / 2;
    tooltip.style.left = `${Math.max(112, Math.min(container.clientWidth - 112, anchor))}px`;
  };
  hitAreas.forEach((area) => {
    area.addEventListener('pointerenter', (event) => { if (event.pointerType !== 'touch') show(area); });
    area.addEventListener('focus', () => show(area));
    area.addEventListener('click', (event) => { event.stopPropagation(); show(area); });
    area.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); show(area); }
      if (event.key === 'Escape') hide();
    });
  });
  container.onpointerleave = (event) => { if (event.pointerType !== 'touch') hide(); };
  container.onclick = (event) => { if (!event.target.closest('.detail-chart-hit-area')) hide(); };
}

function detailSummaryItems(type, state = detailState, start = selectedForecastTime) {
  if (type === 'weather') {
    const index = hourlyIndexAtTime(state?.weather, start);
    const code = index >= 0 ? hourlyValue(state.weather, 'weather_code', index) : null;
    const temperature = index >= 0 ? hourlyValue(state.weather, 'temperature_2m', index) : null;
    const precipitation = precipitationSummary(state?.weather, start, 6);
    const precipitationLabel = precipitation ? `Nedbør neste ${precipitation.periodHours} ${precipitation.periodHours === 1 ? 'time' : 'timer'}` : 'Nedbør';
    return [
      ['Værtype', finite(code) ? weatherText(code) : 'Ikke tilgjengelig'],
      ['Temperatur', finite(temperature) ? `${number(temperature, 1)} °C` : 'Ikke tilgjengelig'],
      [precipitationLabel, precipitation ? `${number(precipitation.amount, 1)} mm` : 'Ikke tilgjengelig']
    ];
  }
  if (type === 'wind') return [
    ['Middelvind', $('#wind-value')?.textContent || '–'],
    ['Vindkast', $('#gust-value')?.textContent || '–'],
    ['Retning', $('#wind-detail')?.textContent || '–']
  ];
  if (type === 'wave') return [
    ['Bølgehøyde', $('#wave-value')?.textContent || '–'],
    ['Periode og retning', $('#wave-detail')?.textContent || '–'],
    ['Dønning', ($('#swell-detail')?.textContent || '–').replace(/^Dønning:\s*/, '')]
  ];
  if (type === 'current') {
    const index = hourlyIndexAtTime(state?.marine, start);
    const source = index >= 0 ? state?.marine?.currentSources?.[index] : null;
    const point = index >= 0 ? state?.marine?.currentSourcePoints?.[index] : null;
    const distance = point ? distanceKm(selectedPlace, point) : null;
    const sourceLabel = source || 'Ingen strømdata';
    const distanceLabel = finite(distance) ? `modellpunkt ca. ${number(distance, 1)} km unna` : 'modellpunkt ikke oppgitt';
    return [
      ['Strømstyrke', $('#current-value')?.textContent || '–'],
      ['Retning', $('#current-direction')?.textContent || '–'],
      ['Datagrunnlag', sourceLabel],
      ['Modellpunkt', distanceLabel]
    ];
  }
  if (type === 'sea-temperature') {
    const index = hourlyIndexAtTime(state?.marine, start);
    const temperature = index >= 0 ? hourlyValue(state.marine, 'sea_surface_temperature', index) : null;
    const hasTimeSeries = Array.isArray(state?.marine?.hourly?.time)
      && Array.isArray(state?.marine?.hourly?.sea_surface_temperature)
      && state.marine.hourly.sea_surface_temperature.some(finite);
    return [
      ['Sjøtemperatur', finite(temperature) ? `${number(temperature, 1)} °C` : 'Ikke tilgjengelig'],
      ['Tidspunkt', Number.isFinite(new Date(start).getTime()) ? formatForecastDateTime.format(new Date(start)) : 'Ikke tilgjengelig'],
      ['Kilde og tidsserie', `Open-Meteo Marine · ${hasTimeSeries ? 'tilgjengelig' : 'ikke tilgjengelig'}`]
    ];
  }
  if (type === 'tide' && state?.tide) {
    const observation = nearestRecord(state.tide.observations, start, 90);
    const forecast = nearestRecord(state.tide.forecasts, start, 180);
    const prediction = nearestRecord(state.tide.predictions, start, 180);
    const primary = observation || forecast || prediction;
    const low = nextTideExtremeByFlag(state.tide.extremes, 'low', start);
    const high = nextTideExtremeByFlag(state.tide.extremes, 'high', start);
    return [
      ['Vannstand nå', primary ? waterLevelCentimetres(primary.value) : 'Ikke tilgjengelig'],
      ['Neste fjære', tideExtremeLabel(low, 'Ikke tilgjengelig')],
      ['Neste flo', tideExtremeLabel(high, 'Ikke tilgjengelig')]
    ];
  }
  return [
    ['Vannstand', $('#tide-value')?.textContent || '–'],
    ['Utvikling', $('#tide-trend')?.textContent || '–'],
    ['Neste vendepunkt', ($('#tide-next-extreme')?.textContent || '–').replace(/^Neste\s*/, '')]
  ];
}

function renderConditionDetail() {
  if (!activeConditionDetail) return;
  const definitions = {
    weather: { title: 'Vær', source: 'weather' },
    wind: { title: 'Vind', source: 'weather' },
    wave: { title: 'Bølger', source: 'marine' },
    current: { title: 'Tidevannsstrøm', source: 'marine' },
    'sea-temperature': { title: 'Sjøtemperatur', source: 'marine' },
    tide: { title: 'Tidevann', source: 'tide' }
  };
  const definition = definitions[activeConditionDetail];
  if (!definition) return;
  $('#condition-detail-dialog').dataset.detail = activeConditionDetail;
  const tideControl = $('#tide-reference-control');
  if (tideControl) tideControl.hidden = activeConditionDetail !== 'tide';
  if (activeConditionDetail === 'tide') updateTideReferenceControl();
  $('#condition-detail-title').textContent = definition.title;
  $('#condition-detail-context').textContent = `${selectedPlace.name} · ${coordinatesLabel(selectedPlace.lat, selectedPlace.lon)} · fra ${forecastLabel(selectedForecastTime)}`;
  const summary = $('#condition-detail-summary');
  summary.replaceChildren();
  detailSummaryItems(activeConditionDetail, detailState, selectedForecastTime).forEach(([label, value]) => {
    const item = document.createElement('div');
    const name = document.createElement('span'); const content = document.createElement('strong');
    name.textContent = label; content.textContent = value; item.append(name, content); summary.append(item);
  });
  const chart = $('#condition-detail-chart');
  const model = conditionDetailSeries(activeConditionDetail, detailState, selectedForecastTime, activeDetailRange);
  const svg = buildLineChart(model, activeDetailRange);
  chart.innerHTML = svg || `<div class="condition-detail-empty"><strong>${detailState.loading ? 'Henter prognosen …' : 'Grafen er ikke tilgjengelig'}</strong><p>${detailState.loading ? 'Vent et øyeblikk mens datakildene oppdateres.' : 'Datakilden mangler verdier for det valgte tidsrommet.'}</p></div>`;
  bindDetailChartInteractions(chart, model);
  const directionPanel = $('#condition-detail-direction');
  const directionTimeline = activeConditionDetail === 'weather'
    ? buildWeatherTimeline(model.weatherPoints, activeDetailRange)
    : activeConditionDetail === 'wind'
      ? buildWindDirectionTimeline(model.directionPoints, activeDetailRange)
    : activeConditionDetail === 'wave'
      ? buildWaveDirectionTimeline(model.directionPoints, activeDetailRange)
    : activeConditionDetail === 'current'
      ? buildCurrentDirectionTimeline(model.directionPoints, activeDetailRange)
      : '';
  directionPanel.innerHTML = directionTimeline;
  directionPanel.hidden = !directionTimeline;
  const legend = $('#condition-detail-legend');
  legend.replaceChildren();
  model.series.filter((series) => series.points?.length).forEach((series) => {
    const item = document.createElement('span'); const dot = document.createElement('i');
    dot.style.backgroundColor = series.color; item.append(dot, document.createTextNode(series.label)); legend.append(item);
  });
  $('#condition-detail-note').textContent = model.note || 'Prognoser må vurderes sammen med lokale forhold.';
}

function openConditionDetail(type) {
  const dialog = $('#condition-detail-dialog');
  activeConditionDetail = type;
  activeDetailRange = 'hours';
  document.querySelectorAll('[data-detail-range]').forEach((button) => {
    const active = button.dataset.detailRange === activeDetailRange;
    button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  });
  renderConditionDetail();
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
}

function bindConditionDetails() {
  const dialog = $('#condition-detail-dialog');
  const closeDialog = () => { if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); };
  document.querySelectorAll('[data-detail]').forEach((card) => {
    card.addEventListener('click', () => openConditionDetail(card.dataset.detail));
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openConditionDetail(card.dataset.detail); }
    });
  });
  $('#close-condition-detail').addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) closeDialog(); });
  document.querySelectorAll('[data-detail-range]').forEach((button) => button.addEventListener('click', () => {
    activeDetailRange = button.dataset.detailRange;
    document.querySelectorAll('[data-detail-range]').forEach((choice) => {
      const active = choice === button; choice.classList.toggle('active', active); choice.setAttribute('aria-pressed', String(active));
    });
    renderConditionDetail();
  }));
  $('#tide-reference')?.addEventListener('change', (event) => {
    const reference = event.target.value;
    const data = detailState.tideReferences?.[reference];
    if (!data) { updateTideReferenceControl(); return; }
    activeTideReference = reference;
    detailState.tide = data;
    renderTideData(data, selectedForecastTime, reference);
    renderConditionDetail();
  });
}

function updateTideReferenceControl() {
  const select = $('#tide-reference');
  const status = $('#tide-reference-status');
  if (!select) return;
  const nnOption = select.querySelector('option[value="nn2000"]');
  const hasNn2000 = Boolean(detailState.tideReferences?.nn2000);
  if (nnOption) { nnOption.disabled = !hasNn2000; nnOption.textContent = hasNn2000 ? 'NN2000' : 'NN2000 – ikke tilgjengelig her'; }
  if (!detailState.tideReferences?.[activeTideReference]) activeTideReference = detailState.tideReferences?.cd ? 'cd' : 'nn2000';
  select.value = activeTideReference;
  if (status) status.textContent = hasNn2000
    ? `Kartverket har levert stedstilpassede verdier for både sjøkartnull og NN2000. Viser ${tideReferenceName(activeTideReference)}.`
    : 'NN2000 kan ikke velges fordi Kartverket ikke leverte en dokumentert stedstilpasset omregning for dette GPS-punktet.';
}

async function loadConditions(place = selectedPlace, target = selectedForecastTime) {
  selectedPlace = place;
  selectedForecastTime = target instanceof Date ? target : new Date(target);
  detailState.weather = null;
  detailState.marine = null;
  detailState.tide = null;
  detailState.tideReferences = { cd: null, nn2000: null };
  detailState.loading = true;
  $('#place-name').textContent = place.name;
  $('#conditions-mode').textContent = Math.abs(selectedForecastTime.getTime() - Date.now()) < 90 * 60000 ? 'AKKURAT NÅ' : 'PLANLAGT DYKK';
  $('#forecast-time-label').textContent = `Alle prognoser gjelder ${forecastLabel(selectedForecastTime)} ved ${place.name}`;
  $('#conditions-updated').textContent = 'Henter og kontrollerer datakilder …';
  const results = await Promise.allSettled([
    fetchJson(weatherUrl(place, selectedForecastTime)), fetchJson(marineUrl(place, selectedForecastTime)),
    Promise.resolve().then(() => fetchJson(oceanForecastUrl(place), {
      headers: { apikey: window.KYSTBLIKK_SUPABASE?.publishableKey || '' }
    })),
    fetchText(tideUrl(place, 'all', selectedForecastTime, 'cd')), fetchText(tideUrl(place, 'tab', selectedForecastTime, 'cd')),
    fetchText(tideUrl(place, 'all', selectedForecastTime, 'nn2000')), fetchText(tideUrl(place, 'tab', selectedForecastTime, 'nn2000'))
  ]);
  let sourcesOk = 0;
  if (results[0].status === 'fulfilled') {
    try { renderWeather(results[0].value, selectedForecastTime); detailState.weather = results[0].value; sourcesOk += 1; } catch (error) { setUnavailable('weather', error.message || 'Værdata kunne ikke valideres'); }
  } else setUnavailable('weather', 'Værkilden svarte ikke for valgt tidspunkt');
  const openMeteoMarine = results[1].status === 'fulfilled' ? results[1].value : null;
  const metOcean = results[2].status === 'fulfilled' ? results[2].value : null;
  try {
    const marine = preferredMarineForecast(metOcean, openMeteoMarine, selectedForecastTime);
    renderMarine(marine, selectedForecastTime);
    detailState.marine = marine;
    sourcesOk += 1;
  } catch (error) {
    setUnavailable('marine', error.message || 'Havdata kunne ikke valideres');
  }
  if (results[3].status === 'fulfilled') {
    try {
      detailState.tideReferences.cd = parseTideResponses(results[3].value, results[4].status === 'fulfilled' ? results[4].value : null, 'cd');
      if (results[5].status === 'fulfilled') {
        try { detailState.tideReferences.nn2000 = parseTideResponses(results[5].value, results[6].status === 'fulfilled' ? results[6].value : null, 'nn2000'); } catch (_) { detailState.tideReferences.nn2000 = null; }
      }
      if (!detailState.tideReferences[activeTideReference]) activeTideReference = 'cd';
      detailState.tide = detailState.tideReferences[activeTideReference];
      renderTideData(detailState.tide, selectedForecastTime, activeTideReference);
      updateTideReferenceControl();
      sourcesOk += 1;
    } catch (error) { setUnavailable('tide', error.message || 'Kartverkets vannstandsdata kunne ikke valideres'); }
  } else setUnavailable('tide', 'Kartverkets vannstandsdata svarte ikke for valgt tidspunkt');
  detailState.loading = false;
  $('#conditions-updated').textContent = `${sourcesOk}/3 kilder · ${forecastLabel(selectedForecastTime)}`;
  const badge = $('#marine-status');
  badge.className = `data-status ${sourcesOk ? 'ok' : 'error'}`;
  badge.querySelector('span').textContent = sourcesOk === 3 ? 'Valgt prognose' : sourcesOk ? 'Delvis prognose' : 'Kilder utilgjengelige';
  if ($('#condition-detail-dialog')?.hasAttribute('open')) renderConditionDetail();
}

function initialPlaceFromUrl() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('lat') || !params.has('lon')) return DEFAULT_PLACE;
  return locationFromPoint(params.get('lat'), params.get('lon'), params.get('name')) || DEFAULT_PLACE;
}
function locationFromPoint(lat, lon, name = '') {
  if (!validCoordinates(lat, lon)) return null;
  return {
    name: String(name || '').trim() || 'valgt dykkested',
    lat: Number(lat),
    lon: Number(lon)
  };
}
function setPendingLocation(lat, lon, options = {}) {
  const point = locationFromPoint(lat, lon, options.name);
  if (!point) return null;
  pendingLocation = point;
  $('#location-coordinates').textContent = coordinatesLabel(point.lat, point.lon);
  $('#use-selected-location').disabled = false;
  $('#location-map-status').textContent = options.message || 'Dykkested valgt. Flytt punktet ved å trykke et annet sted i kartet.';
  if ($('#location-name') && options.name) $('#location-name').value = options.name;
  if (locationMap && window.L) {
    if (locationMarker) locationMarker.remove();
    locationMarker = L.circleMarker([point.lat, point.lon], {
      radius: 10, color: '#00131f', weight: 3, fillColor: '#ffd76a', fillOpacity: 1
    }).bindPopup('Valgt dykkested').addTo(locationMap).openPopup();
    if (options.center !== false) locationMap.flyTo([point.lat, point.lon], options.zoom || Math.max(locationMap.getZoom(), 13));
  }
  return point;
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
function initializeLocationMap() {
  if (locationMap) return true;
  if (!window.L || !window.KystblikkMapLayers) {
    $('#location-map').innerHTML = '<p class="map-message">Kartet kunne ikke lastes. Prøv å oppdatere siden.</p>';
    $('#location-map-status').textContent = 'Kartkildene er utilgjengelige.';
    return false;
  }
  locationMap = L.map('location-map', KystblikkMapLayers.mapOptions()).setView(
    [Number(selectedPlace.lat), Number(selectedPlace.lon)], 13
  );
  const layers = KystblikkMapLayers.createDetailedSeaLayers();
  const baseLayers = { street: layers.base, satellite: layers.satellite };
  let activeBaseLayer = layers.base.addTo(locationMap);
  const depthLayer = layers.depthOverlay.addTo(locationMap);
  const seamarkLayer = layers.seamarks.addTo(locationMap);
  const layerPanel = $('#location-map-layer-panel');

  layerPanel.addEventListener('change', (event) => {
    const target = event.target;
    if (target.name === 'location-base-map') {
      const nextBaseLayer = baseLayers[target.value] || baseLayers.street;
      if (activeBaseLayer !== nextBaseLayer) {
        if (locationMap.hasLayer(activeBaseLayer)) locationMap.removeLayer(activeBaseLayer);
        activeBaseLayer = nextBaseLayer.addTo(locationMap);
        activeBaseLayer.bringToBack();
      }
    }
    if (target.id === 'location-toggle-depth') {
      if (target.checked && !locationMap.hasLayer(depthLayer)) depthLayer.addTo(locationMap);
      if (!target.checked && locationMap.hasLayer(depthLayer)) locationMap.removeLayer(depthLayer);
      $('#location-depth-opacity').disabled = !target.checked;
    }
    if (target.id === 'location-toggle-seamarks') {
      if (target.checked && !locationMap.hasLayer(seamarkLayer)) seamarkLayer.addTo(locationMap);
      if (!target.checked && locationMap.hasLayer(seamarkLayer)) locationMap.removeLayer(seamarkLayer);
    }
  });
  $('#location-depth-opacity').addEventListener('input', (event) => {
    const opacity = event.currentTarget;
    depthLayer.setOpacity(Number(opacity.value) / 100);
    $('#location-depth-opacity-value').textContent = `${opacity.value} %`;
  });
  locationMap.on('click', (event) => {
    const { lat, lng } = event.latlng;
    const point = setPendingLocation(lat, lng, { center: false });
    if (point) showCurrentPlacePrompt(locationMap, [lat, lng], {
      onYes: () => $('#use-selected-location').click()
    });
  });
  return true;
}
function bindLocationPicker() {
  const dialog = $('#location-dialog');
  const form = $('#location-form');
  const openButton = $('#choose-location');
  const cancelButton = $('#cancel-location');
  const cancelX = $('#cancel-location-x');
  const resetButton = $('#reset-location');
  const savedLocationSelect = $('#saved-location');
  const closeDialog = () => { if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); };

  openButton.addEventListener('click', () => {
    pendingLocation = locationFromPoint(selectedPlace.lat, selectedPlace.lon, selectedPlace.name);
    $('#location-name').value = selectedPlace === DEFAULT_PLACE || selectedPlace.name === DEFAULT_PLACE.name ? '' : selectedPlace.name;
    $('#save-location').checked = false;
    renderSavedLocationOptions();
    if (savedLocationSelect) savedLocationSelect.value = '';
    $('#location-coordinates').textContent = coordinatesLabel(pendingLocation.lat, pendingLocation.lon);
    $('#use-selected-location').disabled = false;
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    if (initializeLocationMap()) {
      setPendingLocation(pendingLocation.lat, pendingLocation.lon, {
        center: false,
        message: 'Trykk i kartet for å flytte GPS-punktet til planlagt dykkested.'
      });
      locationMap.setView([pendingLocation.lat, pendingLocation.lon], Math.max(locationMap.getZoom(), 13));
      window.setTimeout(() => locationMap.invalidateSize(), 60);
    }
  });
  savedLocationSelect?.addEventListener('change', () => {
    if (savedLocationSelect.value === '') return;
    const place = savedLocationChoices[Number(savedLocationSelect.value)];
    if (!place) return;
    $('#save-location').checked = false;
    setPendingLocation(place.lat, place.lon, {
      name: place.name,
      zoom: 14,
      message: `${place.name} er valgt fra Mine steder. Du kan flytte punktet ved å trykke i kartet.`
    });
  });
  cancelButton.addEventListener('click', closeDialog);
  cancelX.addEventListener('click', closeDialog);
  resetButton.addEventListener('click', () => setPendingLocation(DEFAULT_PLACE.lat, DEFAULT_PLACE.lon, {
    name: DEFAULT_PLACE.name,
    zoom: 13,
    message: 'Kartet er tilbake ved Kopervik. Trykk et annet sted for å velge dykkested.'
  }));
  dialog.addEventListener('click', (event) => { if (event.target === dialog) closeDialog(); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!pendingLocation || !validCoordinates(pendingLocation.lat, pendingLocation.lon)) {
      window.alert('Trykk i kartet for å velge et GPS-punkt.');
      return;
    }
    const enteredName = $('#location-name').value.trim();
    const place = locationFromPoint(pendingLocation.lat, pendingLocation.lon, enteredName || 'valgt dykkested');
    if ($('#save-location').checked) savePlace({ ...place, name: enteredName || `Dykkested ${coordinatesLabel(place.lat, place.lon)}` });
    closeDialog();
    loadConditions(place, selectedForecastTime).finally(() => $('#forhold').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  });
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
function bindLocation() {
  $('#use-location').addEventListener('click', () => {
    if (!navigator.geolocation) { window.alert('Posisjon er ikke tilgjengelig i denne nettleseren.'); return; }
    const button = $('#use-location');
    button.disabled = true;
    button.textContent = 'Finner posisjon …';
    requestDevicePosition(
      (position) => {
        const place = { name: 'din posisjon', lat: position.coords.latitude.toFixed(4), lon: position.coords.longitude.toFixed(4) };
        loadConditions(place, selectedForecastTime).finally(() => { button.disabled = false; button.textContent = 'Oppdater min posisjon'; });
      },
      (error) => {
        button.disabled = false;
        button.textContent = 'Bruk min posisjon';
        window.alert(positionErrorMessage(error));
      }
    );
  });
}

function localInputValue(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function bindForecastTime() {
  const dialog = $('#forecast-dialog');
  const form = $('#forecast-form');
  const input = $('#forecast-time');
  const openButton = $('#choose-time');
  const cancelButton = $('#cancel-forecast-time');
  const nowButton = $('#use-current-time');

  const updateLimits = () => {
    const now = new Date();
    const maximum = new Date(now.getTime() + 14 * 86400000);
    input.min = localInputValue(now);
    input.max = localInputValue(maximum);
    input.value = localInputValue(selectedForecastTime);
  };
  const closeDialog = () => { if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); };

  openButton.addEventListener('click', () => {
    updateLimits();
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  });
  cancelButton.addEventListener('click', closeDialog);
  nowButton.addEventListener('click', () => {
    selectedForecastTime = new Date();
    closeDialog();
    loadConditions(selectedPlace, selectedForecastTime);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const selected = new Date(input.value);
    const now = new Date();
    if (!input.value || !Number.isFinite(selected.getTime())) { window.alert('Velg både dato og klokkeslett.'); return; }
    if (selected.getTime() < now.getTime() - 5 * 60000) { window.alert('Velg et tidspunkt fra nå og framover.'); return; }
    if (selected.getTime() > now.getTime() + 14 * 86400000) { window.alert('Velg et tidspunkt innen de neste 14 dagene.'); return; }
    selectedForecastTime = selected;
    closeDialog();
    loadConditions(selectedPlace, selectedForecastTime);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const fromSavedPlace = params.has('lat') && params.has('lon');
  bindLocationPicker(); bindLocation(); bindForecastTime(); bindConditionDetails();
  loadConditions(selectedPlace, selectedForecastTime).finally(() => {
    if (fromSavedPlace) $('#forhold').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { windMs, currentKnots, weatherUrl, marineUrl, oceanForecastUrl, normalizeOceanForecast, mergeMarineForecasts, preferredMarineForecast, distanceKm, tideUrl, windStrength, currentStrength, waveStrength, waveComponentText, directionSymbol, weatherText, weatherKind, weatherSymbol, precipitationSummary, deviationText, compactTideStatus, nearestRecord, nextTideExtreme, nextTideExtremeByFlag, tideExtremeLabel, nextTideExtremeText, tideMovement, waterLevelCentimetres, parseTideResponses, tideReferenceName, hourlyIndexAtTime, hourlyValue, forecastDaysFor, detailForecastDaysFor, seriesFromHourly, windDirectionPoints, currentDirectionPoints, waveDirectionPoints, weatherDetailPoints, buildDirectionTimeline, buildWindDirectionTimeline, buildCurrentDirectionTimeline, buildWaveDirectionTimeline, buildWeatherTimeline, conditionDetailSeries, chartBounds, chartTooltipDetails, buildLineChart, detailSummaryItems, localInputValue, validCoordinates, coordinatesLabel, locationFromPoint, availableSavedPlaces };
}
