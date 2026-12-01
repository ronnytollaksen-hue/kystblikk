const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const encoder = new TextEncoder();

function corsHeaders(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function response(origin: string, status: number, body: Record<string, unknown>, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...corsHeaders(origin), ...extra }
  });
}

function constantTimeEqual(left: string, right: string) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const length = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) difference |= (a[index] || 0) ^ (b[index] || 0);
  return difference === 0;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, '0')).join('');
}

function clientIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || forwarded || '';
}

function validDate(value: unknown) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function serviceRequest(url: string, serviceKey: string, path: string, options: RequestInit) {
  const result = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const text = await result.text();
  let data: unknown = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!result.ok) throw new Error(`Database request failed with HTTP ${result.status}`);
  return data;
}

Deno.serve(async (request: Request) => {
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') || '';
  const origin = request.headers.get('origin') || '';
  if (!allowedOrigin || origin !== allowedOrigin) return new Response('Forbidden origin', { status: 403, headers: JSON_HEADERS });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (request.method !== 'POST') return response(origin, 405, { message: 'Kun POST er tillatt.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const cleanupPin = Deno.env.get('CLEANUP_PIN') || '';
  const pinPepper = Deno.env.get('PIN_PEPPER') || '';
  if (!supabaseUrl || !serviceKey || !/^\d{4}$/.test(cleanupPin) || pinPepper.length < 24) {
    console.error('Cleanup function is missing required secrets.');
    return response(origin, 503, { message: 'Sikker registrering er ikke konfigurert.' });
  }

  const ip = clientIp(request);
  if (!ip) return response(origin, 503, { message: 'Klientadressen kunne ikke kontrolleres.' });
  const clientHash = await sha256(`${pinPepper}:${ip}`);

  try {
    const blockedUntil = await serviceRequest(supabaseUrl, serviceKey, 'rpc/cleanup_pin_status', {
      method: 'POST',
      body: JSON.stringify({ p_client_hash: clientHash })
    });
    if (typeof blockedUntil === 'string' && new Date(blockedUntil).getTime() > Date.now()) {
      const seconds = Math.max(1, Math.ceil((new Date(blockedUntil).getTime() - Date.now()) / 1000));
      return response(origin, 429, { message: 'For mange feil PIN-forsøk.' }, { 'Retry-After': String(seconds) });
    }

    const body = await request.json();
    const pin = String(body.pin || '').trim();
    if (!/^\d{4}$/.test(pin) || !constantTimeEqual(pin, cleanupPin)) {
      const attempts = await serviceRequest(supabaseUrl, serviceKey, 'rpc/cleanup_record_pin_failure', {
        method: 'POST',
        body: JSON.stringify({ p_client_hash: clientHash })
      });
      const row = Array.isArray(attempts) ? attempts[0] : null;
      if (row?.blocked_until) {
        const seconds = Math.max(1, Math.ceil((new Date(row.blocked_until).getTime() - Date.now()) / 1000));
        return response(origin, 429, { message: 'For mange feil PIN-forsøk.' }, { 'Retry-After': String(seconds) });
      }
      return response(origin, 401, { message: 'Feil PIN-kode.' });
    }

    const actionDate = String(body.action_date || '').trim();
    const placeName = String(body.place_name || '').trim();
    const weightTonnes = Number(body.weight_tonnes);
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const validCoordinates = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
      && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
    if (!validDate(actionDate) || !placeName || placeName.length > 120 || !Number.isFinite(weightTonnes) || weightTonnes <= 0 || weightTonnes > 10000 || !validCoordinates) {
      return response(origin, 400, { message: 'Dato, sted, tonn eller GPS-posisjon er ugyldig.' });
    }

    await serviceRequest(supabaseUrl, serviceKey, 'rpc/cleanup_clear_pin_failures', {
      method: 'POST',
      body: JSON.stringify({ p_client_hash: clientHash })
    });
    const inserted = await serviceRequest(supabaseUrl, serviceKey, 'cleanup_actions', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ action_date: actionDate, place_name: placeName, weight_tonnes: weightTonnes, latitude, longitude })
    });
    const action = Array.isArray(inserted) ? inserted[0] : null;
    return response(origin, 201, { ok: true, action });
  } catch (error) {
    console.error('Cleanup registration failed.', error);
    return response(origin, 500, { message: 'Serveren kunne ikke lagre ryddeaksjonen.' });
  }
});
