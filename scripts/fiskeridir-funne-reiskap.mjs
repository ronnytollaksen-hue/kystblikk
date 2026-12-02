// "Tapte og funne reiskap" (Fiskeridirektoratet Tableau) as JSON, without the embed page.
// Plain ES module, only uses fetch: Node 18+, Bun, Deno, Cloudflare Workers / edge functions.
// It cannot run in a browser page: tableau.fiskeridir.no sends no CORS headers.
//
//   import { getFunneReiskap } from './fiskeridir-funne-reiskap.mjs';
//   const data = await getFunneReiskap({ year: '2026', club: 'Karmøy' });
//   // { year: '2026', years: ['Alle', '2026', …], clubs: [{ Dykkarklubb, 'Liten teine', 'Stor teine', Line, Garn, Ruse, Anna, Totalt }], total: {...} }
//   // counts are numbers, null where the table shows nothing
//
//   import { getFunneReiskapKart } from './fiskeridir-funne-reiskap.mjs';
//   const { finds } = await getFunneReiskapKart({ year: 'Alle' });   // every find with its position
//   // [{ id, found_at, club_name, gear_group, category, latitude, longitude, depth_m, … }]
//
// Flow (same as the browser does):
//   1. GET view  -> HTML. Older servers inline the config in <textarea id="tsConfigContainer">; this one
//      (2026.2) leaves it empty and PreBootstrap.js gets it from POST .../startSession/viewing (JSON:
//      sessionid, vizql_root, sheetId, stickySessionKey)
//   2. POST bootstrapSession              -> session is live, story point ids (flipboardNav)
//   3. POST tabdoc/set-active-story-point -> full presModel of "Funne reiskap" (table) or
//      "Reiskap i kart" (map: one mark per find, with ID, position and details)
//   4. POST tabdoc/set-parameter-value    -> only when year differs from the default
//   5. Decode presModel (dataDictionary + vizData columns) into rows; pivot Redskap into columns
//      (table) or normalise each mark into a find (map)
// The create-summary-data-table-reader command returns 0 rows on this server
// (summary data download is disabled), so we read the rendered viz data instead.

const HOST = 'https://tableau.fiskeridir.no';
const VIEW = '/t/Internet/views/Funnet_Tapt_Redskap/Funnetredskapkart';
const TABLE = 'Funnet redskap (tabell)';
const MAP = 'Kart Funnet';
const GEAR = ['Liten teine', 'Stor teine', 'Line', 'Garn', 'Ruse', 'Anna'];
// same params the Embedding API v3 uses for the iframe
const QUERY = '?:embed=y&:showVizHome=no&:toolbar=no&:embed_code_version=3&:loadOrderID=0&:display_count=n&:origin=viz_share_link&:language=nb-NO';

// bootstrap responses are "<len>;<json><len>;<json>"
function splitChunks(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const semi = text.indexOf(';', i);
    if (semi < 0) break;
    const len = Number(text.slice(i, semi));
    if (!Number.isFinite(len)) { out.push(JSON.parse(text.slice(i))); break; }
    out.push(JSON.parse(text.slice(semi + 1, semi + 1 + len)));
    i = semi + 1 + len;
  }
  return out.length ? out : [JSON.parse(text)];
}

// recursively collect every object that has `key`
function findAll(obj, key, acc = []) {
  if (obj && typeof obj === 'object') {
    if (key in obj) acc.push(obj);
    for (const v of Object.values(obj)) findAll(v, key, acc);
  }
  return acc;
}

// One Tableau session: cookie jar, data segments, request helpers.
function createSession(log) {
  let cookies = '';
  const keepCookies = (res) => {
    const set = res.headers.getSetCookie?.() ?? [];
    const jar = Object.fromEntries(cookies.split('; ').filter(Boolean).map((c) => c.split(/=(.*)/s)));
    for (const c of set) { const [kv] = c.split(';'); const [k, v] = kv.split(/=(.*)/s); jar[k] = v; }
    cookies = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  };

  async function req(url, form, extraHeaders = {}, hops = 0) {
    const res = await fetch(url, {
      method: form ? 'POST' : 'GET',
      redirect: 'manual', // follow ourselves so cookies set on redirects are kept
      headers: {
        cookie: cookies,
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
        accept: form ? 'text/javascript,*/*' : 'text/html,application/xhtml+xml,*/*',
        'accept-language': 'nb-NO,nb;q=0.9,en;q=0.8',
        referer: 'https://www.fiskeridir.no/',
        ...(form && { 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': 'XMLHttpRequest' }),
        ...extraHeaders,
      },
      body: form ? new URLSearchParams(form) : undefined,
    });
    keepCookies(res);
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      if (hops > 10) throw new Error('too many redirects');
      const next = new URL(res.headers.get('location'), url).href;
      log(`→ ${res.status} ${next}`);
      return req(next, form && res.status === 307 ? form : undefined, extraHeaders, hops + 1);
    }
    if (!res.ok) throw new Error(`${res.status} ${url}\n${(await res.text()).slice(0, 300)}`);
    return res.text();
  }

  // Values live in dataDictionary.dataSegments (one array per dataType, segments numbered and
  // concatenated in order); viz columns hold indices into them. A full layoutStatus (bootstrap,
  // story point switch) restarts at segment 0, so later responses replace segments with the same key.
  const segments = {};
  const addSegments = (response) => {
    for (const h of findAll(response, 'dataSegments')) Object.assign(segments, h.dataSegments);
  };
  const valueStore = () => {
    const store = {};
    for (const key of Object.keys(segments).sort((x, y) => x - y))
      for (const col of segments[key].dataColumns ?? []) (store[col.dataType] ??= []).push(...col.dataValues);
    return store;
  };

  return { req, addSegments, valueStore };
}

// presModel -> { worksheetName: rows[] }
function decode(root, store) {
  const sheets = {};
  // zones: { worksheet: name, presModelHolder: { visual: { vizData: { paneColumnsData } } } }
  for (const zone of findAll(root, 'worksheet')) {
    const pcd = zone.presModelHolder?.visual?.vizData?.paneColumnsData;
    if (typeof zone.worksheet !== 'string' || !pcd) continue;
    const cols = {};
    for (const vc of pcd.vizDataColumns ?? []) {
      if (!vc.fieldCaption) continue; // [system:visual].[tuple_id]
      const vals = [];
      (vc.paneIndices ?? []).forEach((p, k) => {
        const pc = pcd.paneColumnsList[p].vizPaneColumns[vc.columnIndices[k]];
        // strings: alias ('%null%' -> 'Ukjent'); numbers: raw value, the alias is the display text ('58,24')
        const useValue = vc.dataType !== 'cstring' && pc.valueIndices?.length;
        const idx = useValue ? pc.valueIndices : pc.aliasIndices?.length ? pc.aliasIndices : pc.valueIndices;
        for (const ix of idx ?? [])
          vals.push(ix >= 0 ? store[vc.dataType]?.[ix] : store.cstring?.[-ix - 1]);
      });
      cols[vc.fieldCaption] = vals;
    }
    const n = Math.max(0, ...Object.values(cols).map((v) => v.length));
    if (n) sheets[zone.worksheet] = Array.from({ length: n }, (_, i) =>
      Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v[i] ?? null])));
  }
  return sheets;
}

// "Funnet redskap (tabell)" is a crosstab: one tuple per (Redskap, Dykkarklubb) with the count.
// Redskap 'All' is the Totalt column, Dykkarklubb '%all%' the grand total row.
const isTotal = (v) => v === 'All' || v === '%all%';
function pivot(rows) {
  const keys = Object.keys(rows[0]);
  const gearKey = keys.find((k) => /redskap/i.test(k) && typeof rows[0][k] === 'string');
  const clubKey = 'Dykkarklubb';
  const valueKey = keys.find((k) => k !== gearKey && k !== clubKey);
  const gears = [...new Set(rows.map((r) => r[gearKey]))].filter((g) => !isTotal(g));
  // every row gets every gear key (null when empty), even in a year where a gear never occurs
  const cols = [...GEAR, ...gears.filter((g) => !GEAR.includes(g))];
  const byClub = new Map();
  for (const r of rows) {
    const club = isTotal(r[clubKey]) ? 'Totalt' : r[clubKey];
    if (!byClub.has(club)) byClub.set(club, { Dykkarklubb: club, ...Object.fromEntries(cols.map((g) => [g, null])), Totalt: null });
    byClub.get(club)[isTotal(r[gearKey]) ? 'Totalt' : r[gearKey]] = r[valueKey];
  }
  return [...byClub.values()];
}

// Opens one story point (by caption) in a fresh session, optionally sets År, and decodes every
// worksheet on it. years: every År choice the server offers ('Alle', '2026', …).
async function openStoryPoint(storyPoint, { year, log = () => {} } = {}) {
  const { req, addSegments, valueStore } = createSession(log);
  const wantedYear = year == null ? undefined : String(year);

  // 1. session config
  const viewUrl = `${HOST}${VIEW}${QUERY}`;
  const html = await req(viewUrl);
  const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const cfgRaw = html.match(/<textarea[^>]*id=["']tsConfigContainer["'][^>]*>([\s\S]*?)<\/textarea>/i)?.[1]?.trim();
  let cfg;
  if (cfgRaw) {
    cfg = JSON.parse(unescape(cfgRaw)); // older servers inline the config
  } else if (/PreBootstrap/.test(html)) {
    // Tableau 2024.2+: the page ships an empty tsConfigContainer and PreBootstrap.js fetches the
    // config with POST /vizql/t/<site>/w/<workbook>/v/<view>/startSession/viewing
    const [, site, workbook, view] = VIEW.match(/^\/t\/([^/]+)\/views\/([^/]+)\/([^/]+)/);
    cfg = JSON.parse(await req(`${HOST}/vizql/t/${site}/w/${workbook}/v/${view}/startSession/viewing${QUERY}`, {}, {
      accept: 'application/json',
      'tableau-viz-location': viewUrl,
      'tableau-viz-path': `/t/${site}/w/${workbook}#${Math.floor(Math.random() * 8)}`,
    }));
  } else {
    throw new Error(`tsConfigContainer not found (title: ${html.match(/<title>([^<]*)/i)?.[1] ?? '(none)'}). ` +
      `First 400 chars:\n${html.slice(0, 400)}`);
  }
  log(`sessionid ${cfg.sessionid} vizql_root ${cfg.vizql_root} sheetId ${cfg.sheetId}`);
  const base = HOST + cfg.vizql_root;
  const sid = cfg.sessionid;

  // 2. bootstrap
  const boot = splitChunks(await req(`${base}/bootstrapSession/sessions/${sid}`, {
    sheet_id: cfg.sheetId,
    worksheetPortSize: JSON.stringify({ w: 1400, h: 1000 }),
    dashboardPortSize: JSON.stringify({ w: 1400, h: 1000 }),
    clientDimension: JSON.stringify({ w: 1400, h: 1000 }),
    renderMapsClientSide: 'true',
    isBrowserRendering: 'true',
    browserRenderingThreshold: '100000', // keep data client-side (not server-rendered images)
    formatDataValueLocally: 'false',
    navType: 'Reload',
    navSrc: 'Top',
    devicePixelRatio: '1',
    clientRenderPixelLimit: '25000000',
    allowAutogenWorksheetPhoneLayouts: 'false',
    showParams: JSON.stringify({ checkpoint: false, refresh: false, refreshUnmodified: false, unknownParams: ':embed=y' }),
    stickySessionKey: cfg.stickySessionKey ?? '',
    filterTileSize: '200',
    locale: 'nb_NO',
    language: 'nb',
    verboseMode: 'false',
    ':session_feature_flags': '{}',
    keychain_version: '1',
  }));
  boot.forEach(addSegments);

  const cmd = async (name, form) => {
    const text = await req(`${base}/sessions/${sid}/commands/tabdoc/${name}`, form);
    log(`${name}: ${text.length} chars`);
    const json = JSON.parse(text);
    for (const r of json.vqlCmdResponse?.cmdResultList ?? []) {
      const v = r.commandReturn?.commandValidationPresModel;
      if (v && !v.valid) throw new Error(`${r.commandName}: ${v.errorMessage}`);
    }
    addSegments(json);
    return json;
  };

  // 3. story point: flipboardNav lists them, flipboard says which is active
  const nav = findAll(boot, 'flipboardNav')[0]?.flipboardNav;
  const flipboard = findAll(boot, 'flipboard')[0]?.flipboard;
  const sp = nav?.storypointNavItems?.find((p) => (p.storyPointCaption ?? '').includes(storyPoint));
  if (!sp) throw new Error(`story point "${storyPoint}" not found. Have: ${nav?.storypointNavItems?.map((p) => p.storyPointCaption).join(', ')}`);
  const storyboard = findAll(boot, 'sheetPath').find((h) => h.sheetPath.storyboard)?.sheetPath.storyboard ?? 'Funnet redskap (kart)';

  let root = boot;
  if (sp.storyPointId !== flipboard?.activeStoryPointId)
    root = await cmd('set-active-story-point', {
      storyboard,
      storyPointId: String(sp.storyPointId),
      shouldAutoCapture: 'false',
      shouldAutoRevert: 'true',
    });
  const activePage = (r) => {
    const fb = findAll(r, 'flipboard')[0]?.flipboard;
    return fb?.storyPoints?.[fb.activeStoryPointId]?.dashboardPresModel ?? r;
  };

  // 4. År is a parameter, not a filter: [Parameters].[FunnetDato Parameter]
  const yearCtrl = findAll(activePage(root), 'parameterControl').map((h) => h.parameterControl).find((p) => p.fieldCaption === 'År');
  let shownYear = yearCtrl?.formattedValue;
  if (wantedYear && yearCtrl && wantedYear.toLowerCase() !== shownYear?.toLowerCase()) {
    // the command takes the displayed text ('Alle', '2025'), not the raw value (9999 is rejected)
    const value = yearCtrl.formattedValues.find((f) => f.toLowerCase() === wantedYear.toLowerCase());
    if (!value) throw new Error(`År=${wantedYear} not offered. Have: ${yearCtrl.formattedValues.join(', ')}`);
    root = await cmd('set-parameter-value', { globalFieldName: yearCtrl.parameterName, valueString: value, useUsLocale: 'false' });
    shownYear = value;
  }

  // 5. decode
  return { year: shownYear, years: yearCtrl?.formattedValues ?? [], sheets: decode(activePage(root), valueStore()) };
}

/**
 * Rows of "Funnet redskap (tabell)" on story point "Funne reiskap".
 * @param {object} [options]
 * @param {string|number} [options.year]  '2026', 2025, ..., 'Alle'; default: the server's default (current year)
 * @param {string} [options.club]          case-insensitive substring filter on Dykkarklubb
 * @param {(msg: string) => void} [options.log]  debug logger
 * @returns {Promise<{ year: string, years: string[], clubs: object[], total: object }>}
 */
export async function getFunneReiskap({ year, club, log } = {}) {
  const { year: shownYear, years, sheets } = await openStoryPoint('Funne reiskap', { year, log });
  const raw = sheets[TABLE];
  if (!raw) throw new Error(`"${TABLE}" not in the response. Sheets seen: ${Object.keys(sheets).join(', ')}`);
  const rows = pivot(raw);
  const total = rows.find((r) => r.Dykkarklubb === 'Totalt') ?? null;
  let clubs = rows.filter((r) => r !== total);
  if (club) clubs = clubs.filter((r) => r.Dykkarklubb.toLowerCase().includes(club.toLowerCase()));
  return { year: shownYear, years, clubs, total };
}

// Map marks -> finds. Tableau shows a missing value as '%null%' and dates as 'dd.MM.yyyy HH:mm:ss'
// (Norwegian local time).
const nullable = (v) => (v == null || v === '%null%' || v === '' ? null : v);
const integer = (v) => (nullable(v) == null ? null : Math.round(Number(v)));
const localIso = (v) => {
  const m = nullable(v)?.match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}` : null;
};
// Redskap (group) -> the categories of the table: Teine is split by trap size
const CATEGORY = { Line: 'lines', Garn: 'nets', Ruse: 'fyke_nets', Anna: 'other' };
const category = (group, size) =>
  group === 'Teine' ? { Small: 'small_pots', Large: 'large_pots' }[size] ?? null : CATEGORY[group] ?? null;

/**
 * Every find on story point "Reiskap i kart" (one map mark per find) with its position.
 * @param {object} [options]
 * @param {string|number} [options.year]  'Alle' (default: every find), '2026', …
 * @param {(msg: string) => void} [options.log]  debug logger
 * @returns {Promise<{ year: string, finds: object[] }>}
 *   find: { id, found_at ('2026-11-10T11:00:00', Norwegian local time), club_name, gear_group,
 *           category (small_pots … other, null if unknown), tool_type, lobster_trap_type,
 *           lobster_trap_size, growth, seabed_conditions, seabed_landscape, location_name,
 *           depth_m, rope_m, rope_connected_to_buoy, latitude, longitude,
 *           source_created_at, source_updated_at }
 */
export async function getFunneReiskapKart({ year = 'Alle', log } = {}) {
  const { year: shownYear, sheets } = await openStoryPoint('Reiskap i kart', { year, log });
  const marks = sheets[MAP];
  if (!marks) throw new Error(`"${MAP}" not in the response. Sheets seen: ${Object.keys(sheets).join(', ')}`);
  const finds = marks.map((m) => {
    const group = nullable(m['Redskap  (group)'] ?? m['Redskap (group)']);
    const size = nullable(m['ATTR(LobsterTrapSizeType)']);
    const buoy = nullable(m['ATTR(RopeConnectedToBuoy)']);
    return {
      id: m.ID,
      found_at: localIso(m['ATTR(FoundDate)']),
      club_name: nullable(m['ATTR(Dykkarklubb)']),
      gear_group: group,
      category: category(group, size),
      tool_type: nullable(m['ATTR(ToolType)']),
      lobster_trap_type: nullable(m['ATTR(LobsterTrapType)']),
      lobster_trap_size: size,
      growth: nullable(m['ATTR(GrowthType)']),
      seabed_conditions: nullable(m['ATTR(SeaBedConditionsType)']),
      seabed_landscape: nullable(m['ATTR(SeaBedLandscapeType)']),
      location_name: nullable(m['ATTR(LocationName)']),
      depth_m: integer(m['ATTR(Depth)']),
      rope_m: integer(m['ATTR(Rope)']),
      rope_connected_to_buoy: buoy == null ? null : buoy === 'True',
      latitude: m.Latitude,
      longitude: m.Longitude,
      source_created_at: localIso(m['ATTR(Created)']),
      source_updated_at: localIso(m['ATTR(LastUpdated)']),
    };
  });
  return { year: shownYear, finds };
}
