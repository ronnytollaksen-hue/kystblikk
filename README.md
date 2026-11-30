# Kystblikk

Kjørbar nettside for Karmøy Sportsdykkerklubbs funn av tapte redskap.

## Denne versjonen

- viser **bare inneværende års antall** på hovedsiden
- viser ett kartpunkt per unik redskaps-ID
- viser funndato, redskapstype, dybde og bunnforhold i kartet
- filtrerer på store teiner, små teiner, garn, ruser og annet
- bygger `data/gear.geojson` og `data/status.json` fra Tableau-krysstabellen
- har en daglig GitHub Actions-jobb med kontrollert reservekilde

Den kontrollerte eksporten i `data/source/Kart Funnet.csv` inneholder 852 rader for Karmøy Sportsdykkerklubb. Fire Tableau-rader hører til samme redskap. Importen grupperer derfor på `ID` og gir 213 unike funn i 2026.

## Lokal kjøring

```bash
python scripts/update_data.py --year 2026
python -m unittest discover -s tests -v
python -m http.server 8000
```

Åpne `http://localhost:8000`.

## Daglig oppdatering fra Tableau

Arbeidsflyten `.github/workflows/update-data.yml` kjører daglig.

1. Legg en stabil, filtrert Tableau CSV-adresse i repository variable `KYSTBLIKK_TABLEAU_CSV_URL`.
2. URL-en må returnere den samme «Kart Funnet»-krysstabellen med feltene `ID`, `Dykkarklubb`, `FoundDate`, `Latitude` og `ToolType`.
3. Når adressen virker, henter jobben fersk CSV, dedupliserer og publiserer bare dersom dataene er endret.
4. Dersom Tableau-adressen midlertidig feiler, brukes siste kontrollerte eksport. Eksisterende kartdata blir ikke erstattet med en tom fil.

Den midlertidige `vizql`-adressen fra Tableau skal ikke brukes som fast kilde; den er sesjonsavhengig. Fram til en stabil eksportadresse er bekreftet, er den vedlagte CSV-en sannhetskilden.

## Filstruktur

- `index.html`, `styles.css`, `app.js` - statisk GitHub Pages-app
- `data/gear.geojson` - normaliserte kartpunkter
- `data/status.json` - årets antall og importstatus
- `data/source/Kart Funnet.csv` - kontrollert reserveeksport
- `scripts/update_data.py` - import og deduplisering
- `tests/test_update_data.py` - kontroll av antall og felter

## Datakilde

Fiskeridirektoratet: <https://www.fiskeridir.no/statistikk-tall-og-analyse/data-og-statistikk-om-turist--og-fritidsfiske/tapte-og-funne-reiskap>
