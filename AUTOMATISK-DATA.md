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

## Funne reiskap per klubb (automatisk)

Arbeidsflyten `.github/workflows/hent-funne-reiskap.yml` kjører hver natt (05:23 UTC) og kan også startes for hånd under **Actions → Hent funne reiskap (Tableau) → Run workflow**. Den henter tabellen **Funnet redskap (tabell)** fra *Tapte og funne reiskap → Funne reiskap* med vanlige HTTP-kall (ingen nettleser, ingen hemmeligheter) og skriver `data/funne-reiskap.json`:

```json
{
  "source": "https://tableau.fiskeridir.no/t/Internet/views/Funnet_Tapt_Redskap/Funnetredskapkart",
  "updatedAt": "2026-12-02T19:43:03.695Z",
  "years": {
    "2026": {
      "clubs": [{ "Dykkarklubb": "Karmøy Sportsdykker klubb", "Liten teine": 73, "Stor teine": 84, "Line": null, "Garn": 22, "Ruse": 31, "Anna": 3, "Totalt": 213 }],
      "total": { "Dykkarklubb": "Totalt", "Liten teine": 2257, "Totalt": 7359 }
    },
    "Alle": { "clubs": [], "total": {} }
  }
}
```

- Ett objekt per år (2021 og utover) pluss `Alle`. `Alle` er ikke summen av årene; bruk den direkte.
- `null` betyr tom celle i tabellen. `updatedAt` endres bare når tallene endres, og filen committes bare da.
- Tallene er summer per klubb, ikke enkeltfunn med posisjon. Kartet (`gear.geojson`) kommer fortsatt fra CSV-opplastingen over.
- Jobben stopper og beholder den gamle filen hvis noe ser feil ut: år mangler, summene stemmer ikke, Karmøy Sportsdykker klubb er under `total` i `config/verified_baseline.json`, eller et år faller mer enn 10 %.
- Ikke ta med `data/funne-reiskap.json` når du laster opp en ny pakke via nettleseren, ellers overskrives den nyeste filen.
- GitHub slår av planlagte kjøringer i offentlige repoer etter 60 dager uten aktivitet. Start den da for hånd én gang.

Lokalt (Node 18+): `node scripts/hent-funne-reiskap.mjs`
