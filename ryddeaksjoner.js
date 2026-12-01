(() => {
  'use strict';

  const number = new Intl.NumberFormat('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 3 });

  function parseDecimal(value) {
    if (typeof value === 'number') return value;
    return Number(String(value ?? '').trim().replace(',', '.'));
  }

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function validateAction(input) {
    const action = {
      action_date: String(input.action_date || '').trim(),
      place_name: String(input.place_name || '').trim(),
      weight_tonnes: parseDecimal(input.weight_tonnes)
    };
    const pin = String(input.pin || '').trim();
    const errors = [];
    if (!/^\d{4}$/.test(pin)) errors.push('PIN-koden må ha fire siffer.');
    if (!validDate(action.action_date)) errors.push('Velg en gyldig dato.');
    if (!action.place_name || action.place_name.length > 120) errors.push('Skriv inn et sted på maksimalt 120 tegn.');
    if (!Number.isFinite(action.weight_tonnes) || action.weight_tonnes <= 0 || action.weight_tonnes > 10000) errors.push('Vekt må være mellom 0 og 10 000 tonn.');
    return { valid: errors.length === 0, errors, pin, value: action };
  }

  function normalizeSummary(rows, year = new Date().getFullYear()) {
    const list = Array.isArray(rows) ? rows : [];
    const current = list.find((row) => row.scope === 'current_year') || {};
    const all = list.find((row) => row.scope === 'all_years') || {};
    return {
      year: Number(current.summary_year || year),
      yearWeightTonnes: Number(current.total_weight_tonnes || 0),
      allWeightTonnes: Number(all.total_weight_tonnes || 0)
    };
  }

  function configurationValid(config) {
    return Boolean(
      config?.enabled === true
      && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(String(config.supabaseUrl || ''))
      && String(config.supabaseAnonKey || '').trim()
      && /^[a-z0-9-]+$/i.test(String(config.functionName || ''))
    );
  }

  function headers(config) {
    return {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${config.supabaseAnonKey}`,
      'Content-Type': 'application/json'
    };
  }

  async function readJson(response) {
    const text = await response.text();
    if (!text) return {};
    try { return JSON.parse(text); } catch (_) { return { message: text }; }
  }

  async function fetchSummary(config, fetcher = fetch) {
    const response = await fetcher(`${config.supabaseUrl}/rest/v1/rpc/cleanup_public_summary`, {
      method: 'POST',
      headers: headers(config),
      body: '{}',
      cache: 'no-store'
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.message || `HTTP ${response.status}`);
    return normalizeSummary(data);
  }

  async function registerAction(config, payload, fetcher = fetch) {
    const response = await fetcher(`${config.supabaseUrl}/functions/v1/${config.functionName}`, {
      method: 'POST',
      headers: headers(config),
      body: JSON.stringify(payload),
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
    return data;
  }

  function setText(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.textContent = value;
  }

  function setStatus(kind, message) {
    const banner = document.querySelector('#cleanup-system-status');
    const header = document.querySelector('#cleanup-header-status');
    if (banner) {
      banner.className = `cleanup-status-card ${kind}`;
      banner.querySelector('strong').textContent = kind === 'ok' ? 'Sikker registrering er aktiv' : kind === 'error' ? 'Registrering er ikke aktiv' : 'Kontrollerer sikker lagring';
      banner.querySelector('p').textContent = message;
    }
    if (header) {
      header.className = `data-status ${kind === 'ok' ? 'ok' : kind === 'error' ? 'error' : ''}`;
      header.querySelector('span').textContent = kind === 'ok' ? 'Sikker lagring' : kind === 'error' ? 'Ikke aktivert' : 'Kontrollerer lagring';
    }
  }

  function renderSummary(summary) {
    setText('#summary-year-label', `${summary.year}`);
    setText('#summary-year-tonnes', number.format(summary.yearWeightTonnes));
    setText('#summary-all-tonnes', number.format(summary.allWeightTonnes));
  }

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  async function init() {
    const form = document.querySelector('#cleanup-form');
    const fieldset = document.querySelector('#cleanup-fieldset');
    const message = document.querySelector('#cleanup-form-message');
    const config = window.KYSTBLIKK_CLEANUP_CONFIG || {};
    document.querySelector('#cleanup-date').value = new Date().toISOString().slice(0, 10);

    if (!configurationValid(config)) {
      fieldset.disabled = true;
      setStatus('error', 'Siden og skjemaet er klart, men serverfunksjonen, forsøkssperren og sentral lagring er ikke slutt-testet. Registrering er derfor låst.');
      return;
    }

    setStatus('testing', 'Tester offentlig statistikk og sikker servertilkobling …');
    try {
      renderSummary(await fetchSummary(config));
      fieldset.disabled = false;
      setStatus('ok', 'Statistikken lastes sentralt. PIN kontrolleres bare på serveren, og mislykkede forsøk sperres midlertidig.');
    } catch (error) {
      fieldset.disabled = true;
      setStatus('error', `Sikker lagring kunne ikke bekreftes: ${error.message}`);
      return;
    }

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
      message.textContent = 'Kontrollerer PIN og lagrer …';
      try {
        await registerAction(config, { pin: result.pin, ...result.value });
        message.className = 'form-message success';
        message.textContent = 'Ryddeaksjonen er lagret sentralt.';
        form.reset();
        document.querySelector('#cleanup-date').value = new Date().toISOString().slice(0, 10);
        renderSummary(await fetchSummary(config));
      } catch (error) {
        message.className = 'form-message error';
        if (error.status === 429) {
          const minutes = error.retryAfter ? Math.max(1, Math.ceil(error.retryAfter / 60)) : 15;
          message.textContent = `For mange feil PIN-forsøk. Prøv igjen om omtrent ${minutes} minutter.`;
        } else if (error.status === 401) {
          message.textContent = 'Feil PIN-kode. Ryddeaksjonen ble ikke lagret.';
        } else {
          message.textContent = `Ryddeaksjonen ble ikke lagret: ${error.message}`;
        }
      } finally {
        submit.disabled = false;
        document.querySelector('#cleanup-pin').value = '';
      }
    });
  }

  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', init);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseDecimal, validDate, validateAction, normalizeSummary, configurationValid, fetchSummary, registerAction };
  }
})();
