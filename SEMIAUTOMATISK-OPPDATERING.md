# Kystblikk – semiautomatisk dataoppdatering

Dette er den stabile løsningen når Fiskeridirektoratets Tableau-visning ikke kan lastes ned pålitelig av GitHub Actions.

## Slik virker løsningen

1. En administrator laster ned **Reiskap i kart → Download → Crosstab → CSV** fra Fiskeridirektoratet.
2. CSV-filen lastes opp til `data/source/Kart Funnet.csv` i GitHub.
3. Opplastingen starter arbeidsflyten **Oppdater Kystblikk-data** automatisk.
4. Arbeidsflyten kontrollerer filen og publiserer nye versjoner av:
   - `data/gear.geojson`
   - `data/status.json`

Appen har en knapp som heter **Oppdater data**. Den åpner en enkel veiledning og gir direkte lenker til kilden, GitHub-opplastingen og oppdateringsstatusen.

## Sikkerhetsregler

- Bare data for Karmøy Sportsdykker klubb publiseres, men alle funnår i filen beholdes.
- Hvert funn telles én gang etter unik ID.
- ID, klubb, dato og koordinater må være gyldige.
- I samme kalenderår avvises en fil dersom den inneholder færre funn enn det som allerede er publisert.
- Ved årsskiftet kan det nye året starte med et lavere antall.
- Dersom kontrollen feiler, blir eksisterende `gear.geojson` og `status.json` ikke endret.

## Installering

Last opp hele pakken til `main` og erstatt eksisterende filer. Viktige nye eller endrede filer:

- `oppdater.html`
- `index.html`
- `styles.css`
- `.github/workflows/update-data.yml`
- `scripts/update_data.py`
- `requirements-data.txt`
- `tests/test_semiautomatic.py`

Den tidligere daglige nettlesernedlastingen er fjernet fra arbeidsflyten. Oppdateringen starter i stedet når den manuelle CSV-filen lastes opp.

Filen må hete nøyaktig `Kart Funnet.csv`. Dersom nettleseren har lagt til for eksempel `(1)` i filnavnet, må dette fjernes før opplasting.
