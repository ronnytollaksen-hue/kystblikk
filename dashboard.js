const DEFAULT_PLACE = { name: 'Kopervik', lat: 59.28354, lon: 5.30671 };
const VISIBILITY_KEY = 'kystblikk-water-visibility-v1';
const KARTVERKET_TIDE_API = 'https://vannstand.kartverket.no/tideapi.php';
const $ = (selector) => document.querySelector(selector);
const formatTime = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit' });
const formatDateTime = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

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
  if ([51, 53, 55, 56, 57].includes(c)) return 'Yr';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return 'Regn';
  if ([71, 73, 75, 77, 85, 86].includes(c)) return 'Snø';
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
function unitFrom(data, key) { return data?.current_units?.[key] || data?.hourly_units?.[key] || ''; }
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
  const travel = mode === 'wind' ? (raw + 180) % 360 : raw;
  const marks = [1, 2, 3, 4].map((n) => `<path class="strength-mark mark-${n}" d="M${18 + ((n - 1) * 9)} 55v5"/>`).join('');
  const aria = mode === 'wind' ? `Vind fra ${direction(raw)}, ${strengthText(level)}` : `Strøm mot ${direction(raw)}, ${strengthText(level)}`;
  return `<svg class="direction-svg strength-${level}" viewBox="0 0 64 64" role="img" aria-label="${aria}"><g class="direction-rotor" transform="rotate(${travel} 32 32)"><path class="direction-shaft" d="M32 53V13"/><path class="direction-head" d="M21 25l11-12 11 12"/></g>${marks}</svg>`;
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
  });
  setSource(source, false, message);
}

function renderWeather(data) {
  const current = data?.current;
  if (!current || !finite(current.temperature_2m) || !finite(current.wind_speed_10m)) throw new Error('Værsvaret mangler verdier');
  const meanWind = windMs(current.wind_speed_10m, data?.current_units?.wind_speed_10m);
  const gustWind = windMs(current.wind_gusts_10m, data?.current_units?.wind_gusts_10m);
  if (!finite(meanWind) || !finite(gustWind)) throw new Error('Vindsvaret mangler kjent måleenhet');
  const condition = weatherText(current.weather_code);
  const windLevel = windStrength(meanWind);
  $('#weather-symbol').innerHTML = weatherSymbol(weatherKind(current.weather_code), condition);
  $('#weather-value').textContent = `${number(current.temperature_2m)} °C`;
  $('#weather-detail').textContent = condition;
  $('#wind-symbol').innerHTML = directionSymbol(current.wind_direction_10m, windLevel, 'wind');
  $('#wind-value').textContent = `${number(meanWind)} m/s`;
  $('#gust-value').textContent = `${number(gustWind)} m/s`;
  $('#wind-detail').textContent = `${strengthText(windLevel)} · fra ${direction(current.wind_direction_10m)} (${Math.round(Number(current.wind_direction_10m))}°)`;
  setSource('weather', true, 'Live værdata kontrollert');
}

function renderMarine(data) {
  const waveHeight = valueFrom(data, 'wave_height');
  const wavePeriod = valueFrom(data, 'wave_period');
  const waveDirection = valueFrom(data, 'wave_direction');
  const seaTemp = valueFrom(data, 'sea_surface_temperature');
  const currentVelocity = valueFrom(data, 'ocean_current_velocity');
  const currentDirection = valueFrom(data, 'ocean_current_direction');
  const currentVelocityKnots = currentKnots(currentVelocity, unitFrom(data, 'ocean_current_velocity'));
  const available = [waveHeight, seaTemp, currentVelocityKnots].filter(finite).length;
  if (available < 2) throw new Error('Havsvaret mangler verdier');

  $('#wave-value').textContent = finite(waveHeight) ? `${number(waveHeight)} m` : 'Ikke beregnet';
  $('#wave-detail').textContent = finite(wavePeriod) ? `${number(wavePeriod)} s · fra ${direction(waveDirection)}` : 'Periode ikke tilgjengelig';
  if (finite(currentVelocityKnots) && finite(currentDirection)) {
    const level = currentStrength(currentVelocityKnots);
    $('#current-symbol').innerHTML = directionSymbol(currentDirection, level, 'current');
    $('#current-value').textContent = `${number(currentVelocityKnots, 2)} kn`;
    $('#current-direction').textContent = `Mot ${direction(currentDirection)} (${Math.round(Number(currentDirection))}°)`;
    $('#current-detail').textContent = `Modellert strømprognose · ${strengthText(level).toLowerCase()} · ca. 8 km oppløsning`;
  } else {
    $('#current-symbol').innerHTML = '';
    $('#current-value').textContent = '–';
    $('#current-direction').textContent = '–';
    $('#current-detail').textContent = 'Ingen tilgjengelige strømdata med kjent enhet og retning';
  }
  $('#sea-temp-value').textContent = finite(seaTemp) ? `${number(seaTemp)} °C` : 'Ikke beregnet';
  $('#sea-temp-detail').textContent = 'Modellert overflatetemperatur';
  setSource('marine', true, 'Live havdata kontrollert');
}

function apiDateTime(date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}
function tideUrl(place, datatype = 'all', now = new Date()) {
  const start = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  const end = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const params = new URLSearchParams({
    tide_request: 'locationdata', lat: place.lat, lon: place.lon,
    fromtime: apiDateTime(start), totime: apiDateTime(end), datatype,
    refcode: 'msl', lang: 'nb', interval: '10', dst: '1', tzone: '1'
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
function referenceText(code) {
  if (code === 'MSL') return 'middelvann (MSL)';
  if (code === 'CD') return 'sjøkartnull (CD)';
  if (code === 'NN2000') return 'NN2000';
  return code || 'oppgitt referansenivå';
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
function nextExtreme(extremes, flag, now = new Date()) {
  return (extremes || []).find((item) => item.flag === flag && new Date(item.time) > now) || null;
}
function chartPath(series, minTime, maxTime, minValue, maxValue) {
  const width = 600; const height = 126; const left = 24; const top = 12;
  const points = series.filter((item) => {
    const t = new Date(item.time).getTime();
    return t >= minTime && t <= maxTime;
  }).map((item) => {
    const t = new Date(item.time).getTime();
    const x = left + ((t - minTime) / Math.max(1, maxTime - minTime)) * width;
    const y = top + height - ((item.value - minValue) / Math.max(1, maxValue - minValue)) * height;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return points.length > 1 ? `M${points.join(' L')}` : '';
}
function renderTideChart(data, now = new Date()) {
  const all = [...data.predictions, ...data.observations, ...data.forecasts];
  if (all.length < 2) { $('#tide-chart').innerHTML = '<p class="chart-empty">Graf ikke tilgjengelig for valgt posisjon.</p>'; return; }
  const minTime = now.getTime() - 6 * 3600000;
  const maxTime = now.getTime() + 30 * 3600000;
  const visible = all.filter((item) => { const t = new Date(item.time).getTime(); return t >= minTime && t <= maxTime; });
  if (visible.length < 2) { $('#tide-chart').innerHTML = '<p class="chart-empty">Graf ikke tilgjengelig for valgt tidsrom.</p>'; return; }
  const values = visible.map((item) => item.value);
  let minValue = Math.floor((Math.min(...values) - 5) / 10) * 10;
  let maxValue = Math.ceil((Math.max(...values) + 5) / 10) * 10;
  if (maxValue - minValue < 20) { minValue -= 10; maxValue += 10; }
  const tidePath = chartPath(data.predictions, minTime, maxTime, minValue, maxValue);
  const observedPath = chartPath(data.observations, minTime, maxTime, minValue, maxValue);
  const forecastPath = chartPath(data.forecasts, minTime, maxTime, minValue, maxValue);
  const midTime = new Date((minTime + maxTime) / 2);
  const endTime = new Date(maxTime);
  $('#tide-chart').innerHTML = `<svg class="tide-svg" viewBox="0 0 648 170" role="img" aria-label="Vannstandsgraf i centimeter over middelvann">
    <path class="chart-grid" d="M24 12H624M24 75H624M24 138H624"/>
    ${tidePath ? `<path class="chart-line tide-line" d="${tidePath}"/>` : ''}
    ${observedPath ? `<path class="chart-line observation-line" d="${observedPath}"/>` : ''}
    ${forecastPath ? `<path class="chart-line forecast-line" d="${forecastPath}"/>` : ''}
    <path class="now-line" d="M124 8V143"/>
    <text x="26" y="23">${signedNumber(maxValue)} cm</text><text x="26" y="136">${signedNumber(minValue)} cm</text>
    <text x="24" y="162">${formatTime.format(new Date(minTime))}</text><text x="302" y="162">${formatTime.format(midTime)}</text><text x="586" y="162">${formatTime.format(endTime)}</text>
  </svg>
  <div class="chart-legend"><span class="legend-tide">Astronomisk tide</span>${observedPath ? '<span class="legend-observation">Observert/estimert</span>' : ''}${forecastPath ? '<span class="legend-forecast">Varslet vannstand</span>' : ''}</div>`;
}
function renderTide(allXml, tabXml, now = new Date()) {
  const data = parseWaterLevels(allXml);
  if (tabXml) {
    const turns = parseWaterLevels(tabXml);
    data.extremes = [...data.extremes, ...turns.extremes].sort((a, b) => new Date(a.time) - new Date(b.time));
  }
  if (!data.predictions.length && !data.observations.length && !data.forecasts.length) throw new Error('Vannstandssvaret mangler data');
  const observation = nearestRecord(data.observations, now, 90);
  const forecast = nearestRecord(data.forecasts, now, 180);
  const primary = observation || forecast || nearestRecord(data.predictions, now, 180);
  const tideAtTime = primary ? nearestRecord(data.predictions, new Date(primary.time), 90) : null;
  const surgeAtTime = primary ? nearestRecord(data.surge, new Date(primary.time), 90) : null;
  const deviation = surgeAtTime?.value ?? (primary && tideAtTime && (observation || forecast) ? primary.value - tideAtTime.value : null);
  const status = observation ? 'Observert/estimert vannstand' : forecast ? 'Varslet vannstand' : 'Astronomisk tideprognose';
  const reference = referenceText(data.reference);
  $('#tide-value').textContent = primary ? `${signedNumber(primary.value, 0)} cm` : 'Ikke tilgjengelig';
  $('#tide-detail').textContent = primary ? `${status} kl. ${formatTime.format(new Date(primary.time))} · over ${reference}` : 'Vannstand ikke tilgjengelig';
  const dev = deviationText(deviation);
  $('#tide-normal').textContent = dev.value;
  $('#tide-normal').className = `tide-deviation ${dev.state}`;
  $('#tide-normal-detail').textContent = dev.detail;
  const high = nextExtreme(data.extremes, 'high', now);
  const low = nextExtreme(data.extremes, 'low', now);
  $('#next-high').textContent = high ? `${formatTime.format(new Date(high.time))} · ${signedNumber(high.value, 0)} cm` : 'Ikke tilgjengelig';
  $('#next-low').textContent = low ? `${formatTime.format(new Date(low.time))} · ${signedNumber(low.value, 0)} cm` : 'Ikke tilgjengelig';
  const sourcePlace = data.location.observationName || data.location.name;
  $('#tide-reference').textContent = `Referanse: ${reference}. «Høyere/lavere» sammenlignes med astronomisk tide ved samme tidspunkt – ikke med sjøkartnull eller vanlig flo/fjære.${sourcePlace ? ` Grunnlag: ${sourcePlace}.` : ''}`;
  renderTideChart(data, now);
  setSource('tide', true, observation ? 'Kartverket: observasjon og tideprognose' : forecast ? 'Kartverket: vannstandsvarsel' : 'Kartverket: astronomisk tideprognose');
}

function weatherUrl(place) {
  const params = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'Europe/Oslo', forecast_days: '2', wind_speed_unit: 'ms',
    current: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}
function marineUrl(place) {
  const variables = 'wave_height,wave_direction,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction';
  const params = new URLSearchParams({ latitude: place.lat, longitude: place.lon, timezone: 'Europe/Oslo', forecast_days: '2', current: variables, hourly: variables });
  return `https://marine-api.open-meteo.com/v1/marine?${params}`;
}

async function loadConditions(place = DEFAULT_PLACE) {
  $('#place-name').textContent = place.name;
  $('#conditions-updated').textContent = 'Henter og kontrollerer datakilder …';
  const results = await Promise.allSettled([
    fetchJson(weatherUrl(place)), fetchJson(marineUrl(place)), fetchText(tideUrl(place, 'all')), fetchText(tideUrl(place, 'tab'))
  ]);
  let sourcesOk = 0;
  if (results[0].status === 'fulfilled') {
    try { renderWeather(results[0].value); sourcesOk += 1; } catch (error) { setUnavailable('weather', 'Værdata kunne ikke valideres'); }
  } else setUnavailable('weather', 'Værkilden svarte ikke');
  if (results[1].status === 'fulfilled') {
    try { renderMarine(results[1].value); sourcesOk += 1; } catch (error) { setUnavailable('marine', 'Havdata kunne ikke valideres'); }
  } else setUnavailable('marine', 'Havkilden svarte ikke');
  if (results[2].status === 'fulfilled') {
    try { renderTide(results[2].value, results[3].status === 'fulfilled' ? results[3].value : null); sourcesOk += 1; } catch (error) { setUnavailable('tide', 'Kartverkets vannstandsdata kunne ikke valideres'); }
  } else setUnavailable('tide', 'Kartverkets vannstandsdata svarte ikke');
  $('#conditions-updated').textContent = `${sourcesOk}/3 livekilder kontrollert · ${formatTime.format(new Date())}`;
  const badge = $('#marine-status');
  badge.className = `data-status ${sourcesOk ? 'ok' : 'error'}`;
  badge.querySelector('span').textContent = sourcesOk === 3 ? 'Live forhold' : sourcesOk ? 'Delvis live' : 'Kilder utilgjengelige';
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
    if (!Number.isFinite(meters) || meters <= 0 || meters > 100) { window.alert('Skriv inn et tall mellom 0 og 100 meter.'); return; }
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
  renderVisibility(); bindVisibility(); bindLocation(); loadConditions();
});

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { windMs, currentKnots, weatherUrl, marineUrl, tideUrl, windStrength, currentStrength, weatherKind, deviationText, nearestRecord };
}
