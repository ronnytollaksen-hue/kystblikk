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
