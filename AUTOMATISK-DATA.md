# Automatisk nedlasting av KSDK-data

Denne oppdateringen erstatter bare dataimporten og arbeidsflyten. Selve appdesignet og kartfiksen endres ikke.

## Hva løsningen gjør

- kjører hver dag med GitHub Actions
- bruker den stabile kartvisningen bak Fiskeridirektoratets offisielle statistikkside
- åpner visningen i en kortvarig, skjult Chromium-nettleser
- går fra oversikten til story-punktet **Reiskap i kart** før eksport
- sender bare navn på faktiske regneark til Tableau, aldri navn på story eller
  dashboard
- bruker Tableaus støttede eksportfunksjon for å laste ned kartarkets Crosstab-CSV
- henter kartdata for Karmøy Sportsdykker klubb
- viser bare funn fra inneværende kalenderår i Norge
- samler gjentatte Tableau-målerader etter unik ID
- skriver verifiserte kartpunkter til `data/gear.geojson`
- oppdaterer `data/status.json`
- beholder eksisterende kartdata hvis kilden feiler eller ett av årets allerede
  publiserte funn mangler
- støtter den manuelle UTF-16-crosstabfilen som kontroll og reserve

Den tidligere løsningen brukte `visning.csv`. Den adressen returnerer bare en
sammendragstabell og mangler `ID`, `Dykkarklubb`, `FoundDate` og koordinatene.
Den nye løsningen automatiserer derfor den samme **Download → Crosstab**-eksporten
som allerede er kontrollert manuelt.

## Filer som skal erstatte eller legges til

- `.github/workflows/update-data.yml` - endret
- `scripts/update_data.py` - endret
- `requirements-data.txt` - ny
- `tests/test_update_data.py` - endret/ny
- `tests/test_update.py` - oppdatert test for gjeldende kommandolinje
- `tests/test_browser_download.py` - ekte nettlesernedlasting mot en lokal Tableau-testserver
- `tests/fixtures/kart_funnet.csv` - kontrollfil med 213 unike funn

Ikke erstatt `app.js`, `index.html`, `styles.css`, `leaflet-fallback.css` eller de nåværende datafilene når du legger inn denne pakken.

## Første kontroll i GitHub

1. Kopier filene til roten av `main`-grenen med samme mappestruktur.
2. Åpne **Actions** og velg **Oppdater Kystblikk-data**.
3. Velg **Run workflow**.
4. Første kjøring bruker litt ekstra tid fordi Chromium installeres.
5. Kontroller at både **Hent og kontroller årets KSDK-funn** og
   **Bekreft at live-nedlastingen faktisk lyktes** er grønne.
6. Åpne `data/status.json`. `sources.club_reports.status` skal være `ok`,
   og `method` skal være `tableau_crosstab_browser`.
7. `count` skal være minst det allerede publiserte antallet for året.

## Hvis automatisk oppdagelse blir endret av Tableau

Arbeidsflyten støtter to reserver uten kodeendring:

- Repository variable `KYSTBLIKK_TABLEAU_VIEW_URL` med en stabil `/views/...`-adresse.
- Repository secret `KYSTBLIKK_TABLEAU_CSV_URL` med en direkte CSV-adresse.
- Repository variable `KYSTBLIKK_TABLEAU_SHEET` hvis kartarkets navn endres.

Eksisterende data blir ikke overskrevet hvis en reserveadresse er feil.

## Lokal kontroll med den nedlastede crosstabfilen

```bash
python -m pip install -r requirements-data.txt
python scripts/update_data.py --input "Kart Funnet.csv" --output /tmp/gear.geojson --status /tmp/status.json --year 2026
python -m pytest -q
```

Den kontrollerte filen fra 30. november 2026 gir 213 unike funn: 84 store teiner, 73 små teiner, 31 ruser, 22 garn og 3 andre redskap.
