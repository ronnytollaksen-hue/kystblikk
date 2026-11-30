# Kystblikk – testfiks for automatisk dataoppdatering

Denne pakken retter GitHub Actions-feilen der `tests/test_update.py` brukte de gamle argumentene `--fixture-dir` og `--output-dir`.

## Filer som skal lastes opp

Kopier disse filene til samme plassering i `main`-grenen:

- `tests/test_update.py` – erstatter den gamle testfilen.
- `tests/fixtures/kart_funnet.csv` – kontrollert testgrunnlag med 213 unike KSDK-funn fra 2026.

Du trenger ikke endre `scripts/update_data.py` eller `.github/workflows/update-data.yml` for denne rettelsen.

## Hva testene kontrollerer

- Den nye kommandolinjen bruker `--input`, `--output` og `--status`.
- En full kommandolinjekjøring lykkes.
- Testgrunnlaget gir nøyaktig 213 unike funn.
- Fordelingen er 84 store teiner, 73 små teiner, 31 ruser, 22 garn og 3 andre.
- Alle funn er gyldige GeoJSON-punkter som kartet kan bruke.
- Andre datakilder i `status.json` blir beholdt.
- En uventet stor nedgang avvises uten å overskrive publiserte kart- eller statusfiler.
- Alle testutdata skrives til midlertidige mapper; `data/gear.geojson` og `data/status.json` blir ikke endret av testene.

## Lokal kontroll

Kjør fra roten av repositoriet:

```bash
python -m pytest -q
```

Forventet resultat:

```text
......  [100%]
6 passed
```
