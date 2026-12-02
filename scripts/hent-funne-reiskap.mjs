// Fetches "Funnet redskap (tabell)" from Fiskeridirektoratet's Tableau for every year the
// År selector offers (2021 … current, plus "Alle") and writes one JSON file. Node 18+.
//   node scripts/hent-funne-reiskap.mjs [output]        default output: data/funne-reiskap.json
//
// Output:
//   {
//     "source": "https://tableau.fiskeridir.no/t/Internet/views/Funnet_Tapt_Redskap/Funnetredskapkart",
//     "updatedAt": "2026-12-02T05:17:00.000Z",   (when the numbers last changed)
//     "years": {
//       "2026": { "clubs": [{ "Dykkarklubb": "...", "Liten teine": 73, ..., "Totalt": 213 }], "total": {...} },
//       ...
//       "Alle": { ... }
//     }
//   }
// Counts are numbers, null where the table shows nothing. Clubs are sorted A–Z (Norwegian).
// "Alle" is not the sum of the years: it also holds finds outside them (more clubs, higher total).
//
// The job fails, and the file stays as it was, when the data looks broken: År missing, a year
// gone, sums that don't add up, KSDK below config/verified_baseline.json, or a total that drops
// by more than MAX_DROP against the previous file.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { getFunneReiskap } from './fiskeridir-funne-reiskap.mjs';

const output = process.argv[2] ?? 'data/funne-reiskap.json';
const log = process.env.DEBUG ? (msg) => console.error(msg) : undefined;
const BASELINE = 'config/verified_baseline.json';
const MAX_DROP = 0.1;
const compact = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); // as fiskeridir_import.compact()

// The default call returns the current year and the År choices the server offers.
const first = await getFunneReiskap({ log });
if (!/^\d{4}$/.test(first.year ?? '') || !first.years.includes('Alle'))
  throw new Error(`År selector not found or changed: year=${first.year}, choices=${first.years.join(', ')}`);
const years = { [first.year]: first };
for (const year of first.years.filter((y) => y !== first.year))
  years[year] = await getFunneReiskap({ year, log });

// Sanity checks: a broken decode must fail the job, not overwrite good data.
for (const [year, data] of Object.entries(years)) {
  if (!data.clubs.length || !data.total) throw new Error(`År ${year}: no clubs or no total row`);
  const sum = data.clubs.reduce((s, c) => s + (c.Totalt ?? 0), 0);
  if (sum !== data.total.Totalt) throw new Error(`År ${year}: clubs sum to ${sum}, Totalt row says ${data.total.Totalt}`);
  for (const c of data.clubs) {
    const parts = Object.entries(c).filter(([k]) => k !== 'Dykkarklubb' && k !== 'Totalt').reduce((s, [, v]) => s + (v ?? 0), 0);
    if (parts !== c.Totalt) throw new Error(`År ${year}, ${c.Dykkarklubb}: gear columns sum to ${parts}, Totalt ${c.Totalt}`);
  }
}

// Year keys keep JS object order: '2021' … '2026' (integer-like keys come first), then 'Alle'.
const sorted = Object.fromEntries(Object.entries(years)
  .map(([year, { clubs, total }]) => [year, {
    clubs: [...clubs].sort((a, b) => a.Dykkarklubb.localeCompare(b.Dykkarklubb, 'nb')),
    total,
  }]));

// KSDK's all-time count must not fall below the verified baseline the Full Data import uses.
const baseline = await readFile(BASELINE, 'utf8').then(JSON.parse, () => null);
if (baseline) {
  const club = compact(baseline.club_label_in_source);
  const ksdk = sorted.Alle.clubs.find((c) => compact(c.Dykkarklubb) === club);
  if (!ksdk || ksdk.Totalt < baseline.all_history.total)
    throw new Error(`${baseline.club_label_in_source} Alle=${ksdk?.Totalt ?? 'missing'}, below the baseline ${baseline.all_history.total} in ${BASELINE}`);
}

const previous = await readFile(output, 'utf8').then(JSON.parse, () => null);
for (const [year, old] of Object.entries(previous?.years ?? {})) {
  const now = sorted[year]?.total.Totalt;
  if (now == null) throw new Error(`År ${year} was in ${output} but Tableau no longer offers it`);
  if (now < old.total.Totalt * (1 - MAX_DROP))
    throw new Error(`År ${year}: Totalt fell from ${old.total.Totalt} to ${now}, more than ${MAX_DROP * 100} %`);
}

const summary = Object.entries(sorted).map(([y, d]) => `${y}=${d.total.Totalt}`).join(', ');
// updatedAt is when the numbers last changed, so an unchanged run leaves the file (and git) alone
if (previous && JSON.stringify(previous.years) === JSON.stringify(sorted)) {
  console.log(`${output}: unchanged (${summary})`);
} else {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({
    source: 'https://tableau.fiskeridir.no/t/Internet/views/Funnet_Tapt_Redskap/Funnetredskapkart',
    updatedAt: new Date().toISOString(),
    years: sorted,
  }, null, 2) + '\n');
  console.log(`${output}: ${summary}`);
}
