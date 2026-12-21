(() => {
  const $ = (selector) => document.querySelector(selector);
  const card = $('.weather-wind-card');
  const dialog = $('#weather-forecast-dialog');
  const weekView = $('#weather-week-view');
  const dayView = $('#weather-day-view');
  const weekTable = $('#weather-week-table-view');
  const weekGraph = $('#weather-week-graph-view');
  const dateFormat = new Intl.DateTimeFormat('nb-NO', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Europe/Oslo' });
  const longDateFormat = new Intl.DateTimeFormat('nb-NO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Oslo' });
  const timeFormat = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', timeZone: 'Europe/Oslo' });
  const periods = [
    { label: 'Natt', start: 0, end: 5 },
    { label: 'Morgen', start: 6, end: 11 },
    { label: 'Ettermiddag', start: 12, end: 17 },
    { label: 'Kveld', start: 18, end: 23 }
  ];
  let weekMode = 'table';
  let selectedDayKey = null;
  let days = [];

  function esc(value) {
    return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
  }
  function valid(value) {
    return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  }
  function fmt(value, digits = 0) {
    return Number(value).toLocaleString('nb-NO', { maximumFractionDigits: digits, minimumFractionDigits: digits });
  }
  function dayKey(value) {
    const date = value instanceof Date ? value : new Date(value);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  function dayObject(key) {
    return new Date(key + 'T12:00:00');
  }
  function weatherIcon(code, label, rain = null) {
    if (!valid(code)) return '<span class="weather-icon-missing">–</span>';
    let icon = weatherSymbol(weatherKind(Number(code)), label || weatherText(Number(code)));
    if (valid(rain)) {
      const amount = Number(rain);
      const [fill, stroke] = amount >= 8 ? ['#566574', '#354554']
        : amount >= 3 ? ['#8797a4', '#657685']
          : amount >= 1 ? ['#bbc8d1', '#91a3b0']
            : amount >= 0.3 ? ['#e8f2f7', '#b9d0da']
              : ['#f7fcff', '#c2e2ec'];
      icon = icon.replace('<svg class="weather-svg', '<svg style="--wx-cloud-fill:' + fill + ';--wx-cloud-stroke:' + stroke + '" class="weather-svg');
    }
    return icon;
  }
  function codeMode(values) {
    if (!values.length) return null;
    const counts = new Map();
    values.forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  function weatherDays(data) {
    const hourly = data?.hourly;
    if (!Array.isArray(hourly?.time) || !hourly.time.length) return [];
    const startDate = dayKey(selectedForecastTime);
    const groups = new Map();
    hourly.time.forEach((value, index) => {
      const key = String(value).slice(0, 10);
      if (key < startDate) return;
      if (!groups.has(key)) groups.set(key, {
        key, codes: [], periods: periods.map(() => []), periodRainfall: periods.map(() => 0), temperatures: [], rainfall: [],
        winds: [], gusts: [], windDirection: null, peakWind: -1
      });
      const group = groups.get(key);
      const hour = Number(String(value).slice(11, 13));
      const periodIndex = periods.findIndex((period) => hour >= period.start && hour <= period.end);
      const code = hourly.weather_code?.[index];
      if (valid(code)) {
        group.codes.push(Number(code));
        if (periodIndex >= 0) group.periods[periodIndex].push(Number(code));
      }
      const temp = hourly.temperature_2m?.[index];
      if (valid(temp)) group.temperatures.push(Number(temp));
      const rain = hourly.precipitation?.[index];
      if (valid(rain)) {
        group.rainfall.push(Number(rain));
        if (periodIndex >= 0) group.periodRainfall[periodIndex] += Number(rain);
      }
      const wind = hourly.wind_speed_10m?.[index];
      const gust = hourly.wind_gusts_10m?.[index];
      const directionValue = hourly.wind_direction_10m?.[index];
      if (valid(wind)) {
        group.winds.push(Number(wind));
        if (Number(wind) > group.peakWind) {
          group.peakWind = Number(wind);
          group.windDirection = valid(directionValue) ? Number(directionValue) : null;
        }
      }
      if (valid(gust)) group.gusts.push(Number(gust));
    });
    const todayKey = dayKey(new Date());
    return [...groups.values()].slice(0, 7).map((group) => {
      const date = dayObject(group.key);
      const todayLabel = new Intl.DateTimeFormat('nb-NO', { day: 'numeric', month: 'short', timeZone: 'Europe/Oslo' }).format(date);
      return {
        ...group, date,
        label: group.key === todayKey ? 'I dag ' + todayLabel : dateFormat.format(date),
        high: group.temperatures.length ? Math.max(...group.temperatures) : null,
        low: group.temperatures.length ? Math.min(...group.temperatures) : null,
        rain: group.rainfall.length ? group.rainfall.reduce((sum, amount) => sum + amount, 0) : null,
        wind: group.winds.length ? Math.max(...group.winds) : null,
        gust: group.gusts.length ? Math.max(...group.gusts) : null,
        code: codeMode(group.codes)
      };
    });
  }
  function setWeekMode(nextMode) {
    weekMode = nextMode;
    const isTable = nextMode === 'table';
    weekTable.hidden = !isTable;
    weekGraph.hidden = isTable;
    document.querySelectorAll('[data-weather-week-mode]').forEach((button) => {
      const active = button.dataset.weatherWeekMode === nextMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }
  function contextText() {
    const place = selectedPlace?.name || 'Valgt sted';
    const coordinates = selectedPlace && typeof coordinatesLabel === 'function' ? coordinatesLabel(selectedPlace.lat, selectedPlace.lon) : '';
    return place + (coordinates ? ' · ' + coordinates : '') + ' · fra ' + forecastLabel(selectedForecastTime);
  }
  function renderWeek() {
    const data = detailState.weather;
    if (!data) {
      weekTable.innerHTML = '<p class="weather-forecast-loading">' + (detailState.loading ? 'Henter ukeprognosen …' : 'Værdata er ikke tilgjengelig akkurat nå.') + '</p>';
      weekGraph.innerHTML = '';
      days = [];
      return;
    }
    days = weatherDays(data);
    if (!days.length) {
      weekTable.innerHTML = '<p class="weather-forecast-loading">Ingen ukeprognose for valgt tidspunkt.</p>';
      weekGraph.innerHTML = '';
      return;
    }
    const periodHeader = periods.map((period) => '<span>' + period.label + '</span>').join('');
    const periodIcons = (group) => periods.map((period, index) => {
      const code = codeMode(group.periods[index]);
      const label = period.label + ': ' + (valid(code) ? weatherText(code) : 'Ingen data');
      return '<span title="' + esc(label) + '"><small>' + period.label.slice(0, 1) + '</small>' + weatherIcon(code, label, group.periodRainfall?.[index]) + '</span>';
    }).join('');
    weekTable.innerHTML = '<table class="weather-week-table"><thead><tr><th scope="col">Dag</th><th scope="col"><span class="weather-week-weather-heading">Vær</span><span class="weather-period-heading">' + periodHeader + '</span></th><th scope="col">Temperatur<br>høy / lav</th><th scope="col">Nedbør</th><th scope="col">Vind / kast</th></tr></thead><tbody>' +
      days.map((day) => '<tr data-weather-day="' + day.key + '" tabindex="0" aria-label="Vis timeprognose for ' + esc(day.label) + '"><th scope="row"><button type="button" class="weather-day-select" data-weather-day="' + day.key + '">' + esc(day.label) + '</button></th><td><div class="weather-period-icons">' + periodIcons(day) + '</div></td><td class="weather-week-temp" data-label="Temp.">' + (valid(day.high) ? fmt(day.high) + '°' : '–') + ' / <em>' + (valid(day.low) ? fmt(day.low) + '°' : '–') + '</em></td><td class="weather-week-precip" data-label="Nedbør">' + (valid(day.rain) ? fmt(day.rain, 1) + ' mm' : '–') + '</td><td class="weather-week-wind" data-label="Vind">' + (valid(day.wind) ? fmt(day.wind) : '–') + (valid(day.gust) ? ' (' + fmt(day.gust) + ')' : '') + ' m/s</td></tr>').join('') +
      '</tbody></table>';
    const maxRain = Math.max(1, ...days.map((day) => day.rain || 0));
    const maxWind = Math.max(1, ...days.map((day) => day.wind || 0));
    weekGraph.innerHTML = days.map((day) => {
      const icon = weatherIcon(day.code, valid(day.code) ? weatherText(day.code) : 'Ukjent vær', day.rain);
      return '<button class="weather-graph-day" type="button" data-weather-day="' + day.key + '">' +
        '<span class="weather-graph-day-name"><strong>' + esc(day.label) + '</strong>' + icon + '<small>' + (valid(day.high) ? fmt(day.high) + '° / ' + fmt(day.low) + '°' : '–') + '</small></span>' +
        '<span class="weather-graph-metric"><span>Nedbør</span><i class="weather-graph-track"><b style="width:' + ((day.rain || 0) / maxRain * 100) + '%"></b></i><strong>' + (valid(day.rain) ? fmt(day.rain, 1) + ' mm' : '–') + '</strong></span>' +
        '<span class="weather-graph-metric wind"><span>Vind</span><i class="weather-graph-track"><b style="width:' + ((day.wind || 0) / maxWind * 100) + '%"></b></i><strong>' + (valid(day.wind) ? fmt(day.wind) : '–') + (valid(day.gust) ? ' (' + fmt(day.gust) + ')' : '') + ' m/s</strong></span>' +
        '</button>';
    }).join('');
    setWeekMode(weekMode);
  }
  function hourlyRows(day) {
    const hourly = detailState.weather?.hourly;
    if (!Array.isArray(hourly?.time)) return [];
    const cutoff = day.key === dayKey(selectedForecastTime) ? selectedForecastTime.getTime() : new Date(day.key + 'T00:00:00').getTime();
    return hourly.time.map((time, index) => ({ time, index, date: new Date(time) }))
      .filter((point) => String(point.time).slice(0, 10) === day.key && point.date.getTime() >= cutoff)
      .map((point) => {
        const i = point.index;
        const code = hourly.weather_code?.[i];
        const temp = hourly.temperature_2m?.[i];
        const rain = hourly.precipitation?.[i];
        const speed = hourly.wind_speed_10m?.[i];
        const gust = hourly.wind_gusts_10m?.[i];
        const degrees = hourly.wind_direction_10m?.[i];
        const windText = valid(speed)
          ? (typeof strengthText === 'function' ? strengthText(windStrength(Number(speed))) : '') + ' vind' +
            (valid(degrees) ? ' fra ' + direction(Number(degrees)) : '') +
            (valid(gust) ? ' med vindkast på ' + fmt(gust) + ' m/s' : '')
          : 'Ingen vinddata';
        return { time: point.date, code, temp, rain, speed, gust, degrees, windText };
      });
  }
  function renderDay() {
    const day = days.find((item) => item.key === selectedDayKey);
    if (!day) { selectedDayKey = null; renderContent(); return; }
    weekView.hidden = true;
    dayView.hidden = false;
    const todayKey = dayKey(new Date());
    const title = longDateFormat.format(day.date);
    $('#weather-day-title').textContent = day.key === todayKey ? 'I dag ' + title : title;
    const index = days.findIndex((item) => item.key === day.key);
    $('#weather-day-previous').disabled = index <= 0;
    $('#weather-day-next').disabled = index >= days.length - 1;
    const rows = hourlyRows(day);
    if (!rows.length) {
      $('#weather-hourly-table').innerHTML = '<p class="weather-forecast-loading">Ingen timeverdier for denne dagen.</p>';
      return;
    }
    $('#weather-hourly-table').innerHTML = '<table class="weather-hourly-table"><thead><tr><th scope="col">Tid</th><th scope="col">Vær</th><th scope="col">Temp.</th><th scope="col">Nedbør mm</th><th scope="col">Vind(kast) m/s</th></tr></thead><tbody>' +
      rows.map((row) => {
        const symbol = weatherIcon(row.code, valid(row.code) ? weatherText(row.code) : 'Ukjent vær', row.rain);
        const wind = valid(row.speed) ? fmt(row.speed) + (valid(row.gust) ? ' (' + fmt(row.gust) + ')' : '') : '–';
        const arrow = valid(row.degrees) && valid(row.speed) ? directionSymbol(Number(row.degrees), windStrength(Number(row.speed)), 'wind') : '';
        return '<tr><th scope="row">' + timeFormat.format(row.time) + '</th><td class="weather-hourly-icon">' + symbol + '</td><td class="weather-hourly-temp">' + (valid(row.temp) ? fmt(row.temp) + '°' : '–') + '</td><td class="weather-hourly-precip">' + (valid(row.rain) ? fmt(row.rain, 1) : '–') + '</td><td><span class="weather-hourly-wind">' + wind + ' ' + arrow + '</span></td></tr>';
      }).join('') + '</tbody></table>';
  }
  function renderContent() {
    $('#weather-forecast-context').textContent = contextText();
    days = detailState.weather ? weatherDays(detailState.weather) : [];
    if (selectedDayKey) renderDay();
    else {
      weekView.hidden = false;
      dayView.hidden = true;
      renderWeek();
    }
  }
  function showDay(key) {
    if (!days.some((day) => day.key === key)) return;
    selectedDayKey = key;
    renderDay();
  }
  function stepDay(amount) {
    const index = days.findIndex((day) => day.key === selectedDayKey);
    const target = days[index + amount];
    if (target) showDay(target.key);
  }
  function openForecast() {
    selectedDayKey = null;
    weekMode = 'table';
    setWeekMode('table');
    renderContent();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
  function closeForecast() {
    selectedDayKey = null;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  if (card && dialog) {
    card.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      openForecast();
    }, true);
    card.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openForecast();
    }, true);
  }
  $('#close-weather-forecast')?.addEventListener('click', closeForecast);
  dialog?.addEventListener('click', (event) => { if (event.target === dialog) closeForecast(); });
  document.querySelectorAll('[data-weather-week-mode]').forEach((button) => button.addEventListener('click', () => setWeekMode(button.dataset.weatherWeekMode)));
  weekView?.addEventListener('click', (event) => {
    const target = event.target.closest('[data-weather-day]');
    if (target) showDay(target.dataset.weatherDay);
  });
  weekView?.addEventListener('keydown', (event) => {
    const row = event.target.closest('tr[data-weather-day]');
    if (row && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      showDay(row.dataset.weatherDay);
    }
  });
  $('#weather-week-back')?.addEventListener('click', () => {
    selectedDayKey = null;
    renderContent();
  });
  $('#weather-day-previous')?.addEventListener('click', () => stepDay(-1));
  $('#weather-day-next')?.addEventListener('click', () => stepDay(1));
  const status = $('#conditions-updated');
  if (status && typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (dialog?.open) renderContent();
    }).observe(status, { childList: true, characterData: true, subtree: true });
  }
})();
