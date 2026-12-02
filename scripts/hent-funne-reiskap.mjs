// Fetches "Funnet redskap (tabell)" from Fiskeridirektoratet's Tableau for every year the
// År selector offers (2021 … current, plus "Alle") and writes it to Supabase table
// fiskeridir_club_gear_counts (sql/002_fiskeridir_club_gear_counts.sql). Node 18+.
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/hent-funne-reiskap.mjs
//   DRY_RUN=1 node scripts/hent-funne-reiskap.mjs        fetch and check only, print the summary
//
// One row per (year, club): small_pots … other, total. Empty Tableau cells become 0.
// "Alle" is not the sum of the years: it also holds finds outside them (more clubs, higher total).
//
// The job fails, and the table stays as it was, when the data looks broken: År missing, a year
// gone, sums that don't add up, an unknown gear type, KSDK below config/verified_baseline.json,
// or a year total that drops by more than MAX_DROP against the last import.

import { readFile } from 'node:fs/promises';
import { getFunneReiskap } from './fiskeridir-funne-reiskap.mjs';

const SOURCE = 'https://tableau.fiskeridir.no/t/Internet/views/Funnet_Tapt_Redskap/Funnetredskapkart';
const BASELINE = 'config/verified_baseline.json';
const MAX_DROP = 0.1;
// Tableau caption -> column, same categories as fiskeridir_gear_findings.category
const COLUMNS = {
  'Liten teine': 'small_pots',
  'Stor teine': 'large_pots',
  Line: 'lines',
  Garn: 'nets',
  Ruse: 'fyke_nets',
  Anna: 'other',
};
const dryRun = !!process.env.DRY_RUN;
const log = process.env.DEBUG ? (msg) => console.error(msg) : undefined;
const compact = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); // as fiskeridir_import.compact()

// ---- Supabase REST (service role) ----
const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dryRun && (!url || !key)) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (or DRY_RUN=1)');
async function supabase(path, body) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      apikey: key,
      // legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys only in apikey
      ...(key.startsWith('eyJ') && { authorization: `Bearer ${key}` }),
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status} ${path}: ${text.slice(0, 500)}`);
  return JSON.parse(text);
}

// ---- fetch every year ----
// The default call returns the current year and the År choices the server offers.
const first = await getFunneReiskap({ log });
if (!/^\d{4}$/.test(first.year ?? '') || !first.years.includes('Alle'))
  throw new Error(`År selector not found or changed: year=${first.year}, choices=${first.years.join(', ')}`);
const years = { [first.year]: first };
for (const year of first.years.filter((y) => y !== first.year))
  years[year] = await getFunneReiskap({ year, log });

// ---- checks: a broken decode must fail the job, not overwrite good data ----
const rows = [];
for (const [year, data] of Object.entries(years)) {
  if (!data.clubs.length || !data.total) throw new Error(`År ${year}: no clubs or no total row`);
  const sum = data.clubs.reduce((s, c) => s + (c.Totalt ?? 0), 0);
  if (sum !== data.total.Totalt) throw new Error(`År ${year}: clubs sum to ${sum}, Totalt row says ${data.total.Totalt}`);
  for (const { Dykkarklubb, Totalt, ...gear } of data.clubs) {
    const row = { year, club_name: Dykkarklubb, total: Totalt };
    for (const [caption, value] of Object.entries(gear)) {
      if (!COLUMNS[caption]) throw new Error(`År ${year}: unknown gear type "${caption}" — add it to COLUMNS and the table`);
      row[COLUMNS[caption]] = value ?? 0;
    }
    const parts = Object.values(COLUMNS).reduce((s, col) => s + (row[col] ?? 0), 0);
    if (parts !== Totalt) throw new Error(`År ${year}, ${Dykkarklubb}: gear columns sum to ${parts}, Totalt ${Totalt}`);
    rows.push(row);
  }
}
const totals = Object.fromEntries(Object.entries(years).map(([y, d]) => [y, d.total.Totalt]));
const summary = Object.entries(totals).map(([y, t]) => `${y}=${t}`).join(', ');

// KSDK's all-time count must not fall below the verified baseline.
const baseline = await readFile(BASELINE, 'utf8').then(JSON.parse, () => null);
if (baseline) {
  const club = compact(baseline.club_label_in_source);
  const ksdk = rows.find((r) => r.year === 'Alle' && compact(r.club_name) === club);
  if (!ksdk || ksdk.total < baseline.all_history.total)
    throw new Error(`${baseline.club_label_in_source} Alle=${ksdk?.total ?? 'missing'}, below the baseline ${baseline.all_history.total} in ${BASELINE}`);
}

if (dryRun) {
  console.log(`DRY_RUN: ${rows.length} rows, not written (${summary})`);
  process.exit(0);
}

// Compare with the last import: no year may disappear or drop sharply.
const [last] = await supabase('fiskeridir_club_gear_count_imports?select=year_totals,fetched_at&order=fetched_at.desc&limit=1');
for (const [year, before] of Object.entries(last?.year_totals ?? {})) {
  if (totals[year] == null) throw new Error(`År ${year} was in the last import but Tableau no longer offers it`);
  if (totals[year] < before * (1 - MAX_DROP))
    throw new Error(`År ${year}: Totalt fell from ${before} to ${totals[year]}, more than ${MAX_DROP * 100} %`);
}

const result = await supabase('rpc/replace_fiskeridir_club_gear_counts', { p_rows: rows, p_source: SOURCE });
console.log(`fiskeridir_club_gear_counts: ${result.received} rows, ${result.changed} changed, ${result.deleted} deleted (${summary})`);
