# Dataoppdatering i Kystblikk

Den tidligere daglige nettlesernedlastingen fra Tableau er deaktivert fordi den ikke var stabil i GitHub Actions.

Kystblikk bruker nå en **semiautomatisk** løsning:

1. Last ned `Kart Funnet.csv` manuelt fra **Reiskap i kart → Download → Crosstab → CSV**.
2. Last opp filen til `data/source/Kart Funnet.csv`.
3. GitHub Actions starter automatisk, kontrollerer filen og publiserer kartdataene.

Se `SEMIAUTOMATISK-OPPDATERING.md` for full veiledning.

## Lokal kontroll

```bash
python -m pip install -r requirements-data.txt
python scripts/update_data.py \
  --input "data/source/Kart Funnet.csv" \
  --output "data/gear.geojson" \
  --status "data/status.json"
python -m pytest -q tests/test_update.py tests/test_update_data.py tests/test_semiautomatic.py
```

Den kontrollerte filen gir 330 unike funn fra 2021–2026. Av disse er 213 fra 2026: 84 store teiner, 73 små teiner, 31 ruser, 22 garn og 3 andre redskap.

## Funne reiskap per klubb (automatisk, Supabase)

Arbeidsflyten `.github/workflows/hent-funne-reiskap.yml` kjører hver natt (05:23 UTC) og kan også startes for hånd under **Actions → Hent funne reiskap (Tableau) → Run workflow**. Den henter tabellen **Funnet redskap (tabell)** fra *Tapte og funne reiskap → Funne reiskap* med vanlige HTTP-kall (ingen nettleser) for hvert år og `Alle`, og skriver til Supabase.

### Oppsett (én gang)

1. Kjør `sql/002_fiskeridir_club_gear_counts.sql` i Supabase SQL Editor. Filen er additiv og kan kjøres på nytt.
2. Legg inn under **Settings → Secrets and variables → Actions**:
   - `SUPABASE_URL` = `https://bbpogcxacxchpxeqywga.supabase.co` (variabel eller secret; adressen er ikke hemmelig)
   - `SUPABASE_SERVICE_ROLE_KEY` (secret) = service role-nøkkelen (eller en `sb_secret_…`-nøkkel) fra **Project Settings → API Keys**. Den skal aldri ligge i nettleserkode eller i repository.
3. Start arbeidsflyten for hånd én gang og sjekk at den blir grønn.

### Tabeller

`fiskeridir_club_gear_counts`: én rad per år og klubb.

| Kolonne | Innhold |
|---|---|
| `year` | `'2021'` … `'2026'` eller `'Alle'` |
| `club_name` | Dykkarklubb slik Tableau skriver den |
| `small_pots`, `large_pots`, `lines`, `nets`, `fyke_nets`, `other` | Liten teine, Stor teine, Line, Garn, Ruse, Anna (tom celle = 0) |
| `total` | Totalt (= summen av kolonnene over) |
| `first_seen_at`, `updated_at` | Første gang raden kom, sist tallene endret seg |

`fiskeridir_club_gear_count_imports`: én rad per kjøring (`fetched_at`, `year_totals`, `rows_changed`, `rows_deleted`), også når ingenting endret seg.

- Alle kan lese begge tabellene med anon-nøkkelen, for eksempel `GET /rest/v1/fiskeridir_club_gear_counts?year=eq.2026&order=total.desc`.
- Bare `service_role` kan skrive, gjennom funksjonen `replace_fiskeridir_club_gear_counts`. Den bytter ut tallene for årene den får, i én transaksjon, og sletter klubber som ikke lenger er med for et år.
- `Alle` er ikke summen av årene; bruk den direkte.
- Tallene er summer per klubb, ikke enkeltfunn med posisjon. Kartet (`gear.geojson`) kommer fortsatt fra CSV-opplastingen over.
- Jobben stopper uten å skrive noe hvis dataene ser feil ut: år mangler, summene stemmer ikke, ukjent reiskapstype, Karmøy Sportsdykker klubb er under `total` i `config/verified_baseline.json`, eller et år faller mer enn 10 % mot forrige henting.
- GitHub slår av planlagte kjøringer i offentlige repoer etter 60 dager uten aktivitet. Start den da for hånd én gang.

Lokalt (Node 18+): `DRY_RUN=1 node scripts/hent-funne-reiskap.mjs` henter og kontrollerer uten å skrive.
