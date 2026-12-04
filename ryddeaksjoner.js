(() => {
  'use strict';

  const number = new Intl.NumberFormat('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  const dateFormat = new Intl.DateTimeFormat('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const mapState = {
    map: null,
    activeBaseLayer: null,
    depthLayer: null,
    seamarkLayer: null,
    actionLayer: null,
    selectedMarker: null,
    actions: []
  };

  function parseDecimal(value) {
    if (typeof value === 'number') return value;
    const text = String(value ?? '').trim();
    if (!text) return Number.NaN;
    return Number(text.replace(',', '.'));
  }

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function validCoordinates(latitude, longitude) {
    const lat = parseDecimal(latitude);
    const lon = parseDecimal(longitude);
    return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  }

  function validateAction(input) {
    const action = {
      action_date: String(input.action_date || '').trim(),
      place_name: String(input.place_name || '').trim(),
      weight_tonnes: parseDecimal(input.weight_tonnes),
      latitude: parseDecimal(input.latitude),
      longitude: parseDecimal(input.longitude)
    };
    const registrationToken = String(input.registration_token || '').trim();
    const errors = [];
    if (!registrationToken) errors.push('Registreringstilgangen mangler. Gå tilbake og åpne registreringen på nytt.');
    if (!validDate(action.action_date)) errors.push('Velg en gyldig dato.');
    if (!action.place_name || action.place_name.length > 120) errors.push('Skriv inn et sted på maksimalt 120 tegn.');
    if (!Number.isFinite(action.weight_tonnes) || action.weight_tonnes <= 0 || action.weight_tonnes > 10000) errors.push('Vekt må være mellom 0 og 10 000 tonn.');
    if (!validCoordinates(action.latitude, action.longitude)) errors.push('Velg GPS-posisjon ved å trykke i kartet.');
    return { valid: errors.length === 0, errors, registrationToken, value: action };
  }

  function normalizeSummary(rows, year = new Date().getFullYear()) {
    if (rows && !Array.isArray(rows) && typeof rows === 'object') {
      return {
        year: Number(rows.year || year),
        yearWeightTonnes: Number(rows.yearWeightTonnes || 0),
        allWeightTonnes: Number(rows.allWeightTonnes || 0)
      };
    }
    const list = Array.isArray(rows) ? rows : [];
    const current = list.find((row) => row.scope === 'current_year') || {};
    const all = list.find((row) => row.scope === 'all_years') || {};
    return {
      year: Number(current.summary_year || year),
      yearWeightTonnes: Number(current.total_weight_tonnes || 0),
      allWeightTonnes: Number(all.total_weight_tonnes || 0)
    };
  }

  function normalizeActions(rows) {
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      id: String(row.id || ''),
      action_date: String(row.action_date || row.dato || ''),
      place_name: String(row.place_name || row.sted || '').trim(),
      weight_tonnes: Number(row.weight_tonnes ?? row.tonn),
      latitude: Number(row.latitude),
      longitude: Number(row.longitude)
    })).filter((row) => row.id && validDate(row.action_date) && row.place_name
      && Number.isFinite(row.weight_tonnes) && row.weight_tonnes > 0
      && validCoordinates(row.latitude, row.longitude));
  }

  function configurationValid(config) {
    return Boolean(
      config?.enabled === true
      && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(String(config.supabaseUrl || ''))
      && /^[a-z0-9-]+$/i.test(String(config.functionName || ''))
    );
  }

  function endpoint(config) {
    return `${config.supabaseUrl}/functions/v1/${config.functionName}`;
  }

  async function readJson(response) {
    const text = await response.text();
    if (!text) return {};
    try { return JSON.parse(text); } catch (_) { return { message: text }; }
  }

  async function fetchState(config, fetcher = fetch) {
    const response = await fetcher(endpoint(config), {
      method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'omit'
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.message || `HTTP ${response.status}`);
    return {
      summary: normalizeSummary(data.summary),
      actions: normalizeActions(data.actions)
    };
  }

  async function fetchSummary(config, fetcher = fetch) {
    return (await fetchState(config, fetcher)).summary;
  }

  async function fetchActions(config, fetcher = fetch) {
    return (await fetchState(config, fetcher)).actions;
  }

  async function registerAction(config, payload, fetcher = fetch) {
    const body = {
      registration_token: payload.registration_token,
      dato: payload.action_date,
      sted: payload.place_name,
      latitude: payload.latitude,
      longitude: payload.longitude,
      tonn: payload.weight_tonnes
    };
    const response = await fetcher(endpoint(config), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit'
    });
    const data = await readJson(response);
    if (!response.ok) {
      const error = new Error(data.message || `HTTP ${response.status}`);
      error.status = response.status;
      error.retryAfter = Number(response.headers.get('Retry-After') || 0);
      throw error;
    }
    return data;
  }

  async function authorizeRegistration(config, pin, fetcher = fetch) {
    const response = await fetcher(endpoint(config), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'authorize', pin }),
      cache: 'no-store',
      credentials: 'omit'
    });
    const data = await readJson(response);
    if (!response.ok) {
      const error = new Error(data.message || `HTTP ${response.status}`);
      error.status = response.status;
      error.retryAfter = Number(response.headers.get('Retry-After') || 0);
      throw error;
    }
    if (!data.registration_token) throw new Error('Serveren svarte uten registreringstilgang.');
    return data.registration_token;
  }

  function escapeHtml(value) {
    return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
  }

  function setText(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.textContent = value;
  }

  function setStatus(kind, message) {
    const banner = document.querySelector('#cleanup-system-status');
    const header = document.querySelector('#cleanup-header-status');
    const statusSection = banner?.closest('.cleanup-status');
    const isError = kind === 'error';

    // Hide the complete status section unless there is an error. The inline
    // !important is intentional: the card's grid rule must never override the
    // hidden state in browsers that give author CSS precedence over [hidden].
    for (const element of [statusSection, banner]) {
      if (!element) continue;
      element.hidden = !isError;
      element.setAttribute('aria-hidden', String(!isError));
      if (isError) element.style.removeProperty('display');
      else element.style.setProperty('display', 'none', 'important');
    }

    if (banner) {
      if (isError) {
        banner.className = 'cleanup-status-card error';
        banner.querySelector('.source-dot')?.classList.add('error');
        banner.querySelector('strong').textContent = 'Registrering er ikke aktiv';
        banner.querySelector('p').textContent = message;
      }
    }
    // Header is a stable navigation link to the dedicated registration page.
  }

  function renderSummary(summary) {
    setText('#summary-year-label', `${summary.year}`);
    setText('#summary-year-tonnes', number.format(summary.yearWeightTonnes));
    setText('#summary-all-tonnes', number.format(summary.allWeightTonnes));
  }

  function actionPopup(action) {
    return `<div class="popup"><h3>${escapeHtml(action.place_name)}</h3><dl>
      <div><dt>Dato</dt><dd>${escapeHtml(dateFormat.format(new Date(`${action.action_date}T12:00:00Z`)))}</dd></div>
      <div><dt>Innsamlet</dt><dd>${escapeHtml(number.format(action.weight_tonnes))} tonn</dd></div>
    </dl></div>`;
  }

  function setLayerVisible(layer, visible) {
    if (!mapState.map || !layer) return;
    if (visible && !mapState.map.hasLayer(layer)) layer.addTo(mapState.map);
    if (!visible && mapState.map.hasLayer(layer)) mapState.map.removeLayer(layer);
  }

  function renderActions(actions, options = {}) {
    mapState.actions = normalizeActions(actions);
    if (!mapState.actionLayer || !window.L) return;
    mapState.actionLayer.clearLayers();
    mapState.actions.forEach((action) => {
      L.circleMarker([action.latitude, action.longitude], {
        radius: 8, color: '#002231', weight: 2, fillColor: '#64edc8', fillOpacity: .95
      }).bindPopup(actionPopup(action)).addTo(mapState.actionLayer);
    });
    setText('#cleanup-visible-count', String(mapState.actions.length));
    const latest = mapState.actions.slice().sort((a, b) => b.action_date.localeCompare(a.action_date))[0];
    setText('#cleanup-latest-date', latest ? dateFormat.format(new Date(`${latest.action_date}T12:00:00Z`)) : '–');
    if (mapState.map && mapState.actions.length && !options.focus) {
      const points = mapState.actions.map((action) => [action.latitude, action.longitude]);
      const bounds = L.latLngBounds(points);
      mapState.map.fitBounds(bounds, { padding: [36, 36], maxZoom: mapState.actions.length === 1 ? 13 : 14 });
    }
    if (options.focus && mapState.map) {
      mapState.map.flyTo([options.focus.latitude, options.focus.longitude], 15, { duration: .7 });
      const match = [...mapState.actionLayer.getLayers()].find((layer) => {
        const point = layer.getLatLng?.();
        return point && Math.abs(point.lat - options.focus.latitude) < 1e-8 && Math.abs(point.lng - options.focus.longitude) < 1e-8;
      });
      window.setTimeout(() => match?.openPopup(), 750);
    }
  }

  function updateSelectedLocation(lat, lon, options = {}) {
    if (!validCoordinates(lat, lon)) return;
    const latitude = Number(lat);
    const longitude = Number(lon);
    setText('#cleanup-selected-location', `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`);
    setText('#cleanup-location-hint', `Valgt GPS: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}. Trykk et annet sted for å flytte markøren.`);
    const latInput = document.querySelector('#cleanup-latitude');
    const lonInput = document.querySelector('#cleanup-longitude');
    if (latInput) latInput.value = latitude.toFixed(6);
    if (lonInput) lonInput.value = longitude.toFixed(6);
    if (!mapState.map || !window.L) return;
    if (!mapState.selectedMarker) {
      const icon = L.divIcon({ className: 'cleanup-picker-marker', html: '<span aria-hidden="true"></span>', iconSize: [36, 46], iconAnchor: [18, 43] });
      mapState.selectedMarker = L.marker([latitude, longitude], { draggable: true, autoPan: true, icon, title: 'Valgt posisjon' }).addTo(mapState.map);
      mapState.selectedMarker.on('dragend', () => {
        const point = mapState.selectedMarker.getLatLng();
        updateSelectedLocation(point.lat, point.lng);
      });
    } else {
      mapState.selectedMarker.setLatLng([latitude, longitude]);
    }
    mapState.selectedMarker.bindPopup('Valgt posisjon for ny ryddeaksjon');
    if (options.openPopup) mapState.selectedMarker.openPopup();
  }

  function bindLayerControls(baseLayers) {
    const panel = document.querySelector('#cleanup-map-layer-panel');
    panel.addEventListener('change', (event) => {
      const target = event.target;
      if (target.name === 'cleanup-base-map') {
        const next = baseLayers[target.value] || baseLayers.street;
        if (mapState.activeBaseLayer !== next) {
          if (mapState.activeBaseLayer && mapState.map.hasLayer(mapState.activeBaseLayer)) mapState.map.removeLayer(mapState.activeBaseLayer);
          mapState.activeBaseLayer = next.addTo(mapState.map);
          mapState.activeBaseLayer.bringToBack();
        }
        return;
      }
      if (target.id === 'cleanup-toggle-depth') {
        setLayerVisible(mapState.depthLayer, target.checked);
        document.querySelector('#cleanup-depth-opacity').disabled = !target.checked;
      }
      if (target.id === 'cleanup-toggle-seamarks') setLayerVisible(mapState.seamarkLayer, target.checked);
      if (target.id === 'cleanup-toggle-actions') setLayerVisible(mapState.actionLayer, target.checked);
    });
    const opacity = document.querySelector('#cleanup-depth-opacity');
    opacity.addEventListener('input', () => {
      mapState.depthLayer.setOpacity(Number(opacity.value) / 100);
      setText('#cleanup-depth-opacity-value', `${opacity.value} %`);
    });
  }

  function initMap() {
    const target = document.querySelector('#cleanup-map');
    if (!window.L || !window.KystblikkMapLayers) {
      target.innerHTML = '<p class="map-message">Kartbiblioteket kunne ikke lastes. Prøv å oppdatere siden.</p>';
      setText('#cleanup-map-status', 'Kartet er utilgjengelig');
      return;
    }
    mapState.map = L.map('cleanup-map', KystblikkMapLayers.mapOptions({ preferCanvas: true }))
      .setView(KystblikkMapLayers.DEFAULT_CENTER, KystblikkMapLayers.DEFAULT_ZOOM);
    const layers = KystblikkMapLayers.createDetailedSeaLayers();
    const baseLayers = { street: layers.base, satellite: layers.satellite };
    mapState.activeBaseLayer = baseLayers.street.addTo(mapState.map);
    mapState.depthLayer = layers.depthOverlay.addTo(mapState.map);
    mapState.seamarkLayer = layers.seamarks.addTo(mapState.map);
    mapState.actionLayer = L.layerGroup().addTo(mapState.map);
    bindLayerControls(baseLayers);
    mapState.map.on('click', (event) => updateSelectedLocation(event.latlng.lat, event.latlng.lng, { openPopup: true }));
    setText('#cleanup-map-status', 'Sjøkart, dybdekoter og sjømerker lastet. Trykk i kartet for å velge GPS-posisjon.');
    requestAnimationFrame(() => mapState.map.invalidateSize({ pan: false }));
    window.setTimeout(() => mapState.map.invalidateSize({ pan: false }), 150);
    if ('ResizeObserver' in window) new ResizeObserver(() => mapState.map.invalidateSize({ pan: false })).observe(target);
  }

  function locate() {
    if (!navigator.geolocation || !mapState.map) {
      setText('#cleanup-location-hint', 'Posisjon er ikke tilgjengelig. Trykk i kartet i stedet.');
      return;
    }
    const button = document.querySelector('#cleanup-locate');
    button.disabled = true;
    button.textContent = 'Finner posisjon …';
    navigator.geolocation.getCurrentPosition((position) => {
      const { latitude, longitude } = position.coords;
      updateSelectedLocation(latitude, longitude, { openPopup: true });
      mapState.map.flyTo([latitude, longitude], 15);
      button.disabled = false;
      button.textContent = 'Oppdater min posisjon';
    }, () => {
      button.disabled = false;
      button.textContent = 'Bruk min posisjon';
      setText('#cleanup-location-hint', 'Kystblikk fikk ikke tilgang til posisjonen. Trykk i kartet i stedet.');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
  }

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function clearSelectedLocation() {
    const lat = document.querySelector('#cleanup-latitude');
    const lon = document.querySelector('#cleanup-longitude');
    if (lat) lat.value = '';
    if (lon) lon.value = '';
    setText('#cleanup-selected-location', 'Ingen posisjon valgt');
    setText('#cleanup-location-hint', 'Trykk i kartet for å velge GPS-posisjon.');
    if (mapState.selectedMarker) {
      mapState.selectedMarker.remove();
      mapState.selectedMarker = null;
    }
  }

  function bindRegistrationGate(config) {
    const dialog = document.querySelector('#cleanup-pin-dialog');
    const form = document.querySelector('#cleanup-pin-form');
    if (!dialog || !form) return;

    document.querySelectorAll('[data-register-gate]').forEach((link) => {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        form.reset();
        const message = document.querySelector('#cleanup-pin-message');
        if (message) { message.className = 'form-message'; message.textContent = ''; }
        dialog.showModal();
        document.querySelector('#cleanup-gate-pin')?.focus();
      });
    });
    document.querySelector('#cleanup-pin-cancel')?.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const pinInput = document.querySelector('#cleanup-gate-pin');
      const message = document.querySelector('#cleanup-pin-message');
      const submit = document.querySelector('#cleanup-pin-submit');
      if (!form.reportValidity()) return;
      submit.disabled = true;
      message.className = 'form-message';
      message.textContent = 'Kontrollerer kode sikkert …';
      try {
        const token = await authorizeRegistration(config, pinInput.value);
        pinInput.value = '';
        window.location.assign(`registrer-ryddeaksjon.html#registration=${encodeURIComponent(token)}`);
      } catch (error) {
        message.className = 'form-message error';
        if (error.status === 429) {
          const minutes = error.retryAfter ? Math.max(1, Math.ceil(error.retryAfter / 60)) : 15;
          message.textContent = `Ugyldig kode eller for mange forsøk. Prøv igjen om omtrent ${minutes} minutter.`;
        } else {
          message.textContent = `Koden kunne ikke kontrolleres: ${error.message}`;
        }
        pinInput.value = '';
        pinInput.focus();
      } finally {
        submit.disabled = false;
      }
    });
  }

  function consumeRegistrationToken() {
    const match = window.location.hash.match(/^#registration=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
    if (!match) return '';
    const token = match[1];
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return token;
  }

  async function init() {
    const form = document.querySelector('#cleanup-form');
    const fieldset = document.querySelector('#cleanup-fieldset');
    const message = document.querySelector('#cleanup-form-message');
    const config = window.KYSTBLIKK_CLEANUP_CONFIG || {};
    const registrationToken = consumeRegistrationToken();
    bindRegistrationGate(config);
    const dateInput = document.querySelector('#cleanup-date');
    if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);
    initMap();
    document.querySelector('#cleanup-locate')?.addEventListener('click', locate);
    document.querySelector('#cleanup-open-map')?.addEventListener('click', () => {
      document.querySelector('#ryddekart')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      window.setTimeout(() => mapState.map?.invalidateSize({ pan: false }), 350);
    });

    if (!configurationValid(config)) {
      if (fieldset) fieldset.disabled = true;
      if (form) setStatus('error', 'Kartet er klart, men serverfunksjonen og sentral lagring er ikke slutt-testet. Registrering og lagrede aksjoner er derfor ikke aktivert.');
      return;
    }

    if (form) setStatus(registrationToken ? 'testing' : 'error', registrationToken
      ? 'Kontrollerer tilgang til registrering …'
      : 'Åpne registreringen fra Ryddeaksjoner og skriv inn klubbens kode først.');
    try {
      const state = await fetchState(config);
      renderSummary(state.summary);
      renderActions(state.actions);
      if (fieldset) fieldset.disabled = !registrationToken;
      const tokenInput = document.querySelector('#cleanup-registration-token');
      if (tokenInput) tokenInput.value = registrationToken;
      if (form && registrationToken) setStatus('ok', 'Kartpunkter og statistikk er lastet. Registreringstilgangen kontrolleres på serveren.');
      if (form && !registrationToken) setStatus('error', 'Åpne registreringen fra Ryddeaksjoner og skriv inn klubbens kode først.');
      setText('#cleanup-map-status', `${state.actions.length} lagrede ryddeaksjoner vises.${form ? ' Trykk i kartet for å velge en ny GPS-posisjon.' : ''}`);
    } catch (error) {
      if (fieldset) fieldset.disabled = true;
      if (form) setStatus('error', `Sikker lagring kunne ikke bekreftes: ${error.message}`);
      setText('#cleanup-map-status', 'Lagrede ryddeaksjoner kunne ikke lastes. Kartlagene kan fortsatt brukes.');
      return;
    }

    if (!form || !fieldset || !message) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const result = validateAction(formData(form));
      if (!result.valid) {
        message.className = 'form-message error';
        message.textContent = result.errors.join(' ');
        return;
      }
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      message.className = 'form-message';
      message.textContent = 'Kontrollerer registreringstilgang og lagrer GPS-posisjon …';
      try {
        await registerAction(config, { registration_token: result.registrationToken, ...result.value });
        const state = await fetchState(config);
        renderSummary(state.summary);
        renderActions(state.actions, { focus: result.value });
        message.className = 'form-message success';
        message.textContent = 'Ryddeaksjonen er lagret og vises nå i kartet.';
        form.reset();
        document.querySelector('#cleanup-date').value = new Date().toISOString().slice(0, 10);
        clearSelectedLocation();
      } catch (error) {
        message.className = 'form-message error';
        if (error.status === 429) {
          const minutes = error.retryAfter ? Math.max(1, Math.ceil(error.retryAfter / 60)) : 15;
          message.textContent = `For mange feil PIN-forsøk. Prøv igjen om omtrent ${minutes} minutter.`;
        } else if (error.status === 401) {
          message.textContent = 'Registreringstilgangen er utløpt eller ugyldig. Gå tilbake til Ryddeaksjoner og åpne registreringen på nytt.';
        } else {
          message.textContent = `Ryddeaksjonen ble ikke lagret: ${error.message}`;
        }
      } finally {
        submit.disabled = false;
        const tokenInput = document.querySelector('#cleanup-registration-token');
        if (tokenInput) tokenInput.value = '';
      }
    });
  }

  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', init);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseDecimal, validDate, validCoordinates, validateAction, normalizeSummary, normalizeActions, configurationValid, fetchState, fetchSummary, fetchActions, registerAction, authorizeRegistration, setStatus };
  }
})();
