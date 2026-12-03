import { createClient } from "npm:@supabase/supabase-js@2";

const SITE_ORIGIN = "https://ronnytollaksen-hue.github.io";
const CLUB_MATCH = "karmoy sportsdykker";
const PAGE_SIZE = 1000;
const MAX_ROWS = 50000;

const corsHeaders = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=300, stale-while-revalidate=900",
};

type Row = Record<string, unknown>;

type Feature = {
  type: "Feature";
  id: string;
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: Record<string, unknown>;
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function normalized(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replaceAll("æ", "ae")
    .replaceAll("ø", "o")
    .replaceAll("å", "a")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function compact(value: unknown): string {
  return normalized(value).replaceAll(" ", "");
}

function rowLookup(row: Row): Map<string, unknown> {
  return new Map(Object.entries(row).map(([key, value]) => [compact(key), value]));
}

function first(row: Row, names: string[]): unknown {
  const lookup = rowLookup(row);
  for (const name of names) {
    const value = lookup.get(compact(name));
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  const raw = row.raw_payload;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return first(raw as Row, names);
  return undefined;
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value ?? "").trim().replace(/\s/g, "");
  if (!text) return null;
  const decimal = text.includes(",") && !text.includes(".") ? text.replace(",", ".") : text.replace(/,/g, "");
  const parsed = Number(decimal);
  return Number.isFinite(parsed) ? parsed : null;
}

function dateValue(value: unknown): string {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const norwegian = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (norwegian) return `${norwegian[3]}-${norwegian[2].padStart(2, "0")}-${norwegian[1].padStart(2, "0")}`;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

function clubName(row: Row): string {
  return String(first(row, [
    "club_name", "club", "dykkeklubb", "dykkerklubb", "dykkarklubb", "klubb", "organisasjon"
  ]) ?? "");
}

function isKsdk(row: Row): boolean {
  const club = clubName(row);
  // A table without a club column is accepted as already club-scoped.
  return !club || normalized(club).includes(CLUB_MATCH);
}

function coordinates(row: Row): [number, number] | null {
  const latitude = numberValue(first(row, ["latitude", "lat", "breddegrad"]));
  const longitude = numberValue(first(row, ["longitude", "lon", "lng", "lengdegrad"]));
  if (latitude !== null && longitude !== null && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
    return [longitude, latitude];
  }
  const geometry = first(row, ["geometry", "geom", "location", "position"]);
  let parsed = geometry;
  if (typeof geometry === "string") {
    try { parsed = JSON.parse(geometry); } catch (_) { parsed = null; }
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const values = (parsed as { coordinates?: unknown }).coordinates;
    if (Array.isArray(values) && values.length >= 2) {
      const lon = numberValue(values[0]);
      const lat = numberValue(values[1]);
      if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return [lon, lat];
    }
  }
  return null;
}

function gearLabel(row: Row): string {
  const raw = String(first(row, [
    "gear_type", "gear_detail", "gear_group", "redskapstype", "redskap_type1", "type", "category"
  ]) ?? "Annet").trim();
  const value = normalized(raw);
  if (value.includes("stor") && value.includes("teine")) return "Stor teine";
  if (value.includes("liten") && value.includes("teine")) return "Liten teine";
  if (value.includes("teine") || value.includes("pot")) return "Teine";
  if (value.includes("ruse") || value.includes("fyke")) return "Ruse";
  if (value.includes("garn") || value === "net" || value.includes(" nets")) return "Garn";
  if (value.includes("line")) return "Line";
  return raw || "Annet";
}

function featureFromRow(row: Row): Feature | null {
  if (!isKsdk(row)) return null;
  const id = String(first(row, ["source_id", "id", "finding_id", "objectid", "object_id", "uuid"]) ?? "").trim();
  const foundDate = dateValue(first(row, ["found_at", "found_date", "date_found", "funndato", "date", "dato", "created_at"]));
  const point = coordinates(row);
  if (!id || !foundDate || !point) return null;
  const year = Number(first(row, ["found_year", "year", "aar", "år"]) ?? foundDate.slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  const gear = gearLabel(row);
  const depth = numberValue(first(row, ["depth_m", "depth_meters", "depth", "dybde"]));
  const seabed = String(first(row, ["seabed_condition", "seabed", "bunnforhold", "bunn"] ) ?? "").trim();
  return {
    type: "Feature",
    id,
    geometry: { type: "Point", coordinates: point },
    properties: {
      id,
      club: clubName(row) || "Karmøy Sportsdykker klubb",
      found_date: foundDate,
      foundDate,
      date: foundDate,
      year,
      gear_type: gear,
      type: gear,
      category: gear,
      gearGroup: gear.includes("teine") || gear.includes("Teine") ? "Teine" : gear,
      gearDetail: gear,
      depth_m: depth,
      depth: depth,
      depthMeters: depth,
      seabed_condition: seabed,
      seabed,
      lastUpdated: first(row, ["updated_at", "last_seen_at", "imported_at"]) ?? null,
      source: "Fiskeridirektoratet via Supabase",
    },
  };
}

async function readAll(
  client: ReturnType<typeof createClient>,
  table: string,
  clubFilter?: { column: string; patterns: string[] },
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const rangeEnd = from + PAGE_SIZE - 1;
    const query = client.from(table).select("*");
    const filteredQuery = clubFilter
      ? query.or(clubFilter.patterns.map((pattern) => `${clubFilter.column}.ilike.${pattern}`).join(","))
      : query;
    const { data, error } = await filteredQuery.range(from, rangeEnd);
    if (error) throw new Error(`${table}: ${error.message}`);
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
  throw new Error(`${table}: flere enn ${MAX_ROWS} rader; avbryter for å unngå delvise data`);
}

const TOTAL_FIELDS = ["total", "total_count", "total_gear", "total_items", "antall_totalt", "sum"];
const COUNT_FIELDS = ["count", "quantity", "antall", "gear_count", "item_count"];
const PIVOT_FIELDS = [
  "small_pots", "small_pot", "liten_teine", "liten_teiner",
  "large_pots", "large_pot", "stor_teine", "store_teiner",
  "lines", "line", "liner", "nets", "net", "garn",
  "fyke_nets", "fyke_net", "ruse", "ruser", "other", "anna", "annet"
];

function addCount(target: Map<number, number>, year: number, total: number) {
  if (Number.isInteger(year) && year >= 2000 && year <= 2100 && Number.isFinite(total) && total >= 0) {
    target.set(year, (target.get(year) ?? 0) + total);
  }
}

function yearCounts(rows: Row[]): { year: number; total: number }[] {
  const filtered = rows.filter(isKsdk);
  const numericYearColumns = new Map<number, number>();
  for (const row of filtered) {
    for (const [key, value] of Object.entries(row)) {
      if (/^20\\d{2}$/.test(key)) addCount(numericYearColumns, Number(key), numberValue(value) ?? 0);
    }
  }
  if (numericYearColumns.size) {
    return [...numericYearColumns].map(([year, total]) => ({ year, total })).sort((a, b) => b.year - a.year);
  }

  const groups = new Map<number, { explicit: number[]; pivot: number[]; scalar: number[] }>();
  for (const row of filtered) {
    const date = dateValue(first(row, ["found_at", "found_date", "date_found", "funndato", "date", "dato"]));
    const year = Number(first(row, ["found_year", "year", "aar", "år", "summary_year"]) ?? date.slice(0, 4));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) continue;
    const group = groups.get(year) ?? { explicit: [], pivot: [], scalar: [] };
    const explicit = numberValue(first(row, TOTAL_FIELDS));
    if (explicit !== null) group.explicit.push(explicit);
    const pivotValues = PIVOT_FIELDS.map((name) => numberValue(first(row, [name]))).filter((value): value is number => value !== null);
    if (pivotValues.length) group.pivot.push(pivotValues.reduce((sum, value) => sum + value, 0));
    const scalar = numberValue(first(row, COUNT_FIELDS));
    if (scalar !== null) group.scalar.push(scalar);
    groups.set(year, group);
  }

  return [...groups].map(([year, values]) => {
    const total = values.explicit.length
      ? Math.max(...values.explicit)
      : values.pivot.length
        ? Math.max(...values.pivot)
        : values.scalar.reduce((sum, value) => sum + value, 0);
    return { year, total };
  }).filter((row) => row.total >= 0).sort((a, b) => b.year - a.year);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "GET") return reply({ message: "Metoden er ikke tillatt" }, 405);

  const view = new URL(req.url).searchParams.get("view");
  if (view !== "counts" && view !== "map") {
    return reply({ message: "Bruk view=counts eller view=map" }, 400);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) throw new Error("Supabase-miljøvariabler mangler");
    const client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const generatedAt = new Date().toISOString();
    const currentYear = new Date().getUTCFullYear();

    if (view === "counts") {
      const countRows = await readAll(client, "fiskeridir_club_gear_counts");
      const counts = yearCounts(countRows);
      if (!counts.length) throw new Error("Ingen årstellinger i fiskeridir_club_gear_counts");
      return reply({
        generated_at: generatedAt,
        current_year: currentYear,
        year_counts: counts,
        source_table: "fiskeridir_club_gear_counts",
      });
    }

    const findRows = await readAll(client, "fiskeridir_gear_finds", {
      column: "club_name",
      patterns: ["%Karmøy Sportsdykker%", "%Karmoy Sportsdykker%"],
    });
    const unique = new Map<string, Feature>();
    for (const row of findRows) {
      const feature = featureFromRow(row);
      if (feature && !unique.has(feature.id)) unique.set(feature.id, feature);
    }
    const features = [...unique.values()];
    if (!features.length) throw new Error("Ingen gyldige KSDK-funn i fiskeridir_gear_finds");
    return reply({
      generated_at: generatedAt,
      current_year: currentYear,
      features,
      source_table: "fiskeridir_gear_finds",
    });
  } catch (error) {
    console.error(error);
    return reply({ message: `Redskapsfunn (${view}) kunne ikke lastes fra Supabase` }, 500);
  }
});
