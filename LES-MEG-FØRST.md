# Kystblikk – ferdig fiks for automatisk nedlasting

Denne pakken endrer bare dataimporten, testene og GitHub-arbeidsflyten. Kartet,
designet og de publiserte datafilene skal ikke erstattes.

## Last opp disse filene med samme mappestruktur

- `.github/workflows/update-data.yml`
- `scripts/update_data.py`
- `requirements-data.txt`
- `tests/test_update_data.py`
- `tests/test_update.py`
- `tests/test_browser_download.py`
- `tests/fixtures/kart_funnet.csv`

Du kan også laste opp `AUTOMATISK-DATA.md`, men den er bare dokumentasjon.

## Deretter

1. Lagre endringene i `main`.
2. Åpne **Actions → Oppdater Kystblikk-data**.
3. Velg **Run workflow**.
4. Vent på grønn hake. Arbeidsflyten har nå et eget trinn som avviser kjøringen
   hvis live-nedlastingen ikke faktisk ble utført og kontrollert.
5. Åpne `data/status.json` og kontroller:
   - `sources.club_reports.status` er `ok`
   - `sources.club_reports.method` er `tableau_crosstab_browser`
   - `sources.club_reports.count` er minst det allerede publiserte antallet

## Sikkerhet

- Nye data skrives først etter full validering.
- Ett eneste manglende funn i samme kalenderår blir avvist. En kontrollert
  retting kan bare godtas med den uttrykkelige variabelen
  `KYSTBLIKK_ALLOW_SHRINK=1`.
- Ved nettverks-, Tableau- eller formatfeil beholdes eksisterende kartdata.
- Adresser med filtre eller hemmelige parametere publiseres ikke i statusfilen.