// Minimal Supabase REST client for the import scripts (service role). Node 18+.
// Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the environment.

export function supabaseFromEnv() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (or DRY_RUN=1)');

  // GET when body is undefined, otherwise POST it as JSON. Returns the parsed response.
  return async function supabase(path, body) {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        apikey: key,
        // legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys only in apikey
        ...(key.startsWith('eyJ') && { authorization: `Bearer ${key}` }),
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase ${res.status} ${path}: ${text.slice(0, 500)}`);
    return JSON.parse(text);
  };
}
