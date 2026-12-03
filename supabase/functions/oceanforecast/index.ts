const allowedOrigin = "https://ronnytollaksen-hue.github.io";

function corsHeaders(origin: string | null): Record<string, string> {
  const localOrigin = origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin",
  };
  if (origin === allowedOrigin || localOrigin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405, headers });
  if (origin && !headers["Access-Control-Allow-Origin"]) {
    return Response.json({ error: "Origin not allowed" }, { status: 403, headers });
  }

  const url = new URL(request.url);
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    return Response.json({ error: "Invalid coordinates" }, { status: 400, headers });
  }

  const upstream = new URL("https://api.met.no/weatherapi/oceanforecast/2.0/complete");
  upstream.searchParams.set("lat", String(lat));
  upstream.searchParams.set("lon", String(lon));
  try {
    const response = await fetch(upstream, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Kystblikk/1.0 (+https://ronnytollaksen-hue.github.io/kystblikk/)",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return Response.json({ error: `MET Norge svarte HTTP ${response.status}` }, { status: 502, headers });
    }
    const forecast = await response.json();
    headers["Cache-Control"] = "public, max-age=600, s-maxage=600";
    return Response.json(forecast, { headers });
  } catch {
    return Response.json({ error: "Kunne ikke hente bølgevarsel fra MET Norge" }, { status: 502, headers });
  }
});

