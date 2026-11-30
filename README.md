# Kystblikk 0.7

Kjørbar webprototype med daglig, defensiv import av redskapsdata.

## Hva som er implementert

- Responsivt Kystblikk-grensesnitt med kart, filter og siste funn.
- KSDK-telleren summerer bare antall redskaper funnet i inneværende kalenderår. Årstallet beregnes i nettleseren og oppdateres automatisk ved midnatt, også når året skifter.
- Dykketokt er hovedflyten: lagre siste posisjon, se tidligere besøkte områder og sammenligne dem med KSDK-funn i samme kart.
- Besøk lagres lokalt i nettleseren på enheten. De deles ikke automatisk med andre telefoner eller klubbmedlemmer.
- Planlagt plass for algedata fra Mattilsynet er tydelig merket «Ikke aktivert». Appen viser ingen oppdiktede algevurderinger.
- Automatisk henting fra Fiskeridirektoratets ArcGIS-tjeneste for opprenskingstokt.
- Automatisk forsøk på CSV-eksport fra statistikken for tapte og funne fritidsfiskeredskaper.
- Klubbfilter for `Karmøy Sportsdykker Klubb`, også med vanlige navnevarianter.
- Daglig GitHub Actions-jobb kl. 03:17 UTC (04:17 norsk vintertid / 05:17 norsk sommertid).
- Automatisk publisering til GitHub Pages etter hver oppdatering.
- Sikker oppdatering: dersom én kilde feiler, beholdes forrige vellykkede data fra den kilden.
- Statusfil som viser om begge kildene faktisk ble lest.
- Ingen passord eller API-nøkler er nødvendig for Fiskeridirektoratets åpne karttjeneste.

## Viktig skille mellom kildene

Fiskeridirektoratets ArcGIS-tjeneste viser resultater fra direktoratets **opprenskingstokt**. Den er ikke det samme som rapportene i Fritidsfiskeappen.

Klubbdata blir bare merket som Karmøy Sportsdykker Klubb når den publiserte CSV-filen faktisk inneholder et klubbfelt med et matchende navn. Hvis klubbfeltet mangler, stopper akkurat denne importen med en synlig feilmelding. Skriptet gjetter aldri klubbtilhørighet.

## Lokal test

```bash
python -m unittest discover -s tests -v
python scripts/update_data.py --fixture-dir tests/fixtures --output-dir /tmp/kystblikk-data
```

Start appen:

```bash
python -m http.server 8080
```

Åpne `http://localhost:8080`.

## Første ekte synkronisering

```bash
python scripts/update_data.py
```

Dette skriver:

- `data/gear.geojson`
- `data/status.json`

Sett en tydelig kontaktidentifikasjon før produksjon:

```bash
export KYSTBLIKK_USER_AGENT='Kystblikk/0.6 kontakt=din-epost@example.no'
python scripts/update_data.py
```

## Daglig kjøring

Workflowen ligger i `.github/workflows/daily-data.yml` og kan også startes manuelt med **Run workflow**. Den henter data, kjører testene, lagrer endringer og publiserer den oppdaterte appen til GitHub Pages i samme jobb.

Legg den bekreftede direkte CSV-adressen fra statistikksidens Tableau-visning i repository-variabelen `KSDK_CSV_URL`. Skriptet har en offentlig indeksert kandidat som standard, men godtar aldri dataene som klubbdata før CSV-en faktisk inneholder et klubbfelt med riktig klubbnavn.

Hvis klubbkilden mangler eller feiler, fortsetter Fiskeridirektoratets åpne kartdata å bli oppdatert. Tidligere klubbdata beholdes.

## Publisering

Ved første kjøring forsøker workflowen å aktivere GitHub Pages automatisk og publiserer appen. Deretter publiseres siden på nytt etter hver daglige dataoppdatering og ved hver endring på `main`.

Repositoryet må være offentlig, og GitHub Actions må ha tillatelse til å skrive til repositoryet. Hvis en organisasjon har blokkert automatisk Pages-aktivering, velg **Settings → Pages → Source: GitHub Actions** én gang og kjør workflowen manuelt.

## Datakvalitet og sikkerhet

- Appen er et informasjons- og planleggingsverktøy, ikke et godkjent navigasjonskart.
- Posisjoner kan være unøyaktige eller mangle.
- Rader uten koordinater vises i listen, men ikke i kartet.
- Kildestatus vises i appen; gammel data slettes ikke ved kortvarige kildefeil.
- Offentlige data fra Fiskeridirektoratet må brukes i tråd med NLOD og med kildehenvisning.
