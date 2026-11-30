# Automatisk henting av KSDK-data

Denne oppdateringen erstatter bare dataimporten og arbeidsflyten. Selve appdesignet og kartfiksen endres ikke.

## Hva løsningen gjør

- kjører hver dag med GitHub Actions
- finner Tableau-visningen fra Fiskeridirektoratets offisielle statistikkside
- henter kartdata for Karmøy Sportsdykker klubb
- viser bare funn fra inneværende kalenderår i Norge
- samler gjentatte Tableau-målerader etter unik ID
- skriver verifiserte kartpunkter til `data/gear.geojson`
- oppdaterer `data/status.json`
- beholder eksisterende kartdata hvis kilden feiler eller årets antall faller uventet
- støtter den manuelle UTF-16-crosstabfilen som kontroll og reserve

## Filer som skal erstatte eller legges til

- `.github/workflows/update-data.yml` - endret
- `scripts/update_data.py` - endret
- `requirements-data.txt` - ny
- `tests/test_update_data.py` - endret/ny

Ikke erstatt `app.js`, `index.html`, `styles.css`, `leaflet-fallback.css` eller de nåværende datafilene når du legger inn denne pakken.

## Første kontroll i GitHub

1. Kopier filene til roten av `main`-grenen med samme mappestruktur.
2. Åpne **Actions** og velg **Oppdater Kystblikk-data**.
3. Velg **Run workflow**.
4. Kontroller at trinnet **Hent og kontroller årets KSDK-funn** er grønt.
5. Åpne `data/status.json`. `sources.club_reports.status` skal være `ok`, og `count` skal være minst det allerede publiserte antallet for året.

## Hvis automatisk oppdagelse blir endret av Tableau

Arbeidsflyten støtter to reserver uten kodeendring:

- Repository variable `KYSTBLIKK_TABLEAU_VIEW_URL` med en stabil `/views/...`-adresse.
- Repository secret `KYSTBLIKK_TABLEAU_CSV_URL` med en direkte CSV-adresse.

Eksisterende data blir ikke overskrevet hvis en reserveadresse er feil.

## Lokal kontroll med den nedlastede crosstabfilen

```bash
python -m pip install -r requirements-data.txt
python scripts/update_data.py --input "Kart Funnet.csv" --output /tmp/gear.geojson --status /tmp/status.json --year 2026
python -m pytest -q tests/test_update_data.py
```

Den kontrollerte filen fra 30. november 2026 gir 213 unike funn: 84 store teiner, 73 små teiner, 31 ruser, 22 garn og 3 andre redskap.
