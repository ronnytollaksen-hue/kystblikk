# Kystblikk – semiautomatisk oppdatering

Denne pakken erstatter den ustabile automatiske Tableau-nedlastingen med en trygg, semiautomatisk løsning.

## Kort forklart

1. Last opp hele pakken til `main` og erstatt eksisterende filer.
2. Åpne Kystblikk og bruk knappen **Oppdater data**.
3. Last ned `Kart Funnet.csv` manuelt fra Fiskeridirektoratet.
4. Last opp filen til `data/source/Kart Funnet.csv` i GitHub.
5. GitHub kontrollerer og publiserer kartdataene automatisk.

## Nytt i denne pakken

- Retningspil for bølger.
- Lokal bølgehøyde, retning, periode, topp-periode, dønning og vindbølger fra Open-Meteo Marine.
- «Bruk min posisjon» bruker GPS-koordinatene og beholder valgt dato og klokkeslett for det planlagte dykket.
- Last opp hele pakken til `main` og erstatt eksisterende filer. Arbeidsflytmappen er ellers uendret.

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
