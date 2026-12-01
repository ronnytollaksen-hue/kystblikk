# Kystblikk

Kystblikk er nå organisert som et generelt planleggingsverktøy for fridykking og sportsdykking:

- `index.html` – **Dykk**, startside med validerte vær- og sjøforhold.
- `sjokart.html` – **Sjøkart** med sjømerker, posisjon og lagrede steder.
- `skjellsanking.html` – **Skjellsanking** med Mattilsynets målesteder, tydelig prøvestatus og kontrollert kildeinformasjon.
- `redskapsfunn.html` – **Redskapsfunn** med samme detaljerte dybdekart som Sjøkart og alle eksisterende KSDK-funksjoner og data.
- `mine-steder.html` – **Mine steder**, lagret lokalt på brukerens enhet.
- `oppdater.html` – semiautomatisk oppdatering av KSDK-data.

Appikonet bruker igjen dykkeren i sideprofil over en turkis bølge. Egne 180-, 192- og 512-pikselbilder med nye filnavn sørger for at iPhone og nettappmanifestet ikke gjenbruker fyrtårnikonet fra mellomlageret.

Dykk-siden bruker kompakte forholdskort. Værkortet viser værsymbol og, ved regn eller yr, forventet nedbør i millimeter for tidsperioden fra værdataene. Bølgekortet viser retningspil, høyde, periode, topp-periode, dønning og vindbølger fra nærmeste sjømodellrute. Tidevann og sjø viser kort om vannstanden er høyere, lavere eller omtrent som beregnet astronomisk tide.

Knappen **Velg lokasjon** åpner det samme detaljerte sjøkartet som resten av appen. Et trykk i kartet velger GPS-punktet for det planlagte dykket. Vær, vind, bølger, havstrøm, sjøtemperatur og tidevann hentes deretter for dette punktet og det valgte prognosetidspunktet. Dykkestedet kan valgfritt lagres direkte i **Mine steder** på enheten. **Bruk min posisjon** er fortsatt tilgjengelig som et raskt alternativ.

Bølgeprognosen kommer fra Open-Meteo Marine, som leverer timeverdier for høyde, retning og periode samt separate felt for dønning og vindbølger. Forespørselen bruker valgt GPS-posisjon, valgt dato og klokkeslett og ber uttrykkelig om nærmeste havrute. Bølgemodellen har om lag 5 km oppløsning og må ikke brukes som eneste grunnlag for kystnær navigasjon eller dykkeledelse.

Kjørbar nettside for Karmøy Sportsdykkerklubbs funn av tapte redskap.

## Denne versjonen

- viser **bare inneværende års antall** på hovedsiden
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

- `data/shellfish-status.json` inneholder en datert reserveoversikt over Mattilsynets 27 målesteder slik de ble kontrollert 1. desember 2026.
- Alle stedene er tydelig merket **Ikke målt** når en gyldig prøve og prøvedato mangler.
- JavaScript-logikken viser **Utløpt** dersom en senere oppdatering inneholder en prøvedato som ikke lenger er gyldig.
- Test fra byggemiljøet fikk HTTP 403 ved direkte maskinell henting. Automatisk oppdatering er derfor ikke aktivert før en stabil, dokumentert datatilgang er verifisert.
- Havforskningsinstituttets satellittbaserte klorofyllinformasjon er forklart som en indirekte indikator. Den omregnes ikke til sikt i meter og blandes ikke med lokal dykkerrapportert sikt.
- Et automatisk klorofyllkart er ikke aktivert fordi et stabilt, testet kartlag eller API ikke ble bekreftet. Brukeren får i stedet lenke til originalkilden.


## Sikt i sjøen

- `sikt.html` holder satellittbaserte indikatorer og lokale dykkerrapporter tydelig adskilt.
- Copernicus Marine-produktet `OCEANCOLOUR_ATL_BGC_L3_NRT_009_111` brukes for Secchi-dybde (`ZSD`), klorofyll-a (`CHL`) og suspendert materiale (`SPM`) der variabelen og en lesbar piksel finnes.
- Kystblikk bruker den offentlige WMTS-tjenesten. For hvert valgt punkt hentes og dekodes en kartflis, og et lag aktiveres først når det finnes ikke-transparente datapiksler i nærheten.
- Produktets katalogdekning er 20–66°N og 46°V–13°Ø, så Karmøy ligger innenfor. Daglige 1 km-lag prøves først; et globalt 4 km gap-fylt produkt er reserve.
- Secchi-dybde vises bare som beregnet vertikal gjennomsiktighet. Den presenteres aldri som nøyaktig horisontal dykkersikt.
- Lokale dykkerrapporter lagres på enheten med posisjon og tidspunkt. Den tidligere lagringsnøkkelen beholdes for bakoverkompatibilitet.
- Havforskningsinstituttets Algestatus er integrert som en separat originalkilde. Ingen automatisk lokal algekonklusjon vises fordi en stabil maskinlesbar Karmøy-strøm ikke ble bekreftet.
- Teknisk kontroll og aktiveringsregel er dokumentert i `data/sikt-sources.json`.

Kildekreditering: E.U. Copernicus Marine Service Information; DOI 10.48670/moi-00284 og, ved bruk av global reserve, DOI 10.48670/moi-00279.

## Kompakte vær- og tidevannskort

- Værkortet viser nå en egen tekstlig beskrivelse fra WMO-værkoden, blant annet **Overskyet**, **Regn** og **Kraftig regn**, i tillegg til temperatur, symbol og nedbørsmengde.
- Tidevannskortet beholder vannstand, retning og avvik fra astronomisk tide, og viser i tillegg klokkeslettet for neste høyvann eller lavvann.
