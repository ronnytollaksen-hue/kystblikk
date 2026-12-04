import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://ronnytollaksen-hue.github.io";
const PAGE_SIZE = 1000;
const encoder = new TextEncoder();

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "content-type, authorization, apikey",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

function reply(body: Record<string, unknown>, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(), ...extraHeaders },
  });
}

function constantTimeEqual(left: string, right: string) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const length = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] || 0) ^ (b[index] || 0);
  }
  return difference === 0;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)]
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("");
}

function base64UrlEncode(bytes: Uint8Array) {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function registrationTokenKey(serviceKey: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(serviceKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function createRegistrationToken(serviceKey: string) {
  const expiresAt = Date.now() + 15 * 60 * 1000;
  const payload = base64UrlEncode(encoder.encode(JSON.stringify({
    expires_at: expiresAt,
    nonce: base64UrlEncode(crypto.getRandomValues(new Uint8Array(18))),
  })));
  const signature = await crypto.subtle.sign(
    "HMAC",
    await registrationTokenKey(serviceKey),
    encoder.encode(payload),
  );
  return { token: `${payload}.${base64UrlEncode(new Uint8Array(signature))}`, expiresAt };
}

async function isValidRegistrationToken(token: string, serviceKey: string) {
  try {
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return false;
    const validSignature = await crypto.subtle.verify(
      "HMAC",
      await registrationTokenKey(serviceKey),
      base64UrlDecode(signature),
      encoder.encode(payload),
    );
    if (!validSignature) return false;
    const details = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)));
    return Number.isFinite(details.expires_at)
      && details.expires_at > Date.now()
      && details.expires_at <= Date.now() + 16 * 60 * 1000
      && typeof details.nonce === "string";
  } catch (_) {
    return false;
  }
}

async function checkPin(supabase: ReturnType<typeof createClient>, request: Request, suppliedPin: unknown, expectedPin: string) {
  const pin = String(suppliedPin || "").trim();
  const pinCorrect = /^\d{4}$/.test(pin)
    && /^\d{4}$/.test(expectedPin)
    && constantTimeEqual(pin, expectedPin);

  const address = clientAddress(request);
  const userAgent = request.headers.get("user-agent") || "unknown-agent";
  const clientKey = await sha256(`${address}|${userAgent}`);
  const { data: pinAllowed, error: pinError } = await supabase.rpc("sjekk_pin_grense", {
    p_client_key: clientKey,
    p_pin_riktig: pinCorrect,
  });
  if (pinError) throw pinError;
  return pinAllowed === true;
}

function clientAddress(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return request.headers.get("cf-connecting-ip")
    || request.headers.get("x-real-ip")
    || forwarded
    || "unknown-client";
}

function validDate(value: unknown) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function readAllActions(supabase: ReturnType<typeof createClient>) {
  const actions: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("ryddeaksjoner")
      .select("id,dato,sted,latitude,longitude,tonn")
      .order("dato", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    actions.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return actions;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) {
    console.error("Supabase-miljøvariabler mangler.");
    return reply({ message: "Serveren er ikke ferdig konfigurert." }, 503);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (request.method === "GET") {
    try {
      const actions = await readAllActions(supabase);
      const year = new Date().getUTCFullYear();
      let yearWeightTonnes = 0;
      let allWeightTonnes = 0;
      for (const action of actions) {
        const tonnes = Number(action.tonn);
        if (!Number.isFinite(tonnes)) continue;
        allWeightTonnes += tonnes;
        if (String(action.dato).startsWith(`${year}-`)) yearWeightTonnes += tonnes;
      }
      return reply({
        actions,
        summary: { year, yearWeightTonnes, allWeightTonnes },
      });
    } catch (error) {
      console.error("Kunne ikke lese ryddeaksjoner:", error);
      return reply({ message: "Kunne ikke hente ryddeaksjoner." }, 500);
    }
  }

  if (request.method !== "POST") {
    return reply({ message: "Metoden er ikke tillatt." }, 405);
  }

  try {
    const body = await request.json();
    const expectedPin = Deno.env.get("KYSTBLIKK_PIN") || "";

    if (body.mode === "authorize") {
      const pinAllowed = await checkPin(supabase, request, body.pin, expectedPin);
      if (!pinAllowed) {
        return reply(
          { message: "Ugyldig kode eller for mange forsøk. Prøv senere." },
          429,
          { "Retry-After": "900" },
        );
      }
      const grant = await createRegistrationToken(serviceKey);
      return reply({ registration_token: grant.token, expires_at: new Date(grant.expiresAt).toISOString() });
    }

    let registrationAllowed = await isValidRegistrationToken(
      String(body.registration_token || ""),
      serviceKey,
    );
    if (!registrationAllowed && body.pin) {
      registrationAllowed = await checkPin(supabase, request, body.pin, expectedPin);
      if (!registrationAllowed) {
        return reply(
          { message: "Ugyldig kode eller for mange forsøk. Prøv senere." },
          429,
          { "Retry-After": "900" },
        );
      }
    }
    if (!registrationAllowed) {
      return reply({ message: "Åpne registreringen med klubbens kode først." }, 401);
    }

    const dato = String(body.dato || "").trim();
    const sted = String(body.sted || "").trim();
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const tonn = Number(body.tonn);
    const validCoordinates = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
      && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;

    if (!validDate(dato) || !sted || sted.length > 120
      || !Number.isFinite(tonn) || tonn <= 0 || tonn > 10000
      || !validCoordinates) {
      return reply({ message: "Kontroller dato, sted, GPS-posisjon og tonn." }, 400);
    }

    const { data, error } = await supabase
      .from("ryddeaksjoner")
      .insert({ dato, sted, latitude, longitude, tonn })
      .select("id,dato,sted,latitude,longitude,tonn")
      .single();
    if (error) throw error;

    return reply({
      message: "Ryddeaksjonen er lagret",
      action: data,
    }, 201);
  } catch (error) {
    console.error("Kunne ikke fullføre registreringen:", error);
    return reply({ message: "Kunne ikke fullføre registreringen." }, 500);
  }
});
