# Kystblikk – sikker import av «Funne reiskap»

> **Merk:** GitHub Actions-jobben for denne importen (`fiskeridir-full-data-dry-run.yml`) er fjernet fordi den aldri fikk lastet ned Full Data. Antall funne reiskap per klubb hentes nå automatisk til Supabase av `hent-funne-reiskap.yml`; se `AUTOMATISK-DATA.md`. Skriptet under kan fortsatt kjøres lokalt.

Denne pakken henter **komplett Full Data-fil** fra Fiskeridirektoratets Tableau-visning. Den filtrerer først lokalt etter Karmøy Sportsdykkerklubb og inneværende kalenderår. Tableau filtreres ikke på forhånd.

## Viktige sikkerhetsregler

- Nedlastingen må ha `År=Alle` og `Månad=Alle`.
- Fullfilen avvises hvis den mangler unik ID, dato, klubb, redskapstype, breddegrad eller lengdegrad.
- Hvis fullfilen har et `Antall`-felt, summeres dette. Uten feltet behandles hver unik ID som ett funn.
- KSDK-rader dedupliseres med unik kilde-ID. Samme ID med ulike data stopper importen.
- Kontrollgrunnlaget fra 01.12.2026 er 330 historiske funn:
  - 110 liten teine
  - 153 stor teine
  - 0 line
  - 26 garn
  - 38 ruse
  - 3 anna
- Historiske ID-er i databasen må også finnes i neste komplette nedlasting. Hvis de mangler, stoppes importen.
- Ingen historiske funn slettes. Kartvisningen bruker alle historiske funn.
- Hovedsiden bruker bare tellingen for inneværende kalenderår.
- Databaseendringen skjer i én transaksjon. Feil gir full tilbakerulling.
- Standardkjøring er tørrtest. Skriving krever uttrykkelig `--commit` og service-nøkkel.

## Første test

```bash
python -m pip install -r requirements.txt
playwright install chromium
pytest -q
python scripts/fiskeridir_import.py --fixture-full fixtures/funne_reiskap_full.csv \
  --source-date 2026-12-01 --year 2026 --strict-baseline
```

Denne fixturetesten bekrefter parser, feltkontroll, 330-kontroll, deduplisering og separat årstelling. Den er **ikke** bevis på at Tableau fortsatt tillater en ekte nedlasting.

## Ekte nedlasting – må bestås før aktivering

Kjør den manuelle GitHub Actions-jobben med `commit=false`. Den skal:

1. Åpne Fiskeridirektoratets side.
2. Kontrollere `År=Alle` og `Månad=Alle`.
3. Velge Download → Data → Full Data → alle rader.
4. Kontrollere nødvendige felt.
5. Finne 330 unike historiske KSDK-ID-er og kjent kategorifordeling.
6. Lage `validated_ksdk_full_snapshot.json` uten å skrive til databasen.

Først etter vellykket tørrtest kan SQL-migreringen installeres og jobben prøves manuelt med `commit=true`.

## Database

Kjør `sql/001_fiskeridir_full_data.sql` i Supabase SQL Editor. Migreringen er additiv og endrer ikke eksisterende Kystblikk-tabeller.

- `ksdk_gear_map`: alle historiske funn til kartet.
- `ksdk_gear_current_year`: bare inneværende års antall til hovedsiden.
- `promote_fiskeridir_gear_import`: atomisk import uten sletting.

GitHub Secrets:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Service-nøkkelen skal aldri ligge i nettleserkode eller i repository.

## Daglig kjøring

Tidsplanen er bevisst kommentert ut i arbeidsflyten. Etter at ekte nedlasting, feltkontroll, tørrtest og én manuell import er kontrollert, kan følgende aktiveres:

```yaml
schedule:
  - cron: "17 4 * * *"
```

Ikke aktiver tidsplanen før den manuelle Full Data-testen faktisk er bestått.
