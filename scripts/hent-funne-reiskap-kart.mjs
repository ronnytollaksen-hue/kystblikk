// Fetches every find with its position from Fiskeridirektoratet's Tableau ("Reiskap i kart",
// År = Alle) and writes them to Supabase table fiskeridir_gear_finds
// (sql/003_fiskeridir_gear_finds.sql). Node 18+.
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/hent-funne-reiskap-kart.mjs
//   DRY_RUN=1 node scripts/hent-funne-reiskap-kart.mjs        fetch and check only, print the summary
//
// Rows go up in chunks of CHUNK to fiskeridir_gear_finds_staging, then one call swaps them in.
// Finds that are no longer in Tableau are deleted.
//
// The job fails, and the table stays as it was, when the data looks broken: no finds, a duplicate
// ID, a find without date or category, KSDK below config/verified_baseline.json, or fewer finds
// than MAX_DROP below the last import.

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { getFunneReiskapKart } from './fiskeridir-funne-reiskap.mjs';
import { supabaseFromEnv } from './supabase-rest.mjs';

const SOURCE = 'https://tableau.fiskeridir.no/t/Internet/views/Funnet_Tapt_Redskap/Funnetredskapkart (Reiskap i kart)';
const BASELINE = 'config/verified_baseline.json';
const MAX_DROP = 0.1;
const CHUNK = 5000;
const dryRun = !!process.env.DRY_RUN;
const log = process.env.DEBUG ? (msg) => console.error(msg) : undefined;
const compact = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); // as fiskeridir_import.compact()

const supabase = dryRun ? null : supabaseFromEnv();

const { year, finds } = await getFunneReiskapKart({ year: 'Alle', log });
if (year !== 'Alle') throw new Error(`År is "${year}", expected Alle`);

// ---- checks: a broken decode must fail the job, not overwrite good data ----
if (!finds.length) throw new Error('no finds on the map');
const ids = new Set();
for (const f of finds) {
  if (!/^[0-9a-f-]{36}$/i.test(f.id ?? '')) throw new Error(`find without a valid ID: ${JSON.stringify(f)}`);
  if (ids.has(f.id)) throw new Error(`duplicate ID ${f.id}`);
  ids.add(f.id);
  if (!f.found_at) throw new Error(`find ${f.id} has no date`);
  if (!f.category) throw new Error(`find ${f.id}: unknown gear "${f.gear_group}" / "${f.lobster_trap_size}" — map it in CATEGORY`);
  if (!Number.isFinite(f.latitude) || !Number.isFinite(f.longitude)) throw new Error(`find ${f.id} has no position`);
  for (const k of ['depth_m', 'rope_m'])
    if (f[k] != null && !Number.isInteger(f[k])) throw new Error(`find ${f.id}: ${k} is ${JSON.stringify(f[k])}, not a number`);
}

// KSDK's all-time count must not fall below the verified baseline.
const baseline = await readFile(BASELINE, 'utf8').then(JSON.parse, () => null);
if (baseline) {
  const club = compact(baseline.club_label_in_source);
  const ksdk = finds.filter((f) => f.club_name && compact(f.club_name) === club).length;
  if (ksdk < baseline.all_history.total)
    throw new Error(`${baseline.club_label_in_source}: ${ksdk} finds, below the baseline ${baseline.all_history.total} in ${BASELINE}`);
}

const perYear = {};
for (const f of finds) perYear[f.found_at.slice(0, 4)] = (perYear[f.found_at.slice(0, 4)] ?? 0) + 1;
const years = Object.entries(perYear).map(([y, n]) => `${y}=${n}`).join(', ');
if (dryRun) {
  console.log(`DRY_RUN: ${finds.length} finds, not written (${years})`);
  process.exit(0);
}

const [last] = await supabase('fiskeridir_gear_finds_imports?select=rows_received,fetched_at&order=fetched_at.desc&limit=1');
if (last && finds.length < last.rows_received * (1 - MAX_DROP))
  throw new Error(`${finds.length} finds, down from ${last.rows_received} in the last import — more than ${MAX_DROP * 100} %`);

const importId = randomUUID();
for (let i = 0; i < finds.length; i += CHUNK)
  await supabase('rpc/stage_fiskeridir_gear_finds', { p_import_id: importId, p_rows: finds.slice(i, i + CHUNK) });
const result = await supabase('rpc/promote_fiskeridir_gear_finds', { p_import_id: importId, p_source: SOURCE, p_expected: finds.length });
console.log(`fiskeridir_gear_finds: ${result.received} finds, ${result.changed} changed, ${result.deleted} deleted (${years})`);
