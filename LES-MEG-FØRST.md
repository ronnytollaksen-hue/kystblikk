# Kystblikk – ferdig fiks for automatisk nedlasting

Denne pakken endrer bare dataimporten, testene og GitHub-arbeidsflyten. Kartet,
designet og de publiserte datafilene skal ikke erstattes.

## Last opp disse filene med samme mappestruktur

- `.github/workflows/update-data.yml`
- `scripts/update_data.py`
- `requirements-data.txt`
- `tests/test_update_data.py`
- `tests/test_update.py`
- `tests/fixtures/kart_funnet.csv`

Du kan også laste opp `AUTOMATISK-DATA.md`, men den er bare dokumentasjon.

## Deretter

1. Lagre endringene i `main`.
2. Åpne **Actions → Oppdater Kystblikk-data**.
3. Velg **Run workflow**.
4. Vent på grønn hake. Første kjøring kan ta noen minutter fordi Chromium
   installeres.
5. Åpne `data/status.json` og kontroller:
   - `sources.club_reports.status` er `ok`
   - `sources.club_reports.method` er `tableau_crosstab_browser`
   - `sources.club_reports.count` er minst det allerede publiserte antallet

## Sikkerhet

- Nye data skrives først etter full validering.
- Et uventet fall på mer enn 40 prosent blir avvist.
- Ved nettverks-, Tableau- eller formatfeil beholdes eksisterende kartdata.
- Adresser med filtre eller hemmelige parametere publiseres ikke i statusfilen.