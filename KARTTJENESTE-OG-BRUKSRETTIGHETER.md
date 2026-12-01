# Flyfoto i Kystblikk – tilgjengelighet og bruksrettigheter

Kontrollert 1. desember 2026. Dette er en praktisk vurdering, ikke juridisk rådgivning.

## Valgt tjeneste: Esri World Imagery

Kystblikk bruker Esri World Imagery som valgbart **Flyfoto HD** i begge kartene.

- Tjenesten kombinerer høyoppløselige satellitt- og flybilder og er vanligvis oppdatert innen tre til fem år i store deler av verden.
- Kystblikk bruker den offentlige flistjenesten direkte i Leaflet og lagrer eller kopierer ikke bildene.
- Kartet tillater zoom til nivå 22. Den faktiske detaljgraden varierer med bildekilden i området.
- Esri krever kildehenvisning på eller ved kartet. Kystblikk beholder derfor Leaflet-teksten med Esri og dataleverandørene nederst i kartet.
- Tilgjengelighet, innhold og vilkår kan endres. Ved større eller kommersiell bruk bør eier opprette ArcGIS-utviklerkonto og avklare abonnement eller API-nøkkel med Esri.

Kilder:

- World Imagery: https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9
- Krav om kildehenvisning: https://doc.esri.com/en/arcgis-online/latest/reference/display-copyrights.html
- Riktig henvisning: https://support.esri.com/en-us/knowledge-base/what-is-the-correct-way-to-cite-an-arcgis-online-basema-000012040

## Hvorfor ikke Gule Sider

Gule Sider viser skarpt flyfoto, oppgitt som tatt våren 2023. Det ble ikke funnet en offentlig kart-API eller flistjeneste med tillatelse til innbygging i en annen nettside.

De publiserte bruksvilkårene sier at kopiering og offentlig tilgjengeliggjøring av hele eller deler av innholdet krever skriftlig samtykke. Kystblikk bruker derfor ikke bilder eller fliser fra Gule Sider.

Kilder:

- Karttyper og fotoår: https://www.gulesider.no/hjelp/kart/ruteplan-og-karttyper
- Bruksvilkår, særlig del E: https://www.gulesider.no/hjelp/vilkar/vilkar-og-betingelser

## Hvorfor ikke Norge i bilder som direkte kartlag

Norge i bilder har svært gode norske ortofoto. Den åpne innsynsløsningen kan brukes gratis til visning, men den nye WMS- og WMTS-tilgangen krever et tidsbegrenset token knyttet til GeoID. Tilgang gis til parter i Norge digitalt og andre som inngår avtale.

Det passer dårlig i en offentlig, statisk GitHub Pages-app: en hemmelig nøkkel kan ikke lagres trygt i JavaScript, og et token utløper etter maksimalt én uke. Kystblikk kan bytte til Norge i bilder senere hvis eier får avtale og legger tokenhåndtering på en sikker server.

Kilder:

- Tjenester, token og tilgang: https://www.geonorge.no/nib
- Kartverkets informasjon om flyfoto: https://www.kartverket.no/til-lands/flyfoto

## Viktige begrensninger

- Flyfoto er et planleggingshjelpemiddel, ikke et navigasjonsprodukt.
- Farger under vann kan tyde på sand, stein eller tare, men er ikke en sikker bunntype.
- Sikt, refleksjoner, tidevann, opptaksdato og vanndybde påvirker hva som er synlig.
- Dybdekoter og dybdetall kommer fortsatt fra Kartverket og kan justeres eller slås av, slik at flyfotoet ikke dekkes.
