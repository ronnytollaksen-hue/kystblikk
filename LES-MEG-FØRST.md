# Kystblikk – semiautomatisk oppdatering

Denne pakken erstatter den ustabile automatiske Tableau-nedlastingen med en trygg, semiautomatisk løsning.

## Kort forklart

1. Last opp hele pakken til `main` og erstatt eksisterende filer.
2. Åpne Kystblikk og bruk knappen **Oppdater data**.
3. Last ned `Kart Funnet.csv` manuelt fra Fiskeridirektoratet.
4. Last opp filen til `data/source/Kart Funnet.csv` i GitHub.
5. GitHub kontrollerer og publiserer kartdataene automatisk.

## Nytt i denne pakken

- Sjøkart og Redskapsfunn har samme store kartstørrelse.
- Tydelige lagvalg over begge kartene, med **Flyfoto HD** som ekstra grunnkart.
- Transparente dybdekoter og dybdetall over flyfoto, med av/på-knapp og justerbar gjennomsiktighet.
- Sjømerker, KSDK-funn og lagrede steder kan slås av og på uten å dekke kartet med en meny.
- Årfilteret, alle 330 KSDK-funn og zoom til valgt funn er beholdt.
- Retningspil for bølger.
- Lokal bølgehøyde, retning, periode, topp-periode, dønning og vindbølger fra Open-Meteo Marine.
- «Bruk min posisjon» bruker GPS-koordinatene og beholder valgt dato og klokkeslett for det planlagte dykket.
- Last opp hele pakken til `main` og erstatt eksisterende filer. Arbeidsflytmappen er ellers uendret.

Se `KARTTJENESTE-OG-BRUKSRETTIGHETER.md` for vurdering av Gule Sider, Norge i bilder, Esri og krav til kildehenvisning.

## Viktige endringer

- `index.html` laster nå `app-redskapsfunn-v2.js`. Det unike filnavnet hindrer at nettleseren bruker en eldre mellomlagret JavaScript-versjon.
- **Redskapsfunn**, årvalgene og klikk/zoom fra **Siste funn** virker igjen.
- Ny side: `oppdater.html`.
- Ny knapp i Kystblikk: **Oppdater data**.
- Arbeidsflyten starter når `data/source/Kart Funnet.csv` endres.
- Daglig nettlesernedlasting er fjernet.
- Ugyldige eller ufullstendige filer overskriver ikke publiserte kartdata.
- Data som lages av importskriptet bruker feltnavnene kartet forventer.

Se `SEMIAUTOMATISK-OPPDATERING.md` for full veiledning.


## Denne oppdateringen

- Siktsiden og siktflisen på dykkeoversikten er fjernet.
- Tilhørende navigasjon, JavaScript, stiler, datakildefil og tester er ryddet bort.
- Ny side **Ryddeaksjoner** med offentlig sum av tonn, kart over lagrede aksjoner og et enkelt skjema for PIN, dato, sted, tonn og GPS-punkt.
- GPS-punktet velges ved å trykke i kartet, flytte markøren eller bruke enhetens posisjon. Kartlag og zoom er de samme som på Redskapsfunn.
- PIN-kontroll, forsøkssperre, offentlig kartdata og lagring ligger på serveren. Klienten er koblet til den testede funksjonen `registrer-ryddeaksjon` i Kystblikk-prosjektet.
- Værkortet viser tekstlig værbeskrivelse.
- Tidevannskortet viser klokkeslett for neste høyvann eller lavvann.
- Last opp hele innholdet i denne mappen til roten av GitHub-prosjektet og behold `.github`-mappen.

## Menyrekkefølge

**Dykk – Sjøkart – Redskapsfunn – Ryddeaksjoner – Skjellsanking – Mine steder**.
