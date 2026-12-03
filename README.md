# Kystblikk

Kystblikk er nå organisert som et generelt planleggingsverktøy for fridykking og sportsdykking:

- `index.html` – **Dykk**, startside med validerte vær- og sjøforhold.
- `sjokart.html` – **Sjøkart** med sjømerker, posisjon og lagrede steder.
- `redskapsfunn.html` – **Redskapsfunn** med samme detaljerte dybdekart som Sjøkart og alle eksisterende KSDK-funksjoner og data.
- `ryddeaksjoner.html` – **Ryddeaksjoner** med offentlig tonnstatistikk, kart over aksjonene og PIN-beskyttet skjema for dato, sted, tonn og GPS-punkt.
- `skjellsanking.html` – **Skjellsanking** med Mattilsynets målesteder, tydelig prøvestatus og kontrollert kildeinformasjon.
- `mine-steder.html` – **Mine steder**, lagret lokalt på brukerens enhet.
- `oppdater.html` – semiautomatisk oppdatering av KSDK-data.

Appikonet bruker igjen dykkeren i sideprofil over en turkis bølge. Egne 180-, 192- og 512-pikselbilder med nye filnavn sørger for at iPhone og nettappmanifestet ikke gjenbruker fyrtårnikonet fra mellomlageret.

Dykk-siden bruker kompakte forholdskort. Værkortet viser værsymbol og, ved regn eller yr, forventet nedbør i millimeter for tidsperioden fra værdataene. Bølgekortet viser retningspil, høyde, periode, topp-periode, dønning og vindbølger fra nærmeste sjømodellrute. Tidevann og sjø viser vannstand i centimeter og om sjøen er høyere, lavere eller omtrent som beregnet astronomisk tide. Kortene **Vind**, **Bølger**, **Tidevannsstrøm** og **Tidevann** kan åpnes for å vise grafer for de neste 48 timene eller 7 døgnene. Hvert vindretningskort viser retningspil, himmelretning, middelvind og vindkast. Detaljert tidevann viser målt vannstand, vannstandsvarsel og beregnet tidevann i centimeter, med stedstilpasset valg mellom sjøkartnull og NN2000 når Kartverket leverer begge. Vind og tidevannsstrøm viser retningspiler gjennom perioden, og en diskret informasjonsboks viser tidspunkt, verdi og retning ved peker på PC eller trykk på iPhone. Tidevannsstrøm vises fortsatt i knop. Detaljvinduet bruker samme valgte GPS-posisjon, dato og klokkeslett som hovedoversikten.

Knappen **Velg lokasjon** åpner det samme detaljerte sjøkartet som resten av appen. Et trykk i kartet velger GPS-punktet for det planlagte dykket. Vær, vind, bølger, tidevannsstrøm, sjøtemperatur og tidevann hentes deretter for dette punktet og det valgte prognosetidspunktet. Dykkestedet kan valgfritt lagres direkte i **Mine steder** på enheten. **Bruk min posisjon** er fortsatt tilgjengelig som et raskt alternativ.

Bølgeprognosen bruker MET Norges kystmodell når den har en verdi for valgt punkt og tidspunkt, og viser avstanden mellom dykkestedet og modellpunktet. MET Norge Oceanforecast prioriteres for tidevannsstrøm når modellen har strømdata for valgt punkt og tidspunkt. Open-Meteo Marine brukes som reserve for strøm og leverer dønning, vindbølger og sjøtemperatur. Strømflisen viser valgt kilde og avstand til modellpunktet; Open-Meteos strømdata har omtrent 8 km oppløsning. Ingen av modellene beskriver nødvendigvis bølger inne i en liten, skjermet vik.

For bølgeprognosen må Supabase Edge Function `oceanforecast` være publisert (`supabase functions deploy oceanforecast`). Funksjonen henter MET Norge-varselet med identifiserende User-Agent. Den trenger ingen hemmelige nøkler. BarentsWatch sitt punkt-API er ikke koblet til fordi bruk krever registrert API-klient og hemmelig nøkkel; offentlig kart/WMS er ikke et direkte punktvarsel for valgt dykkested.

Kjørbar nettside for Karmøy Sportsdykkerklubbs funn av tapte redskap.

## Denne versjonen

- viser **bare inneværende års antall** på hovedsiden
- har fjernet den tidligere siktsiden og siktflisen fra dykkeoversikten
- har aktiv Ryddeaksjoner-side med kartvalg, serverkontrollert PIN og sentral lagring i Kystblikk-prosjektet i Supabase
- viser ett kartpunkt per unik redskaps-ID
- viser funndato, redskapstype, dybde og bunnforhold i kartet
- viser kartdata fra alle tilgjengelige år og fargekoder punktene etter funnår
- filtrerer kartet på funnår
- viser **Redskapsfunn** med totalt antall unike redskaper for ett eller flere valgte funnår
- åpner kartet, zoomer til GPS-posisjonen og viser detaljvinduet når et kort under **Siste funn** trykkes
- bygger `data/gear.geojson` og `data/status.json` fra Tableau-krysstabellen
- oppdaterer data semiautomatisk når en kontrollert krysstabell lastes opp

Den kontrollerte eksporten i `data/source/Kart Funnet.csv` inneholder funn fra 2021–2026. Flere Tableau-rader kan høre til samme redskap. Importen grupperer derfor på `ID` og gir 330 unike funn: 10 i 2021, 3 i 2022, 1 i 2023, 2 i 2024, 101 i 2025 og 213 i 2026.

## Lokal kjøring

```bash
python scripts/update_data.py --input "data/source/Kart Funnet.csv" --all-years
python -m pytest -q
python -m http.server 8000
```

Åpne `http://localhost:8000`.

## Semiautomatisk oppdatering

Arbeidsflyten `.github/workflows/update-data.yml` starter når `data/source/Kart Funnet.csv` endres.

1. Last ned «Kart Funnet»-krysstabellen fra Fiskeridirektoratet med alle ønskede år.
2. Erstatt `data/source/Kart Funnet.csv` i GitHub.
3. Arbeidsflyten kontrollerer klubb, ID, dato og koordinater, beholder alle år og bygger kartfilene.
4. Et tidligere publisert år får ikke færre funn uten at `KYSTBLIKK_ALLOW_SHRINK=1` settes uttrykkelig.

## Filstruktur

- `index.html`, `styles.css`, `app.js` - statisk GitHub Pages-app
- `data/gear.geojson` - normaliserte kartpunkter
- `data/status.json` - antall per år, årets antall og importstatus
- `data/source/Kart Funnet.csv` - kontrollert reserveeksport
- `scripts/update_data.py` - import og deduplisering
- `tests/` - kontroll av import, årsfarger og kartnavigasjon

## Datakilde

Fiskeridirektoratet: <https://www.fiskeridir.no/statistikk-tall-og-analyse/data-og-statistikk-om-turist--og-fritidsfiske/tapte-og-funne-reiskap>


## Sjøkart og dybdedata

Sjøkart og Redskapsfunn bruker den samme konfigurasjonen i `map-layers.js`, samme kartstørrelse og synlige lagknapper utenfor kartflaten:

- **OpenStreetMap** som grunnkart.
- **Esri World Imagery** som valgbart høyoppløselig flyfoto.
- **Kartverket Sjøkart – Dybdedata WMS** for `Dybdelag`, `Dybdekontur` og `Dybdepunkt`.
- **OpenSeaMap** for sjømerker.

Kartverkets WMS kalles med WMS 1.1.1 og Web Mercator (`EPSG:3857`), som samsvarer med Leaflets standardprojeksjon. Over flyfoto brukes bare gjennomsiktige dybdekoter og dybdetall, slik at mulige bunnfarger forblir synlige. Kartbildene lastes som vanlige bildeelementer uten tvungen CORS-modus. Dette er et planleggingskart, ikke et navigasjonsprodukt.

Begge kartene har musehjulzoom aktivert. Leaflets standardoppførsel beholder punktet under musepekeren mens det zoomes. Berøringszoom på iPhone er fortsatt aktivert.

Begge kartene starter i Kopervik med samme lokale kartutsnitt. Sjøkartet kan fortsatt åpnes på et lagret sted via URL, bruke GPS-posisjon og navigeres fritt. Redskapsfunn-kartet kan fortsatt tilpasses med årfilter og zoome til et valgt funn fra **Siste funn**.

Se `KARTTJENESTE-OG-BRUKSRETTIGHETER.md` for tilgjengelighet og vilkår for flyfoto, inkludert hvorfor Gule Sider og Norge i bilder ikke er bygget direkte inn.

## Skjellsanking og klorofyll

- `data/shellfish-status.json` oppdateres automatisk fra Mattilsynets blåskjellvarsel hver lørdag etter den ukentlige publiseringen.
- Alle stedene er tydelig merket **Ikke målt** når en gyldig prøve og prøvedato mangler.
- JavaScript-logikken viser **Utløpt** dersom en senere oppdatering inneholder en prøvedato som ikke lenger er gyldig.
- `.github/workflows/update-shellfish-status.yml` henter målesteder og varselstatus fra Mattilsynets nettside, kontrollerer at svaret inneholder en fullstendig liste og publiserer et datert JSON-øyeblikksbilde. Dersom hentingen feiler, beholdes forrige fil, og Skjellsanking-siden merker data eldre enn åtte dager som utdatert.
- Havforskningsinstituttets satellittbaserte klorofyllinformasjon er forklart som en indirekte indikator. Den omregnes ikke til sikt i meter.
- Et automatisk klorofyllkart er ikke aktivert fordi et stabilt, testet kartlag eller API ikke ble bekreftet. Brukeren får i stedet lenke til originalkilden.

## Kompakte vær- og tidevannskort

- Værkortet viser nå en egen tekstlig beskrivelse fra WMO-værkoden, blant annet **Overskyet**, **Regn** og **Kraftig regn**, i tillegg til temperatur, symbol og nedbørsmengde.
- Tidevannskortet beholder vannstand, retning og avvik fra astronomisk tide, og viser i tillegg klokkeslettet for neste høyvann eller lavvann.

## Ryddeaksjoner

- Registreringsskjemaet inneholder klubb-PIN, dato, sted, samlet vekt i tonn og GPS-posisjon valgt direkte i kartet.
- Kartet viser lagrede aksjoner og bruker samme sjøkart, flyfoto, dybdekoter, sjømerker, musezoom og berøringszoom som Redskapsfunn.
- Brukeren kan trykke i kartet, dra markøren eller bruke telefonens/PC-ens posisjon. Breddegrad og lengdegrad lagres sammen med aksjonen.
- Edge Function `registrer-ryddeaksjon` leverer kartpunkter og beregner årets og alle års tonn direkte fra tabellen `ryddeaksjoner`.
- PIN kontrolleres i Supabase Edge Function og finnes ikke i JavaScript, GitHub eller nettleserlagring.
- Fem feil PIN-forsøk gir 15 minutters serverside-sperre. Klientnøkkelen lagres bare som en SHA-256-hash.
- Banneret bruker `kystblikk-hero-ryddeaksjoner.jpg`, med dekkene til høyre og tekstplass til venstre.
- Oppsett og obligatorisk slutt-test er dokumentert i `RYDDEAKSJONER-OPPSETT.md`.
- `cleanup-config.js` peker på det aktive Kystblikk-prosjektet og funksjonen `registrer-ryddeaksjon`. Ingen PIN eller hemmelig database-nøkkel ligger i nettleserkoden.
